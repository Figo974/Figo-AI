const crypto = require("crypto");
const axios = require("axios");
const { isConfiguredSuperAdmin, getUserRoles, applyUserRoles } = require("./roleUtils");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const META_VERSION = String(process.env.META_GRAPH_VERSION || "v27.0").replace(/^v?/, "v");
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL || "http://localhost:3000";

function hash(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function publicUser(row) {
  const roles = getUserRoles(row);
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
    activeSessions: Number(row.active_sessions || 0),
    role: roles.role,
    isAdmin: roles.isAdmin,
    isSuperAdmin: roles.isSuperAdmin,
    isSuspended: !!row.is_suspended,
  };
}

async function writeAudit(pool, req, action, targetType = null, targetId = null, details = {}) {
  try {
    const [actorRows] = await pool.query("SELECT email FROM users WHERE id = ?", [req.user.id]);
    await pool.query(
      "INSERT INTO audit_logs (actor_id, actor_email, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?, ?)",
      [req.user.id, actorRows[0]?.email || null, action, targetType, targetId == null ? null : String(targetId), JSON.stringify(details)]
    );
  } catch (error) {
    console.error("Admin audit log error:", error.message);
  }
}

function encryptionKey() {
  const configured = String(process.env.SOCIAL_TOKEN_ENCRYPTION_KEY || "").trim();
  if (!/^[a-f0-9]{64}$/i.test(configured)) {
    throw new Error("Set SOCIAL_TOKEN_ENCRYPTION_KEY to a random 64-character hex string before connecting Instagram.");
  }
  return Buffer.from(configured, "hex");
}

function encryptToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex") };
}

function decryptToken(row) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.token_iv, "hex"));
  decipher.setAuthTag(Buffer.from(row.token_tag, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.token_ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function metaConfig() {
  return {
    appId: process.env.META_INSTAGRAM_APP_ID,
    appSecret: process.env.META_INSTAGRAM_APP_SECRET,
    redirectUri: process.env.META_INSTAGRAM_REDIRECT_URI || `${SERVER_URL}/api/admin/social/instagram/callback`,
  };
}

async function getValidInstagramToken(pool, account) {
  let token = decryptToken(account);
  const expiresAt = account.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  const refreshWindowMs = 7 * 24 * 60 * 60 * 1000;
  if (expiresAt && expiresAt - Date.now() < refreshWindowMs && expiresAt > Date.now()) {
    const refreshed = await axios.get("https://graph.instagram.com/refresh_access_token", {
      params: { grant_type: "ig_refresh_token", access_token: token },
      timeout: 20000,
    });
    if (refreshed.data?.access_token && Number(refreshed.data?.expires_in) > 0) {
      token = refreshed.data.access_token;
      const encrypted = encryptToken(token);
      await pool.query(
        "UPDATE social_accounts SET token_ciphertext = ?, token_iv = ?, token_tag = ?, token_expires_at = ? WHERE id = ?",
        [encrypted.ciphertext, encrypted.iv, encrypted.tag, new Date(Date.now() + Number(refreshed.data.expires_in) * 1000), account.id]
      );
    }
  }
  return token;
}

async function publishInstagramPost(pool, post) {
  const [accounts] = await pool.query("SELECT * FROM social_accounts WHERE id = ? AND platform = 'instagram'", [post.account_id]);
  if (!accounts.length) throw new Error("The Instagram account connected to this post no longer exists.");
  const account = accounts[0];
  const token = await getValidInstagramToken(pool, account);
  const base = `https://graph.instagram.com/${META_VERSION}`;
  const container = await axios.post(`${base}/${encodeURIComponent(account.provider_user_id)}/media`, new URLSearchParams({
    image_url: post.image_url,
    caption: post.caption || "",
    access_token: token,
  }), { timeout: 30000 });
  const creationId = container.data?.id;
  if (!creationId) throw new Error("Instagram did not return a media container ID.");

  let state = "IN_PROGRESS";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const status = await axios.get(`${base}/${encodeURIComponent(creationId)}`, {
      params: { fields: "status_code", access_token: token }, timeout: 15000,
    });
    state = status.data?.status_code || "FINISHED";
    if (state === "FINISHED") break;
    if (state === "ERROR" || state === "EXPIRED") throw new Error("Instagram could not process the media container.");
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  if (state !== "FINISHED") throw new Error("Instagram media processing is taking too long. Try publishing again later.");

  const published = await axios.post(`${base}/${encodeURIComponent(account.provider_user_id)}/media_publish`, new URLSearchParams({
    creation_id: creationId,
    access_token: token,
  }), { timeout: 30000 });
  if (!published.data?.id) throw new Error("Instagram did not confirm the published media ID.");
  await pool.query(
    "UPDATE social_posts SET status = 'published', provider_post_id = ?, published_at = NOW(), error_message = NULL, updated_at = NOW() WHERE id = ?",
    [String(published.data.id), post.id]
  );
  return published.data.id;
}

async function processDueSocialPosts(pool) {
  const [due] = await pool.query(`
    SELECT * FROM social_posts
    WHERE status = 'scheduled' AND scheduled_at <= NOW()
    ORDER BY scheduled_at ASC LIMIT 3
  `);
  for (const post of due) {
    const [claim] = await pool.query("UPDATE social_posts SET status = 'publishing', updated_at = NOW() WHERE id = ? AND status = 'scheduled'", [post.id]);
    if (!claim.affectedRows) continue;
    try {
      await publishInstagramPost(pool, post);
    } catch (error) {
      await pool.query("UPDATE social_posts SET status = 'failed', error_message = ?, updated_at = NOW() WHERE id = ?", [String(error.response?.data?.error?.message || error.message).slice(0, 1000), post.id]);
      console.error(`Scheduled Instagram post ${post.id} failed:`, error.response?.data || error.message);
    }
  }
}

function startSocialScheduler(pool) {
  const timer = setInterval(() => {
    processDueSocialPosts(pool).catch((error) => console.error("Social scheduler error:", error.message));
  }, 30000);
  timer.unref?.();
  return timer;
}

function registerAdminPortalRoutes(app, { pool, authenticate, hashPassword, signToken, createSession, isEmailConfigured, model, allowedModels, databaseMode }) {
  async function requireAdmin(req, res, next) {
    try {
      if (req.user?.isGuest) return res.status(403).json({ success: false, error: "Sign in with an authorized admin account." });
      const [rows] = await pool.query("SELECT id, email, is_admin, is_suspended FROM users WHERE id = ?", [req.user.id]);
      if (!rows[0] || rows[0].is_suspended || (!rows[0].is_admin && !isConfiguredSuperAdmin(rows[0].email))) {
        return res.status(403).json({ success: false, error: "Admin access only." });
      }
      req.adminAccount = rows[0];
      req.adminRoles = getUserRoles(rows[0]);
      next();
    } catch (error) {
      console.error("Admin portal authorization error:", error.message);
      return res.status(500).json({ success: false, error: "Could not verify admin access." });
    }
  }

  function requireSuperAdmin(req, res, next) {
    if (!req.adminRoles?.isSuperAdmin || !isConfiguredSuperAdmin(req.adminAccount?.email)) {
      return res.status(403).json({ success: false, error: "This feature is available only to the configured super admin." });
    }
    next();
  }

  app.get("/api/admin/portal/me", authenticate, requireAdmin, async (req, res) => {
    const [rows] = await pool.query("SELECT id, username, email, display_name, avatar_url, created_at, password_hash, advanced_security_enrolled FROM users WHERE id = ?", [req.user.id]);
    const row = rows[0];
    return res.json({ success: true, user: {
      id: row.id,
      username: row.username,
      email: row.email,
      display_name: row.display_name,
      avatar_url: row.avatar_url,
      created_at: row.created_at,
      hasPassword: Boolean(row.password_hash),
      advancedSecurityEnrolled: Boolean(row.advanced_security_enrolled),
      role: req.adminRoles.role,
      isAdmin: req.adminRoles.isAdmin,
      isSuperAdmin: req.adminRoles.isSuperAdmin,
    } });
  });

  app.get("/api/admin/portal/overview", authenticate, requireAdmin, async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store, max-age=0");
      const superAdminEmail = String(process.env.SUPER_ADMIN_EMAIL || "figobizimana10@gmail.com").trim();
      const [[users], [totalAdmins], [activeUsers], [activeAdmins], [sessions], [accounts], [reports], [tickets]] = await Promise.all([
        pool.query("SELECT COUNT(DISTINCT id)::int AS count FROM users"),
        pool.query("SELECT COUNT(DISTINCT id)::int AS count FROM users WHERE COALESCE(is_admin, FALSE) = TRUE OR COALESCE(is_super_admin, FALSE) = TRUE OR LOWER(BTRIM(email)) = LOWER(BTRIM(?))", [superAdminEmail]),
        pool.query(`SELECT COUNT(*)::int AS count FROM users
          WHERE COALESCE(is_suspended, FALSE) = FALSE AND (
            last_active_at >= NOW() - INTERVAL '7 days' OR EXISTS (
              SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.created_at >= NOW() - INTERVAL '7 days'
            )
          )`),
        pool.query(`SELECT COUNT(*)::int AS count FROM users
          WHERE COALESCE(is_suspended, FALSE) = FALSE
            AND (last_active_at >= NOW() - INTERVAL '7 days' OR EXISTS (
              SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.created_at >= NOW() - INTERVAL '7 days'
            ))
            AND (COALESCE(is_admin, FALSE) = TRUE OR COALESCE(is_super_admin, FALSE) = TRUE OR LOWER(BTRIM(email)) = LOWER(BTRIM(?)))`, [superAdminEmail]),
        pool.query("SELECT COUNT(*)::int AS count FROM sessions WHERE revoked_at IS NULL AND created_at >= NOW() - INTERVAL '7 days'"),
        pool.query("SELECT COUNT(*)::int AS count FROM social_accounts"),
        pool.query("SELECT COUNT(*)::int AS count FROM content_reports WHERE status IN ('open','reviewing')"),
        pool.query("SELECT COUNT(*)::int AS count FROM support_tickets WHERE status IN ('open','in_progress')"),
      ]);
      return res.json({
        success: true,
        overview: {
          totalUsers: Number(users.count || 0),
          activeUsers: Number(activeUsers.count || 0),
          totalAdmins: Number(totalAdmins.count || 0),
          activeAdmins: Number(activeAdmins.count || 0),
          activeSessions: Number(sessions.count || 0),
          connectedAccounts: Number(accounts.count || 0),
          openReports: Number(reports.count || 0),
          openTickets: Number(tickets.count || 0),
          systemHealth: "operational",
          nodeVersion: process.version,
          uptimeSeconds: Math.round(process.uptime()),
          environment: process.env.NODE_ENV || "development",
          databaseMode,
          model,
          allowedModels,
          integrations: {
            googleOAuth: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
            groq: !!process.env.GROQ_API_KEY,
            email: !!isEmailConfigured,
            instagram: !!(process.env.META_INSTAGRAM_APP_ID && process.env.META_INSTAGRAM_APP_SECRET),
          },
          role: req.adminRoles.role,
        },
      });
    } catch (error) {
      console.error("Admin portal overview error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load dashboard overview." });
    }
  });

  app.get("/api/admin/portal/users", authenticate, requireAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT u.id, u.username, u.email, u.display_name, u.created_at, u.is_admin, u.is_suspended,
          (SELECT COUNT(*)::int FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.created_at >= NOW() - INTERVAL '7 days') AS active_sessions
        FROM users u ORDER BY u.created_at DESC LIMIT 500
      `);
      return res.json({ success: true, users: rows.map(publicUser) });
    } catch (error) {
      console.error("Admin portal users error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load users." });
    }
  });

  app.get("/api/admin/portal/admins", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const [users] = await pool.query(`
        SELECT u.id, u.username, u.email, u.display_name, u.created_at, u.is_admin, u.is_suspended,
          (SELECT COUNT(*)::int FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.created_at >= NOW() - INTERVAL '7 days') AS active_sessions
        FROM users u WHERE COALESCE(u.is_admin, FALSE) = TRUE OR COALESCE(u.is_super_admin, FALSE) = TRUE OR LOWER(BTRIM(u.email)) = LOWER(BTRIM(?)) ORDER BY u.created_at DESC
      `, [process.env.SUPER_ADMIN_EMAIL || "figobizimana10@gmail.com"]);
      const [invites] = await pool.query("SELECT id, email, status, created_at, expires_at FROM admin_invites WHERE status = 'pending' AND expires_at > NOW() ORDER BY created_at DESC");
      return res.json({ success: true, admins: users.map(publicUser), invites });
    } catch (error) {
      console.error("Admin list admins error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load admin accounts." });
    }
  });

  app.post("/api/admin/requests", authenticate, async (req, res) => {
    if (req.user?.isGuest) return res.status(401).json({ success: false, error: "Sign in to request admin access." });
    try {
      const message = String(req.body?.message || "").trim().slice(0, 1000);
      const [accountRows] = await pool.query("SELECT id, email, is_admin, is_super_admin FROM users WHERE id = ?", [req.user.id]);
      const account = accountRows[0];
      if (!account) return res.status(404).json({ success: false, error: "Account not found." });
      if (getUserRoles(account).isAdmin) return res.status(409).json({ success: false, error: "This account already has admin access." });
      const [pending] = await pool.query("SELECT id FROM admin_access_requests WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1", [req.user.id]);
      if (pending.length) return res.json({ success: true, alreadyPending: true, message: "Your request is already pending." });
      await pool.query("INSERT INTO admin_access_requests (user_id, message) VALUES (?, ?)", [req.user.id, message]);
      await writeAudit(pool, req, "admin.access.requested", "user", req.user.id, { message });
      return res.status(201).json({ success: true, alreadyPending: false, message: "Admin access request sent." });
    } catch (error) {
      console.error("Admin access request error:", error.message);
      return res.status(500).json({ success: false, error: "Could not send admin access request." });
    }
  });

  app.get("/api/admin/portal/admin-requests", authenticate, requireAdmin, requireSuperAdmin, async (_req, res) => {
    try {
      const [requests] = await pool.query(`
        SELECT r.id, r.user_id, r.message, r.status, r.created_at, u.username, u.email, u.display_name
        FROM admin_access_requests r JOIN users u ON u.id = r.user_id
        WHERE r.status = 'pending' ORDER BY r.created_at ASC
      `);
      return res.json({ success: true, requests });
    } catch (error) {
      console.error("Admin access requests list error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load admin access requests." });
    }
  });

  app.patch("/api/admin/portal/admin-requests/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || "");
      if (!Number.isInteger(id) || id < 1 || !["approved", "rejected"].includes(status)) {
        return res.status(400).json({ success: false, error: "Choose approve or reject for a valid request." });
      }
      const [requests] = await pool.query("SELECT id, user_id, status FROM admin_access_requests WHERE id = ?", [id]);
      const request = requests[0];
      if (!request) return res.status(404).json({ success: false, error: "Admin access request not found." });
      if (request.status !== "pending") return res.status(409).json({ success: false, error: "This request has already been reviewed." });
      const [reviewed] = await pool.query("UPDATE admin_access_requests SET status = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND status = 'pending'", [status, req.user.id, id]);
      if (!reviewed.affectedRows) return res.status(409).json({ success: false, error: "This request has already been reviewed." });
      if (status === "approved") await pool.query("UPDATE users SET is_admin = TRUE WHERE id = ?", [request.user_id]);
      await writeAudit(pool, req, `admin.access.request.${status}`, "user", request.user_id, { requestId: id });
      return res.json({ success: true, status });
    } catch (error) {
      console.error("Admin access request review error:", error.message);
      return res.status(500).json({ success: false, error: "Could not review admin access request." });
    }
  });

  app.delete("/api/admin/portal/admins/invites/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const [result] = await pool.query("UPDATE admin_invites SET status = 'rejected' WHERE id = ? AND status = 'pending'", [id]);
      if (!result.affectedRows) return res.status(404).json({ success: false, error: "Pending invitation not found." });
      await writeAudit(pool, req, "admin.invite.revoked", "admin_invite", id, {});
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin invitation revoke error:", error.message);
      return res.status(500).json({ success: false, error: "Could not revoke the invitation." });
    }
  });

  app.post("/api/admin/portal/admins/invite", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return res.status(400).json({ success: false, error: "Enter a valid email address." });
      if (isConfiguredSuperAdmin(email)) return res.status(400).json({ success: false, error: "This email is already the configured super admin." });
      const [existing] = await pool.query("SELECT id FROM users WHERE LOWER(email) = ?", [email]);
      if (existing.length) {
        await pool.query("UPDATE users SET is_admin = TRUE WHERE id = ?", [existing[0].id]);
        await writeAudit(pool, req, "admin.role.granted", "user", existing[0].id, { email });
        return res.json({ success: true, message: "Existing account granted admin access." });
      }
      const token = crypto.randomBytes(32).toString("hex");
      const tokenHash = hash(token);
      await pool.query("UPDATE admin_invites SET status = 'expired' WHERE LOWER(email) = ? AND status = 'pending'", [email]);
      await pool.query(
        "INSERT INTO admin_invites (email, token_hash, invited_by, expires_at) VALUES (?, ?, ?, ?) RETURNING id",
        [email, tokenHash, req.user.id, new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)]
      );
      const inviteUrl = `${CLIENT_URL}/admin?invite=${encodeURIComponent(token)}`;
      let emailed = false;
      if (isEmailConfigured) {
        try {
          const { sendAdminInviteEmail } = require("./mailer");
          await sendAdminInviteEmail(email, inviteUrl);
          emailed = true;
        } catch (emailError) {
          console.error("Admin invite email failed:", emailError.message);
        }
      }
      await writeAudit(pool, req, "admin.invite.created", "admin_invite", email, { emailed });
      return res.status(201).json({ success: true, inviteUrl, emailed, message: emailed ? "Invitation email sent." : "Invitation created. Copy the invitation link and share it with the invited admin." });
    } catch (error) {
      console.error("Admin invite error:", error.message);
      return res.status(500).json({ success: false, error: "Could not invite this admin." });
    }
  });

  app.post("/api/admin/portal/invites/accept", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const username = String(req.body?.username || "").trim();
      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");
      if (!/^[a-f0-9]{64}$/i.test(token)) return res.status(400).json({ success: false, error: "This invitation link is invalid." });
      if (!USERNAME_RE.test(username)) return res.status(400).json({ success: false, error: "Username must be 3–32 characters using letters, numbers, dot, underscore or hyphen." });
      if (!EMAIL_RE.test(email)) return res.status(400).json({ success: false, error: "Enter the email address that received the invitation." });
      if (isConfiguredSuperAdmin(email)) return res.status(403).json({ success: false, error: "The configured super-admin identity cannot be created through an invitation." });
      if (password.length < 8) return res.status(400).json({ success: false, error: "Password must be at least 8 characters." });
      const [invites] = await pool.query("SELECT id, email FROM admin_invites WHERE token_hash = ? AND status = 'pending' AND expires_at > NOW()", [hash(token)]);
      const invite = invites[0];
      if (!invite) return res.status(400).json({ success: false, error: "This invitation has expired or has already been used." });
      if (invite.email.toLowerCase() !== email) return res.status(403).json({ success: false, error: "This invitation was issued to a different email address." });
      const [existing] = await pool.query("SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?", [invite.email.toLowerCase(), username.toLowerCase()]);
      if (existing.length) return res.status(409).json({ success: false, error: "An account already uses this email or username. Sign in to that account and ask the super admin to reissue the invitation." });
      const passwordHash = await hashPassword(password);
      const [created] = await pool.query(
        "INSERT INTO users (username, email, password_hash, display_name, is_admin) VALUES (?, ?, ?, ?, TRUE) RETURNING id",
        [username, invite.email.toLowerCase(), passwordHash, username]
      );
      await pool.query("UPDATE admin_invites SET status = 'accepted' WHERE id = ?", [invite.id]);
      const roles = await applyUserRoles(pool, created.insertId, invite.email);
      const user = { id: created.insertId, username, email: invite.email, displayName: username, isAdmin: roles.isAdmin, isSuperAdmin: roles.isSuperAdmin, role: roles.isSuperAdmin ? "super_admin" : roles.isAdmin ? "admin" : "user" };
      const { jti, expiresIn } = await createSession(pool, user.id, req);
      const sessionToken = signToken(user, jti, expiresIn);
      return res.status(201).json({ success: true, token: sessionToken, user });
    } catch (error) {
      console.error("Admin invite acceptance error:", error.message);
      return res.status(500).json({ success: false, error: "Could not accept this invitation." });
    }
  });

  app.patch("/api/admin/portal/admins/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const hasRoleChange = typeof req.body?.isAdmin === "boolean";
      const isAdmin = req.body?.isAdmin === true;
      const hasDisplayName = Object.prototype.hasOwnProperty.call(req.body || {}, "displayName");
      const displayName = String(req.body?.displayName || "").trim();
      if (!hasRoleChange && !hasDisplayName) return res.status(400).json({ success: false, error: "Provide an admin role or display-name update." });
      if (hasDisplayName && (displayName.length < 2 || displayName.length > 100)) return res.status(400).json({ success: false, error: "Display name must be between 2 and 100 characters." });
      const [targets] = await pool.query("SELECT id, email FROM users WHERE id = ?", [id]);
      if (!targets.length) return res.status(404).json({ success: false, error: "Admin account not found." });
      const isOwner = isConfiguredSuperAdmin(targets[0].email);
      if (isOwner && hasRoleChange && !isAdmin) return res.status(400).json({ success: false, error: "The configured super admin role cannot be changed here." });
      if (hasRoleChange && !isOwner) await pool.query("UPDATE users SET is_admin = ?, is_super_admin = FALSE WHERE id = ?", [isAdmin, id]);
      if (hasDisplayName) await pool.query("UPDATE users SET display_name = ? WHERE id = ?", [displayName, id]);
      if (hasRoleChange) await writeAudit(pool, req, isAdmin ? "admin.role.granted" : "admin.role.revoked", "user", id, { email: targets[0].email });
      if (hasDisplayName) await writeAudit(pool, req, "admin.profile.updated", "user", id, { email: targets[0].email, displayName });
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin role update error:", error.message);
      return res.status(500).json({ success: false, error: "Could not update admin access." });
    }
  });

  app.delete("/api/admin/portal/admins/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const [targets] = await pool.query("SELECT id, email FROM users WHERE id = ?", [id]);
      if (!targets.length) return res.status(404).json({ success: false, error: "Admin account not found." });
      if (isConfiguredSuperAdmin(targets[0].email)) return res.status(400).json({ success: false, error: "The configured super admin cannot be removed." });
      await pool.query("UPDATE users SET is_admin = FALSE, is_super_admin = FALSE WHERE id = ?", [id]);
      await writeAudit(pool, req, "admin.role.revoked", "user", id, { email: targets[0].email });
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin remove role error:", error.message);
      return res.status(500).json({ success: false, error: "Could not remove admin access." });
    }
  });

  app.patch("/api/admin/portal/users/:id/suspension", authenticate, requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const suspended = req.body?.suspended === true;
      const [targets] = await pool.query("SELECT id, email, is_admin FROM users WHERE id = ?", [id]);
      if (!targets.length) return res.status(404).json({ success: false, error: "User not found." });
      if (id === Number(req.user.id)) return res.status(400).json({ success: false, error: "You cannot suspend your own account." });
      if (isConfiguredSuperAdmin(targets[0].email)) return res.status(403).json({ success: false, error: "The super admin account cannot be suspended from this dashboard." });
      if (targets[0].is_admin && !req.adminRoles.isSuperAdmin) return res.status(403).json({ success: false, error: "Only the super admin can suspend another administrator." });
      await pool.query("UPDATE users SET is_suspended = ? WHERE id = ?", [suspended, id]);
      if (suspended) await pool.query("UPDATE sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL", [id]);
      await writeAudit(pool, req, suspended ? "user.suspended" : "user.unsuspended", "user", id, { email: targets[0].email });
      return res.json({ success: true, suspended });
    } catch (error) {
      console.error("User suspension error:", error.message);
      return res.status(500).json({ success: false, error: "Could not update account status." });
    }
  });

  app.delete("/api/admin/portal/users/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const [targets] = await pool.query("SELECT id, email FROM users WHERE id = ?", [id]);
      if (!targets.length) return res.status(404).json({ success: false, error: "User not found." });
      if (id === Number(req.user.id) || isConfiguredSuperAdmin(targets[0].email)) return res.status(400).json({ success: false, error: "You cannot remove the current or configured super admin account." });
      await pool.query("DELETE FROM users WHERE id = ?", [id]);
      await writeAudit(pool, req, "user.deleted", "user", id, { email: targets[0].email });
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin delete user error:", error.message);
      return res.status(500).json({ success: false, error: "Could not remove user." });
    }
  });

  app.get("/api/admin/portal/reports", authenticate, requireAdmin, async (req, res) => {
    const [rows] = await pool.query("SELECT * FROM content_reports ORDER BY created_at DESC LIMIT 300");
    return res.json({ success: true, reports: rows });
  });

  app.patch("/api/admin/portal/reports/:id", authenticate, requireAdmin, async (req, res) => {
    const status = String(req.body?.status || "");
    if (!["open", "reviewing", "resolved", "dismissed"].includes(status)) return res.status(400).json({ success: false, error: "Invalid report status." });
    const [result] = await pool.query("UPDATE content_reports SET status = ?, updated_at = NOW(), resolved_by = ? WHERE id = ?", [status, req.user.id, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "Report not found." });
    await writeAudit(pool, req, "content_report.status_changed", "content_report", req.params.id, { status });
    return res.json({ success: true });
  });

  app.post("/api/reports", authenticate, async (req, res) => {
    const title = String(req.body?.title || "").trim().slice(0, 180);
    const description = String(req.body?.description || "").trim().slice(0, 5000);
    if (!title || !description) return res.status(400).json({ success: false, error: "A title and description are required." });
    const [result] = await pool.query(
      "INSERT INTO content_reports (report_type, title, description, reporter_email) VALUES (?, ?, ?, ?) RETURNING id",
      [String(req.body?.type || "content").slice(0, 40), title, description, req.user.isGuest ? null : (await pool.query("SELECT email FROM users WHERE id = ?", [req.user.id]))[0][0]?.email || null]
    );
    return res.status(201).json({ success: true, id: result.insertId });
  });

  app.get("/api/admin/portal/support/unread-count", authenticate, requireAdmin, async (req, res) => {
    try {
      const [[row]] = await pool.query("SELECT COUNT(*)::int AS count FROM support_tickets WHERE admin_read_at IS NULL");
      return res.json({ success: true, unreadCount: Number(row?.count || 0) });
    } catch (error) {
      console.error("Unread support count error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load unread support count." });
    }
  });

  app.get("/api/admin/portal/support", authenticate, requireAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT t.id, t.subject, t.message, t.priority, t.status, t.admin_read_at, t.created_at, t.updated_at, u.email, u.username
        FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC LIMIT 300
      `);
      const [[unreadRow]] = await pool.query("SELECT COUNT(*)::int AS count FROM support_tickets WHERE admin_read_at IS NULL");
      return res.json({
        success: true,
        unreadCount: Number(unreadRow?.count || 0),
        tickets: rows.map((row) => ({ ...row, isUnread: !row.admin_read_at })),
      });
    } catch (error) {
      console.error("Admin support list error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load support requests." });
    }
  });

  app.get("/api/support/my-tickets", authenticate, async (req, res) => {
    if (req.user.isGuest) return res.status(401).json({ success: false, error: "Sign in to view your support requests." });
    try {
      const [tickets] = await pool.query(`
        SELECT id, subject, message, priority, status, created_at, updated_at
        FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 50
      `, [req.user.id]);
      return res.json({ success: true, tickets });
    } catch (error) {
      console.error("My support tickets error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load your support requests." });
    }
  });

  app.post("/api/support/tickets", authenticate, async (req, res) => {
    if (req.user.isGuest) return res.status(401).json({ success: false, error: "Sign in to create a support ticket." });
    const subject = String(req.body?.subject || "").trim().slice(0, 180);
    const message = String(req.body?.message || "").trim().slice(0, 5000);
    if (!subject || !message) return res.status(400).json({ success: false, error: "A subject and message are required." });
    const [result] = await pool.query("INSERT INTO support_tickets (user_id, subject, message) VALUES (?, ?, ?) RETURNING id", [req.user.id, subject, message]);
    return res.status(201).json({ success: true, id: result.insertId });
  });

  app.delete("/api/support/my-tickets/:id", authenticate, async (req, res) => {
    if (req.user.isGuest) return res.status(401).json({ success: false, error: "Sign in to manage support requests." });
    const [result] = await pool.query("DELETE FROM support_tickets WHERE id = ? AND user_id = ?", [req.params.id, req.user.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "Support request not found." });
    return res.json({ success: true });
  });

  app.delete("/api/admin/portal/support/:id", authenticate, requireAdmin, async (req, res) => {
    const [result] = await pool.query("DELETE FROM support_tickets WHERE id = ?", [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "Support request not found." });
    await writeAudit(pool, req, "support_ticket.deleted", "support_ticket", req.params.id, {});
    return res.json({ success: true });
  });

  app.patch("/api/admin/portal/support/:id/read", authenticate, requireAdmin, async (req, res) => {
    const [result] = await pool.query(
      "UPDATE support_tickets SET admin_read_at = COALESCE(admin_read_at, NOW()) WHERE id = ?",
      [req.params.id]
    );
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "Ticket not found." });
    await writeAudit(pool, req, "support_ticket.marked_read", "support_ticket", req.params.id, {});
    return res.json({ success: true });
  });

  app.patch("/api/admin/portal/support/:id", authenticate, requireAdmin, async (req, res) => {
    const status = String(req.body?.status || "");
    const priority = String(req.body?.priority || "normal");
    if (!["open", "in_progress", "resolved", "closed"].includes(status)) return res.status(400).json({ success: false, error: "Invalid ticket status." });
    if (!["low", "normal", "high", "urgent"].includes(priority)) return res.status(400).json({ success: false, error: "Invalid ticket priority." });
    const [result] = await pool.query("UPDATE support_tickets SET status = ?, priority = ?, admin_read_at = COALESCE(admin_read_at, NOW()), updated_at = NOW() WHERE id = ?", [status, priority, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "Ticket not found." });
    await writeAudit(pool, req, "support_ticket.updated", "support_ticket", req.params.id, { status, priority });
    return res.json({ success: true });
  });

  app.get("/api/admin/portal/audit", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const [rows] = await pool.query("SELECT id, actor_email, action, target_type, target_id, details, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 500");
    return res.json({ success: true, logs: rows });
  });

  app.get("/api/admin/portal/settings", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    return res.json({
      success: true,
      settings: {
        superAdminEmail: process.env.SUPER_ADMIN_EMAIL || "figobizimana10@gmail.com",
        environment: process.env.NODE_ENV || "development",
        port: process.env.PORT || "3000",
        databaseMode,
        metaInstagramConfigured: !!(process.env.META_INSTAGRAM_APP_ID && process.env.META_INSTAGRAM_APP_SECRET),
        socialTokenEncryptionConfigured: /^[a-f0-9]{64}$/i.test(process.env.SOCIAL_TOKEN_ENCRYPTION_KEY || ""),
        googleOAuthConfigured: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
        groqConfigured: !!process.env.GROQ_API_KEY,
        emailConfigured: !!isEmailConfigured,
        nodeVersion: process.version,
        model,
        allowedModels,
      },
    });
  });

  // Instagram Business Login OAuth — all connect, token, draft and publishing
  // routes are intentionally super-admin-only. The callback is state-bound to
  // the super-admin who started the flow and does not expose token data.
  app.get("/api/admin/social/instagram/connect", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const config = metaConfig();
    if (!config.appId || !config.appSecret) return res.status(503).json({ success: false, error: "Set META_INSTAGRAM_APP_ID and META_INSTAGRAM_APP_SECRET to connect Instagram." });
    try { encryptionKey(); } catch (error) { return res.status(503).json({ success: false, error: error.message }); }
    const state = crypto.randomBytes(24).toString("hex");
    await pool.query("INSERT INTO social_oauth_states (state, user_id, expires_at) VALUES (?, ?, ?) RETURNING state", [state, req.user.id, new Date(Date.now() + 10 * 60 * 1000)]);
    const params = new URLSearchParams({
      client_id: config.appId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "instagram_business_basic,instagram_business_content_publish",
      state,
    });
    return res.json({ success: true, url: `https://www.instagram.com/oauth/authorize?${params.toString()}` });
  });

  app.get("/api/admin/social/instagram/callback", async (req, res) => {
    const fallback = `${CLIENT_URL}/admin?tab=social`;
    try {
      if (req.query.error) throw new Error(String(req.query.error_description || req.query.error));
      const state = String(req.query.state || "");
      const code = String(req.query.code || "");
      const [states] = await pool.query("SELECT user_id FROM social_oauth_states WHERE state = ? AND expires_at > NOW()", [state]);
      await pool.query("DELETE FROM social_oauth_states WHERE state = ?", [state]);
      if (!states.length || !code) throw new Error("Instagram authorization expired or was not completed.");
      const [ownerRows] = await pool.query("SELECT email, is_suspended FROM users WHERE id = ?", [states[0].user_id]);
      if (!ownerRows.length || ownerRows[0].is_suspended || !isConfiguredSuperAdmin(ownerRows[0].email)) {
        throw new Error("Only the currently configured super admin can finish connecting Instagram.");
      }
      const config = metaConfig();
      const form = new URLSearchParams({
        client_id: config.appId,
        client_secret: config.appSecret,
        grant_type: "authorization_code",
        redirect_uri: config.redirectUri,
        code,
      });
      const shortToken = await axios.post("https://api.instagram.com/oauth/access_token", form, { timeout: 30000 });
      let accessToken = shortToken.data?.access_token;
      const userId = String(shortToken.data?.user_id || "");
      if (!accessToken || !userId) throw new Error("Instagram did not return an account token.");
      const longToken = await axios.get("https://graph.instagram.com/access_token", {
        params: { grant_type: "ig_exchange_token", client_secret: config.appSecret, access_token: accessToken }, timeout: 30000,
      });
      if (!longToken.data?.access_token || !Number(longToken.data?.expires_in)) {
        throw new Error("Instagram did not return a valid long-lived access token.");
      }
      accessToken = longToken.data.access_token;
      const profile = await axios.get(`https://graph.instagram.com/${META_VERSION}/me`, {
        params: { fields: "user_id,username", access_token: accessToken }, timeout: 20000,
      });
      const accountId = String(profile.data?.user_id || userId);
      const encrypted = encryptToken(accessToken);
      await pool.query(`
        INSERT INTO social_accounts (platform, provider_user_id, username, token_ciphertext, token_iv, token_tag, token_expires_at, created_by)
        VALUES ('instagram', ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (provider_user_id) DO UPDATE SET username = EXCLUDED.username,
          token_ciphertext = EXCLUDED.token_ciphertext, token_iv = EXCLUDED.token_iv,
          token_tag = EXCLUDED.token_tag, token_expires_at = EXCLUDED.token_expires_at
        RETURNING id
      `, [accountId, profile.data?.username || `Instagram ${accountId}`, encrypted.ciphertext, encrypted.iv, encrypted.tag, new Date(Date.now() + Number(longToken.data.expires_in) * 1000), states[0].user_id]);
      await pool.query("INSERT INTO audit_logs (actor_id, actor_email, action, target_type, target_id, details) SELECT id, email, 'social.instagram.connected', 'social_account', ?, ? FROM users WHERE id = ?", [accountId, JSON.stringify({ username: profile.data?.username || "" }), states[0].user_id]);
      return res.redirect(`${fallback}&connected=1`);
    } catch (error) {
      console.error("Instagram OAuth callback error:", error.response?.data || error.message);
      return res.redirect(`${fallback}&social_error=${encodeURIComponent("Instagram connection failed. Check the Meta app settings and callback URL.")}`);
    }
  });

  app.get("/api/admin/social/accounts", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const [accounts] = await pool.query("SELECT id, platform, provider_user_id, username, token_expires_at, created_at FROM social_accounts ORDER BY created_at DESC");
    return res.json({ success: true, accounts });
  });

  app.delete("/api/admin/social/accounts/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const [result] = await pool.query("DELETE FROM social_accounts WHERE id = ?", [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "Connected account not found." });
    await writeAudit(pool, req, "social.account.disconnected", "social_account", req.params.id);
    return res.json({ success: true });
  });

  app.get("/api/admin/social/posts", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const [posts] = await pool.query(`
      SELECT p.id, p.caption, p.image_url, p.status, p.scheduled_at, p.published_at, p.provider_post_id, p.error_message, p.created_at,
             a.username AS account_username, a.platform
      FROM social_posts p JOIN social_accounts a ON a.id = p.account_id
      ORDER BY p.created_at DESC LIMIT 300
    `);
    return res.json({ success: true, posts });
  });

  app.post("/api/admin/social/posts", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const accountId = Number(req.body?.accountId);
    const imageUrl = String(req.body?.imageUrl || "").trim();
    const caption = String(req.body?.caption || "").trim().slice(0, 2200);
    const scheduledAt = req.body?.scheduledAt ? new Date(req.body.scheduledAt) : null;
    if (!accountId || !/^https:\/\//i.test(imageUrl)) return res.status(400).json({ success: false, error: "Choose an Instagram account and provide a publicly accessible HTTPS image URL." });
    if (scheduledAt && (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() + 60000)) return res.status(400).json({ success: false, error: "Choose a publish time at least one minute in the future." });
    const [accounts] = await pool.query("SELECT id FROM social_accounts WHERE id = ?", [accountId]);
    if (!accounts.length) return res.status(404).json({ success: false, error: "Instagram account not found." });
    const [result] = await pool.query(
      "INSERT INTO social_posts (account_id, caption, image_url, status, scheduled_at, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
      [accountId, caption, imageUrl, scheduledAt ? "scheduled" : "draft", scheduledAt, req.user.id]
    );
    await writeAudit(pool, req, scheduledAt ? "social.post.scheduled" : "social.post.drafted", "social_post", result.insertId);
    return res.status(201).json({ success: true, id: result.insertId });
  });

  app.post("/api/admin/social/posts/:id/publish", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const [rows] = await pool.query("SELECT * FROM social_posts WHERE id = ? AND status IN ('draft','failed')", [req.params.id]);
    const post = rows[0];
    if (!post) return res.status(404).json({ success: false, error: "Draft post not found." });
    const [claim] = await pool.query("UPDATE social_posts SET status = 'publishing', error_message = NULL, updated_at = NOW() WHERE id = ? AND status IN ('draft','failed')", [post.id]);
    if (!claim.affectedRows) return res.status(409).json({ success: false, error: "This post is already being published. Refresh the queue." });
    try {
      const providerPostId = await publishInstagramPost(pool, post);
      await writeAudit(pool, req, "social.post.published", "social_post", post.id, { providerPostId });
      return res.json({ success: true, providerPostId });
    } catch (error) {
      await pool.query("UPDATE social_posts SET status = 'failed', error_message = ?, updated_at = NOW() WHERE id = ?", [String(error.response?.data?.error?.message || error.message).slice(0, 1000), post.id]);
      return res.status(502).json({ success: false, error: error.response?.data?.error?.message || error.message || "Instagram publishing failed." });
    }
  });

  app.delete("/api/admin/social/posts/:id", authenticate, requireAdmin, requireSuperAdmin, async (req, res) => {
    const [result] = await pool.query("DELETE FROM social_posts WHERE id = ? AND status IN ('draft','scheduled','failed')", [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ success: false, error: "This post cannot be deleted in its current state." });
    await writeAudit(pool, req, "social.post.deleted", "social_post", req.params.id);
    return res.json({ success: true });
  });
}

module.exports = { registerAdminPortalRoutes, startSocialScheduler, processDueSocialPosts };

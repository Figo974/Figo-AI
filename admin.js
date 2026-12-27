// Legacy admin APIs retained for the original Figo AI admin screen.
// Role and access decisions are derived from SUPER_ADMIN_EMAIL on the server.
const { isConfiguredSuperAdmin } = require("./roleUtils");

async function countRows(pool, sql) {
  const [rows] = await pool.query(sql);
  return Number(rows?.[0]?.count ?? 0);
}

function changedRowCount(result) {
  return Number(result?.affectedRows ?? result?.rowCount ?? result?.changes ?? 0);
}

function registerAdminRoutes(
  app,
  { pool, authenticate, isEmailConfigured, model, allowedModels, databaseMode }
) {
  // A normal admin is an account flagged by the server as an admin.
  // The configured Super Admin is also allowed, even if its is_admin flag
  // has not yet been synchronized by a database migration.
  async function requireAdmin(req, res, next) {
    try {
      const [rows] = await pool.query(
        "SELECT is_admin, email, is_suspended FROM users WHERE id = ?",
        [req.user.id]
      );
      const account = rows?.[0];

      if (
        !account ||
        account.is_suspended ||
        (!account.is_admin && !isConfiguredSuperAdmin(account.email))
      ) {
        return res.status(403).json({ success: false, error: "Admin access only" });
      }

      return next();
    } catch (error) {
      console.error("Admin check error:", error.message);
      return res.status(500).json({ success: false, error: "Could not verify admin access" });
    }
  }

  // There is exactly one Super Admin: the identity configured by
  // SUPER_ADMIN_EMAIL. No database flag or dashboard action can create another.
  async function requireSuperAdmin(req, res, next) {
    try {
      const [rows] = await pool.query(
        "SELECT email, is_suspended FROM users WHERE id = ?",
        [req.user.id]
      );
      const account = rows?.[0];

      if (
        !account ||
        account.is_suspended ||
        !isConfiguredSuperAdmin(account.email)
      ) {
        return res.status(403).json({ success: false, error: "Super admin access only" });
      }

      return next();
    } catch (error) {
      console.error("Super admin check error:", error.message);
      return res.status(500).json({ success: false, error: "Could not verify super admin access" });
    }
  }

  /*
  |--------------------------------------------------------------------------
  | Overview — headline counts + server/integration status
  |--------------------------------------------------------------------------
  */
  app.get("/api/admin/overview", authenticate, requireAdmin, async (_req, res) => {
    try {
      const [
        totalUsers,
        activeSessions,
        familyLinks,
        pendingInvites,
        passkeyCount,
        totalSessionsEver,
      ] = await Promise.all([
        countRows(pool, "SELECT COUNT(*)::int AS count FROM users"),
        countRows(pool, "SELECT COUNT(*)::int AS count FROM sessions WHERE revoked_at IS NULL"),
        countRows(pool, "SELECT COUNT(*)::int AS count FROM family_links"),
        countRows(pool, "SELECT COUNT(*)::int AS count FROM family_invites WHERE status = 'pending'"),
        countRows(pool, "SELECT COUNT(*)::int AS count FROM passkeys"),
        countRows(pool, "SELECT COUNT(*)::int AS count FROM sessions"),
      ]);

      const resolvedDatabaseMode =
        databaseMode || (process.env.DATABASE_URL ? "managed PostgreSQL" : "embedded local storage");

      return res.json({
        success: true,
        overview: {
          totalUsers,
          activeSessions,
          totalSessionsEver,
          familyLinks,
          pendingInvites,
          passkeyCount,
          nodeVersion: process.version,
          uptimeSeconds: Math.round(process.uptime()),
          environment: process.env.NODE_ENV || "development",
          port: process.env.PORT || "3000",
          aiModel: model,
          allowedModels,
          database: {
            mode: resolvedDatabaseMode,
            name: process.env.DB_NAME || "figoai",
          },
          integrations: {
            email: Boolean(isEmailConfigured),
            googleOAuth: Boolean(process.env.GOOGLE_CLIENT_ID),
            githubOAuth: Boolean(process.env.GITHUB_CLIENT_ID),
          },
        },
      });
    } catch (error) {
      console.error("Admin overview error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load overview" });
    }
  });

  /*
  |--------------------------------------------------------------------------
  | Users
  |--------------------------------------------------------------------------
  */
  app.get("/api/admin/users", authenticate, requireAdmin, async (_req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT
          u.id,
          u.username,
          u.email,
          u.display_name,
          u.created_at,
          u.password_hash,
          u.advanced_security_enrolled,
          u.is_admin,
          u.is_suspended,
          (SELECT COUNT(*)::int FROM sessions s
            WHERE s.user_id = u.id AND s.revoked_at IS NULL) AS active_sessions,
          (SELECT COUNT(*)::int FROM passkeys pk
            WHERE pk.user_id = u.id) AS passkey_count
        FROM users u
        ORDER BY u.created_at DESC
      `);

      return res.json({
        success: true,
        users: rows.map((row) => {
          const isSuperAdmin = isConfiguredSuperAdmin(row.email);
          return {
            id: row.id,
            username: row.username,
            email: row.email,
            displayName: row.display_name,
            createdAt: row.created_at,
            hasPassword: Boolean(row.password_hash),
            advancedSecurityEnrolled: Boolean(row.advanced_security_enrolled),
            activeSessions: Number(row.active_sessions ?? 0),
            passkeyCount: Number(row.passkey_count ?? 0),
            isAdmin: Boolean(row.is_admin) || isSuperAdmin,
            isSuperAdmin,
            isSuspended: Boolean(row.is_suspended),
          };
        }),
      });
    } catch (error) {
      console.error("Admin list users error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load users" });
    }
  });

  // Destructive account actions are restricted to the configured Super Admin.
  app.delete("/api/admin/users/:id", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const targetId = req.params.id;
      if (String(targetId) === String(req.user.id)) {
        return res.status(400).json({
          success: false,
          error: "You can't delete your own admin account from here",
        });
      }

      const [targets] = await pool.query("SELECT email FROM users WHERE id = ?", [targetId]);
      if (!targets?.length) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (isConfiguredSuperAdmin(targets[0].email)) {
        return res.status(403).json({
          success: false,
          error: "The configured super admin account cannot be deleted.",
        });
      }

      const [result] = await pool.query("DELETE FROM users WHERE id = ?", [targetId]);
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin delete user error:", error.message);
      return res.status(500).json({ success: false, error: "Could not delete that user" });
    }
  });

  // Force-logout all sessions for an account without deleting it.
  app.post("/api/admin/users/:id/burn", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const targetId = req.params.id;
      if (String(targetId) === String(req.user.id)) {
        return res.status(400).json({
          success: false,
          error: "Use Settings > Security to log yourself out",
        });
      }

      const [targets] = await pool.query("SELECT email FROM users WHERE id = ?", [targetId]);
      if (!targets?.length) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (isConfiguredSuperAdmin(targets[0].email)) {
        return res.status(403).json({
          success: false,
          error: "The configured super admin sessions cannot be revoked by another account.",
        });
      }

      await pool.query(
        "UPDATE sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL",
        [targetId]
      );
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin burn user error:", error.message);
      return res.status(500).json({ success: false, error: "Could not log that user out" });
    }
  });

  // The configured Super Admin can grant or remove ordinary admin access.
  app.post("/api/admin/users/:id/promote", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [result] = await pool.query(
        "UPDATE users SET is_admin = TRUE WHERE id = ?",
        [req.params.id]
      );
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin promote user error:", error.message);
      return res.status(500).json({ success: false, error: "Could not make that user an admin" });
    }
  });

  app.post("/api/admin/users/:id/demote", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const targetId = req.params.id;
      if (String(targetId) === String(req.user.id)) {
        return res.status(400).json({
          success: false,
          error: "You can't remove your own admin access",
        });
      }

      const [targets] = await pool.query("SELECT email FROM users WHERE id = ?", [targetId]);
      if (!targets?.length) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      if (isConfiguredSuperAdmin(targets[0].email)) {
        return res.status(403).json({
          success: false,
          error: "The configured super admin role cannot be changed here.",
        });
      }

      const [result] = await pool.query(
        "UPDATE users SET is_admin = FALSE, is_super_admin = FALSE WHERE id = ?",
        [targetId]
      );
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "User not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin demote user error:", error.message);
      return res.status(500).json({ success: false, error: "Could not remove admin access" });
    }
  });

  // A second Super Admin cannot be assigned through the dashboard.
  app.post("/api/admin/users/:id/promote-super", authenticate, requireSuperAdmin, (_req, res) => {
    return res.status(403).json({
      success: false,
      error: "The sole super admin is configured with SUPER_ADMIN_EMAIL and cannot be assigned from the dashboard.",
    });
  });

  app.post("/api/admin/users/:id/demote-super", authenticate, requireSuperAdmin, (_req, res) => {
    return res.status(403).json({
      success: false,
      error: "The sole super admin is configured with SUPER_ADMIN_EMAIL and cannot be changed from the dashboard.",
    });
  });

  /*
  |--------------------------------------------------------------------------
  | Passkeys — every registered passkey, across every account
  |--------------------------------------------------------------------------
  */
  app.get("/api/admin/passkeys", authenticate, requireSuperAdmin, async (_req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT pk.id, pk.user_id, u.username, u.display_name, pk.nickname, pk.device_type,
               pk.backed_up, pk.transports, pk.created_at, pk.last_used_at
        FROM passkeys pk
        JOIN users u ON u.id = pk.user_id
        ORDER BY pk.created_at DESC
      `);
      return res.json({
        success: true,
        passkeys: rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          username: row.username,
          displayName: row.display_name,
          nickname: row.nickname,
          deviceType: row.device_type,
          backedUp: Boolean(row.backed_up),
          transports: row.transports,
          createdAt: row.created_at,
          lastUsedAt: row.last_used_at,
        })),
      });
    } catch (error) {
      console.error("Admin list passkeys error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load passkeys" });
    }
  });

  app.delete("/api/admin/passkeys/:id", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [result] = await pool.query("DELETE FROM passkeys WHERE id = ?", [req.params.id]);
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "Passkey not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin delete passkey error:", error.message);
      return res.status(500).json({ success: false, error: "Could not delete that passkey" });
    }
  });

  /*
  |--------------------------------------------------------------------------
  | Sessions — every active session, across every account
  |--------------------------------------------------------------------------
  */
  app.get("/api/admin/sessions", authenticate, requireSuperAdmin, async (_req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT s.id, s.jti, s.user_id, u.username, u.display_name, s.device_type, s.os, s.browser,
               s.city, s.region_code, s.ip_address, s.created_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.revoked_at IS NULL
        ORDER BY s.created_at DESC
        LIMIT 200
      `);
      return res.json({
        success: true,
        sessions: rows.map((row) => ({
          id: row.id,
          userId: row.user_id,
          username: row.username,
          displayName: row.display_name,
          deviceType: row.device_type,
          os: row.os,
          browser: row.browser,
          city: row.city,
          regionCode: row.region_code,
          ipAddress: row.ip_address,
          createdAt: row.created_at,
          current: row.jti === req.sessionJti,
        })),
      });
    } catch (error) {
      console.error("Admin list sessions error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load sessions" });
    }
  });

  app.post("/api/admin/sessions/:id/revoke", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [result] = await pool.query(
        "UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL",
        [req.params.id]
      );
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "Session not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin revoke session error:", error.message);
      return res.status(500).json({ success: false, error: "Could not revoke that session" });
    }
  });

  /*
  |--------------------------------------------------------------------------
  | Family links & invites — every pairing and pending invite, across accounts
  |--------------------------------------------------------------------------
  */
  app.get("/api/admin/family", authenticate, requireSuperAdmin, async (_req, res) => {
    try {
      const [links] = await pool.query(`
        SELECT fl.id, fl.created_at,
               p.username AS parent_username, p.display_name AS parent_name,
               c.username AS child_username, c.display_name AS child_name
        FROM family_links fl
        JOIN users p ON p.id = fl.parent_user_id
        JOIN users c ON c.id = fl.child_user_id
        ORDER BY fl.created_at DESC
      `);

      const [invites] = await pool.query(`
        SELECT fi.id, fi.method, fi.contact, fi.relation, fi.status, fi.created_at, fi.expires_at,
               u.username AS inviter_username, u.display_name AS inviter_name
        FROM family_invites fi
        JOIN users u ON u.id = fi.inviter_id
        ORDER BY fi.created_at DESC
        LIMIT 200
      `);

      return res.json({
        success: true,
        links: links.map((row) => ({
          id: row.id,
          createdAt: row.created_at,
          parent: row.parent_name || row.parent_username,
          child: row.child_name || row.child_username,
        })),
        invites: invites.map((row) => ({
          id: row.id,
          method: row.method,
          contact: row.contact,
          relation: row.relation,
          status: row.status,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          inviter: row.inviter_name || row.inviter_username,
        })),
      });
    } catch (error) {
      console.error("Admin list family error:", error.message);
      return res.status(500).json({ success: false, error: "Could not load family data" });
    }
  });

  app.post("/api/admin/family/invite/:id/cancel", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [result] = await pool.query(
        "UPDATE family_invites SET status = 'canceled' WHERE id = ? AND status = 'pending'",
        [req.params.id]
      );
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "Invite not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin cancel invite error:", error.message);
      return res.status(500).json({ success: false, error: "Could not cancel that invite" });
    }
  });

  app.delete("/api/admin/family/link/:id", authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [result] = await pool.query("DELETE FROM family_links WHERE id = ?", [req.params.id]);
      if (changedRowCount(result) === 0) {
        return res.status(404).json({ success: false, error: "Family link not found" });
      }
      return res.json({ success: true });
    } catch (error) {
      console.error("Admin remove family link error:", error.message);
      return res.status(500).json({ success: false, error: "Could not remove that link" });
    }
  });
}

module.exports = { registerAdminRoutes };

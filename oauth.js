const axios = require("axios");
const crypto = require("crypto");
const { pool } = require("./db");
<<<<<<< HEAD
const { applyUserRoles, isConfiguredSuperAdmin } = require("./roleUtils");
=======
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502

const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL || "http://localhost:3000";

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID;
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET;

// Short-lived CSRF tokens for the OAuth redirect round-trip. Kept in
// Postgres rather than an in-memory Map: on a serverless host (Vercel) the
// /api/auth/:provider request that creates the state and the /callback
// request that consumes it can land on two different, unrelated function
// instances, so nothing kept in process memory is guaranteed to be visible
// to both.
const STATE_TTL_MS = 5 * 60 * 1000;

<<<<<<< HEAD
async function createState(returnTo = "/") {
  const state = crypto.randomBytes(16).toString("hex");
  const safeReturnTo = returnTo === "/admin" ? "/admin" : "/";
=======
async function createState() {
  const state = crypto.randomBytes(16).toString("hex");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
  // Opportunistic cleanup — no background timer, since a serverless
  // instance can be frozen or torn down between requests.
  await pool.query("DELETE FROM oauth_states WHERE expires_at < NOW()");
  // db.js's insert wrapper appends "RETURNING id" to any bare INSERT (for
  // mysql2-style insertId support), but this table's key is `state`, not
  // `id` — an explicit RETURNING here heads that off before it 500s on a
  // nonexistent column.
<<<<<<< HEAD
  await pool.query("INSERT INTO oauth_states (state, expires_at, return_to) VALUES (?, ?, ?) RETURNING state", [state, new Date(Date.now() + STATE_TTL_MS), safeReturnTo]);
=======
  await pool.query("INSERT INTO oauth_states (state, expires_at) VALUES (?, ?) RETURNING state", [state, new Date(Date.now() + STATE_TTL_MS)]);
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
  return state;
}

async function consumeState(state) {
  // Two round trips rather than DELETE ... RETURNING: db.js's pool wrapper
  // treats any UPDATE/DELETE as returning {affectedRows}, not row data (it
  // mirrors mysql2's shape, which has no RETURNING equivalent), so a
  // RETURNING clause here would silently come back empty.
<<<<<<< HEAD
  const [rows] = await pool.query("SELECT expires_at, return_to FROM oauth_states WHERE state = ?", [state]);
  await pool.query("DELETE FROM oauth_states WHERE state = ?", [state]);
  const row = rows[0];
  return { valid: !!row && new Date(row.expires_at).getTime() > Date.now(), returnTo: row?.return_to === "/admin" ? "/admin" : "/" };
}

function redirectWithError(res, message, returnTo = "/") {
  res.redirect(`${CLIENT_URL}${returnTo === "/admin" ? "/admin" : "/"}#auth_error=${encodeURIComponent(message)}`);
}

function redirectWithToken(res, token, user, returnTo = "/") {
=======
  const [rows] = await pool.query("SELECT expires_at FROM oauth_states WHERE state = ?", [state]);
  await pool.query("DELETE FROM oauth_states WHERE state = ?", [state]);
  const row = rows[0];
  return !!row && new Date(row.expires_at).getTime() > Date.now();
}

function redirectWithError(res, message) {
  res.redirect(`${CLIENT_URL}/#auth_error=${encodeURIComponent(message)}`);
}

function redirectWithToken(res, token, user) {
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
  const params = new URLSearchParams({
    auth_token: token,
    auth_name: user.displayName || "",
    auth_avatar: user.avatarUrl || "",
  });
<<<<<<< HEAD
  res.redirect(`${CLIENT_URL}${returnTo === "/admin" ? "/admin" : "/"}#${params.toString()}`);
=======
  res.redirect(`${CLIENT_URL}/#${params.toString()}`);
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
}

async function generateUniqueUsername(base) {
  let candidate = (base || "user").toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 28);
  if (candidate.length < 3) candidate = candidate.padEnd(3, "0");
  let username = candidate;
  let suffix = 0;
  for (;;) {
    const [rows] = await pool.query("SELECT id FROM users WHERE username = ?", [username]);
    if (rows.length === 0) return username;
    suffix += 1;
    username = `${candidate}${suffix}`.slice(0, 32);
  }
}

// Finds a user by provider id, else links an existing account with the same
// email, else creates a brand-new account. avatarUrl is never persisted (the
// app keeps profile data client-side) — it's only passed through this once.
async function findOrCreateOAuthUser({ column, providerId, email, displayName, avatarUrl }) {
<<<<<<< HEAD
  const [byProvider] = await pool.query(`SELECT id, username, email, display_name, advanced_security_enrolled, password_hash, is_suspended FROM users WHERE ${column} = ?`, [providerId]);
  if (byProvider.length) {
    const row = byProvider[0];
    if (row.is_suspended) throw new Error("This account has been suspended. Contact FigoAI support.");
    return { id: row.id, username: row.username, email: row.email, displayName: row.display_name, avatarUrl, advancedSecurityEnrolled: !!row.advanced_security_enrolled, hasPassword: !!row.password_hash };
  }

  const [byEmail] = await pool.query("SELECT id, username, email, display_name, advanced_security_enrolled, password_hash, is_suspended FROM users WHERE email = ?", [email]);
  if (byEmail.length) {
    const row = byEmail[0];
    if (row.is_suspended) throw new Error("This account has been suspended. Contact FigoAI support.");
=======
  const [byProvider] = await pool.query(`SELECT id, username, email, display_name, advanced_security_enrolled, password_hash FROM users WHERE ${column} = ?`, [providerId]);
  if (byProvider.length) {
    const row = byProvider[0];
    return { id: row.id, username: row.username, email: row.email, displayName: row.display_name, avatarUrl, advancedSecurityEnrolled: !!row.advanced_security_enrolled, hasPassword: !!row.password_hash };
  }

  const [byEmail] = await pool.query("SELECT id, username, email, display_name, advanced_security_enrolled, password_hash FROM users WHERE email = ?", [email]);
  if (byEmail.length) {
    const row = byEmail[0];
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
    await pool.query(`UPDATE users SET ${column} = ? WHERE id = ?`, [providerId, row.id]);
    return { id: row.id, username: row.username, email: row.email, displayName: row.display_name, avatarUrl, advancedSecurityEnrolled: !!row.advanced_security_enrolled, hasPassword: !!row.password_hash };
  }

  const username = await generateUniqueUsername(displayName || email.split("@")[0]);
  const [result] = await pool.query(
    `INSERT INTO users (username, email, display_name, ${column}) VALUES (?, ?, ?, ?)`,
    [username, email, displayName || username, providerId]
  );
  return { id: result.insertId, username, email, displayName: displayName || username, avatarUrl, advancedSecurityEnrolled: false, hasPassword: false };
}

function registerOAuthRoutes(app, { signToken, createSession }) {
  // Google
  app.get("/api/auth/google", async (req, res) => {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
<<<<<<< HEAD
      return redirectWithError(res, "Google sign-in is not configured on this server yet", req.query.next === "/admin" ? "/admin" : "/");
=======
      return redirectWithError(res, "Google sign-in is not configured on this server yet");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
    }
    const params = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: `${SERVER_URL}/api/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
<<<<<<< HEAD
      state: await createState(req.query.next === "/admin" ? "/admin" : "/"),
=======
      state: await createState(),
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
      prompt: "select_account",
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  app.get("/api/auth/google/callback", async (req, res) => {
    try {
      const { code, state } = req.query;
<<<<<<< HEAD
      const oauthState = code && state ? await consumeState(state) : { valid: false, returnTo: "/" };
      if (!oauthState.valid) {
        return redirectWithError(res, "Invalid or expired sign-in request — please try again", oauthState.returnTo);
=======
      if (!code || !state || !(await consumeState(state))) {
        return redirectWithError(res, "Invalid or expired sign-in request — please try again");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
      }

      const tokenRes = await axios.post("https://oauth2.googleapis.com/token", {
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        code,
        redirect_uri: `${SERVER_URL}/api/auth/google/callback`,
        grant_type: "authorization_code",
      });

      const userRes = await axios.get("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenRes.data.access_token}` },
      });
      const profile = userRes.data;

      if (!profile.email) {
<<<<<<< HEAD
        return redirectWithError(res, "Your Google account has no accessible email address", oauthState.returnTo);
      }
      if (profile.email_verified !== true) {
        return redirectWithError(res, "Google must verify your email address before you can use it to sign in", oauthState.returnTo);
      }
      const isGoogleAuthoritativeEmail = /@gmail\.com$/i.test(profile.email) || Boolean(profile.hd);
      if (isConfiguredSuperAdmin(profile.email) && !isGoogleAuthoritativeEmail) {
        return redirectWithError(res, "The super-admin address must be a Gmail or Google Workspace account verified by Google.", oauthState.returnTo);
=======
        return redirectWithError(res, "Your Google account has no accessible email address");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
      }

      const user = await findOrCreateOAuthUser({
        column: "google_id",
        providerId: profile.sub,
        email: profile.email,
        displayName: profile.name,
        avatarUrl: profile.picture,
      });

<<<<<<< HEAD
      const roles = await applyUserRoles(pool, user.id, user.email);
      user.isAdmin = roles.isAdmin;
      user.isSuperAdmin = roles.isSuperAdmin;
      user.role = roles.isSuperAdmin ? "super_admin" : roles.isAdmin ? "admin" : "user";
      const { jti, expiresIn } = await createSession(pool, user.id, req);
      redirectWithToken(res, signToken(user, jti, expiresIn, "google"), user, oauthState.returnTo);
    } catch (error) {
      console.error("Google OAuth error:", error.response?.data || error.message);
      redirectWithError(res, "Google sign-in failed. Please try again.", req.query.next === "/admin" ? "/admin" : "/");
=======
      const { jti, expiresIn } = await createSession(pool, user.id, req);
      redirectWithToken(res, signToken(user, jti, expiresIn), user);
    } catch (error) {
      console.error("Google OAuth error:", error.response?.data || error.message);
      redirectWithError(res, "Google sign-in failed. Please try again.");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
    }
  });

  // GitHub
  app.get("/api/auth/github", async (req, res) => {
    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
      return redirectWithError(res, "GitHub sign-in is not configured on this server yet");
    }
    const params = new URLSearchParams({
      client_id: GITHUB_CLIENT_ID,
      redirect_uri: `${SERVER_URL}/api/auth/github/callback`,
      scope: "read:user user:email",
      state: await createState(),
    });
    res.redirect(`https://github.com/login/oauth/authorize?${params}`);
  });

  app.get("/api/auth/github/callback", async (req, res) => {
    try {
      const { code, state } = req.query;
<<<<<<< HEAD
      const oauthState = code && state ? await consumeState(state) : { valid: false, returnTo: "/" };
      if (!oauthState.valid) {
        return redirectWithError(res, "Invalid or expired sign-in request — please try again", oauthState.returnTo);
=======
      if (!code || !state || !(await consumeState(state))) {
        return redirectWithError(res, "Invalid or expired sign-in request — please try again");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
      }

      const tokenRes = await axios.post(
        "https://github.com/login/oauth/access_token",
        { client_id: GITHUB_CLIENT_ID, client_secret: GITHUB_CLIENT_SECRET, code, redirect_uri: `${SERVER_URL}/api/auth/github/callback` },
        { headers: { Accept: "application/json" } }
      );
      const accessToken = tokenRes.data.access_token;
      if (!accessToken) throw new Error(tokenRes.data.error_description || "No access token from GitHub");

      const headers = { Authorization: `Bearer ${accessToken}`, "User-Agent": "FigoAI" };
      const [userRes, emailsRes] = await Promise.all([
        axios.get("https://api.github.com/user", { headers }),
        axios.get("https://api.github.com/user/emails", { headers }).catch(() => ({ data: [] })),
      ]);
      const profile = userRes.data;
      const emails = emailsRes.data;
      const primaryEmail =
        emails.find((e) => e.primary && e.verified)?.email ||
        emails.find((e) => e.verified)?.email ||
        profile.email;

      if (!primaryEmail) {
<<<<<<< HEAD
        return redirectWithError(res, "Your GitHub account has no accessible email address", oauthState.returnTo);
      }
      if (isConfiguredSuperAdmin(primaryEmail)) {
        return redirectWithError(res, "The configured super-admin account must sign in with verified Google OAuth.", oauthState.returnTo);
=======
        return redirectWithError(res, "Your GitHub account has no accessible email address");
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
      }

      const user = await findOrCreateOAuthUser({
        column: "github_id",
        providerId: String(profile.id),
        email: primaryEmail,
        displayName: profile.name || profile.login,
        avatarUrl: profile.avatar_url,
      });

<<<<<<< HEAD
      const roles = await applyUserRoles(pool, user.id, user.email);
      user.isAdmin = roles.isAdmin;
      user.isSuperAdmin = roles.isSuperAdmin;
      user.role = roles.isSuperAdmin ? "super_admin" : roles.isAdmin ? "admin" : "user";
      const { jti, expiresIn } = await createSession(pool, user.id, req);
      redirectWithToken(res, signToken(user, jti, expiresIn), user, oauthState.returnTo);
=======
      const { jti, expiresIn } = await createSession(pool, user.id, req);
      redirectWithToken(res, signToken(user, jti, expiresIn), user);
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
    } catch (error) {
      console.error("GitHub OAuth error:", error.response?.data || error.message);
      redirectWithError(res, "GitHub sign-in failed. Please try again.");
    }
  });
}

module.exports = { registerOAuthRoutes };

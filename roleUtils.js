// This application has one owner account. Keep the identity in source so a
// stale hosting environment variable cannot silently downgrade the owner.
const SUPER_ADMIN_EMAIL = "figobizimana10@gmail.com";

function isConfiguredSuperAdmin(email) {
  return !!SUPER_ADMIN_EMAIL && String(email || "").trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

function getUserRoles(user) {
  const isSuperAdmin = isConfiguredSuperAdmin(user?.email);
  return {
    isSuperAdmin,
    isAdmin: isSuperAdmin || !!user?.is_admin,
    role: isSuperAdmin ? "super_admin" : user?.is_admin ? "admin" : "user",
  };
}

async function applyUserRoles(pool, userId, email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const isSuperAdmin = isConfiguredSuperAdmin(normalizedEmail);
  await pool.query(
    "UPDATE users SET is_admin = CASE WHEN ? = TRUE THEN TRUE ELSE is_admin END, is_super_admin = ? WHERE id = ?",
    [isSuperAdmin, isSuperAdmin, userId]
  );

  const [invites] = await pool.query(
    "SELECT id FROM admin_invites WHERE LOWER(email) = ? AND status = 'pending' AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1",
    [normalizedEmail]
  );
  if (invites.length && !isSuperAdmin) {
    await pool.query("UPDATE users SET is_admin = TRUE WHERE id = ?", [userId]);
    await pool.query("UPDATE admin_invites SET status = 'accepted' WHERE id = ?", [invites[0].id]);
  }
  const [userRows] = await pool.query("SELECT is_admin FROM users WHERE id = ?", [userId]);
  return { isAdmin: isSuperAdmin || !!userRows[0]?.is_admin, isSuperAdmin };
}

module.exports = { SUPER_ADMIN_EMAIL, isConfiguredSuperAdmin, getUserRoles, applyUserRoles };

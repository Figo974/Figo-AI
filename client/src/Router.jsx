import { useEffect, useState, useCallback } from "react";
import App from "./App.jsx";
import Login from "./login.jsx";
import FamilyInviteAccept from "./FamilyInviteAccept.jsx";
import { getToken, setToken, fetchCurrentUser } from "./api.js";

const USER_KEY = "figoai_user";
const ACCOUNTS_KEY = "figoai_accounts";

async function createGuestProfile() {
  const response = await fetch("/api/auth/guest", { method: "POST" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.token || !data.user) {
    throw new Error(data.error || "Could not start Figo AI. Please try again.");
  }
  setToken(data.token);
  const guestProfile = createGuestUser(data.user);
  localStorage.removeItem(USER_KEY);
  localStorage.setItem(USER_KEY, JSON.stringify(guestProfile));
  return guestProfile;
}

function createGuestUser(user) {
  return {
    id: user?.id,
    username: "guest",
    displayName: "Guest",
    isGuest: true,
    isAdmin: false,
    isSuperAdmin: false,
    role: "guest",
    avatarUrl: "",
  };
}

function readCachedProfile() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

function buildProfile(authUser, cached) {
  const sameAccount = cached && !cached.isGuest && (
    (cached.id != null && authUser?.id != null && String(cached.id) === String(authUser.id)) ||
    (cached.email && authUser?.email && String(cached.email).trim().toLowerCase() === String(authUser.email).trim().toLowerCase())
  );
  return {
    ...authUser,
    displayName: authUser.displayName || (sameAccount ? cached.displayName : "") || authUser.username,
    bio: sameAccount ? cached.bio || "" : "",
    // The API is authoritative for photos. Cached names are only reused for
    // the same account, so a previous user's avatar can never bleed through.
    avatarUrl: authUser.avatarUrl || "",
  };
}

// Every account that's ever signed in on this browser (until logged out of),
// so the user menu can offer a ChatGPT-style account switcher — not just the
// single "active" session tracked by figoai_token/figoai_user above.
function readAccounts() {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]").filter((account) => !account.user?.isGuest);
  } catch {
    return [];
  }
}

function writeAccounts(list) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
  return list;
}

function upsertAccount(list, token, user) {
  const next = [{ token, user }, ...list.filter((a) => a.user?.id !== user.id)];
  return writeAccounts(next);
}

function removeAccount(list, userId) {
  return writeAccounts(list.filter((a) => a.user?.id !== userId));
}

// Google/GitHub sign-in, and password-reset links, both finish with a
// full-page redirect back here carrying the result in the URL fragment
// (never sent to a server, unlike a query string).
function consumeUrlFragment() {
  const hash = window.location.hash;
  if (
    !hash.includes("auth_token=") &&
    !hash.includes("auth_error=") &&
    !hash.includes("reset_token=") &&
    !hash.includes("family_invite=")
  ) {
    return {};
  }

  const params = new URLSearchParams(hash.slice(1));
  window.history.replaceState({}, "", window.location.pathname);

  const token = params.get("auth_token");
  if (token) {
    setToken(token);
    const name = params.get("auth_name");
    const avatarUrl = params.get("auth_avatar");
    if (name || avatarUrl) {
      localStorage.setItem(USER_KEY, JSON.stringify({ displayName: name || "", avatarUrl: avatarUrl || "" }));
    }
    return {};
  }

  const resetToken = params.get("reset_token");
  if (resetToken) return { resetToken };

  const familyInviteToken = params.get("family_invite");
  if (familyInviteToken) return { familyInviteToken };

  return { error: params.get("auth_error") || "Sign-in failed. Please try again." };
}

export default function Router() {
  const [user, setUser] = useState(null);
  const [accounts, setAccounts] = useState(() => readAccounts());
  const [addingAccount, setAddingAccount] = useState(false);
  const [checked, setChecked] = useState(false);
  const [oauthError, setOauthError] = useState("");
  const [resetToken, setResetToken] = useState(null);
  const [familyInviteToken, setFamilyInviteToken] = useState(null);

  useEffect(() => {
    async function restoreSession() {
      const fragment = consumeUrlFragment();
      if (fragment.error) setOauthError(fragment.error);
      if (fragment.resetToken) setResetToken(fragment.resetToken);
      if (fragment.familyInviteToken) setFamilyInviteToken(fragment.familyInviteToken);

      // Password-reset links should open the reset screen directly instead of
      // creating an anonymous guest session behind that screen.
      if (fragment.resetToken) {
        setToken(null);
        localStorage.removeItem(USER_KEY);
        setChecked(true);
        return;
      }

      const token = getToken();
      if (!token) {
        try {
          setUser(await createGuestProfile());
        } catch (error) {
          setOauthError(error.message || "Could not start Figo AI. Please try again.");
        }
        setChecked(true);
        return;
      }
      try {
        const { user: authUser } = await fetchCurrentUser();
        const fullUser = buildProfile(authUser, readCachedProfile());
        localStorage.setItem(USER_KEY, JSON.stringify(fullUser));
        setUser(fullUser);
        if (!fullUser.isGuest) {
          setAccounts(upsertAccount(readAccounts(), token, fullUser));
        }
      } catch (err) {
        if (err.status === 401) {
          const remaining = readAccounts().filter((account) => account.token !== token);
          setAccounts(writeAccounts(remaining));
          setToken(null);
          localStorage.removeItem(USER_KEY);
          try {
            setUser(await createGuestProfile());
          } catch (guestError) {
            setOauthError(guestError.message || "Could not start Figo AI. Please try again.");
          }
        } else {
          // Trust cached identity only when its saved session token matches.
          // A partial OAuth fragment or a different user's profile is not a
          // safe fallback when the current token cannot be checked.
          const cachedAccount = readAccounts().find((account) => account.token === token && !account.user?.isGuest);
          if (cachedAccount?.user) {
            const cachedUser = buildProfile(cachedAccount.user, cachedAccount.user);
            localStorage.setItem(USER_KEY, JSON.stringify(cachedUser));
            setUser(cachedUser);
          }
          else {
            setToken(null);
            localStorage.removeItem(USER_KEY);
            try {
              setUser(await createGuestProfile());
            } catch (guestError) {
              setOauthError(guestError.message || "Could not start Figo AI. Please try again.");
            }
          }
        }
      }
      setChecked(true);
    }
    restoreSession();
  }, []);

  // Administrator accounts should land in the administration console immediately
  // after sign-in or session restoration. The admin console's explicit Chat link
  // adds ?adminChat=1 so an administrator can still intentionally open the chat.
  useEffect(() => {
    if (!checked || !user || user.isGuest) return;
    const isAdmin = user.isAdmin || user.isSuperAdmin || user.role === "admin" || user.role === "super_admin";
    const isExplicitChat = new URLSearchParams(window.location.search).get("adminChat") === "1";
    if (isAdmin && !isExplicitChat && !window.location.pathname.startsWith("/admin")) {
      window.location.replace("/admin");
    }
  }, [checked, user]);

  // A hash-only change (e.g. clicking a family-invite link in a tab that
  // already has the app open) doesn't reload the page, so it never re-runs
  // the mount-only effect above — pick those up separately.
  useEffect(() => {
    function handleHashChange() {
      const fragment = consumeUrlFragment();
      if (fragment.error) setOauthError(fragment.error);
      if (fragment.resetToken) setResetToken(fragment.resetToken);
      if (fragment.familyInviteToken) setFamilyInviteToken(fragment.familyInviteToken);
    }
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const handleGuest = useCallback(({ token, user: guestUser }) => {
    setToken(token);
    const guestProfile = createGuestUser(guestUser);
    localStorage.removeItem(USER_KEY);
    localStorage.setItem(USER_KEY, JSON.stringify(guestProfile));
    setUser(guestProfile);
    setAddingAccount(false);
  }, []);

  const handleLogin = useCallback(({ token, user: authUser }) => {
    setResetToken(null);
    setToken(token);
    const fullUser = buildProfile(authUser, null);
    localStorage.setItem(USER_KEY, JSON.stringify(fullUser));
    setUser(fullUser);
    setAccounts(upsertAccount(readAccounts(), token, fullUser));
    setAddingAccount(false);
  }, []);

  // Logs out of the *active* account only. If other accounts are still
  // signed in on this browser, switch to the most recently used one instead
  // of dropping all the way back to the login screen.
  const handleLogout = useCallback(() => {
    const remaining = user ? removeAccount(readAccounts(), user.id) : readAccounts();
    setAccounts(remaining);
    if (remaining.length > 0) {
      const next = remaining[0];
      setToken(next.token);
      localStorage.setItem(USER_KEY, JSON.stringify(next.user));
      setUser(next.user);
      return;
    }
    setToken(null);
    localStorage.removeItem(USER_KEY);
    setUser(null);
  }, [user]);

  const handleUpdateUser = useCallback((updatedUser) => {
    localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
    setUser(updatedUser);
    setAccounts((prev) => upsertAccount(prev, getToken(), updatedUser));
  }, []);

  // Switches the active session to an already-signed-in account without
  // logging out of the one currently active (that one stays in `accounts`).
  const handleSwitchAccount = useCallback(async (account) => {
    setToken(account.token);
    try {
      const { user: authUser } = await fetchCurrentUser();
      const fullUser = buildProfile(authUser, account.user);
      localStorage.setItem(USER_KEY, JSON.stringify(fullUser));
      setUser(fullUser);
      setAccounts((prev) => upsertAccount(prev, account.token, fullUser));
    } catch (err) {
      if (err.status === 401) {
        setAccounts((prev) => removeAccount(prev, account.user?.id));
        alert(`Your session for ${account.user?.email || account.user?.username} has expired. Sign in again to add it back.`);
      }
    }
  }, []);

  if (!checked) return null;

  if (resetToken) {
    return <Login onLogin={handleLogin} onGuest={handleGuest} resetToken={resetToken} onResetDone={() => setResetToken(null)} />;
  }

  if (!user || addingAccount) {
    return <Login onLogin={handleLogin} onGuest={handleGuest} oauthError={oauthError} onCancel={user ? () => setAddingAccount(false) : undefined} />;
  }

  if (familyInviteToken) {
    return <FamilyInviteAccept token={familyInviteToken} onDone={() => setFamilyInviteToken(null)} />;
  }

  return (
    <App
      key={user.id}
      user={user}
      accounts={accounts}
      onLogout={handleLogout}
      onUpdateUser={handleUpdateUser}
      onAddAccount={() => setAddingAccount(true)}
      onSwitchAccount={handleSwitchAccount}
    />
  );
}

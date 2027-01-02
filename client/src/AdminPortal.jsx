import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, AppBar, Avatar, Box, Button, Card, CardContent, Chip, CircularProgress,
  CssBaseline, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText,
  MenuItem, Paper, Snackbar, Stack, TextField, Toolbar, Tooltip, Typography,
  createTheme, ThemeProvider, useMediaQuery,
} from "@mui/material";
import { DataGrid } from "@mui/x-data-grid";
import { clearServerChats, getToken, listChats, setToken, syncChats, updateAvatar } from "./api.js";
import LibraryView from "./LibraryView.jsx";
import { getInitialSettings, SettingsPanel } from "./App.jsx";
import { usePwaInstall } from "./usePwaInstall.js";
import "./AdminPortal.css";

const DRAWER_WIDTH = 252;
const THEME = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#080808", dark: "#000000", light: "#242424", contrastText: "#FFFFFF" },
    secondary: { main: "#D4D4D8" },
    background: { default: "#070707", paper: "#111111" },
    text: { primary: "#F5F5F5", secondary: "#A1A1AA" },
    success: { main: "#22C55E" },
    warning: { main: "#F59E0B" },
    error: { main: "#EF4444" },
    divider: "#292929",
  },
  shape: { borderRadius: 16 },
  typography: {
    fontFamily: 'Inter, "Roboto", "Helvetica", sans-serif',
    h4: { fontWeight: 750, letterSpacing: "-0.035em" },
    h5: { fontWeight: 750, letterSpacing: "-0.025em" },
    h6: { fontWeight: 700, letterSpacing: "-0.015em" },
    button: { textTransform: "none", fontWeight: 700 },
  },
  components: {
    MuiButton: { styleOverrides: { root: { borderRadius: 12, paddingInline: 18, minHeight: 40, boxShadow: "none" } } },
    MuiCard: { styleOverrides: { root: { background: "#111111", border: "1px solid #292929", boxShadow: "0 8px 28px rgba(0,0,0,.22)", borderRadius: 20 } } },
    MuiPaper: { styleOverrides: { rounded: { borderRadius: 18, backgroundImage: "none" } } },
    MuiTextField: { defaultProps: { size: "small", fullWidth: true } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 12, background: "#090909", color: "#F5F5F5" } } },
  },
});

const NAV = [
  { id: "overview", label: "Overview", icon: "space_dashboard", group: "Workspace" },
  { id: "chat", label: "Chat", icon: "chat", group: "Workspace", external: true },
  { id: "users", label: "Users", icon: "group", group: "Workspace" },
  { id: "reports", label: "Content & reports", icon: "flag", group: "Workspace" },
  { id: "support", label: "Support inbox", icon: "support_agent", group: "Workspace" },
  { id: "library", label: "Library", icon: "folder_open", group: "Workspace" },
  { id: "profile", label: "Profile settings", icon: "account_circle", group: "Workspace" },
  { id: "super-admin", label: "Super Admin", icon: "verified_user", group: "Super admin", superOnly: true, hidden: true },
  { id: "admin-approval", label: "Admin Approval", icon: "admin_panel_settings", group: "Super admin", superOnly: true, hidden: true },
  { id: "social", label: "Social connections", icon: "share", group: "Super admin", superOnly: true, hidden: true },
  { id: "audit", label: "Audit logs", icon: "history", group: "Super admin", superOnly: true, hidden: true },
  { id: "settings", label: "Settings", icon: "settings", group: "Workspace" },
  { id: "system-settings", label: "System settings", icon: "tune", group: "Super admin", superOnly: true, hidden: true },
  { id: "security", label: "Security controls", icon: "verified_user", group: "Super admin", superOnly: true, hidden: true },
];

function MaterialIcon({ name, size = 20, filled = false }) {
  return <span className="material-symbols-rounded" aria-hidden="true" style={{ fontSize: size, fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 500, 'GRAD' 0, 'opsz' 24` }}>{name}</span>;
}

function getHashParams() {
  const hash = window.location.hash;
  if (!hash) return new URLSearchParams();
  const params = new URLSearchParams(hash.slice(1));
  window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
  return params;
}

async function adminRequest(path, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${getToken()}`, ...(options.headers || {}) };
  const response = await fetch(path, { ...options, cache: "no-store", headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning ☀️";
  if (hour < 18) return "Good afternoon 🌤️";
  return "Good evening 🌙";
}

function getAdminInitial(user) {
  const source = user?.display_name || user?.username || user?.email || "F";
  return String(source).trim().charAt(0).toUpperCase() || "F";
}

async function imageFileToAvatar(file) {
  if (!file?.type?.startsWith("image/")) throw new Error("Choose an image file.");
  let image;
  let objectUrl = "";
  if (typeof createImageBitmap === "function") {
    image = await createImageBitmap(file);
  } else {
    objectUrl = URL.createObjectURL(file);
    image = await new Promise((resolve, reject) => {
      const candidate = new Image();
      candidate.onload = () => resolve(candidate);
      candidate.onerror = () => reject(new Error("Could not open this photo."));
      candidate.src = objectUrl;
    });
  }
  try {
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not process this image.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    if (dataUrl.length > 1_900_000) throw new Error("That photo is too large. Choose a smaller image.");
    return dataUrl;
  } finally {
    image.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function LoadingScreen() {
  return <Box className="admin-loading"><CircularProgress size={30} /><Typography color="text.secondary">Loading Figo Console…</Typography></Box>;
}

function LoginPanel({ error, onErrorClear, onLoggedIn }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState("");
  const [inviteToken] = useState(() => new URLSearchParams(window.location.search).get("invite") || "");
  const [inviteUsername, setInviteUsername] = useState("");
  const [invitePassword, setInvitePassword] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);

  const submitLogin = async (event) => {
    event.preventDefault();
    setLocalError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setLocalError("Enter a valid email address.");
    if (!password) return setLocalError("Enter your password.");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: email.trim().toLowerCase(), password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.token) throw new Error(data.error || "Could not sign in.");
      setToken(data.token);
      await onLoggedIn();
    } catch (err) {
      setToken(null);
      setLocalError(err.message || "Could not sign in.");
    } finally { setBusy(false); }
  };

  const acceptInvite = async (event) => {
    event.preventDefault();
    setLocalError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) return setLocalError("Enter the email address that received the invitation.");
    if (invitePassword.length < 8) return setLocalError("Password must be at least 8 characters.");
    setInviting(true);
    try {
      const response = await fetch("/api/admin/portal/invites/accept", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: inviteToken, email: inviteEmail.trim().toLowerCase(), username: inviteUsername, password: invitePassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.token) throw new Error(data.error || "Could not accept invitation.");
      setToken(data.token);
      await onLoggedIn();
    } catch (err) { setToken(null); setLocalError(err.message || "Could not accept invitation."); }
    finally { setInviting(false); }
  };

  const showError = localError || error;
  return (
    <Box className="admin-login-screen">
      <Card className="admin-login-card" elevation={0}>
        <CardContent sx={{ p: { xs: 3, sm: 3.5 }, "&:last-child": { pb: 3.5 } }}>
          <Box className="admin-brand-lockup">
            <Box component="img" className="admin-brand-mark" src="/logo-mark.png" alt="FigoAI logo" />
            <Box><Typography fontWeight={750} fontSize={17}>Figo Console</Typography><Typography variant="caption" color="text.secondary">Secure administration</Typography></Box>
          </Box>
          <Typography variant="h5" sx={{ mt: 3, mb: 0.75 }}>{inviteToken ? "Accept admin invitation" : "Welcome back"}</Typography>
          <Typography color="text.secondary" fontSize={13.5} sx={{ mb: 2.5 }}>{inviteToken ? "Create your account to join the Figo AI admin team." : "Sign in with an authorized administrator account."}</Typography>
          {inviteToken ? (
            <Stack component="form" spacing={1.7} onSubmit={acceptInvite}>
              <TextField label="Invitation email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} autoComplete="email" required />
              <TextField label="Username" value={inviteUsername} onChange={(e) => setInviteUsername(e.target.value)} inputProps={{ minLength: 3, maxLength: 32 }} required />
              <TextField label="Create password" type="password" value={invitePassword} onChange={(e) => setInvitePassword(e.target.value)} autoComplete="new-password" inputProps={{ minLength: 8 }} required />
              <Button type="submit" variant="contained" size="large" disabled={inviting}>{inviting ? "Creating account…" : "Accept invitation"}</Button>
            </Stack>
          ) : (
            <Stack component="form" spacing={1.65} onSubmit={submitLogin}>
              <TextField label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
              <TextField label="Password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required
                InputProps={{ endAdornment: <IconButton edge="end" onClick={() => setShowPassword((v) => !v)} aria-label="Toggle password visibility"><MaterialIcon name={showPassword ? "visibility_off" : "visibility"} size={19} /></IconButton> }} />
              <Button type="submit" variant="contained" size="large" disabled={busy}>{busy ? "Signing in…" : "Log in"}</Button>
              <Divider sx={{ color: "text.secondary", fontSize: 11 }}>OR</Divider>
              <Button variant="outlined" size="large" color="inherit" startIcon={<GoogleMark />} onClick={() => { onErrorClear(); window.location.href = "/api/auth/google?next=%2Fadmin"; }}>
                Continue with Google
              </Button>
            </Stack>
          )}
          {showError && <Alert severity="error" sx={{ mt: 2 }}>{showError}</Alert>}
          <Typography variant="caption" color="text.secondary" display="block" textAlign="center" sx={{ mt: 2.5, lineHeight: 1.5 }}>
            Access is checked securely by the Figo AI server. A regular user or guest session cannot open this console.
          </Typography>
        </CardContent>
      </Card>
      <Typography variant="caption" color="text.secondary" sx={{ mt: 2 }}>Figo Biziman Company Ltd · Figo AI</Typography>
    </Box>
  );
}

function GoogleMark() {
  return <Box component="span" sx={{ fontWeight: 800, fontSize: 17, color: "#4285F4", lineHeight: 1 }}>G</Box>;
}

function StatCard({ label, value, icon, note, tone = "primary" }) {
  return <Card className="admin-stat-card"><CardContent sx={{ p: 2.25, "&:last-child": { pb: 2.25 } }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between">
      <Typography variant="body2" color="text.secondary" fontWeight={600}>{label}</Typography>
      <Box className={`admin-stat-icon admin-stat-icon--${tone}`}><MaterialIcon name={icon} size={20} /></Box>
    </Stack>
    <Typography variant="h4" sx={{ mt: 1.5, fontSize: { xs: 28, sm: 32 } }}>{value ?? "—"}</Typography>
    {note && <Typography variant="caption" color="text.secondary">{note}</Typography>}
  </CardContent></Card>;
}

function SectionHeading({ title, subtitle, action }) {
  return <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" gap={1.5} sx={{ mb: 2.5 }}>
    <Box><Typography variant="h5">{title}</Typography>{subtitle && <Typography color="text.secondary" fontSize={13.5} sx={{ mt: 0.4 }}>{subtitle}</Typography>}</Box>{action}
  </Stack>;
}

function TableCard({ children, height = 500 }) {
  return <Paper elevation={0} className="admin-table-card" sx={{ height, width: "100%", overflow: "hidden" }}>{children}</Paper>;
}

const dataGridSx = {
  border: 0,
  color: "#F5F5F5",
  "& .MuiDataGrid-columnHeaders": { background: "#090909", borderBottom: "1px solid #292929", color: "#A1A1AA", fontWeight: 700 },
  "& .MuiDataGrid-columnHeaderTitle": { fontWeight: 700, fontSize: 12 },
  "& .MuiDataGrid-cell": { borderBottom: "1px solid #242424", fontSize: 13, outline: "none !important" },
  "& .MuiDataGrid-row:hover": { background: "#191919" },
  "& .MuiDataGrid-footerContainer": { borderTop: "1px solid #292929", color: "#D4D4D8" },
  "& .MuiTablePagination-root": { color: "#D4D4D8" },
  "& .MuiDataGrid-toolbarContainer": { padding: 1.5 },
  "& .MuiDataGrid-overlay": { background: "#111111", color: "#A1A1AA" },
};

function DataTable({ rows, columns, loading, empty = "Nothing to show yet" }) {
  return <TableCard><DataGrid rows={rows || []} columns={columns} loading={!!loading} autoHeight={false} pageSizeOptions={[10, 25, 50]} initialState={{ pagination: { paginationModel: { pageSize: 10, page: 0 } } }} disableRowSelectionOnClick density="comfortable" sx={dataGridSx} localeText={{ noRowsLabel: empty }} /></TableCard>;
}

function RoleChip({ role }) {
  if (role === "super_admin") return <Chip size="small" icon={<MaterialIcon name="verified_user" size={16} />} label="Super Admin" className="role-chip role-chip--super" />;
  if (role === "admin") return <Chip size="small" icon={<MaterialIcon name="admin_panel_settings" size={16} />} label="Admin" className="role-chip role-chip--admin" />;
  return <Chip size="small" icon={<MaterialIcon name="person" size={16} />} variant="outlined" label="User" className="role-chip" />;
}

function AdminApprovalPage({ admins, users, invites, requests, loading, onInvite, onPromote, onReview, onRevoke, onDemote, onSuspend, onEdit }) {
  const [userSearch, setUserSearch] = useState("");
  const candidates = users
    .filter((row) => row.role === "user")
    .filter((row) => `${row.displayName || row.username || ""} ${row.email || ""}`.toLowerCase().includes(userSearch.trim().toLowerCase()))
    .slice(0, 8);

  return <Box className="admin-approval-page">
    <SectionHeading
      title="Admin Approval"
      subtitle="Review access requests, invite administrators, and manage existing roles."
      action={<Button variant="contained" startIcon={<MaterialIcon name="person_add" />} onClick={onInvite}>Add or invite admin</Button>}
    />

    {requests.length > 0 && <Alert severity="warning" icon={<MaterialIcon name="warning" />} className="admin-approval-warning">
      {requests.length} pending admin {requests.length === 1 ? "request needs" : "requests need"} review.
    </Alert>}

    <Card className="admin-approval-section"><CardContent>
      <Stack className="admin-approval-section__heading" direction="row" justifyContent="space-between" alignItems="center" spacing={1.5}>
        <Box minWidth={0}><Typography fontWeight={750}>Pending admin requests</Typography><Typography color="text.secondary" fontSize={12.5}>Approve requests to grant the standard admin role.</Typography></Box>
        <Chip label={requests.length} color={requests.length ? "warning" : "default"} />
      </Stack>
      {loading && requests.length === 0 ? <CircularProgress size={22} sx={{ mt: 2 }} /> : requests.length === 0 ? <Typography className="admin-approval-empty">No pending requests.</Typography> : <Box className="admin-approval-list">
        {requests.map((request) => <Box className="admin-approval-row" key={request.id}>
          <Box className="admin-approval-row__details">
            <Typography fontWeight={700}>{request.display_name || request.username || "FigoAI user"}</Typography>
            <Typography className="admin-approval-email">{request.email}</Typography>
            <Typography className="admin-approval-message">{request.message || "No message included."}</Typography>
            <Typography className="admin-approval-date">Requested {request.created_at ? new Date(request.created_at).toLocaleString() : "recently"}</Typography>
          </Box>
          <Stack className="admin-approval-actions" direction={{ xs: "row", sm: "column" }} spacing={0.8}>
            <Button variant="contained" size="small" onClick={() => onReview(request, "approved")}>Approve</Button>
            <Button variant="outlined" color="error" size="small" onClick={() => onReview(request, "rejected")}>Reject</Button>
          </Stack>
        </Box>)}
      </Box>}
    </CardContent></Card>

    <Box className="admin-approval-grid">
      <Card className="admin-approval-section"><CardContent>
        <Typography fontWeight={750} mb={0.5}>Existing admins</Typography>
        <Typography color="text.secondary" fontSize={12.5} mb={1.5}>Promote, demote, suspend, or edit administrator accounts.</Typography>
        {admins.length === 0 ? <Typography className="admin-approval-empty">No administrators found.</Typography> : <Box className="admin-approval-list">
          {admins.map((admin) => <Box className="admin-approval-row" key={admin.id}>
            <Box className="admin-approval-row__details">
              <Stack direction="row" spacing={0.8} alignItems="center" flexWrap="wrap"><Typography fontWeight={700}>{admin.displayName || admin.username}</Typography><RoleChip role={admin.role} /></Stack>
              <Typography className="admin-approval-email">{admin.email}</Typography>
              <Typography className="admin-approval-date">{admin.isSuspended ? "Suspended" : "Active"}{admin.createdAt ? ` · Added ${new Date(admin.createdAt).toLocaleDateString()}` : ""}</Typography>
            </Box>
            <Stack className="admin-approval-actions" direction={{ xs: "row", sm: "column" }} spacing={0.8}>
              <Button variant="outlined" size="small" onClick={() => onEdit(admin)}>Edit</Button>
              {admin.role !== "super_admin" && <Button variant="outlined" size="small" onClick={() => onSuspend(admin)}>{admin.isSuspended ? "Restore" : "Suspend"}</Button>}
              {admin.role !== "super_admin" && <Button variant="outlined" color="error" size="small" title="Demote this account to a regular user and revoke admin access" onClick={() => onDemote(admin)}>Demote admin</Button>}
            </Stack>
          </Box>)}
        </Box>}
      </CardContent></Card>

      <Card className="admin-approval-section"><CardContent>
        <Typography fontWeight={750} mb={0.5}>Pending invitations</Typography>
        <Typography color="text.secondary" fontSize={12.5} mb={1.5}>Copy links from the invite dialog or revoke unused invitations here.</Typography>
        {invites.length === 0 ? <Typography className="admin-approval-empty">No pending invitations.</Typography> : <Box className="admin-approval-list">
          {invites.map((invite) => <Box className="admin-approval-row" key={invite.id}>
            <Box className="admin-approval-row__details">
              <Typography fontWeight={700} className="admin-approval-email">{invite.email}</Typography>
              <Typography className="admin-approval-date">Expires {invite.expires_at ? new Date(invite.expires_at).toLocaleDateString() : "—"}</Typography>
            </Box>
            <Button className="admin-approval-single-action" variant="outlined" color="error" size="small" onClick={() => onRevoke(invite)}>Revoke invite</Button>
          </Box>)}
        </Box>}
      </CardContent></Card>
    </Box>

    <Card className="admin-approval-section"><CardContent>
      <Typography fontWeight={750} mb={0.5}>Promote an existing user</Typography>
      <Typography color="text.secondary" fontSize={12.5} mb={1.5}>Search registered accounts and grant the standard admin role.</Typography>
      <TextField label="Search by name or email" value={userSearch} onChange={(event) => setUserSearch(event.target.value)} sx={{ maxWidth: 520, mb: 1.5 }} />
      {candidates.length === 0 ? <Typography className="admin-approval-empty">No matching regular user accounts.</Typography> : <Box className="admin-approval-list">
        {candidates.map((candidate) => <Box className="admin-approval-row" key={candidate.id}>
          <Box className="admin-approval-row__details"><Typography fontWeight={700}>{candidate.displayName || candidate.username}</Typography><Typography className="admin-approval-email">{candidate.email}</Typography></Box>
          <Button className="admin-approval-single-action" variant="outlined" size="small" onClick={() => onPromote(candidate)}>Promote to admin</Button>
        </Box>)}
      </Box>}
    </CardContent></Card>
  </Box>;
}

function SuperAdminHome({ onNavigate }) {
  const sections = [
    { id: "admin-approval", title: "Admin Approval", description: "Review admin requests, invite admins, and manage access.", icon: "admin_panel_settings" },
    { id: "social", title: "Social connections", description: "Manage connected accounts and publishing.", icon: "share" },
    { id: "audit", title: "Audit logs", description: "Review privileged changes and account actions.", icon: "history" },
    { id: "system-settings", title: "System settings", description: "View deployment and integration configuration.", icon: "tune" },
    { id: "security", title: "Security controls", description: "Review admin boundaries and security status.", icon: "verified_user" },
  ];

  return <Box className="super-admin-hub">
    <SectionHeading title="Super Admin" subtitle="Super-administrator tools for FigoAI." />
    <Box className="super-admin-hub__grid">
      {sections.map((section) => <Card className="super-admin-hub__card" key={section.id}>
        <CardContent>
          <Stack direction="row" alignItems="flex-start" spacing={1.5}>
            <Box className="super-admin-hub__icon"><MaterialIcon name={section.icon} size={21} /></Box>
            <Box className="super-admin-hub__details"><Typography fontWeight={750}>{section.title}</Typography><Typography color="text.secondary" fontSize={12.5}>{section.description}</Typography></Box>
          </Stack>
          <Button variant="outlined" fullWidth sx={{ mt: 2 }} onClick={() => onNavigate(section.id)}>Open {section.title}</Button>
        </CardContent>
      </Card>)}
    </Box>
  </Box>;
}

function AdminPortal() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get("tab") || "overview");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { isInstalled, canPromptInstall, isIos, promptInstall } = usePwaInstall();
  const isMobileOrTablet = useMediaQuery(THEME.breakpoints.down("lg"));
  const [notice, setNotice] = useState({ open: false, message: "", severity: "success" });
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [invites, setInvites] = useState([]);
  const [adminRequests, setAdminRequests] = useState([]);
  const [reports, setReports] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const [audit, setAudit] = useState([]);
  const [userSettings, setUserSettings] = useState(getInitialSettings);
  const [systemSettings, setSystemSettings] = useState(null);
  const [adminChats, setAdminChats] = useState([]);
  const adminChatsRef = useRef([]);
  const [libraryTab, setLibraryTab] = useState("all");
  const [socialAccounts, setSocialAccounts] = useState([]);
  const [socialPosts, setSocialPosts] = useState([]);
  const [pageLoading, setPageLoading] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [editAdminOpen, setEditAdminOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [adminDisplayName, setAdminDisplayName] = useState("");
  const [postOpen, setPostOpen] = useState(false);
  const [postForm, setPostForm] = useState({ accountId: "", imageUrl: "", caption: "", scheduledAt: "" });
  const [profileName, setProfileName] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const profileAvatarInput = useRef(null);
  const [iosHelp, setIosHelp] = useState(false);

  const isSuperAdmin = user?.isSuperAdmin === true || user?.role === "super_admin";
  const navItems = useMemo(() => NAV.filter((item) => !item.superOnly || isSuperAdmin), [isSuperAdmin]);
  const activeTitle = navItems.find((item) => item.id === tab)?.label || "Overview";

  const notify = useCallback((message, severity = "success") => setNotice({ open: true, message, severity }), []);

  const refreshUnreadSupportCount = useCallback(async () => {
    try {
      const data = await adminRequest("/api/admin/portal/support/unread-count");
      setUnreadSupportCount(Math.max(0, Number(data.unreadCount) || 0));
    } catch {
      // Keep the last known count while offline; the regular refresh will retry.
    }
  }, []);

  const loadIdentity = useCallback(async () => {
    const data = await adminRequest("/api/admin/portal/me");
    setUser(data.user);
    setProfileName(data.user.display_name || data.user.username || "");
    setProfileAvatar(data.user.avatar_url || "");
    setAuthError("");
  }, []);

  useEffect(() => {
    const hash = getHashParams();
    const token = hash.get("auth_token");
    const authErrorParam = hash.get("auth_error");
    if (token) setToken(token);
    if (authErrorParam) setAuthError(authErrorParam);
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (!invite && getToken()) {
      loadIdentity().catch((error) => {
        setToken(null);
        setAuthError(error.status === 403 ? "This account does not have administrator access." : error.message);
      }).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [loadIdentity]);

  const refreshPage = useCallback(async (page = tab) => {
    if (!user) return;
    setPageLoading(true);
    try {
      if (page === "overview") {
        const data = await adminRequest("/api/admin/portal/overview"); setOverview(data.overview);
      } else if (page === "users") {
        const data = await adminRequest("/api/admin/portal/users"); setUsers(data.users || []);
      } else if (page === "admin-approval" && isSuperAdmin) {
        const [adminData, requestData, userData] = await Promise.all([
          adminRequest("/api/admin/portal/admins"),
          adminRequest("/api/admin/portal/admin-requests"),
          adminRequest("/api/admin/portal/users"),
        ]);
        setAdmins(adminData.admins || []);
        setInvites(adminData.invites || []);
        setAdminRequests(requestData.requests || []);
        setUsers(userData.users || []);
      } else if (page === "reports") {
        const data = await adminRequest("/api/admin/portal/reports"); setReports(data.reports || []);
      } else if (page === "support") {
        const data = await adminRequest("/api/admin/portal/support");
        setTickets(data.tickets || []);
        setUnreadSupportCount(Number(data.unreadCount ?? (data.tickets || []).filter((ticket) => ticket.isUnread).length) || 0);
      } else if (page === "audit" && isSuperAdmin) {
        const data = await adminRequest("/api/admin/portal/audit"); setAudit(data.logs || []);
      } else if (page === "system-settings" && isSuperAdmin) {
        const data = await adminRequest("/api/admin/portal/settings"); setSystemSettings(data.settings);
      } else if (page === "social" && isSuperAdmin) {
        const [a, p] = await Promise.all([adminRequest("/api/admin/social/accounts"), adminRequest("/api/admin/social/posts")]);
        setSocialAccounts(a.accounts || []); setSocialPosts(p.posts || []);
      }
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        setToken(null); setUser(null); setAuthError(error.message);
      } else notify(error.message, "error");
    } finally { setPageLoading(false); }
  }, [tab, user, isSuperAdmin, notify]);

  useEffect(() => { if (user) refreshPage(tab); }, [user, tab, refreshPage]);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    listChats()
      .then((chats) => {
        if (!cancelled) {
          adminChatsRef.current = chats || [];
          setAdminChats(adminChatsRef.current);
        }
      })
      .catch((error) => { if (!cancelled) notify(error.message || "Could not load your chats.", "error"); });
    return () => { cancelled = true; };
  }, [user?.id, notify]);

  useEffect(() => {
    localStorage.setItem("figoai_settings", JSON.stringify(userSettings));
  }, [userSettings]);

  const updateAdminChats = useCallback((update) => {
    const next = typeof update === "function" ? update(adminChatsRef.current) : update;
    adminChatsRef.current = next;
    setAdminChats(next);
    syncChats(next).catch((error) => notify(error.message || "Could not save your chats.", "error"));
  }, [notify]);

  const clearAdminChats = useCallback(() => {
    clearServerChats()
      .then(() => {
        adminChatsRef.current = [];
        setAdminChats([]);
      })
      .catch((error) => notify(error.message || "Could not clear your chats.", "error"));
  }, [notify]);

  useEffect(() => {
    if (!user) return undefined;
    refreshUnreadSupportCount();
    const timer = window.setInterval(refreshUnreadSupportCount, 15000);
    const onFocus = () => refreshUnreadSupportCount();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [user, refreshUnreadSupportCount]);

  useEffect(() => {
    if (loading || !user) return;
    const requestedTab = NAV.find((item) => item.id === tab);
    if (!requestedTab || (requestedTab.superOnly && !isSuperAdmin)) {
      setTab("overview");
      const url = new URL(window.location.href);
      url.searchParams.set("tab", "overview");
      window.history.replaceState({}, "", url);
    }
  }, [loading, user, tab, isSuperAdmin]);

  const selectTab = (id) => {
    if (id === "chat") {
      window.location.href = "/?adminChat=1";
      return;
    }
    setTab(id);
    setDrawerOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", id);
    window.history.replaceState({}, "", url);
  };

  const handleInstall = async () => {
    if (canPromptInstall) {
      await promptInstall();
      return;
    }
    setIosHelp(true);
  };

  const handleLogout = () => { setToken(null); setUser(null); setAuthError(""); };

  const updateAdminSettingsUser = (updatedUser) => {
    setUser((current) => current && ({
      ...current,
      ...(updatedUser.displayName !== undefined ? { display_name: updatedUser.displayName } : {}),
      ...(updatedUser.username !== undefined ? { username: updatedUser.username } : {}),
      ...(updatedUser.email !== undefined ? { email: updatedUser.email } : {}),
      ...(updatedUser.avatarUrl !== undefined ? { avatar_url: updatedUser.avatarUrl } : {}),
      ...(updatedUser.hasPassword !== undefined ? { hasPassword: updatedUser.hasPassword } : {}),
      ...(updatedUser.advancedSecurityEnrolled !== undefined ? { advancedSecurityEnrolled: updatedUser.advancedSecurityEnrolled } : {}),
      ...(updatedUser.ageVerified !== undefined ? { ageVerified: updatedUser.ageVerified } : {}),
    }));
    if (updatedUser.displayName !== undefined) setProfileName(updatedUser.displayName);
    if (updatedUser.avatarUrl !== undefined) setProfileAvatar(updatedUser.avatarUrl || "");
  };

  const saveProfile = async () => {
    const displayName = profileName.trim();
    if (displayName.length < 2 || displayName.length > 120) {
      notify("Display name must be between 2 and 120 characters.", "error");
      return;
    }
    try {
      if (displayName !== (user.display_name || user.username || "")) {
        await adminRequest("/api/auth/display-name", { method: "PATCH", body: JSON.stringify({ displayName }) });
      }
      if (profileAvatar !== (user.avatar_url || "")) {
        await updateAvatar(profileAvatar || null);
      }
      setUser((old) => ({ ...old, display_name: displayName, avatar_url: profileAvatar }));
      notify("Profile updated.");
    } catch (error) { notify(error.message, "error"); }
  };

  const suspendUser = async (row) => {
    try {
      await adminRequest(`/api/admin/portal/users/${row.id}/suspension`, { method: "PATCH", body: JSON.stringify({ suspended: !row.isSuspended }) });
      setUsers((old) => old.map((userRow) => userRow.id === row.id ? { ...userRow, isSuspended: !row.isSuspended } : userRow));
      setAdmins((old) => old.map((adminRow) => adminRow.id === row.id ? { ...adminRow, isSuspended: !row.isSuspended } : adminRow));
      notify(row.isSuspended ? "Account reactivated." : "Account suspended.");
    } catch (error) { notify(error.message, "error"); }
  };

  const removeUser = async (row) => {
    if (!window.confirm(`Permanently remove ${row.email || row.username}? This cannot be undone.`)) return;
    try { await adminRequest(`/api/admin/portal/users/${row.id}`, { method: "DELETE" }); setUsers((old) => old.filter((item) => item.id !== row.id)); notify("User removed."); }
    catch (error) { notify(error.message, "error"); }
  };

  const changeAdminRole = async (row, grant) => {
    try {
      await adminRequest(`/api/admin/portal/admins/${row.id}`, { method: "PATCH", body: JSON.stringify({ isAdmin: grant }) });
      setAdmins((old) => grant
        ? (old.some((item) => item.id === row.id) ? old.map((item) => item.id === row.id ? { ...item, role: "admin", isAdmin: true } : item) : [...old, { ...row, role: "admin", isAdmin: true }])
        : old.filter((item) => item.id !== row.id));
      setUsers((old) => old.map((item) => item.id === row.id ? { ...item, role: grant ? "admin" : "user", isAdmin: grant } : item));
      notify(grant ? "Admin access granted." : "Admin access removed.");
    } catch (error) { notify(error.message, "error"); }
  };

  const reviewAdminRequest = async (request, status) => {
    try {
      await adminRequest(`/api/admin/portal/admin-requests/${request.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setAdminRequests((old) => old.filter((item) => item.id !== request.id));
      if (status === "approved") {
        const adminRow = { id: request.user_id, username: request.username, displayName: request.display_name || request.username, email: request.email, role: "admin", isAdmin: true, isSuspended: false };
        setAdmins((old) => old.some((item) => item.id === request.user_id) ? old : [...old, adminRow]);
        setUsers((old) => old.map((item) => item.id === request.user_id ? { ...item, role: "admin", isAdmin: true } : item));
      }
      notify(status === "approved" ? "Admin request approved." : "Admin request rejected.");
    } catch (error) { notify(error.message || "Could not review this request.", "error"); }
  };

  const revokeAdminInvite = async (invite) => {
    try {
      await adminRequest(`/api/admin/portal/admins/invites/${invite.id}`, { method: "DELETE" });
      setInvites((old) => old.filter((item) => item.id !== invite.id));
      notify("Invitation revoked.");
    } catch (error) { notify(error.message || "Could not revoke invitation.", "error"); }
  };

  const openAdminEditor = (row) => {
    setEditingAdmin(row);
    setAdminDisplayName(row.displayName || row.username || "");
    setEditAdminOpen(true);
  };

  const saveAdminEdit = async () => {
    if (!editingAdmin) return;
    try {
      await adminRequest(`/api/admin/portal/admins/${editingAdmin.id}`, { method: "PATCH", body: JSON.stringify({ displayName: adminDisplayName.trim() }) });
      setAdmins((old) => old.map((item) => item.id === editingAdmin.id ? { ...item, displayName: adminDisplayName.trim() } : item));
      setEditAdminOpen(false); setEditingAdmin(null); notify("Administrator details updated.");
    } catch (error) { notify(error.message, "error"); }
  };

  const sendInvite = async () => {
    try {
      const data = await adminRequest("/api/admin/portal/admins/invite", { method: "POST", body: JSON.stringify({ email: inviteEmail }) });
      setInviteLink(data.inviteUrl || "");
      setInviteEmail("");
      if (data.inviteUrl) notify("Invitation created. Copy the invitation link below.", "info");
      else { setInviteOpen(false); notify(data.message || "Invitation sent."); }
      refreshPage("admin-approval");
    } catch (error) { notify(error.message, "error"); }
  };

  const connectInstagram = async () => {
    try { const data = await adminRequest("/api/admin/social/instagram/connect"); window.location.href = data.url; }
    catch (error) { notify(error.message, "error"); }
  };

  const savePost = async () => {
    try {
      await adminRequest("/api/admin/social/posts", { method: "POST", body: JSON.stringify({ ...postForm, accountId: Number(postForm.accountId), scheduledAt: postForm.scheduledAt ? new Date(postForm.scheduledAt).toISOString() : null }) });
      setPostOpen(false); setPostForm({ accountId: "", imageUrl: "", caption: "", scheduledAt: "" }); notify("Post saved."); refreshPage("social");
    } catch (error) { notify(error.message, "error"); }
  };

  const publishPost = async (row) => {
    try { await adminRequest(`/api/admin/social/posts/${row.id}/publish`, { method: "POST" }); notify("Instagram post published."); refreshPage("social"); }
    catch (error) { notify(error.message, "error"); refreshPage("social"); }
  };

  const deletePost = async (row) => {
    try { await adminRequest(`/api/admin/social/posts/${row.id}`, { method: "DELETE" }); notify("Draft removed."); refreshPage("social"); }
    catch (error) { notify(error.message, "error"); }
  };

  const removeSocialAccount = async (row) => {
    if (!window.confirm(`Disconnect @${row.username}?`)) return;
    try { await adminRequest(`/api/admin/social/accounts/${row.id}`, { method: "DELETE" }); notify("Instagram account disconnected."); refreshPage("social"); }
    catch (error) { notify(error.message, "error"); }
  };

  const changeReportStatus = async (row, status) => {
    try { await adminRequest(`/api/admin/portal/reports/${row.id}`, { method: "PATCH", body: JSON.stringify({ status }) }); setReports((old) => old.map((r) => r.id === row.id ? { ...r, status } : r)); notify("Report updated."); }
    catch (error) { notify(error.message, "error"); }
  };

  const deleteSupportTicket = async (row) => {
    if (!window.confirm(`Delete support request #${row.id}?`)) return;
    try { await adminRequest(`/api/admin/portal/support/${row.id}`, { method: "DELETE" }); notify("Support request deleted."); refreshPage("support"); refreshUnreadSupportCount(); }
    catch (error) { notify(error.message || "Could not delete support request.", "error"); }
  };

  const markTicketRead = async (row) => {
    if (!row.isUnread) return;
    try {
      await adminRequest(`/api/admin/portal/support/${row.id}/read`, { method: "PATCH" });
      setTickets((old) => old.map((ticket) => ticket.id === row.id ? { ...ticket, isUnread: false, admin_read_at: new Date().toISOString() } : ticket));
      setUnreadSupportCount((count) => Math.max(0, count - 1));
    } catch (error) { notify(error.message, "error"); }
  };

  const changeTicketStatus = async (row, status) => {
    try {
      await adminRequest(`/api/admin/portal/support/${row.id}`, { method: "PATCH", body: JSON.stringify({ status, priority: row.priority || "normal" }) });
      setTickets((old) => old.map((ticket) => ticket.id === row.id ? { ...ticket, status, isUnread: false, admin_read_at: ticket.admin_read_at || new Date().toISOString() } : ticket));
      if (row.isUnread) setUnreadSupportCount((count) => Math.max(0, count - 1));
      notify("Support ticket updated.");
    } catch (error) { notify(error.message, "error"); }
  };

  if (loading) return <ThemeProvider theme={THEME}><CssBaseline /><LoadingScreen /></ThemeProvider>;
  if (!user) return <ThemeProvider theme={THEME}><CssBaseline /><LoginPanel error={authError} onErrorClear={() => setAuthError("")} onLoggedIn={loadIdentity} /></ThemeProvider>;

  const userColumns = [
    { field: "displayName", headerName: "User", flex: 1, minWidth: 150, valueGetter: (value, row) => value || row.username },
    { field: "email", headerName: "Email", flex: 1.2, minWidth: 190 },
    { field: "role", headerName: "Role", width: 130, renderCell: (p) => <RoleChip role={p.value} /> },
    { field: "activeSessions", headerName: "Active sessions", width: 125 },
    { field: "status", headerName: "Status", width: 115, renderCell: (p) => <Chip size="small" color={p.row.isSuspended ? "error" : "success"} variant={p.row.isSuspended ? "filled" : "outlined"} label={p.row.isSuspended ? "Suspended" : "Active"} /> },
    { field: "actions", headerName: "Actions", sortable: false, width: 300, renderCell: (p) => <Stack direction="row" spacing={0.35} alignItems="center">{isSuperAdmin && p.row.role === "user" && <Button size="small" onClick={() => changeAdminRole(p.row, true)}>Make admin</Button>}{p.row.role !== "super_admin" && (isSuperAdmin || p.row.role === "user") && <Button size="small" onClick={() => suspendUser(p.row)}>{p.row.isSuspended ? "Restore" : "Suspend"}</Button>}{isSuperAdmin && p.row.role !== "super_admin" && <Button size="small" color="error" onClick={() => removeUser(p.row)}>Remove</Button>}</Stack> },
  ];

  const adminColumns = [
    { field: "displayName", headerName: "Administrator", flex: 1, minWidth: 150, valueGetter: (value, row) => value || row.username },
    { field: "email", headerName: "Email", flex: 1.3, minWidth: 220 },
    { field: "role", headerName: "Role", width: 130, renderCell: (p) => <RoleChip role={p.value} /> },
    { field: "status", headerName: "Status", width: 120, renderCell: (p) => <Chip size="small" color={p.row.isSuspended ? "error" : "success"} variant={p.row.isSuspended ? "filled" : "outlined"} label={p.row.isSuspended ? "Suspended" : "Active"} /> },
    { field: "createdAt", headerName: "Added", width: 135, valueFormatter: (v) => v ? new Date(v).toLocaleDateString() : "—" },
    { field: "actions", headerName: "Access", width: 285, sortable: false, renderCell: (p) => p.row.role === "super_admin" ? <Stack direction="row" spacing={0.6} alignItems="center"><Chip color="secondary" label="Owner" size="small" /><Button size="small" onClick={() => openAdminEditor(p.row)}>Edit</Button></Stack> : <Stack direction="row" spacing={0.35}><Button size="small" onClick={() => openAdminEditor(p.row)}>Edit</Button><Button size="small" onClick={() => suspendUser(p.row)}>{p.row.isSuspended ? "Restore" : "Suspend"}</Button><Button size="small" color="error" onClick={() => changeAdminRole(p.row, false)}>Remove</Button></Stack> },
  ];

  const reportColumns = [
    { field: "title", headerName: "Report", flex: 1, minWidth: 180 },
    { field: "report_type", headerName: "Type", width: 120 },
    { field: "reporter_email", headerName: "Reported by", flex: 1, minWidth: 180 },
    { field: "created_at", headerName: "Received", width: 160, valueFormatter: (v) => v ? new Date(v).toLocaleString() : "—" },
    { field: "status", headerName: "Status", width: 150, renderCell: (p) => <TextField select size="small" value={p.value} onChange={(e) => changeReportStatus(p.row, e.target.value)} sx={{ minWidth: 130 }}>{["open", "reviewing", "resolved", "dismissed"].map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}</TextField> },
  ];

  const ticketColumns = [
    { field: "subject", headerName: "Subject", flex: 1, minWidth: 180, renderCell: (p) => <Stack direction="row" spacing={0.8} alignItems="center" minWidth={0}><Typography noWrap fontSize={13} fontWeight={p.row.isUnread ? 750 : 500}>{p.value}</Typography>{p.row.isUnread && <Chip size="small" color="error" label="New" sx={{ height: 20, fontSize: 10 }} />}</Stack> },
    { field: "email", headerName: "Customer", flex: 1, minWidth: 180 },
    { field: "message", headerName: "Message", flex: 1.35, minWidth: 240, renderCell: (p) => <Tooltip title={p.value || ""}><Typography noWrap fontSize={12.5} color="text.secondary">{p.value}</Typography></Tooltip> },
    { field: "priority", headerName: "Priority", width: 110, renderCell: (p) => <Chip size="small" label={p.value || "normal"} color={p.value === "urgent" || p.value === "high" ? "warning" : "default"} /> },
    { field: "status", headerName: "Status", width: 160, renderCell: (p) => <TextField select size="small" value={p.value} onChange={(e) => changeTicketStatus(p.row, e.target.value)} sx={{ minWidth: 140 }}>{["open", "in_progress", "resolved", "closed"].map((s) => <MenuItem key={s} value={s}>{s.replace("_", " ")}</MenuItem>)}</TextField> },
    { field: "readState", headerName: "Read", width: 125, sortable: false, renderCell: (p) => p.row.isUnread ? <Button size="small" color="error" onClick={() => markTicketRead(p.row)}>Mark read</Button> : <Chip size="small" variant="outlined" label="Read" color="success" /> },
    { field: "created_at", headerName: "Received", width: 160, valueFormatter: (v) => v ? new Date(v).toLocaleDateString() : "—" },
    { field: "actions", headerName: "Actions", width: 110, sortable: false, renderCell: (p) => <Button size="small" color="error" onClick={() => deleteSupportTicket(p.row)}>Delete</Button> },
  ];

  const postColumns = [
    { field: "caption", headerName: "Caption", flex: 1.4, minWidth: 220, renderCell: (p) => <Tooltip title={p.value || "No caption"}><Typography variant="body2" noWrap maxWidth="100%">{p.value || "—"}</Typography></Tooltip> },
    { field: "account_username", headerName: "Account", width: 140, valueGetter: (v) => v ? `@${v}` : "—" },
    { field: "status", headerName: "Status", width: 130, renderCell: (p) => <Chip size="small" label={p.value} color={p.value === "published" ? "success" : p.value === "failed" ? "error" : "default"} /> },
    { field: "scheduled_at", headerName: "Schedule", width: 170, valueFormatter: (v) => v ? new Date(v).toLocaleString() : "—" },
    { field: "postActions", headerName: "Actions", width: 190, sortable: false, renderCell: (p) => <Stack direction="row" spacing={0.4}>{["draft", "failed"].includes(p.row.status) && <Button size="small" onClick={() => publishPost(p.row)}>Publish</Button>}{["draft", "scheduled", "failed"].includes(p.row.status) && <Button size="small" color="error" onClick={() => deletePost(p.row)}>Delete</Button>}</Stack> },
  ];

  const settingsUser = user && {
    ...user,
    displayName: user.display_name || user.username,
    avatarUrl: user.avatar_url || "",
    hasPassword: !!user.hasPassword,
    advancedSecurityEnrolled: !!user.advancedSecurityEnrolled,
    isGuest: false,
    ageVerified: !!user.ageVerified,
  };
  const userSettingsPanel = () => <SettingsPanel
    settings={userSettings}
    onUpdate={setUserSettings}
    onClose={() => selectTab("overview")}
    user={settingsUser}
    onUpdateUser={updateAdminSettingsUser}
    onClearHistory={clearAdminChats}
    chats={adminChats}
    setChats={updateAdminChats}
    onOpenLibrary={(section) => { setLibraryTab(section); selectTab("library"); }}
    onLogout={handleLogout}
    embedded
  />;

  const showInstallButton = !isInstalled;
  const content = (() => {
    if (tab === "super-admin" && isSuperAdmin) return <SuperAdminHome onNavigate={selectTab} />;
    if (tab === "overview") return <>
      <SectionHeading title="Overview" subtitle="Live account and service activity from your FigoAI database." action={<Button variant="outlined" startIcon={<MaterialIcon name="refresh" />} onClick={() => refreshPage("overview")}>Refresh</Button>} />
      <Box className="admin-stat-grid">
        <StatCard label="Total users" value={overview?.totalUsers ?? "—"} icon="group" note="All registered accounts" />
        <StatCard label="Active users" value={overview?.activeUsers ?? "—"} icon="person_check" tone="green" note="Used FigoAI in the past 7 days" />
        <StatCard label="Total admins" value={overview?.totalAdmins ?? "—"} icon="admin_panel_settings" tone="purple" note="Admin and super-admin accounts" />
        <StatCard label="Active admins" value={overview?.activeAdmins ?? "—"} icon="verified_user" tone="green" note="Admin accounts used FigoAI in the past 7 days" />
      </Box>
      <Box className="admin-overview-lower">
        <Card><CardContent>
          <Stack direction="row" alignItems="center" justifyContent="space-between"><Typography fontWeight={750}>System status</Typography><Chip color="success" size="small" label="Operational" /></Stack>
          <Typography color="text.secondary" fontSize={13} sx={{ mt: 1 }}>Current service and runtime information for FigoAI.</Typography>
          <Divider sx={{ my: 2 }} />
          <Stack direction="row" justifyContent="space-between" py={0.7}><Typography color="text.secondary" fontSize={13}>Active sessions</Typography><Typography fontWeight={650} fontSize={13}>{overview?.activeSessions ?? 0}</Typography></Stack>
          <Stack direction="row" justifyContent="space-between" py={0.7}><Typography color="text.secondary" fontSize={13}>Runtime</Typography><Typography fontWeight={650} fontSize={13}>{overview?.nodeVersion || "—"}</Typography></Stack>
          <Stack direction="row" justifyContent="space-between" py={0.7}><Typography color="text.secondary" fontSize={13}>Environment</Typography><Typography fontWeight={650} fontSize={13}>{overview?.environment || "—"}</Typography></Stack>
          <Stack direction="row" justifyContent="space-between" py={0.7}><Typography color="text.secondary" fontSize={13}>Database</Typography><Typography fontWeight={650} fontSize={13}>{overview?.databaseMode || "—"}</Typography></Stack>
        </CardContent></Card>
        <Card><CardContent>
          <Typography fontWeight={750}>Action queue</Typography>
          <Typography color="text.secondary" fontSize={13} sx={{ mt: 0.7 }}>Requests that may need your attention.</Typography>
          <Stack direction="row" justifyContent="space-between" alignItems="center" py={1.6}><Box><Typography fontWeight={650}>Open support tickets</Typography><Typography color="text.secondary" fontSize={12}>Customer requests waiting</Typography></Box><Chip label={overview?.openTickets ?? 0} /></Stack>
          <Divider />
          <Stack direction="row" justifyContent="space-between" alignItems="center" py={1.6}><Box><Typography fontWeight={650}>Unread support messages</Typography><Typography color="text.secondary" fontSize={12}>New requests not yet marked as read</Typography></Box><Chip label={unreadSupportCount} color={unreadSupportCount > 0 ? "error" : "default"} /></Stack>
          <Divider />
          <Stack direction="row" justifyContent="space-between" alignItems="center" py={1.6}><Box><Typography fontWeight={650}>Open reports</Typography><Typography color="text.secondary" fontSize={12}>Content and account reports</Typography></Box><Chip label={overview?.openReports ?? 0} /></Stack>
          <Divider />
          <Stack direction="row" justifyContent="space-between" alignItems="center" py={1.6}><Box><Typography fontWeight={650}>Connected social accounts</Typography><Typography color="text.secondary" fontSize={12}>Configured integrations</Typography></Box><Chip label={overview?.connectedAccounts ?? 0} /></Stack>
        </CardContent></Card>
      </Box>
    </>;
    if (tab === "users") return <><SectionHeading title="Users & moderation" subtitle="Review registered users, active sessions and account status." /><DataTable rows={users} columns={userColumns} loading={pageLoading} empty="No registered users found" /></>;

    if (tab === "admin-approval" && isSuperAdmin) return <AdminApprovalPage
      admins={admins}
      users={users}
      invites={invites}
      requests={adminRequests}
      loading={pageLoading}
      onInvite={() => { setInviteEmail(""); setInviteLink(""); setInviteOpen(true); }}
      onPromote={(row) => changeAdminRole(row, true)}
      onReview={reviewAdminRequest}
      onRevoke={revokeAdminInvite}
      onDemote={(row) => changeAdminRole(row, false)}
      onSuspend={suspendUser}
      onEdit={openAdminEditor}
    />;

    if (tab === "reports") return <><SectionHeading title="Content & reports" subtitle="Triage reports submitted by Figo AI users." /><DataTable rows={reports} columns={reportColumns} loading={pageLoading} empty="No reports have been submitted" /></>;

    if (tab === "support") return <><SectionHeading title="Support inbox" subtitle="Review customer support requests and keep cases moving." /><DataTable rows={tickets} columns={ticketColumns} loading={pageLoading} empty="Your support inbox is clear" /></>;

    if (tab === "library") return <><SectionHeading title="Library" subtitle="Review files and images saved to your FigoAI account." /><Card><CardContent><LibraryView user={settingsUser} chats={adminChats} initialTab={libraryTab} /></CardContent></Card></>;

    if (tab === "profile") return <>
      <SectionHeading title="Profile settings" subtitle="Manage your administrator profile and photo." />
      {isSuperAdmin && <Card className="super-admin-profile-link" sx={{ maxWidth: 760, mb: 2 }}>
        <CardContent>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.8} alignItems={{ xs: "stretch", sm: "center" }}>
            <Box className="super-admin-profile-link__icon"><MaterialIcon name="verified_user" size={25} /></Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography fontWeight={800} fontSize={16}>Super Admin workspace</Typography>
              <Typography color="text.secondary" fontSize={13}>Admin approvals, access management, audit logs, and security tools.</Typography>
            </Box>
            <Button variant="contained" startIcon={<MaterialIcon name="open_in_new" />} onClick={() => selectTab("super-admin")} sx={{ width: { xs: "100%", sm: "auto" }, minHeight: 44, flexShrink: 0 }}>Open Super Admin</Button>
          </Stack>
        </CardContent>
      </Card>}
      <Card sx={{ maxWidth: 760 }}><CardContent sx={{ p: { xs: 2, sm: 3 }}}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ xs: "flex-start", sm: "center" }}>
          <Avatar src={profileAvatar || undefined} sx={{ width: 76, height: 76, bgcolor: "#242424", color: "#FFFFFF", border: "1px solid #3B3B3B", fontSize: 26, fontWeight: 750 }}>{getAdminInitial({ ...user, display_name: profileName })}</Avatar>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography fontWeight={750} fontSize={17}>{profileName || user.username}</Typography>
            <Typography color="text.secondary" fontSize={13}>{user.email}</Typography>
            <Box mt={1}><RoleChip role={user.role} /></Box>
          </Box>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ width: { xs: "100%", sm: "auto" } }}>
            <input ref={profileAvatarInput} type="file" accept="image/*" hidden onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              try { setProfileAvatar(await imageFileToAvatar(file)); }
              catch (error) { notify(error.message || "Could not load photo.", "error"); }
              event.target.value = "";
            }} />
            <Button variant="outlined" startIcon={<MaterialIcon name="photo_camera" />} onClick={() => profileAvatarInput.current?.click()} sx={{ width: { xs: "100%", sm: "auto" } }}>Change photo</Button>
            {profileAvatar && <Button variant="outlined" color="error" onClick={() => setProfileAvatar("")} sx={{ width: { xs: "100%", sm: "auto" } }}>Remove</Button>}
          </Stack>
        </Stack>
        <Divider sx={{ my: 2.7 }} />
        <Stack spacing={1.8}>
          <TextField label="Display name" value={profileName} onChange={(e) => setProfileName(e.target.value)} inputProps={{ minLength: 2, maxLength: 120 }} />
          <TextField label="Email address" value={user.email || ""} disabled />
          <TextField label="Account role" value={user.role === "super_admin" ? "Super Admin" : "Admin"} disabled />
          <TextField label="Member since" value={user.created_at ? new Date(user.created_at).toLocaleDateString() : "—"} disabled />
          <Box display="flex" justifyContent="flex-end"><Button variant="contained" onClick={saveProfile} disabled={profileName.trim().length < 2 || profileName.trim().length > 120} sx={{ width: { xs: "100%", sm: "auto" } }}>Save changes</Button></Box>
        </Stack>
        <Alert severity="info" sx={{ mt: 2 }}>If you remove your photo, your profile will display the first letter of your name.</Alert>
      </CardContent></Card>
    </>;
    if (tab === "social") return <><SectionHeading title="Social connections" subtitle="Connect Instagram and manage draft, scheduled and published posts." action={<Stack direction="row" spacing={1}><Button variant="outlined" startIcon={<MaterialIcon name="add_photo_alternate" />} onClick={() => setPostOpen(true)} disabled={!socialAccounts.length}>Create post</Button><Button variant="contained" startIcon={<MaterialIcon name="link" />} onClick={connectInstagram}>Connect Instagram</Button></Stack>} />
      {!overview?.integrations?.instagram && <Alert severity="info" sx={{ mb: 2 }}>Instagram OAuth is not configured yet. Add the Meta app credentials and token-encryption key to your server environment to enable the Connect button.</Alert>}
      <Card sx={{ mb: 2 }}><CardContent><Typography fontWeight={700} mb={1.5}>Connected accounts</Typography>{socialAccounts.length ? <Stack spacing={1}>{socialAccounts.map((a) => <Stack key={a.id} direction="row" alignItems="center" justifyContent="space-between" py={1} borderTop="1px solid #F0ECF2"><Stack direction="row" spacing={1.5} alignItems="center"><Avatar sx={{ bgcolor: "#242424", color: "#FFFFFF", border: "1px solid #3B3B3B" }}><MaterialIcon name="photo_camera" /></Avatar><Box><Typography fontWeight={650}>@{a.username}</Typography><Typography color="text.secondary" fontSize={12}>Instagram · Connected {new Date(a.created_at).toLocaleDateString()}</Typography></Box></Stack><Button color="error" size="small" onClick={() => removeSocialAccount(a)}>Disconnect</Button></Stack>)}</Stack> : <Typography color="text.secondary" fontSize={13}>No Instagram account connected yet.</Typography>}</CardContent></Card>
      <Typography fontWeight={700} mb={1.2}>Publishing queue</Typography><DataTable rows={socialPosts} columns={postColumns} loading={pageLoading} empty="No social posts yet. Create a draft or schedule a post." height={440} />
    </>;

    if (tab === "audit") return <><SectionHeading title="Audit logs" subtitle="A record of privileged changes made in Figo Console." /><DataTable rows={audit.map((row) => ({ ...row, id: row.id, detailsText: JSON.stringify(row.details || {}) }))} columns={[{ field: "action", headerName: "Action", flex: 1.2, minWidth: 190 }, { field: "actor_email", headerName: "Performed by", flex: 1.2, minWidth: 200 }, { field: "target_type", headerName: "Target", width: 130 }, { field: "target_id", headerName: "Target ID", width: 120 }, { field: "created_at", headerName: "Date", width: 180, valueFormatter: (v) => v ? new Date(v).toLocaleString() : "—" }]} loading={pageLoading} empty="No audit events yet" /></>;

    if (tab === "settings") return <>{userSettingsPanel()}</>;
    if (tab === "system-settings") return <><SectionHeading title="System settings" subtitle="Read-only environment status. Secrets are never returned to the browser." /><Box className="admin-settings-grid">{systemSettings && Object.entries(systemSettings).map(([key, value]) => <Card key={key}><CardContent><Typography color="text.secondary" fontSize={12}>{key.replace(/([A-Z])/g, " $1").replace(/^./, (x) => x.toUpperCase())}</Typography><Typography fontWeight={650} sx={{ mt: 0.8, wordBreak: "break-word" }}>{typeof value === "boolean" ? (value ? "Configured" : "Not configured") : Array.isArray(value) ? value.join(", ") : String(value)}</Typography></CardContent></Card>)}</Box></>;

    if (tab === "security") return <><SectionHeading title="Security controls" subtitle="Role boundaries and integration security status." /><Card sx={{ maxWidth: 780 }}><CardContent><Stack spacing={2}><Alert severity="success">Backend role verification is active. Every privileged API checks the current database account and configured super-admin email.</Alert><Stack direction="row" alignItems="center" justifyContent="space-between"><Box><Typography fontWeight={650}>Single super-admin identity</Typography><Typography color="text.secondary" fontSize={12}>Configured via SUPER_ADMIN_EMAIL on the server.</Typography></Box><Chip color="success" label="Enforced" /></Stack><Divider /><Stack direction="row" alignItems="center" justifyContent="space-between"><Box><Typography fontWeight={650}>Social token storage</Typography><Typography color="text.secondary" fontSize={12}>Instagram access tokens are encrypted before database storage.</Typography></Box><Chip color="success" label="Encrypted" /></Stack><Divider /><Stack direction="row" alignItems="center" justifyContent="space-between"><Box><Typography fontWeight={650}>Admin audit trail</Typography><Typography color="text.secondary" fontSize={12}>Role, suspension, and social-publishing actions are recorded.</Typography></Box><Chip color="success" label="Enabled" /></Stack></Stack></CardContent></Card></>;
    return null;
  })();

  const drawerContent = <Box sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
    <Box className="admin-drawer-brand"><Box component="img" className="admin-brand-mark" src="/logo-mark.png" alt="FigoAI logo" /><Box><Typography fontWeight={750}>FigoAI</Typography><Typography variant="caption" color="text.secondary">Administration</Typography></Box></Box>
    <Divider />
    <Box className="admin-drawer-nav" sx={{ overflowY: "auto", flex: "1 1 auto", minHeight: 0, py: 1.5 }}>{["Workspace"].map((group) => <Box key={group} sx={{ mb: 1.4 }}><Typography className="admin-nav-group">{group}</Typography><List dense disablePadding>{navItems.filter((item) => item.group === group && !item.hidden).map((item) => <ListItemButton key={item.id} selected={tab === item.id} onClick={() => selectTab(item.id)} sx={{ mx: 1.1, borderRadius: 999, minHeight: 44, mb: 0.25 }}><ListItemIcon sx={{ minWidth: 38, color: tab === item.id ? "primary.main" : "text.secondary" }}><MaterialIcon name={item.icon} size={21} filled={tab === item.id} /></ListItemIcon><ListItemText primary={<Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}><Box component="span">{item.label}</Box>{item.id === "support" && unreadSupportCount > 0 && <Chip size="small" color="error" label={unreadSupportCount > 99 ? "99+" : unreadSupportCount} sx={{ height: 20, minWidth: 22, fontSize: 10.5, fontWeight: 800 }} />}</Stack>} primaryTypographyProps={{ fontSize: 13.5, fontWeight: tab === item.id ? 700 : 550 }} /></ListItemButton>)}</List></Box>)}</Box>
    <Divider /><Box sx={{ p: 1.6 }}><Stack direction="row" alignItems="center" spacing={1.2}><Avatar src={user.avatar_url || undefined} sx={{ width: 36, height: 36, bgcolor: "#242424", color: "#FFFFFF", border: "1px solid #3B3B3B", fontSize: 14, fontWeight: 750 }}>{getAdminInitial(user)}</Avatar><Box sx={{ flex: 1, minWidth: 0 }}><Typography fontWeight={650} fontSize={12.5} noWrap>{user.display_name || user.username}</Typography><Stack direction="row" spacing={0.5} alignItems="center"><MaterialIcon name={isSuperAdmin ? "verified_user" : "admin_panel_settings"} size={13} /><Typography color="text.secondary" fontSize={11} noWrap>{isSuperAdmin ? "Super Admin" : "Admin"}</Typography></Stack></Box><Tooltip title="Sign out"><IconButton size="small" onClick={handleLogout}><MaterialIcon name="logout" size={19} /></IconButton></Tooltip></Stack></Box>
  </Box>;

  return <ThemeProvider theme={THEME}><CssBaseline />
    <Box className="admin-app-shell">
      <AppBar position="fixed" elevation={0} color="inherit" className="admin-appbar" sx={{ width: { lg: `calc(100% - ${DRAWER_WIDTH}px)` }, ml: { lg: `${DRAWER_WIDTH}px` } }}>
        <Toolbar sx={{ minHeight: "68px !important", gap: 1.2 }}>
          <IconButton onClick={() => setDrawerOpen(true)} sx={{ display: { lg: "none" } }}><MaterialIcon name="menu" /></IconButton>
          <Box sx={{ flex: 1, minWidth: 0 }}><Typography fontWeight={750} fontSize={17}>{activeTitle}</Typography><Typography variant="caption" color="text.secondary" sx={{ display: { xs: "none", sm: "block" } }}>Figo AI administration workspace</Typography></Box>
          {showInstallButton && <Button variant="outlined" size="small" startIcon={<MaterialIcon name="download" size={18} />} onClick={handleInstall} sx={{ whiteSpace: "nowrap", px: 1.5 }}>Install App</Button>}
          <Chip size="small" icon={<MaterialIcon name={isSuperAdmin ? "verified_user" : "admin_panel_settings"} size={16} />} label={isSuperAdmin ? "Super Admin" : "Admin"} className={isSuperAdmin ? "role-chip role-chip--super" : "role-chip role-chip--admin"} sx={{ display: { xs: "none", sm: "inline-flex" } }} />
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { lg: DRAWER_WIDTH }, flexShrink: { lg: 0 } }}>
        <Drawer variant="temporary" open={drawerOpen} onClose={() => setDrawerOpen(false)} ModalProps={{ keepMounted: true }} sx={{ display: { xs: "block", lg: "none" }, "& .MuiDrawer-paper": { width: { xs: "min(86vw, 300px)", sm: DRAWER_WIDTH }, boxSizing: "border-box" } }}>{drawerContent}</Drawer>
        <Drawer variant="permanent" open sx={{ display: { xs: "none", lg: "block" }, "& .MuiDrawer-paper": { width: DRAWER_WIDTH, boxSizing: "border-box", borderRight: "1px solid #292929", background: "#0B0B0B" } }}>{drawerContent}</Drawer>
      </Box>
      <Box component="main" className="admin-main-content" sx={{ ml: { lg: `${DRAWER_WIDTH}px` } }}>
        <Toolbar sx={{ minHeight: "68px !important" }} />
        <Box className="admin-page-content">
          <Box className="admin-welcome">
            <Typography className="admin-welcome__greeting">{getGreeting()}, {user.display_name || user.username || "Administrator"} 👋</Typography>
            <Typography color="text.secondary" fontSize={13.5}>Welcome to your FigoAI administration workspace.</Typography>
          </Box>
          {pageLoading && <LinearThin />}{content}
        </Box>
      </Box>
    </Box>

    <Dialog open={inviteOpen} onClose={() => setInviteOpen(false)} fullWidth maxWidth="xs"><DialogTitle>Add or invite an administrator</DialogTitle><DialogContent><Typography color="text.secondary" fontSize={13} sx={{ mb: 2 }}>Existing accounts receive the standard admin role immediately. New accounts get a seven-day invitation link; no invitation can grant super-admin access.</Typography><TextField label="Email address" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />{inviteLink && <Alert severity="success" sx={{ mt: 2, overflowWrap: "anywhere" }} action={<Button color="inherit" size="small" onClick={() => navigator.clipboard.writeText(inviteLink)}>Copy</Button>}>Invitation link created: {inviteLink}</Alert>}</DialogContent><DialogActions><Button onClick={() => setInviteOpen(false)}>Close</Button><Button variant="contained" onClick={sendInvite} disabled={!inviteEmail.trim()}>Add or invite</Button></DialogActions></Dialog>

    <Dialog open={editAdminOpen} onClose={() => { setEditAdminOpen(false); setEditingAdmin(null); }} fullWidth maxWidth="xs"><DialogTitle>Edit administrator</DialogTitle><DialogContent><TextField autoFocus label="Display name" value={adminDisplayName} onChange={(e) => setAdminDisplayName(e.target.value)} inputProps={{ minLength: 2, maxLength: 100 }} sx={{ mt: 1 }} helperText="This changes the name shown in the Figo Console. The super-admin identity and email remain fixed." /></DialogContent><DialogActions><Button onClick={() => { setEditAdminOpen(false); setEditingAdmin(null); }}>Cancel</Button><Button variant="contained" onClick={saveAdminEdit} disabled={adminDisplayName.trim().length < 2 || adminDisplayName.trim().length > 100}>Save changes</Button></DialogActions></Dialog>

    <Dialog open={postOpen} onClose={() => setPostOpen(false)} fullWidth maxWidth="sm"><DialogTitle>Create Instagram post</DialogTitle><DialogContent><Stack spacing={1.8} sx={{ pt: 1 }}><TextField select label="Instagram account" value={postForm.accountId} onChange={(e) => setPostForm((p) => ({ ...p, accountId: e.target.value }))}>{socialAccounts.map((a) => <MenuItem key={a.id} value={a.id}>{`@${a.username}`}</MenuItem>)}</TextField><TextField label="Public image URL (HTTPS)" value={postForm.imageUrl} onChange={(e) => setPostForm((p) => ({ ...p, imageUrl: e.target.value }))} helperText="Instagram must be able to fetch the image from a public URL."/><TextField label="Caption" multiline minRows={3} value={postForm.caption} onChange={(e) => setPostForm((p) => ({ ...p, caption: e.target.value }))} inputProps={{ maxLength: 2200 }} helperText={`${postForm.caption.length}/2200`}/><TextField label="Schedule (optional)" type="datetime-local" value={postForm.scheduledAt} onChange={(e) => setPostForm((p) => ({ ...p, scheduledAt: e.target.value }))} InputLabelProps={{ shrink: true }} /></Stack></DialogContent><DialogActions><Button onClick={() => setPostOpen(false)}>Cancel</Button><Button variant="contained" onClick={savePost} disabled={!postForm.accountId || !postForm.imageUrl.trim()}>{postForm.scheduledAt ? "Schedule post" : "Save draft"}</Button></DialogActions></Dialog>

    <Dialog open={iosHelp} onClose={() => setIosHelp(false)} fullWidth maxWidth="xs"><DialogTitle>Install Figo Console</DialogTitle><DialogContent><Typography fontSize={14} color="text.secondary">{isIos ? <>In Safari, tap the <b>Share</b> button, choose <b>Add to Home Screen</b>, then tap <b>Add</b>.</> : isMobileOrTablet ? <>Open your browser menu and choose <b>Install app</b> or <b>Add to Home Screen</b>.</> : <>Choose the install icon in your browser’s address bar, or open the browser menu and select <b>Install Figo AI</b>.</>}</Typography></DialogContent><DialogActions><Button onClick={() => setIosHelp(false)}>Got it</Button></DialogActions></Dialog>
    <Snackbar open={notice.open} autoHideDuration={5500} onClose={() => setNotice((n) => ({ ...n, open: false }))} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}><Alert severity={notice.severity} variant="filled" onClose={() => setNotice((n) => ({ ...n, open: false }))}>{notice.message}</Alert></Snackbar>
    <Snackbar open={new URLSearchParams(window.location.search).get("connected") === "1"} autoHideDuration={6000} message="Instagram connected successfully." />
    {new URLSearchParams(window.location.search).get("social_error") && <Alert severity="error" sx={{ position: "fixed", bottom: 20, right: 20, zIndex: 1400 }}>{new URLSearchParams(window.location.search).get("social_error")}</Alert>}
  </ThemeProvider>;
}

function LinearThin() {
  return <Box className="admin-linear-thin" />;
}

export default AdminPortal;

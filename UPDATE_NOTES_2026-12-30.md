# Figo AI update — 30 December 2026

## Included
- Local-time greetings now use the device timezone with the requested periods: 00:00–11:59 morning, 12:00–17:59 afternoon, and 18:00–23:59 evening.
- A branded Figo AI startup splash is shown for two seconds.
- The chat welcome view no longer displays the extra logo mark; the greeting and user heading are larger.
- Composer voice, Think, and Send controls are grouped and aligned at the right side of the input.
- Greeting-only chats receive friendlier fallback Recents titles, and title generation can run after the first assistant response.
- ZIP uploads are accepted as attachments. The server reads a limited set of safe text/source files from the archive; it does not extract archive paths into the filesystem.
- AI ZIP creation/download actions were removed from the Workspace assistant UI and tool list.
- Users can delete their own support requests; admins can delete support requests from the admin inbox.
- Admin tables have improved narrow-screen overflow and scrolling.
- Admin navigation includes Settings and a Super Admin-only Admin selection page. The Settings page links to the full existing Figo AI user settings panel.
- Overview admin counts include the `is_super_admin` flag as well as the configured super-admin email.
- PWA install metadata uses the app name **Figo AI**.

## GitHub account access note
The existing GitHub OAuth flow in this project is for signing in. It does not grant the AI permission to browse or modify a user's repositories. Repository access needs a separate GitHub App or OAuth authorization flow with narrowly scoped permissions, encrypted per-user token storage, and repository tools. That integration is not claimed as complete in this update; do not expand the existing sign-in scope to `repo` as a shortcut.

## Verification
- Node syntax checks passed for `server.js`, `adminPortal.js`, and `oauth.js`.
- A frontend production build could not be run in this environment because the Vite dependencies were not installed; the dependency installation attempt timed out.
- Test the frontend build and runtime locally after installing dependencies before deploying.

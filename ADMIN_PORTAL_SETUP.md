# Figo AI Admin Portal — Setup Guide

This project adds a responsive Material Design 3 admin console at `/admin` while retaining the existing Figo AI chat application at `/`.

## Folder structure

```text
Figo-AI/
├── server.js                       # Express app and API registration
├── db.js                           # PGlite locally / PostgreSQL by DATABASE_URL in hosting
├── auth.js                         # Session authentication and suspension checks
├── roleUtils.js                    # The single SUPER_ADMIN_EMAIL role rule
├── oauth.js                        # Verified Google OAuth and return-to-admin flow
├── admin.js                        # Existing admin APIs
├── adminPortal.js                  # New portal APIs, admin tools and Instagram integration
├── mailer.js                       # Optional admin invite email delivery
├── .env.example                    # Environment variable template (no live secrets)
├── ADMIN_PORTAL_SETUP.md           # This guide
├── render.yaml                     # Render Blueprint environment settings
└── client/
    ├── index.html                  # Material Symbols Rounded + PWA metadata
    ├── public/
    │   ├── manifest.webmanifest    # Installable PWA manifest
    │   ├── sw.js                   # Service worker; never caches /api responses
    │   ├── pwa-192.png              # PWA icon
    │   └── pwa-512.png              # PWA icon
    └── src/
        ├── main.jsx                # Routes /admin to the new portal
        ├── AdminPortal.jsx         # MUI login, role dashboards and dialogs
        ├── AdminPortal.css         # Responsive portal styling
        └── AdminView.jsx           # Existing Figo AI admin view (kept for compatibility)
```

## 1. Local install and start

The local version uses PGlite, an embedded PostgreSQL-compatible database. You do not need to install PostgreSQL or Docker locally.

1. Copy `.env.example` to `.env` in the project root.
2. Set `GROQ_API_KEY` and generate a private `JWT_SECRET`:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

3. Set `SUPER_ADMIN_EMAIL` to the exact email address that will own the console. Use the super-admin Google account email `figobizimana10@gmail.com` (or change it to the verified owner account you want to configure).
4. For the super-admin account, configure Google OAuth as described below. The reserved super-admin email must be signed into using a Google-verified email; it cannot be claimed via ordinary email/password registration or an invite.
5. Leave `DATABASE_URL` empty for local development. PGlite stores local data under `./data/figoai-pglite`.
6. Install dependencies and run:

   ```bash
   npm install
   npm --prefix client install
   npm run dev
   ```

7. Open `http://localhost:5173/admin` for the admin portal. The main Figo AI application remains at `http://localhost:5173/`.

Use `npm install` rather than `npm ci` for the first install after this update; it refreshes `client/package-lock.json` with the new MUI dependencies.

## 2. Environment variables

The server reads these from the root `.env` file locally, or from your host's Environment settings in production.

| Variable | Required for | Notes |
| --- | --- | --- |
| `GROQ_API_KEY` | Existing Figo AI chat and supported Groq features | Create a key in Groq Console. |
| `JWT_SECRET` | Signing user sessions | Use a long random value; never commit it. |
| `SUPER_ADMIN_EMAIL` | Super-admin role | Only this Google-verified email becomes `super_admin`. |
| `DATABASE_URL` | Hosted production database | Leave blank locally for PGlite; set to a managed PostgreSQL connection string in hosting. |
| `GOOGLE_CLIENT_ID` | Google sign-in | Web OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | Google sign-in | Keep secret on the server. |
| `CLIENT_URL` | OAuth return redirect | Local: `http://localhost:5173`; production: your public app URL. |
| `SERVER_URL` | OAuth callback construction | Local: `http://localhost:3000`; production: public API/server URL. |
| `META_INSTAGRAM_APP_ID` | Instagram connection | Instagram App ID from Meta App Dashboard. |
| `META_INSTAGRAM_APP_SECRET` | Instagram connection | Instagram App Secret; server-only. |
| `META_INSTAGRAM_REDIRECT_URI` | Instagram connection | Must exactly match the URI registered in Meta. |
| `SOCIAL_TOKEN_ENCRYPTION_KEY` | Instagram token storage | 32 random bytes encoded as 64 hex characters. |
| `META_GRAPH_VERSION` | Instagram API | Defaults to `v27.0`; override when Meta advances supported API versions. |
| `RESEND_API_KEY` | Sending admin invitations by email | Optional. Without it, the console displays a one-time invite URL for the super admin to share securely. |

Generate the Instagram token-encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Do not commit `.env`, API keys, OAuth client secrets, social access tokens, or the local `data/` folder. The root `.gitignore` excludes these by default.

## 3. Google OAuth setup

This project already uses a real server-side Google OAuth authorization-code flow; the admin portal does not use a fake login.

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth Client ID of type **Web application**.
2. Add authorized JavaScript origins:
   - Local: `http://localhost:5173`
   - Production: `https://YOUR_PUBLIC_APP_DOMAIN`
3. Add authorized redirect URIs:
   - Local: `http://localhost:3000/api/auth/google/callback`
   - Production: `https://YOUR_PUBLIC_APP_DOMAIN/api/auth/google/callback` (if frontend and API share a domain) or the actual server URL configured in `SERVER_URL`.
4. Put the client ID and client secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Set `CLIENT_URL` and `SERVER_URL` to the right addresses and restart/redeploy.
6. Sign in at `/admin` using the exact email set in `SUPER_ADMIN_EMAIL`. Google must return `email_verified: true`; for the super-admin identity, the address must also be a Gmail account or a Google Workspace account (Google returns the Workspace `hd` claim).

Google requires the redirect URI to exactly match an authorized URI, including scheme, host, path and trailing slash. For local development, localhost is allowed over HTTP; production must use HTTPS.

## 4. Super-admin and admin roles

- The server resolves the super-admin identity from `SUPER_ADMIN_EMAIL`; it does not accept a frontend-provided role.
- Exactly that email receives `super_admin`. It is synchronized at DB startup and checked again by privileged APIs.
- Standard admins can use overview, user moderation, reports, support inbox and profile settings.
- Only the configured super admin can invite admins, edit admin display names, suspend/reactivate other admins, grant/remove admin role, read audit logs/settings, and use Instagram integration.
- The configured super-admin role cannot be assigned by an invite or dashboard action. The super-admin identity is protected from email changes, suspension and deletion; its first sign-in must use a verified Gmail or Google Workspace identity.
- Backend endpoints repeat role checks, so hiding a menu item is not the security boundary.

## 5. Instagram Graph API setup (optional)

The social hub uses Meta's official **Instagram API with Instagram Login / Business Login** flow. It requires an Instagram professional account (Business or Creator), not a personal consumer account.

1. Create an app in [Meta for Developers](https://developers.facebook.com/) and add the Instagram product / Instagram API with Instagram Login.
2. Configure **Business Login** in the Meta App Dashboard.
3. Register the exact OAuth redirect URI:
   - Local: `http://localhost:3000/api/admin/social/instagram/callback`
   - Production: `https://YOUR_PUBLIC_APP_DOMAIN/api/admin/social/instagram/callback`
4. Add the Instagram App ID, Instagram App Secret, redirect URI and encryption key to the server environment.
5. The app requests Instagram Login permissions `instagram_business_basic` and `instagram_business_content_publish`. Confirm the exact permission names shown in your Meta App Dashboard before requesting Advanced Access; Meta documentation can use slightly different naming in changelog and review pages.
6. Log in to `/admin` as the configured super admin, open **Social connections**, and choose **Connect Instagram**.
7. The authorized Instagram professional account should appear in the console. Create a draft or schedule a post with a publicly accessible HTTPS JPEG image URL. The server refreshes a long-lived Instagram token when it is nearing expiration, where Meta's token-refresh requirements are satisfied.

Meta's publishing API fetches the image from the supplied URL when publishing, so the image must be publicly accessible at that time. This implementation currently publishes single image posts with captions; it does not implement videos, reels, stories, carousels, comments or webhooks.

Meta access requirements vary: Standard Access is for accounts you own/manage and add to the app; Advanced Access is needed if your app serves professional accounts you do not own/manage. Review and app approval may be required before external accounts can connect or publish.

For reliable scheduled publishing, deploy as a continuously running Node/Render web service or run a dedicated worker. The scheduler is started by the normal server process; a serverless function that freezes between requests cannot guarantee background scheduled posting.

## 6. PWA install

- The admin app's manifest is `client/public/manifest.json` (a `.webmanifest` copy is kept for compatibility).
- The service worker is `client/public/sw.js` and deliberately bypasses `/api/` responses.
- Vite registers the service worker in production builds, not in `npm run dev`.
- In supporting Android/Chromium browsers, the AppBar shows **Install App** when the viewport is phone/tablet sized and the app is not installed.
- On iOS Safari, use Share → Add to Home Screen; the app shows an instruction dialog.
- PWA installation requires the deployed site to use HTTPS (localhost is accepted by browsers for development).

## 7. Production deploy

1. Create a managed PostgreSQL database (for example, [Neon](https://neon.com/)) and copy its connection string.
2. Push the project to a private Git repository. Do not include `.env` or `data/`.
3. Connect the repository to [Render](https://render.com/) using the included `render.yaml` Blueprint.
4. Set `DATABASE_URL`, `SUPER_ADMIN_EMAIL`, `GROQ_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `CLIENT_URL`, and `SERVER_URL` in Render's Environment settings. Add the Meta variables only if using Instagram.
5. Register the production Google and Instagram redirect URIs in their respective dashboards.
6. Deploy. The build installs the client dependencies and compiles the Vite app; `npm start` serves the API and the built client.

## 8. Verification notes

The project source was checked for JavaScript syntax, JSX parsing, JSON/YAML validity and ZIP integrity. A full `npm install`, production build, live Google OAuth exchange, and live Meta publishing test require access to the external package registries and provider credentials, so those provider flows must be verified after you configure your own credentials.

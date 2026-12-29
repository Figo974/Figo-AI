# FigoAI administration console update

This update keeps the existing secure server-side role model and extends the console shown in the supplied reference video.

## Roles
- `super_admin` is resolved on the server from `SUPER_ADMIN_EMAIL`. The default configured address in this project is `figobizimana10@gmail.com`.
- `admin` accounts are created by invitation or granted by the super admin. Admins can work with user moderation, reports, and support inbox; super-admin-only role and system controls remain restricted.
- Regular users and guests cannot open the administration console.

If a hosting provider already has a `SUPER_ADMIN_EMAIL` environment variable set, that value overrides the code default. Set it to `figobizimana10@gmail.com` in the host's environment settings, then redeploy. The super-admin account must use the verified Google sign-in flow enforced by the existing authentication code.

## Console features
- Dark, near-black administration interface with responsive drawer/navigation and layouts for desktop, tablet, and mobile.
- Overview numbers are queried from the database: total users, active users, total admins, active admins, active sessions, connected accounts, open reports, and open support tickets. Active means a non-revoked session created within the last seven days.
- Greeting changes based on the local browser time.
- Role management remains super-admin-only. Invited administrators receive the `admin` role, never `super_admin`.
- Profile photo uploads use the existing `/api/auth/avatar` endpoint and database `avatar_url` field. Removing a photo falls back to the first letter of the administrator's name.
- The Workspace menu has a Chat link so an administrator can deliberately open the chat UI; ordinary sign-in redirects administrators to the console first.
- Normal users have a Help & support page to submit a ticket and view their own requests. Admins see incoming tickets in the Support inbox.

## Run
Install the server and client dependencies, configure `.env` from `.env.example`, and start with `npm run dev`.

# FigoAI administration console update

This update keeps the existing secure server-side role model and extends the console shown in the supplied reference video.

## Roles
- `super_admin` is resolved on the server from the single owner address fixed in `roleUtils.js`: `figobizimana10@gmail.com`.
- `admin` accounts are created by invitation or granted by the super admin. Admins can work with user moderation, reports, and support inbox; super-admin-only role and system controls remain restricted.
- Regular users and guests cannot open the administration console.

The super-admin identity is fixed in source so hosting environment overrides cannot change the owner account. The owner can sign in with its existing password, Google OAuth, or an enrolled passkey. Password registration and admin invitations cannot claim the owner email. Redeploy the latest commit after changing the owner identity in `roleUtils.js`.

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

## Chat and support follow-up
- The chat welcome screen shows a local-time greeting for regular users and administrators.
- Administrators who open chat see a **Back to Admin** link in the chat header.
- Regular signed-in users can keep up to 10 saved chats. When they reach the limit, starting a new chat shows a message asking them to delete one or more previous chats. Guests are not subject to this saved-chat limit because guest chats are not persisted; administrators are exempt.
- The 10-chat limit is enforced in the chat UI and again by the authenticated `/api/chats` sync endpoint. A `409 CHAT_LIMIT_REACHED` response protects the server-side record as well.
- New support tickets are marked unread for administrators. The admin navigation shows an unread count, the overview shows an unread-support summary, and administrators can mark each ticket as read or update its status.
- Existing support databases receive the `admin_read_at` column through the normal database initialization migration.

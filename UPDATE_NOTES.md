# FigoAI UI, account, and assistant update

## What's updated

- The main sign-in panel is now compact and follows a Material 3-inspired visual style. It uses the Material Symbols Rounded font already loaded by the client.
- Standard users can sign in with an email address and password, create an account, request a password-reset email, and set a new password from a reset link. Google sign-in and guest access remain available.
- The super-admin owner can sign in with its existing password, Google OAuth, or an enrolled passkey; password registration and admin invites cannot claim the owner email.
- Guest sessions can still chat, but guest conversations are not written to local Recents, are not synchronized to the server, and cannot be searched as saved history. Sign in to save future conversations.
- The user workspace and `/admin` console have refreshed Material 3-inspired surfaces, controls, focus states, and responsive styling.
- The assistant's system guidance now covers a broader range of learning and problem-solving topics and adjusts answer depth to the user's request.
- Relevant current or explicitly requested online research is routed to Groq's built-in browser search. Search mode uses the configured `GROQ_SEARCH_MODEL`; Groq currently documents GPT-OSS 20B and 120B as supported browser-search models.

## Setup

1. Copy `.env.example` to `.env` and set the required server credentials, especially `GROQ_API_KEY`.
2. Install server dependencies with `npm install`.
3. Install frontend dependencies with `npm --prefix client install`.
4. Start the development server with `npm run dev`.

Configure Google OAuth credentials (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) to enable Google sign-in. Configure `RESEND_API_KEY` and the mail sender settings to enable password-reset emails. Password reset will return a configuration error until the mail service is configured.

Do not commit `.env` or any real API credentials to GitHub.

## Verification

Server JavaScript syntax and the edited React/JavaScript source files were syntax-checked. A full Vite production build was not completed in this environment because installing the frontend dependencies timed out.

## Login and administrator visual update

- The initial sign-in screen now presents a single email field and a black **Continue** button. Continuing advances to the existing password step, preserving the current email/password authentication API.
- Google sign-in remains available as its own button.
- Replaced generic FigoAI brand symbols in the login and administrator headers with the project's `/logo-mark.png` asset. The shared `Icons.Logo` component now uses the same brand asset.
- Administrator contained and outlined action buttons now use a black background with white text for stronger visual consistency.


## Administration console follow-up
See `ADMIN_CONSOLE_UPDATE.md` for the dark, responsive administrator/super-administrator console, live database metrics, profile photo support, admin-first routing, Chat workspace link, and customer support request flow.

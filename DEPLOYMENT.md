# FigoAI deployment

<<<<<<< HEAD
FigoAI no longer requires PostgreSQL or Docker to be installed on your computer.

## Run locally (no database installation)

1. Copy `.env.example` to `.env`.
2. Add `GROQ_API_KEY` and a strong `JWT_SECRET` to `.env`.
3. Leave `DATABASE_URL` empty. The app automatically starts an embedded PostgreSQL-compatible database (PGlite) and stores its data in `./data/figoai-pglite`.
4. Install dependencies: `npm install` and `npm --prefix client install`.
5. Run `npm run dev`.
6. Open `http://localhost:5173`.

The embedded database persists across normal restarts. Keep the `data/` folder when moving or backing up your local FigoAI data. Do not commit that folder to GitHub.

## Host publicly with Render + Neon

The hosted service must use a managed cloud database. Do not rely on the app's local filesystem for production database storage: free web-host filesystems can be temporary, and local embedded storage is intended for development only.

1. Create a free PostgreSQL project at [Neon](https://neon.com/).
2. In the Neon dashboard, copy the connection string for your database. Use the pooled connection string if Neon offers that option. It should start with `postgresql://` or `postgres://` and include the SSL requirement.
3. Push this project to a private GitHub repository. Never commit `.env`, database credentials, or API keys.
4. In [Render](https://render.com/), create a new Blueprint and connect your repository. Render reads `render.yaml`.
5. In the Render service's Environment settings, set `DATABASE_URL` to the Neon connection string and set `GROQ_API_KEY`. Render generates `JWT_SECRET` from the Blueprint. Add Google OAuth values if Google sign-in is enabled.
6. After the first deployment, set `CLIENT_URL` and `SERVER_URL` to your public Render URL, then redeploy.
7. In Google Cloud Console, add your deployed domain to the authorized JavaScript origins and add the callback URL used by `oauth.js` as an authorized redirect URI.
8. Check `https://YOUR-SERVICE.onrender.com/api/health` after deployment.

Neon's Free plan currently includes 1 GB of Postgres storage per project and usage limits; see [Neon's plan details](https://neon.com/docs/introduction/plans). Render's free web service can host the Node.js app, while Neon stores the database separately.

## Database settings

- Local development: leave `DATABASE_URL` empty; PGlite is used automatically.
- Hosted deployment: set `DATABASE_URL` to the managed PostgreSQL connection string.
- Legacy installations can still connect through `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` when `DB_HOST` is not a loopback address.

## Production build

Run `npm run build`, then `npm start`. The server serves the built React frontend from `client/dist` and the API from the same origin. The Render Blueprint runs these commands during deployment.

## ZIP exports

When the Workspace is open, ask FigoAI to ZIP a folder or use **Create ZIP**. The project is packaged in the browser, uploaded to the running server, and appears as a public **Download ZIP** link in the Workspace header. The server removes the archive and expires its unguessable download URL after two hours. Links are lost earlier if the server restarts, is redeployed, or a free host spins the service down, because the temporary archive store is on the server's temporary filesystem. `.env` files (except `.env.example`), private keys, and common dependency/cache directories are excluded from the archive.
=======
The project is configured to run on a public Node.js host such as Render. The server binds to `0.0.0.0`, serves the built React application, and exposes `/api/health` for the host's health check.

## Run locally

1. Copy `.env.example` to `.env` and fill in `GROQ_API_KEY`, the database values, and Google OAuth values if Google sign-in is enabled.
2. Install dependencies: `npm install` and `npm --prefix client install`.
3. Build the frontend: `npm run build`.
4. Start the server: `npm start`.
5. Open `http://localhost:3000`.

For development with Vite, use `npm run dev`. The Vite server binds to `0.0.0.0:5173` for LAN/device testing and proxies `/api` to the server on port 3000.

## Deploy publicly with Render

1. Push the project to a private GitHub repository. Do not commit `.env` or API keys.
2. In Render, create a new **Blueprint** and connect that repository. Render reads `render.yaml`.
3. In the Render service's Environment settings, enter `GROQ_API_KEY`, database connection values, and Google OAuth values if Google login is enabled.
4. After the first deployment, copy the public `https://...onrender.com` service URL into both `CLIENT_URL` and `SERVER_URL`, then redeploy.
5. In Google OAuth settings, add the deployed domain to the authorized JavaScript origins and use the callback URL expected by `oauth.js` as an authorized redirect URI.
6. Check `https://YOUR-SERVICE.onrender.com/api/health` for the public health response.

The project files alone cannot create the public deployment: a hosting account, connected repository, database, and secrets are required. The Render free service may sleep after inactivity; the first request after sleeping can take longer.

## ZIP exports

When the Workspace is open, ask FigoAI to ZIP a folder or use **Create ZIP**. The project is packaged in the browser, uploaded to the running server, and appears as a public **Download ZIP** link in the Workspace header. The server removes the archive and expires its unguessable download URL after two hours. Links are lost earlier if the server restarts, is redeployed, or a free host spins the service down, because the temporary archive store is on the server's temporary filesystem. Render free web services can spin down after 15 minutes without traffic and lose local files when they spin down; use an always-on host plus durable file storage if ZIP downloads must remain available for the full two hours under all restart/idle conditions. `.env` files (except `.env.example`), private keys, and common dependency/cache directories are excluded from the archive.
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502

## Language and speech notes

Kinyarwanda and Spanish are available as text reply-language options. The browser's speech engine is used for Spanish and Kinyarwanda playback when the device has a suitable voice installed. Browser voice availability varies by operating system and browser. Groq's documented TTS model choices currently cover English and Arabic, so the project does not claim Groq-native Kinyarwanda or Spanish speech output.

Kinyarwanda voice input is best-effort: native browser speech recognition may not offer it, and the Groq Whisper fallback may be less accurate for low-resource languages. Text input remains the reliable option. Spanish voice input continues to use the browser recognizer or Groq transcription depending on browser support.

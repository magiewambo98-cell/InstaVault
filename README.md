# InstaVault

A private workspace for collecting Instagram posts, editing them and getting them ready to publish.

1. **Collect** – fetch posts from public Instagram profiles (through [Apify](https://apify.com)) into folders.
2. **Curate** – originals are never changed. You edit a separate draft: crop, reorder or remove images, rewrite the caption.
3. **Approve** – drafts go through an approval queue and need a destination account.
4. **Publish** – approved posts are published to a connected Instagram account, or downloaded and marked as published by hand.

Every person signs in with an **email address and password** and has their own private workspace.

> Only collect and republish content you have the right to use, and follow Instagram's and Apify's terms.

## Contents

- [Quick start](#quick-start)
- [How the pieces fit](#how-the-pieces-fit)
- [Configuration](#configuration)
- [Accounts and sign-in](#accounts-and-sign-in)
- [Upgrading from version 4](#upgrading-from-version-4)
- [Deploying](#deploying)
- [API overview](#api-overview)
- [Tests](#tests)
- [Security notes](#security-notes)
- [Known limits](#known-limits)

## Quick start

Requires Node.js 20 or newer.

```bash
git clone <your-repo-url> instavault
cd instavault

npm run setup          # installs both apps and creates backend/.env with fresh secrets

npm run dev:backend    # terminal 1 → http://localhost:5000
npm run dev:frontend   # terminal 2 → http://localhost:5173
```

Open http://localhost:5173. The first account you create becomes the administrator.

Then, in **Settings → Apify account**, paste an Apify API token (from Apify Console → Settings → Integrations). Without one, fetching posts cannot work, and the Dashboard says so.

## How the pieces fit

```
instavault/
├── backend/                 Express API (CommonJS, Node 20+)
│   ├── server.js            starts the server
│   ├── src/
│   │   ├── app.js           builds the Express app, mounts routes, error handling
│   │   ├── config.js        reads and validates environment variables
│   │   ├── lib/             storage, security, users, images, apify, mailer
│   │   ├── middleware/      session checks
│   │   └── routes/          auth, admin, apify (+ fetching), media, workspace, instagram
│   ├── scripts/setup-env.js creates .env with generated secrets
│   └── test/                API tests (node:test, no extra dependencies)
├── frontend/                React 19 + Vite
│   └── src/
│       ├── api/client.js    all HTTP calls, session token handling
│       ├── lib/             pure logic: workspace rules, saving, images, routing
│       ├── context/         providers and hooks (auth, workspace, interface)
│       ├── components/      shell, post grid, editor, crop tool, dialogs
│       ├── pages/           one file per screen
│       └── styles/          app.css (theme) + extras.css
├── docs/PUBLISHING.md       setting up direct Instagram publishing
├── render.yaml              one-click Render deployment
└── .github/workflows/ci.yml lint, tests and build on every push
```

**Data** is stored as JSON files and images under `backend/data/` (or `DATA_DIR`):

| Path | Contents |
| --- | --- |
| `users.json` | accounts (password hashes, encrypted Apify tokens) |
| `settings.json` | registration mode, shared Apify token (encrypted) |
| `users/<id>/workspace.json` | that person's folders, posts and drafts |
| `users/<id>/media/` | their cropped/edited images |
| `users/<id>/instagram.json` | their Instagram connections (encrypted tokens) |
| `cache/images/` | local copies of fetched Instagram images |

Instagram's image links expire after a few days, so fetched images are copied into `cache/images/` at fetch time and served from there.

**The workflow** is a `status` on each draft: `Review → Queued → Approved → Published`. The rules for it (what is deleted with what, which destination a post inherits) live in `frontend/src/lib/workspace.js` and are unit-tested.

## Configuration

### Backend (`backend/.env`)

`backend/.env.example` documents every variable. The important ones:

| Variable | Required | Purpose |
| --- | --- | --- |
| `JWT_SECRET` | yes | Signs sessions. 32+ characters. |
| `TOKEN_ENCRYPTION_KEY` | yes | 64 hex characters. Encrypts saved Apify/Instagram tokens. **Keep it stable** – changing it makes saved tokens unreadable. |
| `DATA_DIR` | on hosted servers | Where data is stored. Must be a persistent disk. |
| `FRONTEND_URL` | when deployed | Comma-separated origins allowed to call the API. |
| `REGISTRATION_MODE` | no | `open`, `approval` (default) or `closed`. Changeable later in Settings. |
| `APIFY_TOKEN` | no | Shared Apify token (can also be saved in Settings). |
| `SMTP_HOST` … | no | Enables password-reset emails. |
| `PUBLIC_BASE_URL` | for publishing | Public https address of the API. |

### Frontend (`frontend/.env`)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Address of the backend. Defaults to `http://localhost:5000`. Read at **build** time. |

## Accounts and sign-in

- **Sign in** with email + password. "Keep me signed in" stores the session in the browser; otherwise it ends when the tab closes. Sessions last `SESSION_DAYS` (7).
- **First account** = administrator.
- **New sign-ups** follow the registration mode:
  - `approval` (default) – anyone can register, an administrator approves them in Settings.
  - `open` – anyone can register and start immediately.
  - `closed` – administrators create accounts (a temporary password is shown once).
- **Forgotten password** – with SMTP configured, a reset link is emailed. Without it, an administrator creates a one-hour reset link in *Settings → people and access* and passes it on (the link is also printed in the server log).
- **Changing a password** signs out every other device. Deactivating an account signs it out immediately.
- **Administrators** can approve, deactivate, delete, promote and demote people. The last active administrator cannot be removed.

## Upgrading from version 4

Version 4 signed in with a username. Nothing is lost when you upgrade:

1. Deploy this version with the **same** `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY` and data directory.
2. On the sign-in screen choose **"Used to sign in with a username? Add your email"**, enter the old username and password plus the email to use from now on.
3. From then on sign in with the email.

Workspaces are converted automatically the first time they are opened (the separate queue list and approval list become a status on each draft). The previous file is kept once as `users/<id>/workspace.v4.backup.json`.

Two behaviour changes to know about:

- Registration is no longer open by default (see `REGISTRATION_MODE`).
- The frontend and backend must be upgraded together; the API routes changed.

## Deploying

The frontend is a static site; the backend is a Node server that needs a **persistent disk**.

### Render

`render.yaml` describes both services. In Render choose **New → Blueprint**, pick the repository, then:

1. Set `TOKEN_ENCRYPTION_KEY` (64 hex characters).
2. After the first deploy, replace the example URLs in `FRONTEND_URL`, `PUBLIC_BASE_URL` and `VITE_API_URL` with the real ones and redeploy.

> **Important:** without a persistent disk, Render's filesystem is wiped on every deploy and restart – all accounts, workspaces and images disappear. The blueprint attaches a disk and points `DATA_DIR` at it. Check Render's current pricing; disks are normally a paid feature. If you already run the backend without a disk, copy `backend/data/` off the server before redeploying.

Instances that sleep when idle take up to a minute to wake. The app shows "Cannot reach the server" and reconnects by itself.

### Anywhere else

```bash
# backend
cd backend && npm ci --omit=dev && NODE_ENV=production npm start

# frontend
cd frontend && npm ci && VITE_API_URL=https://api.example.com npm run build   # serve dist/
```

The app uses hash URLs (`/#/library`), so the static host needs no rewrite rules. Put the API behind HTTPS.

## API overview

All routes return JSON (`{ success, message, … }`). Routes marked 🔒 need `Authorization: Bearer <token>`; 👑 also needs an administrator.

| Route | Purpose |
| --- | --- |
| `GET /api/health` | status check |
| `GET /api/auth/config` | registration mode, whether any account exists |
| `POST /api/auth/register` · `login` · `upgrade-legacy` | create account / sign in / add email to a v4 account |
| `POST /api/auth/forgot-password` · `reset-password` | password reset |
| 🔒 `GET/PATCH /api/auth/me` · `POST /api/auth/change-password` | profile |
| 🔒 `GET/PUT /api/workspace` | load / save the workspace (`baseRevision` detects conflicting saves → `409`) |
| 🔒 `POST /api/posts` | fetch a profile's posts: `{ username, startDate, endDate, limit }` |
| 🔒 `GET /api/apify/status` · `POST /api/apify/mode` · `individual-token` · `test` | Apify account choice |
| 🔒 `POST /api/media` | upload an edited image (raw body) → `{ path }` |
| `GET /api/media/:user/:file` · `GET /api/image?url=` | serve uploads / cached Instagram images |
| 🔒 `GET /api/instagram/status` · `POST/DELETE /api/instagram/connections` · `POST /api/instagram/publish` · `GET /api/instagram/history` | publishing |
| 👑 `GET/POST /api/admin/users` · `PATCH/DELETE /api/admin/users/:id` · `POST …/reset-link` | people |
| 👑 `GET/PATCH /api/admin/settings` · `POST/DELETE /api/admin/shared-apify-token` | installation settings |

## Tests

```bash
npm test        # backend API tests + frontend workspace-logic tests
npm run lint    # frontend ESLint
npm run build   # production build of the frontend
```

The backend tests start the real server on a random port with a temporary data directory. Apify and Instagram are replaced by local fakes, so no tokens or network access are needed.

## Security notes

- Passwords are hashed with scrypt and a per-user salt. Sign-in, registration and reset routes are rate-limited.
- Apify and Instagram tokens are encrypted at rest (AES-256-GCM) and never sent back to the browser.
- Image URLs (`/api/image`, `/api/media/...`) are **not** behind sign-in, because `<img>` tags cannot send a session token and Instagram must be able to download images when publishing. The proxy only serves Instagram's CDN hosts; uploads have unguessable 128-bit names. Do not treat edited images as secret.
- Rate limits are kept in memory, which suits a single server process.
- Never commit `backend/.env` or `backend/data/` (both are in `.gitignore`).

## Known limits

- **Storage is JSON files**, which is fine for a small team. A database would be the next step for many users or very large libraries.
- **Videos/Reels**: only the cover image is fetched; video files are not downloaded or published.
- **Fetching is synchronous**: the request stays open while Apify runs (up to `SCRAPE_TIMEOUT_SECONDS`). Very large fetches should use a shorter date range.
- **Email addresses are not verified**, and there is no two-factor sign-in.
- **Direct publishing** needs your own Meta developer app and tokens – see [docs/PUBLISHING.md](docs/PUBLISHING.md). It was built against Meta's documentation and tested with a simulated Instagram API, not yet against a live account.
- No licence file is included; add one before making the repository public.

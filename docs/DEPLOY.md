# Deploying: alwaysdata (backend) + Vercel (frontend)

- **alwaysdata** runs the API and keeps the data. It is ordinary hosting with a
  home folder, so files stay put across restarts and updates.
- **Vercel** serves the frontend. It stores nothing, so redeploys are harmless.

Replace `instavault` below with your alwaysdata account name if it differs.

## 1. Backend on alwaysdata

### 1.1 Prepare the account

1. **Environment → Node.js**: choose version **22**.
2. **Remote access → SSH**: edit your user, set a password and allow password
   login. Note the SSH host shown there (normally `ssh-instavault.alwaysdata.net`).

### 1.2 Install

```bash
ssh instavault@ssh-instavault.alwaysdata.net

git clone https://github.com/<your-github-name>/InstaVault.git
cd InstaVault/backend
bash scripts/deploy-alwaysdata.sh
```

(For a private repository GitHub asks for your username and a personal access
token instead of a password.)

The script installs the dependencies, creates `~/instavault-data`, and — the
first time only — asks for the **administrator's email, password and name** and
writes `backend/.env` with freshly generated secrets. It finishes by printing
the exact values for the next step.

### 1.3 Create the site

**Web → Sites** → modify the default site (or add one):

| Field | Value |
| --- | --- |
| Addresses | `instavault.alwaysdata.net` |
| Type | Node.js |
| Command | `node server.js` |
| Working directory | `/home/instavault/InstaVault/backend` |

Save, then **Restart** the site.

### 1.4 Check

Open `https://instavault.alwaysdata.net/api/health`. You should see
`{"status":"OK", ...}`. If not, open the site's **Logs** in the panel; the app
prints a plain-language reason when a setting is wrong.

## 2. Frontend on Vercel

1. vercel.com → sign in with GitHub → **Add New → Project** → import the repository.
2. **Root Directory**: `frontend` (important). Framework: Vite.
3. **Environment Variables**: `VITE_API_URL` = `https://instavault.alwaysdata.net`
   (no trailing slash).
4. **Deploy**, then copy the address Vercel gives you.

`VITE_API_URL` is read when the site is built. If you change it later, redeploy.

## 3. Connect them

The API only answers browsers coming from addresses it knows.

```bash
nano ~/InstaVault/backend/.env
# set:  FRONTEND_URL=https://your-project.vercel.app
```

Save (Ctrl+O, Enter, Ctrl+X) and **Restart** the site in the alwaysdata panel.
Open the Vercel address and sign in as the administrator.

Several addresses (for example a custom domain as well) go on one line,
separated by commas.

## 4. Updating later

Push your changes to GitHub, then:

```bash
ssh instavault@ssh-instavault.alwaysdata.net
cd ~/InstaVault && git pull
bash backend/scripts/deploy-alwaysdata.sh
```

Restart the site in the panel. Vercel rebuilds the frontend by itself on every push.

## 5. Where your data lives, and keeping it safe

| What | Where | Survives restart / update / re-clone |
| --- | --- | --- |
| Accounts, workspaces, tasks | `~/instavault-data/` | Yes |
| Edited and uploaded images | `~/instavault-data/users/<id>/media/` | Yes |
| Cached Instagram images | `~/instavault-data/cache/images/` | Yes |
| Secrets and settings | `~/InstaVault/backend/.env` | Yes (not in git; `git pull` never touches it) |

The data folder is deliberately **outside** the code folder: you can delete and
re-clone `~/InstaVault` without losing anything except `.env` — so keep a copy
of that file.

**Back up** with:

```bash
bash ~/InstaVault/backend/scripts/backup.sh            # everything
bash ~/InstaVault/backend/scripts/backup.sh --no-cache # skip cached images
```

It writes a dated archive to `~/instavault-backups/` (newest three are kept).
Download it over SFTP now and then. To automate it, add that command under
**Advanced → Scheduled tasks**.

**Restore** on a new server: install as in step 1, stop the site, unpack the
archive so `instavault-data` sits in your home folder and `.env` in
`backend/`, then restart.

**Disk space:** check **Usage** in the panel. If it fills up, lower
`IMAGE_CACHE_MAX_MB` in `.env` and restart; the oldest cached images are
removed first. Edited images and uploads are never pruned.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Frontend says "Cannot reach the InstaVault server" | `VITE_API_URL` is wrong or has a trailing slash, or the site is not running. Open `/api/health` directly. |
| Sign-in page loads but every action fails; browser console mentions CORS | `FRONTEND_URL` does not exactly match the Vercel address (https, no trailing slash). Fix and restart. |
| Site log: "JWT_SECRET must be…" | `.env` is missing or the working directory is not the `backend` folder. |
| Sign-in page says there is no administrator yet | `ADMIN_EMAIL` / `ADMIN_PASSWORD` are empty. Fill them in and restart, or run `npm run create-admin`. |
| Apify fetch fails or times out | The host may limit long or outgoing requests. Use **Upload** or **Instagram API** on the Dashboard instead. |
| Blank page on Vercel | Root Directory was not set to `frontend`. |

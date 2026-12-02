# Changelog

## 5.1.1

- Deployment for **alwaysdata + Vercel**: `backend/scripts/deploy-alwaysdata.sh` (install / update, creates `.env`, keeps data outside the code folder), `backend/scripts/backup.sh`, `frontend/vercel.json`, and `docs/DEPLOY.md`.
- The server listens on the address given in `IP` (or `HOST`) when the host provides one.
- Example settings files renamed to `env.example` (no leading dot) so GitHub's web upload does not skip them.
- Removed the Render blueprint (its free tier deletes data on every restart) and leftover files from version 4 (`App.css`, `index.css`, `assets/`, `icons.svg`).

## 5.1.0

### Administrator, roles and tasks
- The administrator is now defined by the installation (`ADMIN_EMAIL` / `ADMIN_PASSWORD`, or `npm run create-admin`) instead of being whoever registers first. Signing up only ever creates members.
- New **Manager** role between administrator and member.
- New **Admin** page (administrators only): installation totals, activity per person, and all people management (moved out of Settings).
- New **Tasks** page: managers and administrators assign tasks with due dates and priorities; assignees move them through To do / In progress / Done and add notes. Open-task count in the sidebar.

### Free ways to bring posts in
- **Upload**: add a post from your own image files and caption — no accounts or tokens.
- **Instagram API**: read a connected account's posts through Meta's official API (and other professional accounts with a Facebook Login token).
- Apify remains available as the third source. See `docs/FETCHING.md`.

### Other
- Signing out returns to the sign-in address, so the next person starts on their own Dashboard.
- `GET /api/auth/config` returns `needsSetup` instead of `hasUsers`.

## 5.0.0

### Sign-in and accounts
- Sign in with **email + password** instead of a username. Existing username accounts add an email once from the sign-in screen.
- Password reset (by email when SMTP is configured, otherwise through an administrator-created link), change password, edit profile.
- "Keep me signed in" option; show/hide password; session expiry handled everywhere (you are returned to sign-in with an explanation).
- Registration modes: open, approval needed (new default) or closed.
- Administrators can create accounts, approve, deactivate, delete, change roles and create reset links. The last administrator cannot be removed.
- Changing a password or deactivating an account ends existing sessions.
- Rate limiting on sign-in, registration, reset, fetching and publishing.

### Fixed
- **Data loss:** if the workspace failed to load (for example while the server was waking up), the empty screen was auto-saved over the stored workspace. Saving is now disabled until a load succeeds.
- **Lost work across tabs:** two tabs or devices silently overwrote each other. Saves now carry a revision; a conflicting save reloads the latest version instead.
- Fetching always reported "No new posts were added" even when posts were added.
- Opening an original post to look at it silently created a draft.
- A draft ignored the destination already chosen for its original post.
- Approved posts disappeared from every working screen.
- "Delete posts fetched before" actually filtered by Instagram posting date; the label now says so.
- Instagram image links expire after a few days, breaking older posts. Images are now cached on the server when fetched.
- Cropped images were stored inside the workspace file as base64, making every auto-save huge. They are now uploaded as files.
- Unsaved caption text was lost when the editor closed.
- Several layout classes had no styles (folder cards, bulk tools, checkboxes, unstyled drop-downs); mobile users had no sign-out button.
- Pending edits were lost when signing out or closing the tab within a second of a change.
- The page reset to the Dashboard on every refresh.

### New
- Publishing page: approved posts, download as ZIP, copy caption, mark as published, published history.
- Optional direct publishing to Instagram through Meta's Content Publishing API (see `docs/PUBLISHING.md`).
- Read-only viewer for originals; drafts can reorder images and be reset to the original.
- ZIP downloads (images + caption) for single posts, selections, folders or everything.
- Library: sort, select all, bulk "create drafts", bulk download, paging for large libraries.
- Approve-all in the queue; counts in the sidebar; caption and hashtag counters.
- Fetch form: default date range, post limit, clear progress and limit warnings; warning when no Apify account is set up.
- In-app confirmation dialogs and toast messages replace browser pop-ups.

### Structure
- Backend split from one 1,250-line file into config, libraries, middleware and route modules, with 25 API tests.
- Frontend split from one 3,950-line component into pages, components, context providers and pure logic modules, with tests for the workspace rules.
- README, example settings files, CI workflow.

### Changed API routes
- `PUT /api/workspace` body is now `{ workspace, baseRevision }`.
- `GET /api/apify-test` → `POST /api/apify/test`.
- `POST /api/auth/login` and `register` take `email` instead of `username`.

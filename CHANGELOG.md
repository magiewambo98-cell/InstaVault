# Changelog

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
- README, `.env.example` files, CI workflow, Render blueprint.

### Changed API routes
- `PUT /api/workspace` body is now `{ workspace, baseRevision }`.
- `GET /api/apify-test` → `POST /api/apify/test`.
- `POST /api/auth/login` and `register` take `email` instead of `username`.

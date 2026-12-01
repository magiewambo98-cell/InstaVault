const express = require('express');
const { HttpError, badRequest } = require('../lib/http');

const WORKSPACE_VERSION = 5;
const COLLECTIONS = [
  'folders',
  'sourceAccounts',
  'destinationAccounts',
  'posts',
  'drafts',
];
const MAX_ITEMS = 20000;

const emptyWorkspace = () => ({
  version: WORKSPACE_VERSION,
  revision: 0,
  folders: [],
  sourceAccounts: [],
  destinationAccounts: [],
  posts: [],
  drafts: [],
});

/** Keeps only known collections and checks their basic shape. */
function sanitise(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('A workspace object is required.');
  }

  const clean = {};

  for (const name of COLLECTIONS) {
    const value = input[name] ?? [];

    if (!Array.isArray(value)) throw badRequest(`${name} must be a list.`);
    if (value.length > MAX_ITEMS) {
      throw badRequest(`${name} has too many items.`);
    }
    if (value.some((item) => !item || typeof item !== 'object' || !item.id)) {
      throw badRequest(`Every item in ${name} needs an id.`);
    }
    clean[name] = value;
  }

  return clean;
}

function workspaceRoutes(ctx) {
  const { storage, images, auth } = ctx;
  const router = express.Router();
  const { paths } = storage;

  router.use(auth.requireAuth);

  router.get('/', async (req, res) => {
    const saved = await storage.readJson(paths.workspace(req.user.id), null);
    const workspace = { ...emptyWorkspace(), ...(saved || {}) };

    res.json({ success: true, revision: workspace.revision || 0, workspace });
  });

  // Each save carries the revision it was based on. If another tab or
  // device saved in the meantime, the save is refused (409) instead of
  // silently overwriting that work.
  router.put('/', async (req, res) => {
    const clean = sanitise(req.body.workspace);
    const { baseRevision, force } = req.body;
    const file = paths.workspace(req.user.id);

    const saved = await storage.withLock(`workspace:${req.user.id}`, async () => {
      const current = await storage.readJson(file, null);
      const currentRevision = current?.revision || 0;

      if (!force && Number.isInteger(baseRevision) && baseRevision !== currentRevision) {
        throw new HttpError(
          409,
          'This workspace was changed in another tab or device.',
          { revision: currentRevision }
        );
      }

      // Keep one copy of the pre-upgrade workspace, just in case.
      if (current && (current.version || 0) < WORKSPACE_VERSION) {
        await storage.writeJson(paths.workspaceBackup(req.user.id), current);
      }

      const next = {
        version: WORKSPACE_VERSION,
        revision: currentRevision + 1,
        updatedAt: new Date().toISOString(),
        ...clean,
      };
      await storage.writeJson(file, next);
      return next;
    });

    images
      .collectGarbage(req.user.id, JSON.stringify(saved))
      .catch((error) => console.error('Media clean-up failed:', error.message));

    res.json({
      success: true,
      revision: saved.revision,
      updatedAt: saved.updatedAt,
    });
  });

  return router;
}

module.exports = { workspaceRoutes, WORKSPACE_VERSION };

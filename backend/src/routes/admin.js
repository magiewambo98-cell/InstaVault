const express = require('express');
const {
  HttpError,
  badRequest,
  cleanEmail,
  cleanName,
  cleanPassword,
} = require('../lib/http');
const { temporaryPassword } = require('../lib/security');
const { issueResetLink } = require('./auth');
const { ROLES } = require('../lib/users');

function adminRoutes(ctx) {
  const { config, users, settings, auth, storage } = ctx;
  const router = express.Router();

  router.use(auth.requireAuth, auth.requireAdmin);

  const activeAdmins = (all) =>
    all.filter((user) => user.role === 'admin' && user.active);

  function findTarget(all, id) {
    const target = all.find((user) => user.id === id);
    if (!target) throw new HttpError(404, 'User not found.');
    return target;
  }

  // Everything the Admin dashboard shows on one screen.
  router.get('/overview', async (req, res) => {
    const all = await users.list();
    const tasks = await storage.readJson(storage.paths.tasks, []);
    const count = (list, status) =>
      (list || []).filter((item) => item.status === status).length;

    const people = await Promise.all(all.map(async (user) => {
      const workspace =
        (await storage.readJson(storage.paths.workspace(user.id), null)) || {};
      const drafts = workspace.drafts || [];

      return {
        ...users.toPublic(user),
        stats: {
          folders: (workspace.folders || []).length,
          posts: (workspace.posts || []).length,
          drafts: drafts.length,
          queued: count(drafts, 'Queued') || (workspace.queue || []).length,
          approved: count(drafts, 'Approved'),
          published: count(drafts, 'Published'),
          lastSavedAt: workspace.updatedAt || null,
          openTasks: tasks.filter(
            (task) => task.assigneeId === user.id && task.status !== 'done'
          ).length,
        },
      };
    }));

    const sum = (key) => people.reduce((total, person) => total + person.stats[key], 0);

    res.json({
      success: true,
      registrationMode: await settings.registrationMode(),
      totals: {
        people: people.length,
        active: people.filter((person) => person.active).length,
        pending: people.filter((person) => person.pendingApproval).length,
        administrators: people.filter((person) => person.role === 'admin').length,
        managers: people.filter((person) => person.role === 'manager').length,
        posts: sum('posts'),
        drafts: sum('drafts'),
        published: sum('published'),
        openTasks: tasks.filter((task) => task.status !== 'done').length,
        overdueTasks: tasks.filter(
          (task) =>
            task.status !== 'done' &&
            task.dueDate &&
            task.dueDate < new Date().toISOString().slice(0, 10)
        ).length,
      },
      people,
    });
  });

  router.get('/users', async (req, res) => {
    res.json({
      success: true,
      users: (await users.list()).map(users.toPublic),
    });
  });

  // Create an account directly (used when registration is closed).
  router.post('/users', async (req, res) => {
    const email = cleanEmail(req.body.email);
    const name = cleanName(req.body.name, email.split('@')[0]);
    const role = ROLES.includes(req.body.role) ? req.body.role : 'user';
    const generated = !req.body.password;
    const password = generated
      ? temporaryPassword()
      : cleanPassword(req.body.password, email);

    const user = await users.mutate(async (all) => {
      if (all.some((item) => item.email === email)) {
        throw new HttpError(409, 'An account with this email already exists.');
      }
      const created = await users.build({
        email,
        name,
        password,
        role,
        extra: { mustChangePassword: true, lastLoginAt: null },
      });
      all.push(created);
      return created;
    });

    res.status(201).json({
      success: true,
      message: `Account created for ${email}.`,
      user: users.toPublic(user),
      // Shown to the administrator once so it can be passed on.
      temporaryPassword: generated ? password : undefined,
    });
  });

  router.patch('/users/:id', async (req, res) => {
    const { active, role } = req.body;

    if (active !== undefined && typeof active !== 'boolean') {
      throw badRequest('"active" must be true or false.');
    }
    if (role !== undefined && !ROLES.includes(role)) {
      throw badRequest('Role must be admin, manager or user.');
    }
    if (active === undefined && role === undefined) {
      throw badRequest('Nothing to update.');
    }

    const target = await users.mutate((all) => {
      const user = findTarget(all, req.params.id);
      const isSelf = user.id === req.user.id;

      if (isSelf && active === false) {
        throw badRequest('You cannot deactivate your own account.');
      }
      if (isSelf && role !== undefined && role !== 'admin') {
        throw badRequest('You cannot remove your own administrator role.');
      }

      const losesAdmin =
        user.role === 'admin' &&
        user.active &&
        (active === false || (role !== undefined && role !== 'admin'));

      if (losesAdmin && activeAdmins(all).length <= 1) {
        throw badRequest('At least one active administrator is required.');
      }

      if (active !== undefined) {
        user.active = active;
        if (active) user.pendingApproval = false;
        // Deactivating ends every existing session immediately.
        else user.tokenVersion = (user.tokenVersion || 0) + 1;
      }
      if (role !== undefined) user.role = role;

      user.updatedAt = new Date().toISOString();
      return user;
    });

    res.json({
      success: true,
      message: 'User updated.',
      user: users.toPublic(target),
    });
  });

  router.delete('/users/:id', async (req, res) => {
    if (req.params.id === req.user.id) {
      throw badRequest('You cannot delete your own account.');
    }

    const removed = await users.mutate((all) => {
      const user = findTarget(all, req.params.id);
      all.splice(all.indexOf(user), 1);
      return user;
    });

    await users.removeData(removed.id);

    // Their tasks stay on the board, unassigned, so nothing is lost.
    await storage.withLock('tasks', async () => {
      const tasks = await storage.readJson(storage.paths.tasks, []);
      tasks.forEach((task) => {
        if (task.assigneeId === removed.id) task.assigneeId = null;
      });
      await storage.writeJson(storage.paths.tasks, tasks);
    });

    res.json({
      success: true,
      message: `${removed.email || removed.username} and their workspace were deleted.`,
    });
  });

  // One-hour link an administrator can pass to a user who is locked out.
  router.post('/users/:id/reset-link', async (req, res) => {
    const link = await users.mutate((all) => {
      const user = findTarget(all, req.params.id);
      if (!user.email) {
        throw badRequest(
          'This account has no email yet. The user must add one from the sign-in screen first.'
        );
      }
      return issueResetLink(user, config.appUrl);
    });

    res.json({
      success: true,
      message: 'Reset link created. It works once and expires in one hour.',
      ...link,
    });
  });

  router.get('/settings', async (req, res) => {
    res.json({
      success: true,
      registrationMode: await settings.registrationMode(),
    });
  });

  router.patch('/settings', async (req, res) => {
    const { registrationMode } = req.body;

    if (!['open', 'approval', 'closed'].includes(registrationMode)) {
      throw badRequest('Registration must be open, approval or closed.');
    }

    await settings.mutate((current) => {
      current.registrationMode = registrationMode;
    });

    res.json({
      success: true,
      registrationMode,
      message: 'Registration setting saved.',
    });
  });

  return router;
}

module.exports = { adminRoutes };

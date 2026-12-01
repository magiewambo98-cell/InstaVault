const crypto = require('crypto');
const express = require('express');
const { HttpError, badRequest } = require('../lib/http');

const STATUSES = ['todo', 'in_progress', 'done'];
const PRIORITIES = ['low', 'normal', 'high'];

/**
 * Team tasks.
 *
 *  - administrators and managers create tasks and assign them to anyone
 *  - everyone sees the tasks assigned to them, moves them between
 *    To do / In progress / Done, and can leave notes
 *  - managers can edit or delete tasks they created; administrators any
 */
function taskRoutes(ctx) {
  const { storage, users, auth } = ctx;
  const router = express.Router();
  const file = storage.paths.tasks;

  router.use(auth.requireAuth);

  const canManage = (user) => ['admin', 'manager'].includes(user.role);
  const read = () => storage.readJson(file, []);

  const mutate = (change) =>
    storage.withLock('tasks', async () => {
      const tasks = await read();
      const result = await change(tasks);
      await storage.writeJson(file, tasks);
      return result;
    });

  function text(value, label, max, required = false) {
    const clean = String(value ?? '').trim();
    if (required && !clean) throw badRequest(`Enter ${label}.`);
    if (clean.length > max) throw badRequest(`${label} can be up to ${max} characters.`);
    return clean;
  }

  function dueDate(value) {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
      throw badRequest('The due date is not valid.');
    }
    return value;
  }

  async function assignee(id) {
    if (!id) return null;
    const user = (await users.list()).find((item) => item.id === id && item.active);
    if (!user) throw badRequest('Choose an active person to assign this task to.');
    return user.id;
  }

  /** Adds names so the browser does not need the user list. */
  async function present(tasks) {
    const names = new Map(
      (await users.list()).map((user) => [user.id, users.toPublic(user).name])
    );
    const name = (id) => (id ? names.get(id) || 'Former member' : null);

    return tasks.map((task) => ({
      ...task,
      assigneeName: name(task.assigneeId),
      createdByName: name(task.createdBy),
      notes: (task.notes || []).map((note) => ({
        ...note,
        authorName: name(note.authorId),
      })),
    }));
  }

  function find(tasks, id) {
    const task = tasks.find((item) => item.id === id);
    if (!task) throw new HttpError(404, 'Task not found.');
    return task;
  }

  router.get('/', async (req, res) => {
    const manages = canManage(req.user);
    const all = await read();
    const visible = manages
      ? all
      : all.filter((task) => task.assigneeId === req.user.id);

    res.json({
      success: true,
      canManage: manages,
      tasks: await present(visible),
      // People a manager can assign work to.
      team: manages
        ? (await users.list())
            .filter((user) => user.active)
            .map((user) => {
              const { id, name, role } = users.toPublic(user);
              return { id, name, role };
            })
        : [],
    });
  });

  router.post('/', auth.requireManager, async (req, res) => {
    const now = new Date().toISOString();

    const task = {
      id: crypto.randomUUID(),
      title: text(req.body.title, 'A title', 140, true),
      description: text(req.body.description, 'The description', 4000),
      assigneeId: await assignee(req.body.assigneeId),
      priority: PRIORITIES.includes(req.body.priority) ? req.body.priority : 'normal',
      dueDate: dueDate(req.body.dueDate),
      status: 'todo',
      notes: [],
      createdBy: req.user.id,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };

    await mutate((tasks) => { tasks.unshift(task); });

    res.status(201).json({
      success: true,
      message: 'Task created.',
      task: (await present([task]))[0],
    });
  });

  router.patch('/:id', async (req, res) => {
    const body = req.body;
    const manages = canManage(req.user);
    const newAssignee =
      body.assigneeId !== undefined ? await assignee(body.assigneeId) : undefined;

    const task = await mutate((tasks) => {
      const current = find(tasks, req.params.id);
      const mine = current.assigneeId === req.user.id;

      if (!manages && !mine) throw new HttpError(404, 'Task not found.');

      // The person doing the task may only move it along.
      const editing = ['title', 'description', 'assigneeId', 'priority', 'dueDate']
        .some((key) => body[key] !== undefined);

      if (editing) {
        const owns = req.user.role === 'admin' || current.createdBy === req.user.id;
        if (!manages || !owns) {
          throw new HttpError(
            403,
            manages
              ? 'Only the manager who created this task, or an administrator, can edit it.'
              : 'You can update the status of your tasks, but not their details.'
          );
        }
        if (body.title !== undefined) current.title = text(body.title, 'A title', 140, true);
        if (body.description !== undefined) {
          current.description = text(body.description, 'The description', 4000);
        }
        if (body.priority !== undefined) {
          if (!PRIORITIES.includes(body.priority)) throw badRequest('Unknown priority.');
          current.priority = body.priority;
        }
        if (body.dueDate !== undefined) current.dueDate = dueDate(body.dueDate);
        if (newAssignee !== undefined) current.assigneeId = newAssignee;
      }

      if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) throw badRequest('Unknown status.');
        current.status = body.status;
        current.completedAt =
          body.status === 'done' ? new Date().toISOString() : null;
      }

      current.updatedAt = new Date().toISOString();
      return current;
    });

    res.json({
      success: true,
      message: 'Task updated.',
      task: (await present([task]))[0],
    });
  });

  router.post('/:id/notes', async (req, res) => {
    const note = {
      id: crypto.randomUUID(),
      authorId: req.user.id,
      text: text(req.body.text, 'A note', 2000, true),
      createdAt: new Date().toISOString(),
    };

    const task = await mutate((tasks) => {
      const current = find(tasks, req.params.id);
      if (!canManage(req.user) && current.assigneeId !== req.user.id) {
        throw new HttpError(404, 'Task not found.');
      }
      current.notes = [...(current.notes || []), note].slice(-100);
      current.updatedAt = note.createdAt;
      return current;
    });

    res.status(201).json({
      success: true,
      message: 'Note added.',
      task: (await present([task]))[0],
    });
  });

  router.delete('/:id', auth.requireManager, async (req, res) => {
    await mutate((tasks) => {
      const current = find(tasks, req.params.id);
      if (req.user.role !== 'admin' && current.createdBy !== req.user.id) {
        throw new HttpError(
          403,
          'Only the manager who created this task, or an administrator, can delete it.'
        );
      }
      tasks.splice(tasks.indexOf(current), 1);
    });

    res.json({ success: true, message: 'Task deleted.' });
  });

  return router;
}

module.exports = { taskRoutes };

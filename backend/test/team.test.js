const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { startServer, startFakeService } = require('./helpers');

let server;
let instagram;
let admin;
let manager;
let member;
let other;

const media = (id, timestamp, extra = {}) => ({
  id,
  caption: `caption ${id}`,
  media_type: 'IMAGE',
  media_url: `https://scontent.cdninstagram.com/v/${id}.jpg`,
  permalink: `https://www.instagram.com/p/CODE${id}/`,
  timestamp,
  ...extra,
});

before(async () => {
  instagram = await startFakeService((request) => {
    if (request.path === '/me') {
      return { body: { user_id: '999', username: 'mybusiness' } };
    }
    if (request.path === '/999/media') {
      // Two pages, newest first.
      return request.query.after
        ? { body: { data: [media('3', '2026-02-01T10:00:00+0000')] } }
        : {
            body: {
              data: [
                media('1', '2026-03-20T10:00:00+0000', {
                  media_type: 'CAROUSEL_ALBUM',
                  media_url: undefined,
                  children: { data: [
                    { media_type: 'IMAGE', media_url: 'https://scontent.cdninstagram.com/v/1a.jpg' },
                    { media_type: 'VIDEO', thumbnail_url: 'https://scontent.cdninstagram.com/v/1b.jpg' },
                  ] },
                }),
                media('2', '2026-03-05T10:00:00+0000'),
              ],
              paging: { cursors: { after: 'CURSOR' } },
            },
          };
    }
    if (request.path === '/999' && request.query.fields.startsWith('business_discovery')) {
      return {
        body: {
          business_discovery: {
            media: { data: [media('9', '2026-03-10T10:00:00+0000')] },
          },
        },
      };
    }
    return { status: 404, body: { error: { message: 'Unknown path' } } };
  });

  server = await startServer({
    env: { INSTAGRAM_GRAPH_URL: instagram.url, REGISTRATION_MODE: 'open' },
  });
  server.ctx.images.warm = () => Promise.resolve();

  admin = await server.login();

  const signUp = async (name) =>
    (await server.api('POST', '/api/auth/register', {
      name,
      email: `${name.toLowerCase()}@example.com`,
      password: `${name}-password`,
    })).body;

  manager = await signUp('Mona');
  member = await signUp('Sam');
  other = await signUp('Omar');
});

after(async () => {
  await server.close();
  await instagram.close();
});

test('signing up only ever creates members; administrators grant roles', async () => {
  assert.equal(manager.user.role, 'user');

  const refused = await server.api(
    'PATCH', `/api/admin/users/${manager.user.id}`, { role: 'manager' }, member.token
  );
  assert.equal(refused.status, 403);

  const unknown = await server.api(
    'PATCH', `/api/admin/users/${manager.user.id}`, { role: 'owner' }, admin.token
  );
  assert.equal(unknown.status, 400);

  const promoted = await server.api(
    'PATCH', `/api/admin/users/${manager.user.id}`, { role: 'manager' }, admin.token
  );
  assert.equal(promoted.body.user.role, 'manager');

  // Managers run tasks, not the installation.
  assert.equal(
    (await server.api('GET', '/api/admin/users', undefined, manager.token)).status,
    403
  );
});

test('managers assign tasks; members cannot create them', async () => {
  const refused = await server.api(
    'POST', '/api/tasks', { title: 'Sneaky', assigneeId: member.user.id }, member.token
  );
  assert.equal(refused.status, 403);

  const noTitle = await server.api(
    'POST', '/api/tasks', { title: '  ', assigneeId: member.user.id }, manager.token
  );
  assert.equal(noTitle.status, 400);

  const badPerson = await server.api(
    'POST', '/api/tasks', { title: 'X', assigneeId: 'nobody' }, manager.token
  );
  assert.equal(badPerson.status, 400);

  const created = await server.api(
    'POST', '/api/tasks',
    {
      title: 'Prepare graduation posts',
      description: 'Ten posts for the KU folder',
      assigneeId: member.user.id,
      dueDate: '2026-12-10',
      priority: 'high',
    },
    manager.token
  );
  assert.equal(created.status, 201);
  assert.equal(created.body.task.assigneeName, 'Sam');
  assert.equal(created.body.task.createdByName, 'Mona');
  assert.equal(created.body.task.status, 'todo');
});

test('people see only their own tasks; managers see the whole board', async () => {
  await server.api(
    'POST', '/api/tasks', { title: 'For Omar', assigneeId: other.user.id }, admin.token
  );

  const mine = await server.api('GET', '/api/tasks', undefined, member.token);
  assert.equal(mine.body.canManage, false);
  assert.deepEqual(mine.body.tasks.map((task) => task.title), ['Prepare graduation posts']);
  assert.deepEqual(mine.body.team, []);

  const board = await server.api('GET', '/api/tasks', undefined, manager.token);
  assert.equal(board.body.canManage, true);
  assert.equal(board.body.tasks.length, 2);
  assert.equal(board.body.team.length, 4);
  assert.equal(board.body.team[0].email, undefined);
});

test('assignees move their tasks along and add notes, but cannot rewrite them', async () => {
  const { body } = await server.api('GET', '/api/tasks', undefined, member.token);
  const task = body.tasks[0];

  const rewrite = await server.api(
    'PATCH', `/api/tasks/${task.id}`, { title: 'Easier task' }, member.token
  );
  assert.equal(rewrite.status, 403);

  const started = await server.api(
    'PATCH', `/api/tasks/${task.id}`, { status: 'in_progress' }, member.token
  );
  assert.equal(started.body.task.status, 'in_progress');

  const noted = await server.api(
    'POST', `/api/tasks/${task.id}/notes`, { text: 'Six done so far' }, member.token
  );
  assert.equal(noted.body.task.notes[0].authorName, 'Sam');

  const done = await server.api(
    'PATCH', `/api/tasks/${task.id}`, { status: 'done' }, member.token
  );
  assert.ok(done.body.task.completedAt);

  // Someone else's task is invisible, not just read-only.
  const foreign = await server.api(
    'PATCH', `/api/tasks/${task.id}`, { status: 'todo' }, other.token
  );
  assert.equal(foreign.status, 404);
});

test('managers edit their own tasks; only administrators touch other managers\' tasks', async () => {
  const board = await server.api('GET', '/api/tasks', undefined, manager.token);
  const own = board.body.tasks.find((task) => task.title === 'Prepare graduation posts');
  const adminsTask = board.body.tasks.find((task) => task.title === 'For Omar');

  const reassigned = await server.api(
    'PATCH', `/api/tasks/${own.id}`, { assigneeId: other.user.id, dueDate: '' }, manager.token
  );
  assert.equal(reassigned.body.task.assigneeName, 'Omar');
  assert.equal(reassigned.body.task.dueDate, null);

  assert.equal(
    (await server.api('PATCH', `/api/tasks/${adminsTask.id}`, { title: 'Mine now' }, manager.token)).status,
    403
  );
  assert.equal(
    (await server.api('DELETE', `/api/tasks/${adminsTask.id}`, undefined, manager.token)).status,
    403
  );
  assert.equal(
    (await server.api('DELETE', `/api/tasks/${own.id}`, undefined, member.token)).status,
    403
  );
});

test('the admin overview summarises people, content and tasks', async () => {
  await server.api(
    'PUT', '/api/workspace',
    {
      workspace: {
        folders: [{ id: 'f1', name: 'KU' }],
        posts: [{ id: 'p1' }, { id: 'p2' }],
        drafts: [{ id: 'd1', status: 'Published' }, { id: 'd2', status: 'Queued' }],
      },
    },
    member.token
  );

  assert.equal(
    (await server.api('GET', '/api/admin/overview', undefined, manager.token)).status,
    403
  );

  const { body } = await server.api('GET', '/api/admin/overview', undefined, admin.token);
  assert.equal(body.totals.people, 4);
  assert.equal(body.totals.managers, 1);
  assert.equal(body.totals.posts, 2);
  assert.equal(body.totals.published, 1);
  assert.equal(body.totals.openTasks, 1);

  const sam = body.people.find((person) => person.name === 'Sam');
  assert.deepEqual(
    [sam.stats.folders, sam.stats.posts, sam.stats.queued, sam.stats.published],
    [1, 2, 1, 1]
  );
  assert.equal(body.people.find((person) => person.name === 'Omar').stats.openTasks, 1);
});

test('deleting a person leaves their tasks on the board, unassigned', async () => {
  await server.api('DELETE', `/api/admin/users/${other.user.id}`, undefined, admin.token);
  const board = await server.api('GET', '/api/tasks', undefined, admin.token);
  assert.equal(board.body.tasks.length, 2);
  assert.ok(board.body.tasks.every((task) => task.assigneeId === null));
});

test('free fetching: a connected account reads its own posts through Instagram\'s API', async () => {
  await server.api(
    'POST', '/api/instagram/connections',
    { destinationId: 'destination-mybusiness', accessToken: 'ig-token' },
    member.token
  );

  const unconnected = await server.api(
    'POST', '/api/instagram/fetch',
    { destinationId: 'nope', startDate: '2026-03-01', endDate: '2026-03-31' },
    member.token
  );
  assert.equal(unconnected.status, 400);

  const { status, body } = await server.api(
    'POST', '/api/instagram/fetch',
    { destinationId: 'destination-mybusiness', startDate: '2026-03-01', endDate: '2026-03-31' },
    member.token
  );
  assert.equal(status, 200);
  assert.equal(body.username, 'mybusiness');
  // Post 3 (February) is on page two and outside the range.
  assert.deepEqual(body.posts.map((post) => post.id), ['1', '2']);
  assert.equal(body.posts[0].images.length, 2);
  assert.equal(body.posts[0].shortCode, 'CODE1');
  assert.equal(body.totalImages, 3);

  // Without a Facebook Login token, other accounts are refused clearly.
  const stranger = await server.api(
    'POST', '/api/instagram/fetch',
    { destinationId: 'destination-mybusiness', username: 'nasa', startDate: '2026-03-01', endDate: '2026-03-31' },
    member.token
  );
  assert.equal(stranger.status, 400);
  assert.match(stranger.body.message, /own posts/);
});

test('free fetching: Facebook Login tokens can read other professional accounts', async () => {
  const discovery = await startServer({
    env: {
      INSTAGRAM_GRAPH_URL: instagram.url,
      INSTAGRAM_BUSINESS_DISCOVERY: 'true',
    },
  });
  discovery.ctx.images.warm = () => Promise.resolve();
  const session = await discovery.login();

  await discovery.api(
    'POST', '/api/instagram/connections',
    { destinationId: 'destination-mybusiness', accessToken: 'ig-token' },
    session.token
  );

  instagram.requests.length = 0;
  const { status, body } = await discovery.api(
    'POST', '/api/instagram/fetch',
    { destinationId: 'destination-mybusiness', username: '@nasa', startDate: '2026-03-01', endDate: '2026-03-31' },
    session.token
  );
  assert.equal(status, 200);
  assert.equal(body.username, 'nasa');
  assert.deepEqual(body.posts.map((post) => post.id), ['9']);
  assert.match(
    instagram.requests.at(-1).query.fields,
    /^business_discovery\.username\(nasa\)\{media\.limit\(50\)\{id,caption/
  );

  await discovery.close();
});

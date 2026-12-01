const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { startServer } = require('./helpers');
const { hashPassword } = require('../src/lib/security');
const { loadConfig } = require('../src/config');

let server;
let admin;

before(async () => {
  server = await startServer();
});

after(() => server.close());

test('configuration refuses weak or missing secrets', () => {
  assert.throws(() => loadConfig({ JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(
    () => loadConfig({ JWT_SECRET: 'x'.repeat(40), TOKEN_ENCRYPTION_KEY: 'nope' }),
    /TOKEN_ENCRYPTION_KEY/
  );
});

test('the administrator comes from the configuration, not from who signs up first', async () => {
  const empty = await startServer({ env: { ADMIN_EMAIL: '', ADMIN_PASSWORD: '' } });

  const config = await empty.api('GET', '/api/auth/config');
  assert.equal(config.body.needsSetup, true);

  const refused = await empty.api('POST', '/api/auth/register', {
    email: 'first@example.com',
    password: 'first-password',
  });
  assert.equal(refused.status, 403);
  assert.match(refused.body.message, /no administrator/);
  await empty.close();

  assert.equal((await server.api('GET', '/api/auth/config')).body.needsSetup, false);
  admin = await server.login();
  assert.equal(admin.user.role, 'admin');
  assert.equal(admin.user.email, 'meg@example.com');
  assert.equal(admin.user.passwordHash, undefined);
});

test('the configured administrator is restored if demoted or deactivated', async () => {
  const { ensureAdmin } = require('../src/lib/bootstrap');
  const usersFile = path.join(server.dataDirectory, 'users.json');
  const users = JSON.parse(fs.readFileSync(usersFile, 'utf8'));
  users[0].role = 'user';
  users[0].active = false;
  fs.writeFileSync(usersFile, JSON.stringify(users));

  assert.equal(await ensureAdmin(server.ctx), 'promoted');
  assert.equal(await ensureAdmin(server.ctx), 'present');
  admin = await server.login();
  assert.equal(admin.user.role, 'admin');
});

test('registration validates email and password', async () => {
  const badEmail = await server.api('POST', '/api/auth/register', {
    email: 'not-an-email',
    password: 'long-enough-password',
  });
  assert.equal(badEmail.status, 400);

  const shortPassword = await server.api('POST', '/api/auth/register', {
    email: 'new@example.com',
    password: 'short',
  });
  assert.equal(shortPassword.status, 400);
});

test('duplicate emails are rejected', async () => {
  const { status } = await server.api('POST', '/api/auth/register', {
    email: 'meg@example.com',
    password: 'another password',
  });
  assert.equal(status, 409);
});

test('later sign-ups wait for approval and cannot sign in until approved', async () => {
  const registered = await server.api('POST', '/api/auth/register', {
    name: 'Sam',
    email: 'sam@example.com',
    password: 'sam-password-1',
  });
  assert.equal(registered.status, 202);
  assert.equal(registered.body.pending, true);
  assert.equal(registered.body.token, undefined);

  const blocked = await server.api('POST', '/api/auth/login', {
    email: 'sam@example.com',
    password: 'sam-password-1',
  });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.message, /approval/);

  const list = await server.api('GET', '/api/admin/users', undefined, admin.token);
  const sam = list.body.users.find((user) => user.email === 'sam@example.com');
  assert.equal(sam.pendingApproval, true);

  const approved = await server.api(
    'PATCH', `/api/admin/users/${sam.id}`, { active: true }, admin.token
  );
  assert.equal(approved.body.user.pendingApproval, false);

  const allowed = await server.api('POST', '/api/auth/login', {
    email: 'SAM@example.com',
    password: 'sam-password-1',
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.user.role, 'user');
});

test('sign-in fails the same way for a wrong password and an unknown email', async () => {
  const wrong = await server.api('POST', '/api/auth/login', {
    email: 'meg@example.com',
    password: 'wrong password',
  });
  const unknown = await server.api('POST', '/api/auth/login', {
    email: 'nobody@example.com',
    password: 'wrong password',
  });

  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.message, unknown.body.message);
});

test('protected routes require a valid session', async () => {
  assert.equal((await server.api('GET', '/api/auth/me')).status, 401);
  assert.equal(
    (await server.api('GET', '/api/auth/me', undefined, 'a.b.c')).status,
    401
  );
  const me = await server.api('GET', '/api/auth/me', undefined, admin.token);
  assert.equal(me.body.user.email, 'meg@example.com');
});

test('changing the password signs out older sessions', async () => {
  const login = await server.api('POST', '/api/auth/login', {
    email: 'sam@example.com',
    password: 'sam-password-1',
  });
  const oldToken = login.body.token;

  const wrong = await server.api(
    'POST', '/api/auth/change-password',
    { currentPassword: 'nope', newPassword: 'sam-password-2' },
    oldToken
  );
  assert.equal(wrong.status, 403);

  const changed = await server.api(
    'POST', '/api/auth/change-password',
    { currentPassword: 'sam-password-1', newPassword: 'sam-password-2' },
    oldToken
  );
  assert.equal(changed.status, 200);

  assert.equal(
    (await server.api('GET', '/api/auth/me', undefined, oldToken)).status,
    401
  );
  assert.equal(
    (await server.api('GET', '/api/auth/me', undefined, changed.body.token)).status,
    200
  );
});

test('changing email requires the current password', async () => {
  const refused = await server.api(
    'PATCH', '/api/auth/me', { email: 'meg2@example.com' }, admin.token
  );
  assert.equal(refused.status, 403);

  const renamed = await server.api(
    'PATCH', '/api/auth/me', { name: 'Meg W.' }, admin.token
  );
  assert.equal(renamed.body.user.name, 'Meg W.');
});

test('an administrator reset link sets a new password exactly once', async () => {
  const list = await server.api('GET', '/api/admin/users', undefined, admin.token);
  const sam = list.body.users.find((user) => user.email === 'sam@example.com');

  const link = await server.api(
    'POST', `/api/admin/users/${sam.id}/reset-link`, {}, admin.token
  );
  const token = new URL(link.body.url.replace('/#/', '/')).searchParams.get('token');
  assert.ok(token);

  const reset = await server.api('POST', '/api/auth/reset-password', {
    token,
    password: 'sam-password-3',
  });
  assert.equal(reset.status, 200);

  const reused = await server.api('POST', '/api/auth/reset-password', {
    token,
    password: 'sam-password-4',
  });
  assert.equal(reused.status, 400);

  const login = await server.api('POST', '/api/auth/login', {
    email: 'sam@example.com',
    password: 'sam-password-3',
  });
  assert.equal(login.status, 200);
});

test('forgot-password never reveals whether an email is registered', async () => {
  const known = await server.api('POST', '/api/auth/forgot-password', {
    email: 'meg@example.com',
  });
  const unknown = await server.api('POST', '/api/auth/forgot-password', {
    email: 'nobody@example.com',
  });
  assert.deepEqual(known.body, unknown.body);
});

test('a username-only account from the old version can add an email', async () => {
  const usersFile = path.join(server.dataDirectory, 'users.json');
  const users = JSON.parse(fs.readFileSync(usersFile, 'utf8'));

  users.push({
    id: '11111111-1111-4111-8111-111111111111',
    username: 'olduser',
    ...(await hashPassword('old-password')),
    role: 'user',
    active: true,
    createdAt: new Date().toISOString(),
    apify: { mode: 'shared', encryptedToken: null, username: null },
  });
  fs.writeFileSync(usersFile, JSON.stringify(users));

  const wrong = await server.api('POST', '/api/auth/upgrade-legacy', {
    username: 'olduser',
    password: 'bad',
    email: 'old@example.com',
  });
  assert.equal(wrong.status, 401);

  const taken = await server.api('POST', '/api/auth/upgrade-legacy', {
    username: 'olduser',
    password: 'old-password',
    email: 'meg@example.com',
  });
  assert.equal(taken.status, 409);

  const upgraded = await server.api('POST', '/api/auth/upgrade-legacy', {
    username: 'olduser',
    password: 'old-password',
    email: 'old@example.com',
  });
  assert.equal(upgraded.status, 200);
  assert.equal(upgraded.body.user.email, 'old@example.com');
  assert.equal(upgraded.body.user.legacyUsername, null);

  const login = await server.api('POST', '/api/auth/login', {
    email: 'old@example.com',
    password: 'old-password',
  });
  assert.equal(login.status, 200);
});

test('administrator safeguards', async () => {
  const sam = await server.api('POST', '/api/auth/login', {
    email: 'sam@example.com',
    password: 'sam-password-3',
  });

  // Ordinary users cannot reach admin routes.
  assert.equal(
    (await server.api('GET', '/api/admin/users', undefined, sam.body.token)).status,
    403
  );

  // The only administrator cannot lock themselves out.
  const self = admin.user.id;
  assert.equal(
    (await server.api('PATCH', `/api/admin/users/${self}`, { active: false }, admin.token)).status,
    400
  );
  assert.equal(
    (await server.api('PATCH', `/api/admin/users/${self}`, { role: 'user' }, admin.token)).status,
    400
  );
  assert.equal(
    (await server.api('DELETE', `/api/admin/users/${self}`, undefined, admin.token)).status,
    400
  );

  // Deactivating a user ends their session at once.
  await server.api(
    'PATCH', `/api/admin/users/${sam.body.user.id}`, { active: false }, admin.token
  );
  assert.equal(
    (await server.api('GET', '/api/auth/me', undefined, sam.body.token)).status,
    401
  );
});

test('administrators can create accounts and close registration', async () => {
  const created = await server.api(
    'POST', '/api/admin/users',
    { name: 'Ada', email: 'ada@example.com' },
    admin.token
  );
  assert.equal(created.status, 201);
  assert.ok(created.body.temporaryPassword.length >= 12);
  assert.equal(created.body.user.mustChangePassword, true);

  const login = await server.api('POST', '/api/auth/login', {
    email: 'ada@example.com',
    password: created.body.temporaryPassword,
  });
  assert.equal(login.status, 200);

  await server.api(
    'PATCH', '/api/admin/settings', { registrationMode: 'closed' }, admin.token
  );
  const refused = await server.api('POST', '/api/auth/register', {
    email: 'late@example.com',
    password: 'late-password',
  });
  assert.equal(refused.status, 403);

  const removed = await server.api(
    'DELETE', `/api/admin/users/${created.body.user.id}`, undefined, admin.token
  );
  assert.equal(removed.status, 200);
});

test('unknown routes return JSON 404', async () => {
  const { status, body } = await server.api('GET', '/nope');
  assert.equal(status, 404);
  assert.equal(body.success, false);
});

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { startServer, startFakeService, TINY_JPEG } = require('./helpers');

let server;
let instagram;
let token;
let userId;

const scraped = [];
const fakeApify = {
  verify: async (apifyToken) => {
    if (apifyToken !== 'good-token') throw new Error('bad token');
    return { username: 'apify-meg' };
  },
  scrapeProfile: async (apifyToken, options) => {
    scraped.push(options);
    return [
      { id: '1', shortCode: 'AAA', timestamp: '2026-03-10T10:00:00.000Z', caption: 'in range', displayUrl: 'https://x.cdninstagram.com/a.jpg', type: 'Image' },
      { id: '2', shortCode: 'BBB', timestamp: '2026-01-01T10:00:00.000Z', caption: 'too old', displayUrl: 'https://x.cdninstagram.com/b.jpg' },
      { id: '3', shortCode: 'CCC', timestamp: '2026-03-12T10:00:00.000Z', images: ['https://x.cdninstagram.com/c1.jpg', 'https://x.cdninstagram.com/c2.jpg'], type: 'Sidecar' },
      { error: 'not_found' },
    ];
  },
};

before(async () => {
  instagram = await startFakeService((request) => {
    if (request.path === '/me') {
      return request.query.access_token === 'ig-token'
        ? { body: { user_id: '999', username: 'mybusiness' } }
        : { status: 400, body: { error: { message: 'Invalid OAuth access token' } } };
    }
    if (request.method === 'POST' && request.path === '/999/media') {
      return { body: { id: request.form.media_type === 'CAROUSEL' ? 'carousel-1' : `container-${Math.random()}` } };
    }
    if (request.method === 'POST' && request.path === '/999/media_publish') {
      return { body: { id: 'media-1' } };
    }
    if (request.path === '/media-1') {
      return { body: { permalink: 'https://www.instagram.com/p/XYZ/' } };
    }
    return { body: { status_code: 'FINISHED' } };
  });

  server = await startServer({
    env: {
      PUBLIC_BASE_URL: 'https://api.example.com',
      INSTAGRAM_GRAPH_URL: instagram.url,
    },
    overrides: { apify: fakeApify },
  });
  server.ctx.images.warm = () => Promise.resolve();

  const registered = await server.api('POST', '/api/auth/register', {
    email: 'meg@example.com',
    password: 'correct horse battery',
  });
  token = registered.body.token;
  userId = registered.body.user.id;
});

after(async () => {
  await server.close();
  await instagram.close();
});

test('a new workspace starts empty at revision 0', async () => {
  const { body } = await server.api('GET', '/api/workspace', undefined, token);
  assert.equal(body.revision, 0);
  assert.deepEqual(body.workspace.folders, []);
});

test('saving bumps the revision and stale saves are refused', async () => {
  const workspace = { folders: [{ id: 'f1', name: 'Clients' }] };

  const first = await server.api(
    'PUT', '/api/workspace', { workspace, baseRevision: 0 }, token
  );
  assert.equal(first.body.revision, 1);

  const stale = await server.api(
    'PUT', '/api/workspace',
    { workspace: { folders: [] }, baseRevision: 0 },
    token
  );
  assert.equal(stale.status, 409);
  assert.equal(stale.body.revision, 1);

  const loaded = await server.api('GET', '/api/workspace', undefined, token);
  assert.equal(loaded.body.workspace.folders[0].name, 'Clients');
});

test('malformed workspaces are rejected and unknown keys are dropped', async () => {
  const notList = await server.api(
    'PUT', '/api/workspace', { workspace: { posts: 'nope' } }, token
  );
  assert.equal(notList.status, 400);

  const noId = await server.api(
    'PUT', '/api/workspace', { workspace: { posts: [{ caption: 'x' }] } }, token
  );
  assert.equal(noId.status, 400);

  await server.api(
    'PUT', '/api/workspace',
    { workspace: { folders: [], hacked: true }, force: true },
    token
  );
  const loaded = await server.api('GET', '/api/workspace', undefined, token);
  assert.equal(loaded.body.workspace.hacked, undefined);
});

test('workspaces are private to each user', async () => {
  await server.api(
    'PATCH', '/api/admin/settings', { registrationMode: 'open' }, token
  );
  const other = await server.api('POST', '/api/auth/register', {
    email: 'other@example.com',
    password: 'other-password',
  });

  await server.api(
    'PUT', '/api/workspace',
    { workspace: { folders: [{ id: 'secret', name: 'Mine' }] }, force: true },
    token
  );
  const theirs = await server.api(
    'GET', '/api/workspace', undefined, other.body.token
  );
  assert.deepEqual(theirs.body.workspace.folders, []);
});

test('edited images are stored as files and unreferenced ones are cleaned up', async () => {
  const upload = (body) =>
    fetch(`${server.base}/api/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
      body,
    });

  const rejected = await upload(Buffer.from('<script>alert(1)</script>'));
  assert.equal(rejected.status, 415);

  const anonymous = await fetch(`${server.base}/api/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: TINY_JPEG,
  });
  assert.equal(anonymous.status, 401);

  const kept = await (await upload(TINY_JPEG)).json();
  const orphan = await (await upload(TINY_JPEG)).json();
  assert.match(kept.path, new RegExp(`^/api/media/${userId}/[a-f0-9]{32}\\.jpg$`));

  const served = await fetch(`${server.base}${kept.path}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/jpeg');
  assert.equal(Buffer.from(await served.arrayBuffer()).length, TINY_JPEG.length);

  // Make the orphan look old, then save a workspace that only uses `kept`.
  const mediaDirectory = path.join(server.dataDirectory, 'users', userId, 'media');
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const name of fs.readdirSync(mediaDirectory)) {
    fs.utimesSync(path.join(mediaDirectory, name), old, old);
  }

  await server.api(
    'PUT', '/api/workspace',
    { workspace: { drafts: [{ id: 'd1', images: [kept.path] }] }, force: true },
    token
  );
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal((await fetch(`${server.base}${kept.path}`)).status, 200);
  assert.equal((await fetch(`${server.base}${orphan.path}`)).status, 404);
});

test('the image proxy only serves Instagram hosts', async () => {
  const evil = await fetch(
    `${server.base}/api/image?url=${encodeURIComponent('https://evil.example.com/a.jpg')}`
  );
  assert.equal(evil.status, 403);

  const insecure = await fetch(
    `${server.base}/api/image?url=${encodeURIComponent('http://x.cdninstagram.com/a.jpg')}`
  );
  assert.equal(insecure.status, 403);

  const traversal = await fetch(`${server.base}/api/media/${userId}/..%2Fworkspace.json`);
  assert.equal(traversal.status, 404);
});

test('Apify tokens are verified before they are saved', async () => {
  const bad = await server.api(
    'POST', '/api/apify/individual-token', { token: 'bad-token' }, token
  );
  assert.equal(bad.status, 400);

  const noToken = await server.api(
    'POST', '/api/posts',
    { username: 'someone', startDate: '2026-03-01', endDate: '2026-03-31' },
    token
  );
  assert.equal(noToken.status, 400);
  assert.match(noToken.body.message, /No Apify token/);

  const good = await server.api(
    'POST', '/api/apify/individual-token', { token: 'good-token' }, token
  );
  assert.equal(good.body.username, 'apify-meg');

  await server.api('POST', '/api/apify/mode', { mode: 'individual' }, token);
  const status = await server.api('GET', '/api/apify/status', undefined, token);
  assert.equal(status.body.mode, 'individual');
  assert.equal(status.body.selectedAvailable, true);

  // The token itself is never stored or returned in clear text.
  const usersFile = fs.readFileSync(
    path.join(server.dataDirectory, 'users.json'), 'utf8'
  );
  assert.equal(usersFile.includes('good-token'), false);
});

test('fetching posts validates input and keeps only the chosen date range', async () => {
  const invalid = await server.api(
    'POST', '/api/posts',
    { username: 'bad name!', startDate: '2026-03-01', endDate: '2026-03-31' },
    token
  );
  assert.equal(invalid.status, 400);

  const backwards = await server.api(
    'POST', '/api/posts',
    { username: 'someone', startDate: '2026-04-01', endDate: '2026-03-01' },
    token
  );
  assert.equal(backwards.status, 400);

  const { body } = await server.api(
    'POST', '/api/posts',
    { username: '@Some.One', startDate: '2026-03-01', endDate: '2026-03-31', limit: 99999 },
    token
  );
  assert.equal(body.totalPosts, 2);
  assert.equal(body.totalImages, 3);
  assert.equal(body.sourceAccountId, 'some.one');
  assert.deepEqual(body.posts.map((post) => post.shortCode), ['AAA', 'CCC']);
  assert.equal(scraped.at(-1).limit, server.config.scrapeMaxPosts);
});

test('Instagram: connect, publish a single image and a carousel', async () => {
  const badToken = await server.api(
    'POST', '/api/instagram/connections',
    { destinationId: 'destination-mybusiness', accessToken: 'wrong' },
    token
  );
  assert.equal(badToken.status, 502);
  assert.match(badToken.body.message, /Invalid OAuth/);

  const connected = await server.api(
    'POST', '/api/instagram/connections',
    { destinationId: 'destination-mybusiness', accessToken: 'ig-token' },
    token
  );
  assert.equal(connected.status, 201);
  assert.equal(connected.body.connection.username, 'mybusiness');
  assert.equal(connected.body.connection.encryptedToken, undefined);

  const upload = async () =>
    (await (await fetch(`${server.base}/api/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
      body: TINY_JPEG,
    })).json()).path;

  const one = await upload();
  const two = await upload();

  const unconnected = await server.api(
    'POST', '/api/instagram/publish',
    { destinationId: 'destination-other', draftId: 'd1', images: [one] },
    token
  );
  assert.equal(unconnected.status, 400);

  instagram.requests.length = 0;
  const single = await server.api(
    'POST', '/api/instagram/publish',
    { destinationId: 'destination-mybusiness', draftId: 'd1', caption: 'Hello', images: [one] },
    token
  );
  assert.equal(single.status, 200);
  assert.equal(single.body.permalink, 'https://www.instagram.com/p/XYZ/');

  const container = instagram.requests.find((request) => request.path === '/999/media');
  assert.equal(container.form.image_url, `https://api.example.com${one}`);
  assert.equal(container.form.caption, 'Hello');

  instagram.requests.length = 0;
  const carousel = await server.api(
    'POST', '/api/instagram/publish',
    { destinationId: 'destination-mybusiness', draftId: 'd2', caption: 'Two', images: [one, two] },
    token
  );
  assert.equal(carousel.status, 200);

  const creates = instagram.requests.filter((request) => request.path === '/999/media');
  assert.equal(creates.length, 3);
  assert.equal(creates[0].form.is_carousel_item, 'true');
  assert.equal(creates[2].form.media_type, 'CAROUSEL');
  assert.equal(creates[2].form.children.split(',').length, 2);
  assert.equal(
    instagram.requests.find((request) => request.path === '/999/media_publish')
      .form.creation_id,
    'carousel-1'
  );

  const history = await server.api('GET', '/api/instagram/history', undefined, token);
  assert.equal(history.body.history.length, 2);

  // Another user's upload cannot be published from this account.
  const foreign = await server.api(
    'POST', '/api/instagram/publish',
    {
      destinationId: 'destination-mybusiness',
      draftId: 'd3',
      images: ['/api/media/22222222-2222-4222-8222-222222222222/' + 'a'.repeat(32) + '.jpg'],
    },
    token
  );
  assert.equal(foreign.status, 400);
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');
const { ensureAdmin } = require('../src/lib/bootstrap');

const ADMIN = { email: 'meg@example.com', password: 'correct horse battery' };

/** Starts the API on a random port with a throw-away data directory. */
async function startServer({ env = {}, overrides = {} } = {}) {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'instavault-'));

  const config = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-that-is-long-enough-for-validation',
    TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
    DATA_DIR: dataDirectory,
    REGISTRATION_MODE: 'approval',
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    ADMIN_NAME: 'Meg',
    ...env,
  });

  const { app, ctx } = createApp(config, overrides);
  await ctx.storage.ensureDirectories();
  await ensureAdmin(ctx);

  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  /** JSON request helper: api('POST', '/api/x', body, token). */
  async function api(method, route, body, token) {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      body: await response.json().catch(() => ({})),
    };
  }

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDirectory, { recursive: true, force: true });
  }

  /** Signs in and returns `{ token, user }`. */
  async function login(credentials = ADMIN) {
    return (await api('POST', '/api/auth/login', credentials)).body;
  }

  return { api, login, base, ctx, config, dataDirectory, close };
}

/** Minimal stand-in for another HTTP service (used to fake Instagram). */
async function startFakeService(handler) {
  const requests = [];

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://fake');
      const request = {
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        form: Object.fromEntries(new URLSearchParams(raw)),
      };
      requests.push(request);
      const { status = 200, body } = handler(request);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// Smallest valid JPEG header followed by filler; enough for type sniffing.
const TINY_JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(64, 1),
]);

module.exports = { startServer, startFakeService, TINY_JPEG, ADMIN };

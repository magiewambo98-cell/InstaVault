const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const { createStorage } = require('./lib/storage');
const { createVault, createSessions } = require('./lib/security');
const { createUserStore } = require('./lib/users');
const { createMailer } = require('./lib/mailer');
const { createApify } = require('./lib/apify');
const { createImages } = require('./lib/images');
const { createGraph } = require('./lib/graph');
const { HttpError } = require('./lib/http');
const { createAuthMiddleware } = require('./middleware/auth');

const { authRoutes } = require('./routes/auth');
const { adminRoutes } = require('./routes/admin');
const { apifyRoutes } = require('./routes/apify');
const { mediaRoutes } = require('./routes/media');
const { workspaceRoutes } = require('./routes/workspace');
const { instagramRoutes } = require('./routes/instagram');
const { taskRoutes } = require('./routes/tasks');

const { version } = require('../package.json');

/**
 * Builds the Express app. `overrides` lets tests swap external
 * services (Apify, email) for fakes.
 */
function createApp(config, overrides = {}) {
  const storage = createStorage(config.dataDirectory);
  const users = createUserStore(storage);

  const settings = {
    read: () => storage.readJson(storage.paths.settings, {}),
    mutate: (change) =>
      storage.withLock('settings', async () => {
        const current = await storage.readJson(storage.paths.settings, {});
        await change(current);
        await storage.writeJson(storage.paths.settings, current);
      }),
    registrationMode: async () =>
      (await settings.read()).registrationMode ||
      config.defaultRegistrationMode,
  };

  const sessions = createSessions(config.jwtSecret, config.sessionDays);

  const ctx = {
    config,
    storage,
    users,
    settings,
    sessions,
    vault: createVault(config.encryptionKey),
    mailer: createMailer(config),
    apify: createApify(config),
    images: createImages({ config, storage }),
    graph: createGraph(config),
    auth: createAuthMiddleware({ sessions, users }),
    ...overrides,
  };

  const app = express();

  // Render, Railway, Fly and similar hosts sit behind one proxy.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({
    // This server only returns JSON and images; the frontend sets its own policy.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));

  app.use(cors({
    origin(origin, callback) {
      // No Origin header: same-origin requests, curl, and Instagram
      // downloading images for publishing.
      if (!origin || config.allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new HttpError(403, 'Origin not allowed by CORS.'));
    },
  }));

  // Workspaces can be large; everything else is small JSON.
  app.use('/api/workspace', express.json({ limit: '50mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => {
    if (req.body === undefined) req.body = {};
    next();
  });

  app.get('/', (req, res) => {
    res.json({ name: 'InstaVault API', version, status: 'OK' });
  });

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'OK',
      version,
      emailDelivery: Boolean(ctx.mailer),
      publishingReady: /^https:\/\//.test(config.publicBaseUrl),
    });
  });

  // Public routes first, then routers that require a session.
  app.use('/api/auth', authRoutes(ctx));
  app.use('/api', mediaRoutes(ctx));
  app.use('/api/workspace', workspaceRoutes(ctx));
  app.use('/api/instagram', instagramRoutes(ctx));
  app.use('/api/tasks', taskRoutes(ctx));
  app.use('/api/admin', adminRoutes(ctx));
  app.use('/api', apifyRoutes(ctx));

  app.use((req, res) => {
    res.status(404).json({ success: false, message: 'Not found.' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error instanceof HttpError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
        ...error.extra,
      });
    }

    if (error.type === 'entity.too.large') {
      return res.status(413).json({
        success: false,
        message: 'That upload is too large.',
      });
    }

    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({
        success: false,
        message: 'The request body is not valid JSON.',
      });
    }

    console.error(`${req.method} ${req.path} failed:`, error);
    return res.status(500).json({
      success: false,
      message: 'Something went wrong on the server. Please try again.',
    });
  });

  return { app, ctx };
}

module.exports = { createApp };

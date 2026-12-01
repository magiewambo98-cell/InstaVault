const express = require('express');
const { HttpError, badRequest, rateLimit } = require('../lib/http');
const { normalisePost } = require('../lib/apify');

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function apifyRoutes(ctx) {
  const { config, users, settings, vault, apify, auth, images } = ctx;
  const router = express.Router();

  router.use(auth.requireAuth);

  async function sharedToken() {
    const saved = (await settings.read()).sharedApifyToken;
    return saved ? vault.decrypt(saved) : config.apifyToken || null;
  }

  async function selectedToken(user) {
    if (user.apify?.mode === 'individual') {
      return vault.decrypt(user.apify.encryptedToken);
    }
    return sharedToken();
  }

  async function verifyOrExplain(token) {
    if (!token) throw badRequest('Enter an Apify API token.');
    try {
      return await apify.verify(token);
    } catch (error) {
      console.error('Apify verification failed:', error.message);
      throw badRequest('Apify rejected this token. Check it and try again.');
    }
  }

  const updateApify = (userId, changes) =>
    users.mutate((all) => {
      const user = all.find((item) => item.id === userId);
      user.apify = { mode: 'shared', ...user.apify, ...changes };
      return user;
    });

  router.get('/apify/status', async (req, res) => {
    const saved = await settings.read();
    const shared = Boolean(await sharedToken());
    const individual = Boolean(req.user.apify?.encryptedToken);
    const mode = req.user.apify?.mode || 'shared';

    res.json({
      success: true,
      mode,
      sharedAvailable: shared,
      sharedUsername:
        saved.sharedApifyUsername ||
        (shared ? 'Configured on the server' : null),
      individualAvailable: individual,
      individualUsername: req.user.apify?.username || null,
      selectedAvailable: mode === 'individual' ? individual : shared,
    });
  });

  router.post('/apify/mode', async (req, res) => {
    const { mode } = req.body;

    if (!['shared', 'individual'].includes(mode)) {
      throw badRequest('Choose shared or individual.');
    }
    if (mode === 'individual' && !req.user.apify?.encryptedToken) {
      throw badRequest('Add and verify your own Apify token first.');
    }

    await updateApify(req.user.id, { mode });
    res.json({
      success: true,
      mode,
      message:
        mode === 'shared'
          ? 'Now using the shared Apify account.'
          : 'Now using your own Apify account.',
    });
  });

  router.post('/apify/individual-token', async (req, res) => {
    const token = String(req.body.token || '').trim();
    const account = await verifyOrExplain(token);

    await updateApify(req.user.id, {
      encryptedToken: vault.encrypt(token),
      username: account.username,
    });

    res.json({
      success: true,
      username: account.username,
      message: `Your Apify account (${account.username}) was verified and saved.`,
    });
  });

  router.delete('/apify/individual-token', async (req, res) => {
    await updateApify(req.user.id, {
      mode: 'shared',
      encryptedToken: null,
      username: null,
    });
    res.json({ success: true, message: 'Your Apify token was removed.' });
  });

  router.post('/apify/test', async (req, res) => {
    const token = await selectedToken(req.user);
    if (!token) {
      throw badRequest('No Apify token is set up for the selected account.');
    }
    const account = await verifyOrExplain(token);
    res.json({
      success: true,
      username: account.username,
      message: `Connected to Apify as ${account.username}.`,
    });
  });

  router.post(
    '/admin/shared-apify-token',
    auth.requireAdmin,
    async (req, res) => {
      const token = String(req.body.token || '').trim();
      const account = await verifyOrExplain(token);

      await settings.mutate((current) => {
        current.sharedApifyToken = vault.encrypt(token);
        current.sharedApifyUsername = account.username;
      });

      res.json({
        success: true,
        username: account.username,
        message: `Shared Apify account (${account.username}) was verified and saved.`,
      });
    }
  );

  router.delete(
    '/admin/shared-apify-token',
    auth.requireAdmin,
    async (req, res) => {
      await settings.mutate((current) => {
        delete current.sharedApifyToken;
        delete current.sharedApifyUsername;
      });
      res.json({ success: true, message: 'Shared Apify token removed.' });
    }
  );

  // ---------------------------------------------------------------
  // Fetch posts from one Instagram profile
  // ---------------------------------------------------------------

  const scrapeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.isTest ? 1000 : 6,
    keyBy: (req) => `scrape:${req.user.id}`,
    message: 'You are fetching too quickly. Wait a minute and try again.',
  });

  const running = new Set();

  router.post('/posts', scrapeLimiter, async (req, res) => {
    const username = String(req.body.username || '').trim().replace(/^@/, '');
    const { startDate, endDate } = req.body;

    if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) {
      throw badRequest('Enter a valid Instagram username.');
    }
    if (!DATE_PATTERN.test(startDate || '') || !DATE_PATTERN.test(endDate || '')) {
      throw badRequest('Choose a start date and an end date.');
    }

    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T23:59:59.999Z`);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      throw badRequest('The start date must be on or before the end date.');
    }

    const requested = Number(req.body.limit) || 50;
    const limit = Math.max(1, Math.min(config.scrapeMaxPosts, Math.floor(requested)));

    const token = await selectedToken(req.user);
    if (!token) {
      throw badRequest(
        'No Apify token is set up. Choose the shared account or add your own token in Settings.'
      );
    }

    if (running.has(req.user.id)) {
      throw new HttpError(
        409,
        'A fetch is already running for your account. Wait for it to finish.'
      );
    }

    running.add(req.user.id);
    let items;

    try {
      items = await apify.scrapeProfile(token, { username, startDate, limit });
    } catch (error) {
      console.error(`Scrape of @${username} failed:`, error.message);
      throw new HttpError(
        502,
        error.runStatus === 'TIMED-OUT' || error.runStatus === 'RUNNING'
          ? 'Apify took too long to respond. Try a shorter date range or fewer posts.'
          : 'Apify could not fetch this profile. Check the username, that the profile is public, and your Apify credit.'
      );
    } finally {
      running.delete(req.user.id);
    }

    const posts = items
      .filter((item) => !item.error && item.timestamp)
      .filter((item) => {
        const posted = new Date(item.timestamp);
        return posted >= start && posted <= end;
      })
      .map((item) => normalisePost(item, username))
      .filter((post) => post.id);

    // Instagram image links expire after a few days. Copy the images
    // into the local cache now so the library keeps working later.
    images.warm(posts.flatMap((post) => post.images));

    res.json({
      success: true,
      username,
      sourceAccountId: username.toLowerCase(),
      limit,
      reachedLimit: items.length >= limit,
      totalPosts: posts.length,
      totalImages: posts.reduce((sum, post) => sum + post.images.length, 0),
      posts,
    });
  });

  return router;
}

module.exports = { apifyRoutes };

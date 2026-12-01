const express = require('express');
const { HttpError, badRequest, rateLimit } = require('../lib/http');
const { MEDIA_FIELDS, normaliseMedia } = require('../lib/graph');

const MAX_CAROUSEL_IMAGES = 10;
const MAX_CAPTION_LENGTH = 2200;

/**
 * Instagram publishing through Meta's Content Publishing API.
 *
 * Flow (see docs/PUBLISHING.md):
 *   1. create a media container for every image
 *   2. for several images, create a CAROUSEL container from the children
 *   3. wait until the container is FINISHED
 *   4. publish the container
 *
 * Meta downloads each image itself, so PUBLIC_BASE_URL must be an
 * https address of this API that is reachable from the internet.
 */
function instagramRoutes(ctx) {
  const { config, storage, vault, images, auth, graph } = ctx;
  const router = express.Router();
  const { paths } = storage;

  router.use(auth.requireAuth);

  const publishingReady = /^https:\/\//.test(config.publicBaseUrl);
  const pollDelay = config.isTest ? 5 : 2000;

  const readConnections = (userId) =>
    storage.readJson(paths.instagram(userId), {});

  const describe = (destinationId, connection) => ({
    destinationId,
    username: connection.username,
    igUserId: connection.igUserId,
    connectedAt: connection.connectedAt,
  });

  router.get('/status', async (req, res) => {
    const connections = await readConnections(req.user.id);
    res.json({
      success: true,
      publishingReady,
      publicBaseUrl: config.publicBaseUrl || null,
      // Whether connected tokens can read OTHER accounts' public posts.
      canReadOtherAccounts: config.instagramDiscovery,
      connections: Object.entries(connections).map(([id, connection]) =>
        describe(id, connection)
      ),
    });
  });

  // Store an access token for one destination account. The token is
  // checked against Instagram first and encrypted before it is saved.
  router.post('/connections', async (req, res) => {
    const destinationId = String(req.body.destinationId || '').trim();
    const accessToken = String(req.body.accessToken || '').trim();
    const suppliedId = String(req.body.igUserId || '').trim();

    if (!destinationId || !accessToken) {
      throw badRequest('A destination account and an access token are required.');
    }
    if (suppliedId && !/^\d{5,25}$/.test(suppliedId)) {
      throw badRequest('The Instagram user ID should contain digits only.');
    }

    // Tokens from "Instagram Login" can describe themselves via /me.
    // Tokens from "Facebook Login" need the Instagram user ID supplied.
    const profile = suppliedId
      ? await graph('GET', `/${suppliedId}`, {
          fields: 'username',
          access_token: accessToken,
        })
      : await graph('GET', '/me', {
          fields: 'user_id,username',
          access_token: accessToken,
        });

    const connection = {
      igUserId: suppliedId || String(profile.user_id || profile.id),
      username: profile.username,
      encryptedToken: vault.encrypt(accessToken),
      connectedAt: new Date().toISOString(),
    };

    await storage.withLock(`instagram:${req.user.id}`, async () => {
      const connections = await readConnections(req.user.id);
      connections[destinationId] = connection;
      await storage.writeJson(paths.instagram(req.user.id), connections);
    });

    res.status(201).json({
      success: true,
      message: `Connected to @${connection.username}.`,
      connection: describe(destinationId, connection),
    });
  });

  router.delete('/connections/:destinationId', async (req, res) => {
    await storage.withLock(`instagram:${req.user.id}`, async () => {
      const connections = await readConnections(req.user.id);
      delete connections[req.params.destinationId];
      await storage.writeJson(paths.instagram(req.user.id), connections);
    });
    res.json({ success: true, message: 'Instagram connection removed.' });
  });


  // ---------------------------------------------------------------
  // Free alternative to scraping: read posts through Instagram's API
  // ---------------------------------------------------------------
  //
  // - a connected account's OWN posts work with any token
  // - another professional account's public posts need a Facebook
  //   Login token ("business discovery")

  const usesFacebookLogin = config.instagramDiscovery;
  const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  const fetchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.isTest ? 1000 : 10,
    keyBy: (req) => `ig-fetch:${req.user.id}`,
  });

  router.post('/fetch', fetchLimiter, async (req, res) => {
    const destinationId = String(req.body.destinationId || '');
    const { startDate, endDate } = req.body;
    const requested = String(req.body.username || '').trim().replace(/^@/, '');

    if (!DATE_PATTERN.test(startDate || '') || !DATE_PATTERN.test(endDate || '')) {
      throw badRequest('Choose a start date and an end date.');
    }
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T23:59:59.999Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      throw badRequest('The start date must be on or before the end date.');
    }
    if (requested && !/^[a-zA-Z0-9._]{1,30}$/.test(requested)) {
      throw badRequest('Enter a valid Instagram username.');
    }

    const connection = (await readConnections(req.user.id))[destinationId];
    if (!connection) {
      throw badRequest('Choose a connected Instagram account to read posts with.');
    }

    const own =
      !requested || requested.toLowerCase() === connection.username.toLowerCase();

    if (!own && !usesFacebookLogin) {
      throw badRequest(
        `This connection can only read @${connection.username}'s own posts. Reading other accounts needs a Facebook Login token (see docs/FETCHING.md).`
      );
    }

    const username = own ? connection.username : requested;
    const accessToken = vault.decrypt(connection.encryptedToken);
    const limit = Math.max(
      1,
      Math.min(config.scrapeMaxPosts, Math.floor(Number(req.body.limit) || 50))
    );

    const collected = [];
    let after = '';
    let reachedStart = false;

    // Newest first: stop at the limit or once posts are older than the range.
    while (collected.length < limit && !reachedStart) {
      const size = Math.min(50, limit - collected.length);
      let page;

      if (own) {
        page = await graph('GET', `/${connection.igUserId}/media`, {
          fields: MEDIA_FIELDS,
          limit: String(size),
          ...(after ? { after } : {}),
          access_token: accessToken,
        });
      } else {
        const cursor = after ? `.after(${after})` : '';
        const result = await graph('GET', `/${connection.igUserId}`, {
          fields: `business_discovery.username(${username}){media${cursor}.limit(${size}){${MEDIA_FIELDS}}}`,
          access_token: accessToken,
        });
        page = result.business_discovery?.media || {};
      }

      const items = page.data || [];
      for (const item of items) {
        if (new Date(item.timestamp) < start) {
          reachedStart = true;
          break;
        }
        collected.push(item);
      }

      after = page.paging?.cursors?.after || '';
      if (!items.length || !after) break;
    }

    const posts = collected
      .filter((item) => new Date(item.timestamp) <= end)
      .map((item) => normaliseMedia(item, username))
      .filter((post) => post.images.length);

    images.warm(posts.flatMap((post) => post.images));

    res.json({
      success: true,
      username,
      sourceAccountId: username.toLowerCase(),
      limit,
      reachedLimit: collected.length >= limit,
      totalPosts: posts.length,
      totalImages: posts.reduce((sum, post) => sum + post.images.length, 0),
      posts,
    });
  });

  router.get('/history', async (req, res) => {
    res.json({
      success: true,
      history: await storage.readJson(paths.publishLog(req.user.id), []),
    });
  });

  /** Turns a stored image reference into a URL Instagram can download. */
  async function publicImageUrl(userId, source) {
    const value = String(source || '');

    if (value.startsWith(`/api/media/${userId}/`)) {
      return `${config.publicBaseUrl}${value}`;
    }

    if (value.startsWith('data:image/')) {
      const buffer = Buffer.from(value.split(',')[1] || '', 'base64');
      return `${config.publicBaseUrl}${await images.saveMedia(userId, buffer)}`;
    }

    images.parseAllowed(value);
    await images.get(value); // Fails early if the Instagram link has expired.
    return `${config.publicBaseUrl}/api/image?url=${encodeURIComponent(value)}`;
  }

  async function waitUntilFinished(containerId, accessToken) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const { status_code: status } = await graph('GET', `/${containerId}`, {
        fields: 'status_code',
        access_token: accessToken,
      });

      if (status === 'FINISHED') return;
      if (status === 'ERROR' || status === 'EXPIRED') {
        throw new HttpError(
          502,
          'Instagram could not process the images. Use JPEG pictures with an aspect ratio between 4:5 and 1.91:1.'
        );
      }
      await new Promise((resolve) => setTimeout(resolve, pollDelay));
    }
    throw new HttpError(504, 'Instagram is still processing this post. Check the account in a minute before retrying.');
  }

  const publishLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.isTest ? 1000 : 10,
    keyBy: (req) => `publish:${req.user.id}`,
  });
  const publishing = new Set();

  router.post('/publish', publishLimiter, async (req, res) => {
    if (!publishingReady) {
      throw badRequest(
        'Publishing is not set up: PUBLIC_BASE_URL must be the public https address of this API.'
      );
    }

    const destinationId = String(req.body.destinationId || '');
    const draftId = String(req.body.draftId || '');
    const caption = String(req.body.caption || '');
    const sources = Array.isArray(req.body.images) ? req.body.images : [];

    if (!sources.length) throw badRequest('This post has no images.');
    if (sources.length > MAX_CAROUSEL_IMAGES) {
      throw badRequest(
        `Instagram carousels published through the API can hold ${MAX_CAROUSEL_IMAGES} images. Remove some first.`
      );
    }
    if (caption.length > MAX_CAPTION_LENGTH) {
      throw badRequest(`Captions can be up to ${MAX_CAPTION_LENGTH} characters.`);
    }

    const connection = (await readConnections(req.user.id))[destinationId];
    if (!connection) {
      throw badRequest('Connect this destination account before publishing.');
    }

    const lock = `${req.user.id}:${draftId}`;
    if (publishing.has(lock)) {
      throw new HttpError(409, 'This post is already being published.');
    }
    publishing.add(lock);

    try {
      const accessToken = vault.decrypt(connection.encryptedToken);
      const account = `/${connection.igUserId}`;

      const urls = [];
      for (const source of sources) {
        urls.push(await publicImageUrl(req.user.id, source));
      }

      let containerId;

      if (urls.length === 1) {
        ({ id: containerId } = await graph('POST', `${account}/media`, {
          image_url: urls[0],
          caption,
          access_token: accessToken,
        }));
      } else {
        const children = [];
        for (const url of urls) {
          const child = await graph('POST', `${account}/media`, {
            image_url: url,
            is_carousel_item: 'true',
            access_token: accessToken,
          });
          children.push(child.id);
        }
        ({ id: containerId } = await graph('POST', `${account}/media`, {
          media_type: 'CAROUSEL',
          children: children.join(','),
          caption,
          access_token: accessToken,
        }));
      }

      await waitUntilFinished(containerId, accessToken);

      const { id: mediaId } = await graph('POST', `${account}/media_publish`, {
        creation_id: containerId,
        access_token: accessToken,
      });

      // The post is live at this point; a missing permalink is not an error.
      const { permalink = '' } = await graph('GET', `/${mediaId}`, {
        fields: 'permalink',
        access_token: accessToken,
      }).catch(() => ({}));

      const entry = {
        draftId,
        destinationId,
        username: connection.username,
        mediaId,
        permalink,
        imageCount: urls.length,
        publishedAt: new Date().toISOString(),
      };

      await storage.withLock(`publish-log:${req.user.id}`, async () => {
        const log = await storage.readJson(paths.publishLog(req.user.id), []);
        log.unshift(entry);
        await storage.writeJson(paths.publishLog(req.user.id), log.slice(0, 500));
      });

      res.json({
        success: true,
        message: `Published to @${connection.username}.`,
        ...entry,
      });
    } finally {
      publishing.delete(lock);
    }
  });

  return router;
}

module.exports = { instagramRoutes };

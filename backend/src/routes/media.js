const express = require('express');
const fs = require('fs');
const { HttpError, rateLimit } = require('../lib/http');

function mediaRoutes(ctx) {
  const { config, images, auth } = ctx;
  const router = express.Router();

  // <img> tags cannot send an Authorization header, so image reads are
  // public. They are protected by a host allow-list (proxy) and by
  // unguessable 128-bit file names (uploads), plus a rate limit.
  const readLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.isTest ? 100000 : 600,
  });

  function send(res, { file, contentType }, cacheControl) {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    fs.createReadStream(file)
      .on('error', () => {
        if (!res.headersSent) res.status(404);
        res.end();
      })
      .pipe(res);
  }

  router.get('/image', readLimiter, async (req, res) => {
    if (!req.query.url) throw new HttpError(400, 'Image URL is required.');
    send(res, await images.get(req.query.url), 'public, max-age=86400');
  });

  router.get('/media/:userId/:name', readLimiter, async (req, res) => {
    const found = images.mediaFile(req.params.userId, req.params.name);
    await fs.promises.access(found.file).catch(() => {
      throw new HttpError(404, 'Image not found.');
    });
    send(res, found, 'public, max-age=31536000, immutable');
  });

  router.post(
    '/media',
    auth.requireAuth,
    express.raw({ type: () => true, limit: '15mb' }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length) {
        throw new HttpError(400, 'Send the image as the request body.');
      }
      res.status(201).json({
        success: true,
        path: await images.saveMedia(req.user.id, req.body),
      });
    }
  );

  return router;
}

module.exports = { mediaRoutes };

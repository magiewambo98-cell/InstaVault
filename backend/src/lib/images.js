const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { HttpError } = require('./http');
const { sha256 } = require('./security');

const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
};
const CONTENT_TYPES = Object.fromEntries(
  Object.entries(EXTENSIONS).map(([type, extension]) => [extension, type])
);

const MAX_REMOTE_BYTES = 25 * 1024 * 1024;

/** Identifies an uploaded image from its first bytes; never trust the header. */
function sniffImage(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  )) {
    return 'png';
  }
  if (
    buffer.length > 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function createImages({ config, storage }) {
  const cacheDirectory = storage.paths.imageCache;
  const inFlight = new Map();

  function parseAllowed(value) {
    let url;
    try {
      url = new URL(String(value));
    } catch {
      throw new HttpError(400, 'Invalid image URL.');
    }

    const host = url.hostname.toLowerCase();
    const allowed =
      host.endsWith('.cdninstagram.com') || host.endsWith('.fbcdn.net');

    if (url.protocol !== 'https:' || !allowed) {
      throw new HttpError(403, 'This image host is not allowed.');
    }
    return url;
  }

  // The path identifies the picture; the query string only carries a
  // short-lived signature (and `stp`, which selects the size).
  const cacheKey = (url) =>
    sha256(`${url.pathname}|${url.searchParams.get('stp') || ''}`);

  async function findCached(key) {
    for (const extension of Object.keys(CONTENT_TYPES)) {
      const file = path.join(cacheDirectory, `${key}.${extension}`);
      try {
        await fs.promises.access(file);
        return { file, contentType: CONTENT_TYPES[extension] };
      } catch {
        // Try the next extension.
      }
    }
    return null;
  }

  async function download(url, key) {
    let response;
    try {
      response = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
        headers: { 'User-Agent': 'Mozilla/5.0 InstaVault Image Proxy' },
      });
    } catch {
      throw new HttpError(504, 'The image host did not respond.');
    }

    if (!response.ok) {
      throw new HttpError(
        response.status === 403 || response.status === 404 ? 410 : 502,
        'This Instagram image link has expired. Fetch the post again to refresh it.'
      );
    }

    const contentType = (response.headers.get('content-type') || '')
      .split(';')[0]
      .trim();
    const extension = EXTENSIONS[contentType];
    if (!extension) {
      throw new HttpError(415, 'The requested resource is not a supported image.');
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_REMOTE_BYTES) {
      throw new HttpError(413, 'This image is too large.');
    }

    const file = path.join(cacheDirectory, `${key}.${extension}`);
    await storage.writeFileAtomic(file, buffer);
    return { file, contentType };
  }

  /** Returns a local copy of a remote Instagram image, downloading it once. */
  async function get(value) {
    const url = parseAllowed(value);
    const key = cacheKey(url);

    const cached = await findCached(key);
    if (cached) return cached;

    if (!inFlight.has(key)) {
      inFlight.set(
        key,
        download(url, key).finally(() => inFlight.delete(key))
      );
    }
    return inFlight.get(key);
  }

  /** Caches many images in the background, a few at a time. */
  function warm(urls) {
    const queue = [...new Set(urls)];
    const worker = async () => {
      while (queue.length) {
        try {
          await get(queue.shift());
        } catch {
          // A failed warm-up is retried when the image is first viewed.
        }
      }
    };
    return Promise.all(Array.from({ length: 4 }, worker));
  }

  /** Optional size cap: removes the least recently written files first. */
  async function prune() {
    if (!config.imageCacheMaxMb) return;

    const names = await fs.promises.readdir(cacheDirectory).catch(() => []);
    const files = [];
    for (const name of names) {
      const file = path.join(cacheDirectory, name);
      const stats = await fs.promises.stat(file).catch(() => null);
      if (stats?.isFile()) files.push({ file, size: stats.size, time: stats.mtimeMs });
    }

    let total = files.reduce((sum, item) => sum + item.size, 0);
    const limit = config.imageCacheMaxMb * 1024 * 1024;

    for (const item of files.sort((a, b) => a.time - b.time)) {
      if (total <= limit) break;
      await fs.promises.unlink(item.file).catch(() => {});
      total -= item.size;
    }
  }

  // -------------------------------------------------------------
  // Per-user uploads (cropped / edited pictures)
  // -------------------------------------------------------------

  async function saveMedia(userId, buffer) {
    const extension = sniffImage(buffer);
    if (!extension) {
      throw new HttpError(415, 'Only JPEG, PNG and WebP images can be saved.');
    }

    const name = `${crypto.randomBytes(16).toString('hex')}.${extension}`;
    await storage.writeFileAtomic(
      path.join(storage.paths.media(userId), name),
      buffer
    );
    return `/api/media/${userId}/${name}`;
  }

  function mediaFile(userId, name) {
    if (
      !/^[a-f0-9-]{36}$/.test(userId) ||
      !/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)
    ) {
      throw new HttpError(404, 'Image not found.');
    }
    return {
      file: path.join(storage.paths.media(userId), name),
      contentType: CONTENT_TYPES[name.split('.').pop()],
    };
  }

  /** Deletes uploads the saved workspace no longer refers to. */
  async function collectGarbage(userId, workspaceJson) {
    const directory = storage.paths.media(userId);
    const names = await fs.promises.readdir(directory).catch(() => []);
    const oneHourAgo = Date.now() - 60 * 60 * 1000;

    for (const name of names) {
      if (workspaceJson.includes(name)) continue;
      const file = path.join(directory, name);
      const stats = await fs.promises.stat(file).catch(() => null);
      // Recent files may belong to an edit that has not been saved yet.
      if (stats && stats.mtimeMs < oneHourAgo) {
        await fs.promises.unlink(file).catch(() => {});
      }
    }
  }

  return {
    parseAllowed,
    get,
    warm,
    prune,
    saveMedia,
    mediaFile,
    collectGarbage,
  };
}

module.exports = { createImages, sniffImage };

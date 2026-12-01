/** Error with an HTTP status. Thrown from routes, rendered by the error handler. */
class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const badRequest = (message, extra) => new HttpError(400, message, extra);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cleanEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw badRequest('Enter a valid email address.');
  }
  return email;
}

function cleanName(value, fallback = '') {
  const name = String(value || '').replace(/\s+/g, ' ').trim();
  if (!name) return fallback;
  if (name.length > 80) throw badRequest('Name must be 80 characters or fewer.');
  return name;
}

function cleanPassword(value, email = '') {
  const password = String(value || '');
  if (password.length < 8 || password.length > 128) {
    throw badRequest('Password must be between 8 and 128 characters.');
  }
  if (email && password.toLowerCase() === email.toLowerCase()) {
    throw badRequest('Your password cannot be the same as your email address.');
  }
  return password;
}

/**
 * In-memory fixed-window rate limiter. Good enough for a single
 * server process; swap for a shared store if you run several.
 */
function rateLimit({ windowMs, max, keyBy, message }) {
  const hits = new Map();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs);
  sweep.unref();

  return function limiter(req, res, next) {
    const key = keyBy ? keyBy(req) : req.ip;
    const now = Date.now();
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return next(new HttpError(
        429,
        message || 'Too many requests. Please wait a moment and try again.'
      ));
    }

    return next();
  };
}

module.exports = {
  HttpError,
  badRequest,
  cleanEmail,
  cleanName,
  cleanPassword,
  rateLimit,
};

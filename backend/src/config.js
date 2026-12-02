const path = require('path');

/**
 * Reads and validates every environment variable in one place.
 * Throws a readable error when a required secret is missing so the
 * server refuses to start in an unsafe state.
 */
function loadConfig(env = process.env) {
  const problems = [];

  const jwtSecret = env.JWT_SECRET || '';
  if (jwtSecret.length < 32) {
    problems.push('JWT_SECRET must be at least 32 characters.');
  }

  const encryptionKeyHex = env.TOKEN_ENCRYPTION_KEY || '';
  if (!/^[a-fA-F0-9]{64}$/.test(encryptionKeyHex)) {
    problems.push('TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.');
  }

  if (problems.length) {
    const error = new Error(
      `${problems.join(' ')} Run "npm run setup" in backend/ to generate a .env file.`
    );
    error.code = 'CONFIG_INVALID';
    throw error;
  }

  const frontendUrls = (env.FRONTEND_URL || '')
    .split(',')
    .map((url) => url.trim().replace(/\/$/, ''))
    .filter(Boolean);

  const registrationMode = ['open', 'approval', 'closed'].includes(
    env.REGISTRATION_MODE
  )
    ? env.REGISTRATION_MODE
    : 'approval';

  const number = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    port: number(env.PORT, 5000),
    host: env.IP || env.HOST || undefined,
    isProduction: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',

    jwtSecret,
    encryptionKey: Buffer.from(encryptionKeyHex, 'hex'),
    sessionDays: number(env.SESSION_DAYS, 7),

    dataDirectory: path.resolve(
      env.DATA_DIR || path.join(__dirname, '..', 'data')
    ),

    // Browser origins allowed to call the API.
    allowedOrigins: [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      ...frontendUrls,
    ],
    // Used to build links in password-reset emails.
    appUrl: (env.APP_URL || frontendUrls[0] || 'http://localhost:5173')
      .replace(/\/$/, ''),
    // Public address of THIS API. Instagram downloads images from it when publishing.
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),

    defaultRegistrationMode: registrationMode,

    apifyToken: env.APIFY_TOKEN || '',
    apifyActor: env.APIFY_ACTOR || 'apify/instagram-scraper',
    scrapeMaxPosts: number(env.SCRAPE_MAX_POSTS, 200),
    scrapeTimeoutSeconds: number(env.SCRAPE_TIMEOUT_SECONDS, 240),

    imageCacheMaxMb: number(env.IMAGE_CACHE_MAX_MB, 0),

    smtp: env.SMTP_HOST
      ? {
          host: env.SMTP_HOST,
          port: number(env.SMTP_PORT, 587),
          secure: env.SMTP_SECURE === 'true',
          user: env.SMTP_USER || '',
          pass: env.SMTP_PASS || '',
          from: env.MAIL_FROM || env.SMTP_USER || 'InstaVault <no-reply@localhost>',
        }
      : null,

    instagramGraphUrl: (
      env.INSTAGRAM_GRAPH_URL || 'https://graph.instagram.com/v26.0'
    ).replace(/\/$/, ''),
    // Reading OTHER accounts' posts ("business discovery") only exists
    // on the Facebook Login flavour of the API.
    instagramDiscovery:
      env.INSTAGRAM_BUSINESS_DISCOVERY === 'true' ||
      /graph\.facebook\.com/.test(env.INSTAGRAM_GRAPH_URL || ''),

    // The administrator account that is guaranteed to exist.
    adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    adminName: (env.ADMIN_NAME || '').trim(),
  };
}

module.exports = { loadConfig };

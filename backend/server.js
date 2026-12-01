require('dotenv').config({ quiet: true });

const { loadConfig } = require('./src/config');
const { createApp } = require('./src/app');

async function main() {
  let config;

  try {
    config = loadConfig();
  } catch (error) {
    console.error(`Configuration error: ${error.message}`);
    process.exit(1);
  }

  const { app, ctx } = createApp(config);
  await ctx.storage.ensureDirectories();

  // Keep the optional image-cache size cap enforced.
  ctx.images.prune().catch(() => {});
  setInterval(() => ctx.images.prune().catch(() => {}), 60 * 60 * 1000).unref();

  const server = app.listen(config.port, () => {
    console.log(`InstaVault API listening on port ${config.port}`);
    console.log(`Data directory: ${config.dataDirectory}`);
    console.log(`Allowed origins: ${config.allowedOrigins.join(', ')}`);
    if (!ctx.mailer) {
      console.log('Email is not configured: password reset links are logged here.');
    }
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => {
  console.error('InstaVault could not start:', error);
  process.exit(1);
});

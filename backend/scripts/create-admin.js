#!/usr/bin/env node
/**
 * Creates an administrator, or turns an existing account into one.
 *
 *   npm run create-admin -- you@example.com "a long password" "Your Name"
 *
 * Run it without arguments to be asked for each value.
 */
require('dotenv').config({ quiet: true });

const readline = require('readline/promises');
const { loadConfig } = require('../src/config');
const { createStorage } = require('../src/lib/storage');
const { createUserStore } = require('../src/lib/users');
const { ensureAdmin } = require('../src/lib/bootstrap');
const { cleanEmail, cleanPassword } = require('../src/lib/http');

async function main() {
  let [email, password, name] = process.argv.slice(2);

  if (!email || !password) {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    email = email || await prompt.question('Administrator email: ');
    password = password || await prompt.question('Password (8+ characters, visible as you type): ');
    name = name || await prompt.question('Name (optional): ');
    prompt.close();
  }

  const config = loadConfig();
  config.adminEmail = cleanEmail(email);
  config.adminPassword = cleanPassword(password, config.adminEmail);
  config.adminName = (name || '').trim();

  const storage = createStorage(config.dataDirectory);
  await storage.ensureDirectories();

  const outcome = await ensureAdmin({ config, users: createUserStore(storage) });
  console.log({
    created: `Administrator ${config.adminEmail} created. Sign in with that email and password.`,
    promoted: `${config.adminEmail} already had an account; it is now an active administrator (password unchanged).`,
    present: `${config.adminEmail} is already an administrator (password unchanged).`,
  }[outcome]);
}

main().catch((error) => {
  console.error(`Could not create the administrator: ${error.message}`);
  process.exit(1);
});

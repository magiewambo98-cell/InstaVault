#!/usr/bin/env node
/**
 * Creates backend/.env from .env.example with freshly generated
 * secrets. Does nothing if .env already exists.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const target = path.join(root, '.env');

if (fs.existsSync(target)) {
  console.log('backend/.env already exists — left unchanged.');
  process.exit(0);
}

const contents = fs
  .readFileSync(path.join(root, '.env.example'), 'utf8')
  .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`)
  .replace(
    /^TOKEN_ENCRYPTION_KEY=.*$/m,
    `TOKEN_ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}`
  );

fs.writeFileSync(target, contents, { mode: 0o600 });
console.log('Created backend/.env with new secrets.');
console.log('Keep TOKEN_ENCRYPTION_KEY safe: saved Apify and Instagram tokens cannot be read without it.');

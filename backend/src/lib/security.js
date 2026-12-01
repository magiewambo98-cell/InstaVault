const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

// ---------------------------------------------------------------
// Passwords (scrypt, per-user random salt)
// ---------------------------------------------------------------

async function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = await scrypt(password, salt, 64);
  return { salt, passwordHash: derived.toString('hex') };
}

async function verifyPassword(password, salt, storedHash) {
  const { passwordHash } = await hashPassword(password, salt);
  const stored = Buffer.from(storedHash, 'hex');
  const calculated = Buffer.from(passwordHash, 'hex');
  return (
    stored.length === calculated.length &&
    crypto.timingSafeEqual(stored, calculated)
  );
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Readable one-time password for accounts created by an administrator. */
function temporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(14), (byte) => alphabet[byte % alphabet.length])
    .join('');
}

// ---------------------------------------------------------------
// Secrets at rest (AES-256-GCM) — Apify and Instagram tokens
// ---------------------------------------------------------------

function createVault(encryptionKey) {
  function encrypt(plainText) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
    const data = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    return {
      iv: iv.toString('hex'),
      data: data.toString('hex'),
      tag: cipher.getAuthTag().toString('hex'),
    };
  }

  function decrypt(sealed) {
    if (!sealed) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      encryptionKey,
      Buffer.from(sealed.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(sealed.tag, 'hex'));
    return Buffer.concat([
      decipher.update(Buffer.from(sealed.data, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  }

  return { encrypt, decrypt };
}

// ---------------------------------------------------------------
// Session tokens (HS256 JWT)
// ---------------------------------------------------------------

function createSessions(secret, sessionDays) {
  const sign = (content) =>
    crypto.createHmac('sha256', secret).update(content).digest();

  function create(user) {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
      .toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      sub: user.id,
      // Changing the password or deactivating the account bumps this
      // number, which invalidates every older session.
      ver: user.tokenVersion || 0,
      iat: now,
      exp: now + sessionDays * 24 * 60 * 60,
    })).toString('base64url');
    const content = `${header}.${payload}`;
    return `${content}.${sign(content).toString('base64url')}`;
  }

  function verify(token) {
    try {
      const [header, payload, signature, extra] = String(token).split('.');
      if (!header || !payload || !signature || extra !== undefined) return null;

      const expected = sign(`${header}.${payload}`);
      const actual = Buffer.from(signature, 'base64url');
      if (
        actual.length !== expected.length ||
        !crypto.timingSafeEqual(actual, expected)
      ) {
        return null;
      }

      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!decoded.sub || decoded.exp <= Math.floor(Date.now() / 1000)) return null;
      return decoded;
    } catch {
      return null;
    }
  }

  return { create, verify };
}

module.exports = {
  hashPassword,
  verifyPassword,
  sha256,
  randomToken,
  temporaryPassword,
  createVault,
  createSessions,
};

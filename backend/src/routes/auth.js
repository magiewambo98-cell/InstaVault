const express = require('express');
const {
  HttpError,
  badRequest,
  cleanEmail,
  cleanName,
  cleanPassword,
  rateLimit,
} = require('../lib/http');
const {
  hashPassword,
  verifyPassword,
  sha256,
  randomToken,
} = require('../lib/security');

const RESET_LIFETIME_MS = 60 * 60 * 1000;
const DUMMY_SALT = '00000000000000000000000000000000';

/** Creates a single-use reset token on the user and returns the link. */
function issueResetLink(user, appUrl) {
  const token = randomToken();
  user.reset = {
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + RESET_LIFETIME_MS).toISOString(),
  };
  return {
    url: `${appUrl}/#/reset?token=${token}`,
    expiresAt: user.reset.expiresAt,
  };
}

function authRoutes(ctx) {
  const { config, users, settings, sessions, mailer, auth } = ctx;
  const router = express.Router();

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: config.isTest ? 1000 : 20,
    message: 'Too many attempts. Please wait 15 minutes and try again.',
  });

  const session = (user, message, status = 200) => (res) =>
    res.status(status).json({
      success: true,
      message,
      token: sessions.create(user),
      user: users.toPublic(user),
    });

  // What the sign-in screen needs to know before anyone is signed in.
  // What the sign-in screen needs to know before anyone is signed in.
  router.get('/config', async (req, res) => {
    const all = await users.list();
    res.json({
      success: true,
      // True until an administrator exists (see ADMIN_EMAIL in .env).
      needsSetup: !all.some((user) => user.role === 'admin'),
      registrationMode: await settings.registrationMode(),
      emailDelivery: Boolean(mailer),
    });
  });

  // Self-registration only ever creates ordinary members. The
  // administrator is defined by the installation (ADMIN_EMAIL or
  // `npm run create-admin`), never by who happens to sign up first.
  router.post('/register', limiter, async (req, res) => {
    const email = cleanEmail(req.body.email);
    const password = cleanPassword(req.body.password, email);
    const name = cleanName(req.body.name, email.split('@')[0]);

    const mode = await settings.registrationMode();

    const result = await users.mutate(async (all) => {
      if (!all.some((user) => user.role === 'admin')) {
        throw new HttpError(
          403,
          'This InstaVault installation has no administrator yet. The person who runs the server needs to finish setting it up.'
        );
      }

      if (mode === 'closed') {
        throw new HttpError(
          403,
          'Registration is closed. Ask an administrator to create your account.'
        );
      }

      if (all.some((user) => user.email === email)) {
        throw new HttpError(409, 'An account with this email already exists.');
      }

      const pending = mode === 'approval';
      const user = await users.build({
        email,
        name,
        password,
        role: 'user',
        active: !pending,
        extra: pending ? { pendingApproval: true } : {},
      });

      all.push(user);
      return { user, pending };
    });

    if (result.pending) {
      return res.status(202).json({
        success: true,
        pending: true,
        message:
          'Account created. An administrator needs to approve it before you can sign in.',
      });
    }

    return session(result.user, 'Account created.', 201)(res);
  });

  router.post('/login', limiter, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      throw badRequest('Enter your email address and password.');
    }

    const found = (await users.list()).find((user) => user.email === email);

    // Hash anyway when the email is unknown so response time does not
    // reveal which addresses are registered.
    const valid = found
      ? await verifyPassword(password, found.salt, found.passwordHash)
      : (await hashPassword(password, DUMMY_SALT), false);

    if (!valid) {
      throw new HttpError(401, 'Incorrect email or password.');
    }

    if (!found.active) {
      throw new HttpError(
        403,
        found.pendingApproval
          ? 'Your account is waiting for administrator approval.'
          : 'This account has been deactivated. Contact an administrator.'
      );
    }

    const user = await users.mutate((all) => {
      const current = all.find((item) => item.id === found.id);
      current.lastLoginAt = new Date().toISOString();
      return current;
    });

    return session(user, 'Signed in.')(res);
  });

  // Accounts created before email sign-in have only a username. They
  // prove ownership with the old username + password and attach an email.
  router.post('/upgrade-legacy', limiter, async (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const email = cleanEmail(req.body.email);

    const user = await users.mutate(async (all) => {
      const legacy = all.find(
        (item) => !item.email && item.username === username
      );

      const valid = legacy
        ? await verifyPassword(password, legacy.salt, legacy.passwordHash)
        : (await hashPassword(password, DUMMY_SALT), false);

      if (!valid) {
        throw new HttpError(401, 'Incorrect username or password.');
      }
      if (!legacy.active) {
        throw new HttpError(403, 'This account has been deactivated.');
      }
      if (all.some((item) => item.email === email)) {
        throw new HttpError(409, 'An account with this email already exists.');
      }

      legacy.email = email;
      legacy.name = legacy.name || legacy.username;
      legacy.updatedAt = new Date().toISOString();
      legacy.lastLoginAt = legacy.updatedAt;
      return legacy;
    });

    return session(
      user,
      'Email added. Use it to sign in from now on.'
    )(res);
  });

  router.post('/forgot-password', limiter, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();

    const issued = await users.mutate((all) => {
      const user = all.find((item) => item.email === email && item.active);
      if (!user) return null;
      return { user, link: issueResetLink(user, config.appUrl) };
    });

    if (issued) {
      if (mailer) {
        mailer
          .sendPasswordReset(email, issued.user.name, issued.link.url)
          .catch((error) =>
            console.error('Password reset email failed:', error.message)
          );
      } else if (!config.isTest) {
        console.log(`Password reset link for ${email}: ${issued.link.url}`);
      }
    }

    // Same answer whether or not the address exists.
    res.json({
      success: true,
      emailDelivery: Boolean(mailer),
      message: mailer
        ? 'If that email is registered, a reset link is on its way.'
        : 'Email delivery is not set up on this server. Ask an administrator to create a reset link for you.',
    });
  });

  router.post('/reset-password', limiter, async (req, res) => {
    const tokenHash = sha256(String(req.body.token || ''));

    await users.mutate(async (all) => {
      const user = all.find(
        (item) =>
          item.reset?.tokenHash === tokenHash &&
          new Date(item.reset.expiresAt) > new Date()
      );

      if (!user) {
        throw badRequest(
          'This reset link is invalid or has expired. Request a new one.'
        );
      }

      const password = cleanPassword(req.body.password, user.email);
      Object.assign(user, await hashPassword(password), {
        reset: null,
        mustChangePassword: false,
        tokenVersion: (user.tokenVersion || 0) + 1,
        updatedAt: new Date().toISOString(),
      });
    });

    res.json({
      success: true,
      message: 'Password updated. Sign in with your new password.',
    });
  });

  router.get('/me', auth.requireAuth, (req, res) => {
    res.json({ success: true, user: users.toPublic(req.user) });
  });

  router.patch('/me', auth.requireAuth, async (req, res) => {
    const user = await users.mutate(async (all) => {
      const current = all.find((item) => item.id === req.user.id);

      if (req.body.name !== undefined) {
        const name = cleanName(req.body.name);
        if (!name) throw badRequest('Enter your name.');
        current.name = name;
      }

      if (req.body.email !== undefined) {
        const email = cleanEmail(req.body.email);

        if (email !== current.email) {
          const confirmed = await verifyPassword(
            String(req.body.currentPassword || ''),
            current.salt,
            current.passwordHash
          );
          if (!confirmed) {
            throw new HttpError(
              403,
              'Enter your current password to change your email.'
            );
          }
          if (all.some((item) => item.id !== current.id && item.email === email)) {
            throw new HttpError(409, 'An account with this email already exists.');
          }
          current.email = email;
        }
      }

      current.updatedAt = new Date().toISOString();
      return current;
    });

    res.json({
      success: true,
      message: 'Profile updated.',
      user: users.toPublic(user),
    });
  });

  router.post('/change-password', auth.requireAuth, limiter, async (req, res) => {
    const user = await users.mutate(async (all) => {
      const current = all.find((item) => item.id === req.user.id);

      const confirmed = await verifyPassword(
        String(req.body.currentPassword || ''),
        current.salt,
        current.passwordHash
      );
      if (!confirmed) {
        throw new HttpError(403, 'Your current password is incorrect.');
      }

      const password = cleanPassword(req.body.newPassword, current.email);
      if (password === req.body.currentPassword) {
        throw badRequest('Choose a password you have not just used.');
      }

      Object.assign(current, await hashPassword(password), {
        mustChangePassword: false,
        reset: null,
        tokenVersion: (current.tokenVersion || 0) + 1,
        updatedAt: new Date().toISOString(),
      });
      return current;
    });

    // Other devices are signed out; this one gets a fresh session.
    return session(
      user,
      'Password changed. Other devices have been signed out.'
    )(res);
  });

  return router;
}

module.exports = { authRoutes, issueResetLink };

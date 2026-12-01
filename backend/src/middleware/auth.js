const { HttpError } = require('../lib/http');

function createAuthMiddleware({ sessions, users }) {
  async function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      throw new HttpError(401, 'Please sign in to continue.');
    }

    const decoded = sessions.verify(header.slice(7));
    if (!decoded) {
      throw new HttpError(
        401,
        'Your session has expired. Please sign in again.'
      );
    }

    const user = (await users.list()).find((item) => item.id === decoded.sub);

    if (!user || !user.active || (user.tokenVersion || 0) !== (decoded.ver || 0)) {
      throw new HttpError(
        401,
        'Your session is no longer valid. Please sign in again.'
      );
    }

    req.user = user;
    next();
  }

  function requireAdmin(req, res, next) {
    if (req.user?.role !== 'admin') {
      throw new HttpError(403, 'Administrator permission is required.');
    }
    next();
  }

  /** Administrators and managers run the team: they assign tasks. */
  function requireManager(req, res, next) {
    if (!['admin', 'manager'].includes(req.user?.role)) {
      throw new HttpError(403, 'Manager permission is required.');
    }
    next();
  }

  return { requireAuth, requireAdmin, requireManager };
}

module.exports = { createAuthMiddleware };

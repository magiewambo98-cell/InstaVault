const crypto = require('crypto');
const fs = require('fs');
const { hashPassword } = require('./security');

/** admin: runs the installation · manager: assigns tasks · user: member */
const ROLES = ['admin', 'manager', 'user'];

function createUserStore(storage) {
  const { paths } = storage;

  const list = () => storage.readJson(paths.users, []);

  /**
   * Runs `change(users)` while holding the users lock and saves the
   * array afterwards. Nothing is written if `change` throws.
   */
  const mutate = (change) =>
    storage.withLock('users', async () => {
      const users = await list();
      const result = await change(users);
      await storage.writeJson(paths.users, users);
      return result;
    });

  async function build({ email, name, password, role = 'user', active = true, extra = {} }) {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      email,
      name,
      ...(await hashPassword(password)),
      role,
      active,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: active ? now : null,
      apify: { mode: 'shared', encryptedToken: null, username: null },
      ...extra,
    };
  }

  /** Fields that are safe to send to a browser. */
  function toPublic(user) {
    return {
      id: user.id,
      email: user.email || null,
      name: user.name || user.username || (user.email || '').split('@')[0],
      // Accounts created before email sign-in existed only have a username.
      legacyUsername: user.email ? null : user.username || null,
      role: user.role,
      active: user.active,
      pendingApproval: Boolean(user.pendingApproval),
      mustChangePassword: Boolean(user.mustChangePassword),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt || null,
    };
  }

  /** The very first account inherits the pre-multi-user workspace, if one exists. */
  async function adoptLegacyWorkspace(userId) {
    try {
      const legacy = JSON.parse(
        await fs.promises.readFile(paths.legacyWorkspace, 'utf8')
      );
      await storage.writeJson(paths.workspace(userId), legacy);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async function removeData(userId) {
    await fs.promises.rm(paths.userDirectory(userId), {
      recursive: true,
      force: true,
    });
  }

  return { list, mutate, build, toPublic, adoptLegacyWorkspace, removeData };
}

module.exports = { createUserStore, ROLES };

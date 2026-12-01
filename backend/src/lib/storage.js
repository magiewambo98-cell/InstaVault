const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Small JSON-file data layer.
 *
 * Every write goes to a temporary file first and is then renamed, so a
 * crash can never leave a half-written file. `withLock` serialises
 * read-modify-write sequences on the same key so two requests cannot
 * overwrite each other's changes.
 */
function createStorage(dataDirectory) {
  const paths = {
    root: dataDirectory,
    users: path.join(dataDirectory, 'users.json'),
    settings: path.join(dataDirectory, 'settings.json'),
    tasks: path.join(dataDirectory, 'tasks.json'),
    legacyWorkspace: path.join(dataDirectory, 'workspace.json'),
    userRoot: path.join(dataDirectory, 'users'),
    imageCache: path.join(dataDirectory, 'cache', 'images'),
    userDirectory: (userId) => path.join(dataDirectory, 'users', userId),
    workspace: (userId) =>
      path.join(dataDirectory, 'users', userId, 'workspace.json'),
    workspaceBackup: (userId) =>
      path.join(dataDirectory, 'users', userId, 'workspace.v4.backup.json'),
    media: (userId) => path.join(dataDirectory, 'users', userId, 'media'),
    instagram: (userId) =>
      path.join(dataDirectory, 'users', userId, 'instagram.json'),
    publishLog: (userId) =>
      path.join(dataDirectory, 'users', userId, 'publish-log.json'),
  };

  async function ensureDirectories() {
    await fs.promises.mkdir(paths.userRoot, { recursive: true });
    await fs.promises.mkdir(paths.imageCache, { recursive: true });
  }

  async function readJson(file, fallback) {
    try {
      return JSON.parse(await fs.promises.readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
  }

  async function writeFileAtomic(file, contents) {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const temporary =
      `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.promises.writeFile(temporary, contents);
    await fs.promises.rename(temporary, file);
  }

  async function writeJson(file, data) {
    await writeFileAtomic(file, JSON.stringify(data, null, 2));
  }

  const locks = new Map();

  function withLock(key, task) {
    const previous = locks.get(key) || Promise.resolve();
    const run = previous.then(task, task);
    const tail = run.catch(() => {});
    locks.set(key, tail);
    tail.then(() => {
      if (locks.get(key) === tail) locks.delete(key);
    });
    return run;
  }

  return {
    paths,
    ensureDirectories,
    readJson,
    writeJson,
    writeFileAtomic,
    withLock,
  };
}

module.exports = { createStorage };

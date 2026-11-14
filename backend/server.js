require('dotenv').config();

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { ApifyClient } = require('apify-client');

const app = express();
const PORT = process.env.PORT || 5000;

const scrypt = promisify(crypto.scrypt);

const JWT_SECRET = process.env.JWT_SECRET;
const ENCRYPTION_KEY = process.env.TOKEN_ENCRYPTION_KEY;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('JWT_SECRET is missing or too short in backend/.env');
  process.exit(1);
}

if (!ENCRYPTION_KEY || !/^[a-fA-F0-9]{64}$/.test(ENCRYPTION_KEY)) {
  console.error('TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.');
  process.exit(1);
}

const encryptionKey = Buffer.from(ENCRYPTION_KEY, 'hex');

const dataDirectory = path.join(__dirname, 'data');
const usersFile = path.join(dataDirectory, 'users.json');
const settingsFile = path.join(dataDirectory, 'settings.json');
const legacyWorkspaceFile = path.join(dataDirectory, 'workspace.json');
const userDataDirectory = path.join(dataDirectory, 'users');

const emptyWorkspace = {
  version: 4,
  folders: [],
  sourceAccounts: [],
  destinationAccounts: [],
  posts: [],
  drafts: [],
  queue: [],
  approvedIds: [],
};

const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL.split(',').map((url) => url.trim())
    : []),
].filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error('Origin not allowed by CORS.'));
  },
}));

app.use(express.json({ limit: '100mb' }));

// --------------------------------------------------
// GENERAL FILE STORAGE
// --------------------------------------------------

async function ensureDataDirectory() {
  await fs.promises.mkdir(dataDirectory, { recursive: true });
  await fs.promises.mkdir(userDataDirectory, { recursive: true });
}

async function readJson(file, fallback) {
  try {
    const contents = await fs.promises.readFile(file, 'utf8');
    return JSON.parse(contents);
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeJson(file, data) {
  await fs.promises.mkdir(path.dirname(file), {
    recursive: true,
  });

  const temporaryFile =
    `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

  await fs.promises.writeFile(
    temporaryFile,
    JSON.stringify(data, null, 2),
    'utf8'
  );

  await fs.promises.rename(temporaryFile, file);
}

async function readUsers() {
  return readJson(usersFile, []);
}

async function saveUsers(users) {
  await writeJson(usersFile, users);
}

async function readSettings() {
  return readJson(settingsFile, {});
}

async function saveSettings(settings) {
  await writeJson(settingsFile, settings);
}

// --------------------------------------------------
// PASSWORD SECURITY
// --------------------------------------------------

async function hashPassword(password, salt) {
  const derivedKey = await scrypt(password, salt, 64);
  return derivedKey.toString('hex');
}

async function verifyPassword(password, salt, storedHash) {
  const calculatedHash = await hashPassword(password, salt);

  const stored = Buffer.from(storedHash, 'hex');
  const calculated = Buffer.from(calculatedHash, 'hex');

  if (stored.length !== calculated.length) return false;

  return crypto.timingSafeEqual(stored, calculated);
}

// --------------------------------------------------
// APIFY TOKEN ENCRYPTION
// --------------------------------------------------

function encryptToken(token) {
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    encryptionKey,
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(token, 'utf8'),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return {
    iv: iv.toString('hex'),
    data: encrypted.toString('hex'),
    tag: authTag.toString('hex'),
  };
}

function decryptToken(encryptedToken) {
  if (!encryptedToken) return null;

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey,
    Buffer.from(encryptedToken.iv, 'hex')
  );

  decipher.setAuthTag(
    Buffer.from(encryptedToken.tag, 'hex')
  );

  const decrypted = Buffer.concat([
    decipher.update(
      Buffer.from(encryptedToken.data, 'hex')
    ),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

// --------------------------------------------------
// SESSION TOKENS
// --------------------------------------------------

function createSessionToken(user) {
  const header = {
    alg: 'HS256',
    typ: 'JWT',
  };

  const now = Math.floor(Date.now() / 1000);

  const payload = {
    sub: user.id,
    username: user.username,
    iat: now,
    exp: now + (7 * 24 * 60 * 60),
  };

  const encodedHeader = Buffer
    .from(JSON.stringify(header))
    .toString('base64url');

  const encodedPayload = Buffer
    .from(JSON.stringify(payload))
    .toString('base64url');

  const content = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(content)
    .digest('base64url');

  return `${content}.${signature}`;
}

function verifySessionToken(token) {
  try {
    const parts = token.split('.');

    if (parts.length !== 3) return null;

    const [header, payload, signature] = parts;
    const content = `${header}.${payload}`;

    const expectedSignature = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(content)
      .digest();

    const actualSignature = Buffer.from(
      signature,
      'base64url'
    );

    if (actualSignature.length !== expectedSignature.length) {
      return null;
    }

    if (!crypto.timingSafeEqual(
      actualSignature,
      expectedSignature
    )) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    );

    if (!decoded.sub || decoded.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

// --------------------------------------------------
// USER INFORMATION
// --------------------------------------------------

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    active: user.active,
    createdAt: user.createdAt,
  };
}

function userWorkspaceFile(userId) {
  return path.join(
    userDataDirectory,
    userId,
    'workspace.json'
  );
}

async function migrateLegacyWorkspace(userId) {
  const destination = userWorkspaceFile(userId);

  try {
    await fs.promises.access(destination);
    return;
  } catch {
    // Destination does not exist yet.
  }

  try {
    const contents = await fs.promises.readFile(
      legacyWorkspaceFile,
      'utf8'
    );

    const oldWorkspace = JSON.parse(contents);

    const migratedWorkspace = {
      ...emptyWorkspace,
      ...oldWorkspace,
      version: 4,
    };

    await writeJson(destination, migratedWorkspace);

    console.log('Existing workspace migrated to the first administrator.');
  } catch (error) {
    if (error.code === 'ENOENT') return;

    console.error(
      'Legacy workspace migration failed:',
      error.message
    );

    throw error;
  }
}

// --------------------------------------------------
// AUTHENTICATION MIDDLEWARE
// --------------------------------------------------

async function requireAuth(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';

    if (!authorization.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Please log in to continue.',
      });
    }

    const token = authorization.slice(7);
    const decoded = verifySessionToken(token);

    if (!decoded) {
      return res.status(401).json({
        success: false,
        message: 'Your session is invalid or has expired. Please log in again.',
      });
    }

    const users = await readUsers();

    const user = users.find(
      (item) => item.id === decoded.sub
    );

    if (!user || !user.active) {
      return res.status(401).json({
        success: false,
        message: 'This account is unavailable. Contact the administrator.',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    console.error('Authentication error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Could not verify your session.',
    });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Administrator permission is required.',
    });
  }

  next();
}

// --------------------------------------------------
// APIFY ACCOUNT SELECTION
// --------------------------------------------------

async function getSharedApifyToken() {
  const settings = await readSettings();

  if (settings.sharedApifyToken) {
    return decryptToken(settings.sharedApifyToken);
  }

  return process.env.APIFY_TOKEN || null;
}

async function getSelectedApifyToken(user) {
  if (user.apify?.mode === 'individual') {
    if (!user.apify.encryptedToken) return null;

    return decryptToken(user.apify.encryptedToken);
  }

  return getSharedApifyToken();
}

async function testApifyToken(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('An Apify token is required.');
  }

  const client = new ApifyClient({ token });
  const account = await client.user().get();

  if (!account) {
    throw new Error('Apify account could not be verified.');
  }

  return {
    username: account.username || 'Apify user',
  };
}

// --------------------------------------------------
// HOME AND HEALTH
// --------------------------------------------------

app.get('/', (req, res) => {
  res.json({
    message: 'InstaVault backend is running!',
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'Backend is healthy',
    storageConfigured: true,
    authenticationConfigured: true,
    apifyConfigured: Boolean(process.env.APIFY_TOKEN),
  });
});

// --------------------------------------------------
// REGISTRATION
// FIRST USER BECOMES ADMIN
// --------------------------------------------------

let registrationQueue = Promise.resolve();

app.post('/api/auth/register', async (req, res) => {
  const performRegistration = async () => {
    const username = String(req.body.username || '')
      .trim()
      .toLowerCase();

    const password = String(req.body.password || '');

    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      return res.status(400).json({
        success: false,
        message: 'Username must be 3–30 characters and use letters, numbers, dots, underscores or hyphens.',
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'Password must be between 8 and 128 characters.',
      });
    }

    const users = await readUsers();

    if (users.some((user) => user.username === username)) {
      return res.status(409).json({
        success: false,
        message: 'That username is already registered.',
      });
    }

    const firstUser = users.length === 0;

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = await hashPassword(password, salt);

    const user = {
      id: crypto.randomUUID(),
      username,
      salt,
      passwordHash,
      role: firstUser ? 'admin' : 'user',
      active: true,
      createdAt: new Date().toISOString(),
      apify: {
        mode: 'shared',
        encryptedToken: null,
        username: null,
      },
    };

    // Keep the old workspace file untouched.
    if (firstUser) {
      await migrateLegacyWorkspace(user.id);
    }

    users.push(user);
    await saveUsers(users);

    const token = createSessionToken(user);

    return res.status(201).json({
      success: true,
      message: firstUser
        ? 'Administrator account created successfully.'
        : 'Account created successfully.',
      token,
      user: publicUser(user),
    });
  };

  registrationQueue = registrationQueue.then(
    performRegistration,
    performRegistration
  );

  try {
    return await registrationQueue;
  } catch (error) {
    console.error('Registration error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'Could not create your account.',
    });
  }
});

// --------------------------------------------------
// LOGIN
// --------------------------------------------------

app.post('/api/auth/login', async (req, res) => {
  try {
    const username = String(req.body.username || '')
      .trim()
      .toLowerCase();

    const password = String(req.body.password || '');

    const users = await readUsers();

    const user = users.find(
      (item) => item.username === username
    );

    if (!user || !user.active) {
      return res.status(401).json({
        success: false,
        message: 'Incorrect username or password.',
      });
    }

    const validPassword = await verifyPassword(
      password,
      user.salt,
      user.passwordHash
    );

    if (!validPassword) {
      return res.status(401).json({
        success: false,
        message: 'Incorrect username or password.',
      });
    }

    return res.json({
      success: true,
      message: 'Login successful.',
      token: createSessionToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    console.error('Login error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Could not log in.',
    });
  }
});

// --------------------------------------------------
// CURRENT USER
// --------------------------------------------------

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    success: true,
    user: publicUser(req.user),
  });
});

// --------------------------------------------------
// WORKSPACE: EACH USER HAS SEPARATE DATA
// --------------------------------------------------

app.get('/api/workspace', requireAuth, async (req, res) => {
  try {
    const file = userWorkspaceFile(req.user.id);

    let workspace = await readJson(file, null);

    if (!workspace) {
      workspace = { ...emptyWorkspace };
      await writeJson(file, workspace);
    }

    res.json({
      success: true,
      workspace: {
        ...emptyWorkspace,
        ...workspace,
      },
    });
  } catch (error) {
    console.error('Workspace read error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Could not load the saved workspace.',
    });
  }
});

app.put('/api/workspace', requireAuth, async (req, res) => {
  try {
    const workspace = req.body;

    if (
      !workspace ||
      typeof workspace !== 'object' ||
      Array.isArray(workspace)
    ) {
      return res.status(400).json({
        success: false,
        message: 'A valid workspace object is required.',
      });
    }

    const arrayFields = [
      'folders',
      'sourceAccounts',
      'destinationAccounts',
      'posts',
      'drafts',
      'queue',
      'approvedIds',
    ];

    for (const field of arrayFields) {
      if (
        workspace[field] !== undefined &&
        !Array.isArray(workspace[field])
      ) {
        return res.status(400).json({
          success: false,
          message: `${field} must be an array.`,
        });
      }
    }

    const safeWorkspace = {
      ...emptyWorkspace,
      ...workspace,
      version: 4,
    };

    await writeJson(
      userWorkspaceFile(req.user.id),
      safeWorkspace
    );

    res.json({
      success: true,
      message: 'Workspace saved successfully.',
    });
  } catch (error) {
    console.error('Workspace save error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Could not save the workspace.',
    });
  }
});

// --------------------------------------------------
// APIFY STATUS
// --------------------------------------------------

app.get('/api/apify/status', requireAuth, async (req, res) => {
  try {
    const settings = await readSettings();
    const sharedToken = await getSharedApifyToken();

    const individualAvailable = Boolean(
      req.user.apify?.encryptedToken
    );

    const mode = req.user.apify?.mode || 'shared';

    res.json({
      success: true,
      mode,
      sharedAvailable: Boolean(sharedToken),
      sharedUsername:
        settings.sharedApifyUsername ||
        (process.env.APIFY_TOKEN ? 'Configured shared account' : null),
      individualAvailable,
      individualUsername: req.user.apify?.username || null,
      selectedAvailable: mode === 'individual'
        ? individualAvailable
        : Boolean(sharedToken),
    });
  } catch (error) {
    console.error('Apify status error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Could not load Apify account settings.',
    });
  }
});

// --------------------------------------------------
// SELECT SHARED OR INDIVIDUAL APIFY ACCOUNT
// --------------------------------------------------

app.post('/api/apify/mode', requireAuth, async (req, res) => {
  try {
    const mode = req.body.mode;

    if (!['shared', 'individual'].includes(mode)) {
      return res.status(400).json({
        success: false,
        message: 'Choose shared or individual.',
      });
    }

    if (mode === 'individual' && !req.user.apify?.encryptedToken) {
      return res.status(400).json({
        success: false,
        message: 'Add and verify your individual Apify token first.',
      });
    }

    const users = await readUsers();

    const user = users.find(
      (item) => item.id === req.user.id
    );

    user.apify = {
      ...user.apify,
      mode,
    };

    await saveUsers(users);

    res.json({
      success: true,
      message: `Apify account changed to ${mode}.`,
      mode,
    });
  } catch (error) {
    console.error('Apify mode error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Could not change the Apify account.',
    });
  }
});

// --------------------------------------------------
// SAVE AN INDIVIDUAL APIFY TOKEN
// VERIFY BEFORE SAVING
// --------------------------------------------------

app.post('/api/apify/individual-token', requireAuth, async (req, res) => {
  try {
    const token = String(req.body.token || '').trim();

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Enter your Apify token.',
      });
    }

    const account = await testApifyToken(token);

    const users = await readUsers();

    const user = users.find(
      (item) => item.id === req.user.id
    );

    user.apify = {
      ...user.apify,
      encryptedToken: encryptToken(token),
      username: account.username,
    };

    await saveUsers(users);

    res.json({
      success: true,
      message: 'Your individual Apify account has been verified and saved.',
      username: account.username,
    });
  } catch (error) {
    console.error('Individual Apify verification failed:', error.message);

    res.status(400).json({
      success: false,
      message: 'Apify verification failed. Check your token and try again.',
    });
  }
});

// --------------------------------------------------
// ADMIN: CONFIGURE SHARED APIFY ACCOUNT
// --------------------------------------------------

app.post(
  '/api/admin/shared-apify-token',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const token = String(req.body.token || '').trim();

      if (!token) {
        return res.status(400).json({
          success: false,
          message: 'Enter the shared Apify token.',
        });
      }

      const account = await testApifyToken(token);

      const settings = await readSettings();

      settings.sharedApifyToken = encryptToken(token);
      settings.sharedApifyUsername = account.username;

      await saveSettings(settings);

      res.json({
        success: true,
        message: 'Shared Apify account verified and saved.',
        username: account.username,
      });
    } catch (error) {
      console.error('Shared Apify verification failed:', error.message);

      res.status(400).json({
        success: false,
        message: 'Shared Apify verification failed. Check the token and try again.',
      });
    }
  }
);

// --------------------------------------------------
// ADMIN: VIEW USERS
// --------------------------------------------------

app.get(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const users = await readUsers();

      res.json({
        success: true,
        users: users.map(publicUser),
      });
    } catch (error) {
      console.error('User listing error:', error.message);

      res.status(500).json({
        success: false,
        message: 'Could not load users.',
      });
    }
  }
);

// --------------------------------------------------
// ADMIN: ACTIVATE OR DEACTIVATE USERS
// --------------------------------------------------

app.patch(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { active } = req.body;

      if (typeof active !== 'boolean') {
        return res.status(400).json({
          success: false,
          message: 'An active true/false value is required.',
        });
      }

      if (req.params.id === req.user.id && !active) {
        return res.status(400).json({
          success: false,
          message: 'You cannot deactivate your own administrator account.',
        });
      }

      const users = await readUsers();

      const target = users.find(
        (item) => item.id === req.params.id
      );

      if (!target) {
        return res.status(404).json({
          success: false,
          message: 'User not found.',
        });
      }

      target.active = active;

      await saveUsers(users);

      res.json({
        success: true,
        message: active ? 'User activated.' : 'User deactivated.',
        user: publicUser(target),
      });
    } catch (error) {
      console.error('User update error:', error.message);

      res.status(500).json({
        success: false,
        message: 'Could not update the user.',
      });
    }
  }
);

// --------------------------------------------------
// APIFY CONNECTION TEST FOR THE CURRENT USER
// --------------------------------------------------

app.get('/api/apify-test', requireAuth, async (req, res) => {
  try {
    const token = await getSelectedApifyToken(req.user);

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'No Apify token is configured for your selected account.',
      });
    }

    const account = await testApifyToken(token);

    res.json({
      success: true,
      message: 'Successfully connected to Apify!',
      username: account.username,
    });
  } catch (error) {
    console.error('Apify connection test failed:', error.message);

    res.status(400).json({
      success: false,
      message: 'Apify connection failed. Check the selected account.',
    });
  }
});

// --------------------------------------------------
// INSTAGRAM IMAGE PROXY
// --------------------------------------------------

app.get('/api/image', async (req, res) => {
  try {
    const imageUrl = req.query.url;

    if (!imageUrl) {
      return res.status(400).json({
        success: false,
        message: 'Image URL is required.',
      });
    }

    let parsedUrl;

    try {
      parsedUrl = new URL(imageUrl);
    } catch {
      return res.status(400).json({
        success: false,
        message: 'Invalid image URL.',
      });
    }

    const hostname = parsedUrl.hostname.toLowerCase();

    const allowedHost =
      hostname.endsWith('.cdninstagram.com') ||
      hostname.endsWith('.fbcdn.net');

    if (parsedUrl.protocol !== 'https:' || !allowedHost) {
      return res.status(403).json({
        success: false,
        message: 'This image host is not allowed.',
      });
    }

    const imageResponse = await fetch(parsedUrl.toString(), {
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 InstaVault Image Proxy',
      },
    });

    if (
      imageResponse.status >= 300 &&
      imageResponse.status < 400
    ) {
      return res.status(502).json({
        success: false,
        message: 'The image provider redirected the request. Please retry.',
      });
    }

    if (!imageResponse.ok) {
      return res.status(imageResponse.status).json({
        success: false,
        message: 'Could not retrieve the Instagram image.',
      });
    }

    const contentType =
      imageResponse.headers.get('content-type') || '';

    if (!contentType.startsWith('image/')) {
      return res.status(415).json({
        success: false,
        message: 'The requested resource is not an image.',
      });
    }

    const imageBuffer = Buffer.from(
      await imageResponse.arrayBuffer()
    );

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');

    res.send(imageBuffer);
  } catch (error) {
    console.error('Image proxy error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Unable to prepare image for cropping.',
    });
  }
});

// --------------------------------------------------
// FETCH INSTAGRAM POSTS
// USE THE CURRENT USER'S SELECTED APIFY ACCOUNT
// --------------------------------------------------

app.post('/api/posts', requireAuth, async (req, res) => {
  try {
    const { username, startDate, endDate } = req.body;

    if (!username || !startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: 'Username, start date and end date are required.',
      });
    }

    const cleanUsername = String(username)
      .trim()
      .replace(/^@/, '');

    if (!/^[a-zA-Z0-9._]+$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid Instagram username.',
      });
    }

    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T23:59:59.999Z`);

    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      start > end
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid date range.',
      });
    }

    const token = await getSelectedApifyToken(req.user);

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'No Apify token is configured. Choose a shared account or add your individual token in Settings.',
      });
    }

    const apifyClient = new ApifyClient({ token });

    console.log(
      `User ${req.user.username} is starting a scrape for @${cleanUsername}.`
    );

    const run = await apifyClient
      .actor('apify/instagram-scraper')
      .call({
        resultsType: 'posts',
        directUrls: [
          `https://www.instagram.com/${cleanUsername}/`,
        ],
        resultsLimit: 50,
        onlyPostsNewerThan: startDate,
      });

    const dataset = await apifyClient
      .dataset(run.defaultDatasetId)
      .listItems();

    const sourceAccountId = cleanUsername.toLowerCase();

    const posts = dataset.items
      .filter((post) => {
        if (!post.timestamp) return false;

        const postDate = new Date(post.timestamp);

        return postDate >= start && postDate <= end;
      })
      .map((post) => {
        const carouselImages = Array.isArray(post.images)
          ? post.images
          : [];

        const childImages = Array.isArray(post.childPosts)
          ? post.childPosts
              .map((child) => child.displayUrl)
              .filter(Boolean)
          : [];

        const images = carouselImages.length
          ? carouselImages
          : childImages.length
            ? childImages
            : post.displayUrl
              ? [post.displayUrl]
              : [];

        return {
          id: post.id || post.shortCode,
          shortCode: post.shortCode,
          username: post.ownerUsername || cleanUsername,
          sourceAccountId,
          sourceAccountUsername: cleanUsername,
          caption: post.caption || '',
          timestamp: post.timestamp,
          postUrl: post.url,
          type: post.type,
          images,
        };
      });

    res.json({
      success: true,
      username: cleanUsername,
      sourceAccountId,
      totalPosts: posts.length,
      totalImages: posts.reduce(
        (total, post) => total + post.images.length,
        0
      ),
      posts,
    });
  } catch (error) {
    console.error('Instagram scraping error:', error.message);

    res.status(500).json({
      success: false,
      message: 'Unable to fetch Instagram posts.',
      error: error.message,
    });
  }
});

// --------------------------------------------------
// START SERVER
// --------------------------------------------------

ensureDataDirectory()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        `InstaVault backend running on http://localhost:${PORT}`
      );
      console.log('Multi-user authentication is enabled.');
    });
  })
  .catch((error) => {
    console.error('Could not prepare InstaVault storage:', error);
    process.exit(1);
  });
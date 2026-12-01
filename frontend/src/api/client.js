/**
 * One place for every call to the InstaVault API: adds the session
 * token, turns failures into readable errors, and signs the user out
 * when the server says the session is no longer valid.
 */

export const API_BASE = (
  import.meta.env.VITE_API_URL || 'http://localhost:5000'
).replace(/\/$/, '');

const STORAGE_KEY = 'instavault_session';

let token = '';
let onSessionExpired = null;

export class ApiError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// "Keep me signed in" uses localStorage; otherwise the session ends
// when the browser tab closes.
export function loadStoredToken() {
  try {
    token =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.sessionStorage.getItem(STORAGE_KEY) ||
      '';
  } catch {
    token = '';
  }
  return token;
}

export function storeToken(value, remember) {
  token = value || '';
  try {
    const stayedSignedIn = Boolean(window.localStorage.getItem(STORAGE_KEY));
    window.localStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!token) return;

    const persistent = remember ?? stayedSignedIn;
    (persistent ? window.localStorage : window.sessionStorage)
      .setItem(STORAGE_KEY, token);
  } catch {
    // Storage can be blocked (private mode); the session then lasts
    // until the page is reloaded.
  }
}

export const hasToken = () => Boolean(token);

export function setSessionExpiredHandler(handler) {
  onSessionExpired = handler;
}

/**
 * api('/api/workspace')
 * api('/api/auth/login', { method: 'POST', body, anonymous: true })
 * api('/api/media', { method: 'POST', blob })
 */
export async function api(
  path,
  { method = 'GET', body, blob, keepalive, anonymous = false } = {}
) {
  const headers = {};
  if (token && !anonymous) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (blob) headers['Content-Type'] = blob.type || 'application/octet-stream';

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      keepalive,
      body: blob || (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiError(
      0,
      'Cannot reach the InstaVault server. Check your connection — if the server was asleep it can take a minute to wake up.'
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.success === false) {
    const error = new ApiError(
      response.status,
      data.message || 'The request could not be completed.',
      data
    );
    if (response.status === 401 && headers.Authorization && onSessionExpired) {
      onSessionExpired(error.message);
    }
    throw error;
  }

  return data;
}

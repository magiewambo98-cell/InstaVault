import { useSyncExternalStore } from 'react';

/**
 * Tiny hash router (#/library, #/reset?token=…). It keeps the current
 * page across refreshes and makes the browser back button work,
 * without needing server-side rewrites on static hosts.
 */

const subscribe = (callback) => {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
};

const getHash = () => window.location.hash;

export function parseHash(hash) {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  return {
    page: path.split('/')[0] || '',
    query: Object.fromEntries(new URLSearchParams(query)),
  };
}

export function useRoute() {
  return parseHash(useSyncExternalStore(subscribe, getHash));
}

export function navigate(page, { replace = false } = {}) {
  const hash = `#/${page}`;
  if (window.location.hash === hash) return;
  if (replace) {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = hash;
  }
  window.scrollTo(0, 0);
}

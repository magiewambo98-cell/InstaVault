import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  hasToken,
  loadStoredToken,
  setSessionExpiredHandler,
  storeToken,
} from '../api/client';
import { AuthContext } from './hooks';

loadStoredToken();

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // checking → signedIn | signedOut
  const [status, setStatus] = useState(hasToken() ? 'checking' : 'signedOut');
  // Shown on the sign-in screen, e.g. after a session expires.
  const [notice, setNotice] = useState('');

  const signOut = useCallback((message = '') => {
    storeToken('');
    setUser(null);
    setStatus('signedOut');
    setNotice(message);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler((message) => signOut(message));
    return () => setSessionExpiredHandler(null);
  }, [signOut]);

  // Confirm a stored session is still valid when the app opens.
  useEffect(() => {
    if (!hasToken()) return undefined;
    let cancelled = false;

    api('/api/auth/me')
      .then((data) => {
        if (cancelled) return;
        setUser(data.user);
        setStatus('signedIn');
      })
      .catch((error) => {
        if (cancelled || error.status === 401) return; // 401 already signed out
        // Server unreachable: keep the token and let the user retry.
        setStatus('signedOut');
        setNotice(error.message);
      });

    return () => { cancelled = true; };
  }, []);

  const startSession = useCallback((data, remember) => {
    storeToken(data.token, remember);
    setUser(data.user);
    setNotice('');
    setStatus('signedIn');
  }, []);

  const value = useMemo(() => ({
    user,
    status,
    notice,
    isAdmin: user?.role === 'admin',
    clearNotice: () => setNotice(''),

    async signIn({ email, password, remember }) {
      startSession(
        await api('/api/auth/login', {
          method: 'POST',
          body: { email, password },
          anonymous: true,
        }),
        remember
      );
    },

    /** Returns `{ pending: true }` when an administrator must approve first. */
    async register({ name, email, password, remember }) {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: { name, email, password },
        anonymous: true,
      });
      if (data.pending) return data;
      startSession(data, remember);
      return data;
    },

    async upgradeLegacy({ username, password, email }) {
      startSession(
        await api('/api/auth/upgrade-legacy', {
          method: 'POST',
          body: { username, password, email },
          anonymous: true,
        }),
        false
      );
    },

    async updateProfile(changes) {
      const data = await api('/api/auth/me', { method: 'PATCH', body: changes });
      setUser(data.user);
      return data;
    },

    async changePassword(currentPassword, newPassword) {
      const data = await api('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      storeToken(data.token);
      setUser(data.user);
      return data;
    },

    signOut,
  }), [user, status, notice, signOut, startSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

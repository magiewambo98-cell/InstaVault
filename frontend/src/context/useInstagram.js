import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

/**
 * Instagram publishing status from the server: whether publishing is
 * configured at all, and which destination accounts are connected.
 */
export function useInstagram() {
  const [state, setState] = useState({
    loading: true,
    publishingReady: false,
    canReadOtherAccounts: false,
    connections: [],
  });

  // Bumping `version` asks the effect below to load the status again.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;

    api('/api/instagram/status')
      .then((result) => ({
        loading: false,
        publishingReady: result.publishingReady,
        canReadOtherAccounts: result.canReadOtherAccounts,
        connections: result.connections,
      }))
      .catch(() => null)
      .then((next) => {
        if (cancelled) return;
        setState((current) => next || { ...current, loading: false });
      });

    return () => { cancelled = true; };
  }, [version]);

  return {
    ...state,
    refresh,
    connectionFor: (destinationId) =>
      state.connections.find((item) => item.destinationId === destinationId) || null,
  };
}

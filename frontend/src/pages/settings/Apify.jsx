import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useAuth, useUi } from '../../context/hooks';

/** Choose between the shared Apify account and a personal token. */
export default function ApifyCard() {
  const { isAdmin } = useAuth();
  const ui = useUi();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ownToken, setOwnToken] = useState('');
  const [sharedToken, setSharedToken] = useState('');

  const refresh = useCallback(async () => {
    try {
      setStatus(await api('/api/apify/status'));
    } catch (error) {
      ui.notify(error.message, 'error');
    }
  }, [ui]);

  useEffect(() => {
    let cancelled = false;
    api('/api/apify/status')
      .then((result) => { if (!cancelled) setStatus(result); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  /** Runs one request, shows its message and reloads the status. */
  const run = async (path, options, after) => {
    setBusy(true);
    try {
      const result = await api(path, options);
      ui.notify(result.message, 'success');
      after?.();
      await refresh();
    } catch (error) {
      ui.notify(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const post = (body) => ({ method: 'POST', body });
  const mode = status?.mode || 'shared';

  return (
    <div className="panel">
      <h3 className="panel-title">Apify account</h3>
      <p className="panel-subtitle">
        Apify fetches the Instagram posts and bills the account whose token is used.
      </p>

      {!status ? (
        <p className="small-note">Loading Apify settings…</p>
      ) : (
        <>
          <div className="choice-grid">
            <div className={`choice ${mode === 'shared' ? 'selected' : ''}`}>
              <strong>Shared account</strong>
              <small>
                {status.sharedAvailable
                  ? status.sharedUsername
                  : isAdmin ? 'Not set up — add a token below' : 'Not set up by an administrator yet'}
              </small>
              <button
                className={`button ${mode === 'shared' ? 'button-primary' : 'button-secondary'}`}
                type="button"
                disabled={busy || mode === 'shared' || !status.sharedAvailable}
                onClick={() => run('/api/apify/mode', post({ mode: 'shared' }))}
              >
                {mode === 'shared' ? '✓ In use' : 'Use shared account'}
              </button>
            </div>

            <div className={`choice ${mode === 'individual' ? 'selected' : ''}`}>
              <strong>My own account</strong>
              <small>
                {status.individualAvailable ? status.individualUsername : 'No token saved'}
              </small>
              <button
                className={`button ${mode === 'individual' ? 'button-primary' : 'button-secondary'}`}
                type="button"
                disabled={busy || mode === 'individual' || !status.individualAvailable}
                onClick={() => run('/api/apify/mode', post({ mode: 'individual' }))}
              >
                {mode === 'individual' ? '✓ In use' : 'Use my account'}
              </button>
            </div>
          </div>

          {!status.selectedAvailable && (
            <p className="form-error">
              The selected account has no token, so fetching posts will fail until one is added.
            </p>
          )}

          <button
            className="button button-secondary"
            type="button"
            disabled={busy || !status.selectedAvailable}
            onClick={() => run('/api/apify/test', { method: 'POST' })}
          >
            Test connection
          </button>

          <form
            className="settings-subsection"
            onSubmit={(event) => {
              event.preventDefault();
              run('/api/apify/individual-token', post({ token: ownToken.trim() }), () => setOwnToken(''));
            }}
          >
            <h4>Your own Apify token</h4>
            <p className="panel-subtitle">
              Optional and private to you. It is verified with Apify, then stored encrypted.
            </p>
            <div className="inline-form">
              <label className="field">
                <span>{status.individualAvailable ? 'Replace token' : 'Personal API token'}</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={ownToken}
                  onChange={(event) => setOwnToken(event.target.value)}
                  placeholder="apify_api_…"
                />
              </label>
              <button className="button button-primary" type="submit" disabled={busy || !ownToken.trim()}>
                Verify and save
              </button>
              {status.individualAvailable && (
                <button
                  className="button button-danger-outline"
                  type="button"
                  disabled={busy}
                  onClick={() => run('/api/apify/individual-token', { method: 'DELETE' })}
                >
                  Remove my token
                </button>
              )}
            </div>
          </form>

          {isAdmin && (
            <form
              className="settings-subsection"
              onSubmit={(event) => {
                event.preventDefault();
                run('/api/admin/shared-apify-token', post({ token: sharedToken.trim() }), () => setSharedToken(''));
              }}
            >
              <h4>Administrator: shared Apify token</h4>
              <p className="panel-subtitle">
                Used by everyone who chooses the shared account. Each fetch spends this account's Apify credit.
              </p>
              <div className="inline-form">
                <label className="field">
                  <span>{status.sharedAvailable ? 'Replace shared token' : 'Shared API token'}</span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={sharedToken}
                    onChange={(event) => setSharedToken(event.target.value)}
                    placeholder="apify_api_…"
                  />
                </label>
                <button className="button button-primary" type="submit" disabled={busy || !sharedToken.trim()}>
                  Verify and save
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

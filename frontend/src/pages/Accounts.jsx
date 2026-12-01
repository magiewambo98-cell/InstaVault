import { useState } from 'react';
import { api } from '../api/client';
import { EmptyState, PageHeading } from '../components/common';
import { useUi, useWorkspace } from '../context/hooks';
import { useInstagram } from '../context/useInstagram';
import { formatDateTime, plural } from '../lib/format';
import { navigate } from '../lib/router';
import { destinationInUse, validateDestination } from '../lib/workspace';

function ConnectForm({ account, onDone, onCancel }) {
  const ui = useUi();
  const [accessToken, setAccessToken] = useState('');
  const [igUserId, setIgUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/api/instagram/connections', {
        method: 'POST',
        body: { destinationId: account.id, accessToken: accessToken.trim(), igUserId: igUserId.trim() },
      });
      ui.notify(result.message, 'success');
      onDone();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };

  return (
    <form className="connect-form" onSubmit={submit}>
      <label className="field">
        <span>Instagram access token for @{account.username}</span>
        <input
          type="password"
          autoComplete="off"
          value={accessToken}
          onChange={(event) => setAccessToken(event.target.value)}
          placeholder="Paste the long-lived access token"
          required
        />
        <small>
          Generate it in your Meta developer app with the content-publishing
          permission. It is checked with Instagram, then stored encrypted on
          the server and never shown again.
        </small>
      </label>

      <label className="field">
        <span>Instagram user ID (only for Facebook Login tokens)</span>
        <input
          inputMode="numeric"
          value={igUserId}
          onChange={(event) => setIgUserId(event.target.value)}
          placeholder="Leave empty for Instagram Login tokens"
        />
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="queue-actions">
        <button className="button button-secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="button button-primary" type="submit" disabled={busy || !accessToken.trim()}>
          {busy ? 'Checking…' : 'Verify and connect'}
        </button>
      </div>
    </form>
  );
}

export default function Accounts() {
  const { data, sourceAccounts, destinationAccounts, posts, folders, actions, status } =
    useWorkspace();
  const ui = useUi();
  const instagram = useInstagram();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState('');

  const addDestination = (event) => {
    event.preventDefault();
    const checked = validateDestination(data, name);
    if (checked.error) return setError(checked.error);

    actions.addDestination(checked.id, checked.username);
    setName('');
    setError('');
    return ui.notify(`@${checked.username} added as a destination.`, 'success');
  };

  const disconnect = async (account, quiet = false) => {
    try {
      await api(`/api/instagram/connections/${encodeURIComponent(account.id)}`, { method: 'DELETE' });
      instagram.refresh();
      if (!quiet) ui.notify(`@${account.username} disconnected from Instagram.`, 'success');
    } catch (failure) {
      ui.notify(failure.message, 'error');
    }
  };

  const removeDestination = async (account) => {
    if (destinationInUse(data, account.id)) {
      ui.notify(
        `@${account.username} is the destination of a folder or of individual posts. Change those first.`,
        'error'
      );
      return;
    }

    const confirmed = await ui.confirm({
      title: `Remove @${account.username}?`,
      message: 'It will no longer be offered as a destination. Any Instagram connection saved for it is deleted too.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!confirmed) return;

    if (instagram.connectionFor(account.id)) await disconnect(account, true);
    actions.removeDestination(account.id);
    ui.notify('Destination account removed.', 'success');
  };

  const deleteSource = async (account) => {
    const count = posts.filter((item) => item.sourceAccountId === account.id).length;
    const drafts = data.drafts.filter((item) => item.sourceAccountId === account.id).length;

    const confirmed = await ui.confirm({
      title: `Delete source @${account.username}?`,
      message: 'The account and everything fetched from it are removed from every folder:',
      details: [plural(count, 'original post'), plural(drafts, 'draft')],
      confirmLabel: 'Delete source',
      danger: true,
    });
    if (!confirmed) return;

    actions.deleteSource(account.id);
    if (ui.libraryFilters.sourceId === account.id) ui.setLibraryFilters({ sourceId: 'all' });
    ui.notify(`Source @${account.username} deleted.`, 'success');
  };

  return (
    <section className="section-block">
      <PageHeading eyebrow="ACCOUNT MANAGEMENT" title="Instagram accounts">
        Sources are the public accounts you collect posts from. Destinations
        are your own accounts that prepared content is published to.
      </PageHeading>

      <div className="panel">
        <h3 className="panel-title">Source accounts</h3>
        <p className="panel-subtitle">
          Added automatically the first time you fetch from a profile.
        </p>

        {sourceAccounts.length ? (
          <div className="queue-list">
            {sourceAccounts.map((account) => {
              const count = posts.filter((item) => item.sourceAccountId === account.id).length;
              const usedIn = folders.filter((folder) =>
                (folder.sourceAccountIds || []).includes(account.id)
              );

              return (
                <div className="queue-row account-row" key={account.id}>
                  <div className="avatar" aria-hidden="true">◎</div>

                  <div className="queue-details">
                    <strong>@{account.username}</strong>
                    <small>
                      {plural(count, 'post')} in{' '}
                      {usedIn.length ? usedIn.map((folder) => folder.name).join(', ') : 'no folders'}
                    </small>
                    <small>Last fetched {formatDateTime(account.lastFetched)}</small>
                  </div>

                  <div className="queue-actions">
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={() => {
                        ui.setFetchPreset({ username: account.username, folderId: usedIn[0]?.id || '' });
                        navigate('dashboard');
                      }}
                    >
                      Fetch again
                    </button>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={!count}
                      onClick={() => {
                        ui.setLibraryFilters({ search: '', folderId: 'all', sourceId: account.id });
                        navigate('library');
                      }}
                    >
                      View posts
                    </button>
                    <button className="button button-danger-outline" type="button" onClick={() => deleteSource(account)}>
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState title="No source accounts yet">
            Fetch posts from an Instagram profile on the Dashboard to add it here.
          </EmptyState>
        )}
      </div>

      <div className="panel">
        <h3 className="panel-title">Destination accounts</h3>
        <p className="panel-subtitle">
          Your own Instagram accounts. Assign them to folders or to individual posts.
          {instagram.publishingReady
            ? ' Connect one to publish to it directly from InstaVault.'
            : ' Without a connection they work as labels for manual publishing.'}
        </p>

        <form className="inline-form" onSubmit={addDestination}>
          <label className="field">
            <span>Destination account username</span>
            <div className="input-with-prefix">
              <b>@</b>
              <input
                value={name}
                onChange={(event) => { setName(event.target.value); setError(''); }}
                placeholder="mybusiness"
                autoCapitalize="none"
                spellCheck="false"
              />
            </div>
          </label>
          <button className="button button-primary" type="submit" disabled={status !== 'ready'}>
            + Add destination
          </button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}

        {destinationAccounts.length > 0 && (
          <div className="queue-list list-gap">
            {destinationAccounts.map((account) => {
              const connection = instagram.connectionFor(account.id);

              return (
                <div className="account-block" key={account.id}>
                  <div className="queue-row account-row">
                    <div className="avatar" aria-hidden="true">◎</div>

                    <div className="queue-details">
                      <strong>@{account.username}</strong>
                      <small>
                        {connection
                          ? `Connected as @${connection.username} since ${formatDateTime(connection.connectedAt)}`
                          : 'Not connected — manual publishing only'}
                      </small>
                      {connection && connection.username.toLowerCase() !== account.username.toLowerCase() && (
                        <small className="bad-text">
                          The token belongs to @{connection.username}, not @{account.username}. Posts will go to @{connection.username}.
                        </small>
                      )}
                    </div>

                    <div className="queue-actions">
                      {connection ? (
                        <button className="button button-secondary" type="button" onClick={() => disconnect(account)}>
                          Disconnect
                        </button>
                      ) : (
                        <button
                          className="button button-secondary"
                          type="button"
                          onClick={() => setConnecting(connecting === account.id ? '' : account.id)}
                        >
                          Connect to Instagram
                        </button>
                      )}
                      <button className="button button-danger-outline" type="button" onClick={() => removeDestination(account)}>
                        Remove
                      </button>
                    </div>
                  </div>

                  {connecting === account.id && !connection && (
                    <ConnectForm
                      account={account}
                      onCancel={() => setConnecting('')}
                      onDone={() => { setConnecting(''); instagram.refresh(); }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {!instagram.loading && !instagram.publishingReady && (
        <div className="setup-card">
          <div className="setup-icon" aria-hidden="true">◎</div>
          <div>
            <h3>Direct publishing needs server setup</h3>
            <p>
              You can save a connection now, but posts can only be sent to
              Instagram once the server has a public https address set as{' '}
              <code>PUBLIC_BASE_URL</code>. Until then, use the Publishing
              page to download approved posts and mark them as published.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

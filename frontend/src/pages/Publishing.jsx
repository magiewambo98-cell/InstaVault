import { useState } from 'react';
import { api } from '../api/client';
import { EmptyState, PageHeading, PostImage } from '../components/common';
import { useUi, useWorkspace } from '../context/hooks';
import { useInstagram } from '../context/useInstagram';
import { usePostActions } from '../context/usePostActions';
import { formatDateTime, plural } from '../lib/format';
import { navigate } from '../lib/router';

const MAX_API_IMAGES = 10;

export default function Publishing() {
  const workspace = useWorkspace();
  const { approved, published, actions, destinationId, destinationName, folderName } = workspace;
  const ui = useUi();
  const post = usePostActions();
  const instagram = useInstagram();
  const [publishingId, setPublishingId] = useState('');

  const canPublish = (draft) =>
    instagram.publishingReady && Boolean(instagram.connectionFor(destinationId(draft)));

  const publishNow = async (draft) => {
    const account = destinationName(draft);

    if ((draft.images?.length || 0) > MAX_API_IMAGES) {
      ui.notify(
        `Instagram accepts up to ${MAX_API_IMAGES} images per post through its API. Reopen the draft and remove some, or post it manually.`,
        'error'
      );
      return;
    }

    const confirmed = await ui.confirm({
      title: `Publish to ${account} now?`,
      message: 'The post goes live on Instagram immediately. It cannot be edited or removed from InstaVault afterwards.',
      details: [
        plural(draft.images.length, 'image'),
        draft.caption ? `Caption: “${draft.caption.slice(0, 90)}${draft.caption.length > 90 ? '…' : ''}”` : 'No caption',
      ],
      confirmLabel: 'Publish now',
    });
    if (!confirmed) return;

    setPublishingId(draft.id);
    try {
      const result = await api('/api/instagram/publish', {
        method: 'POST',
        body: {
          draftId: draft.id,
          destinationId: destinationId(draft),
          caption: draft.caption || '',
          images: draft.images,
        },
      });
      actions.markPublished(draft.id, { url: result.permalink, via: 'api' });
      ui.notify(result.message, 'success');
    } catch (error) {
      ui.notify(error.message, 'error');
    } finally {
      setPublishingId('');
    }
  };

  const markPublished = async (draft) => {
    const url = await ui.prompt({
      title: 'Mark as published',
      message: `Use this after posting it yourself to ${destinationName(draft)}.`,
      label: 'Link to the Instagram post (optional)',
      placeholder: 'https://www.instagram.com/p/…',
      optional: true,
      confirmLabel: 'Mark as published',
      validate: (value) =>
        value && !/^https:\/\/(www\.)?instagram\.com\//.test(value)
          ? 'Enter an instagram.com link, or leave this empty.'
          : '',
    });
    if (url === null) return;

    actions.markPublished(draft.id, { url, via: 'manual' });
    ui.notify('Marked as published.', 'success');
  };

  const row = (draft, buttons) => (
    <div className="queue-row" key={draft.id}>
      <button
        type="button"
        className="post-image-button"
        onClick={() => ui.openDraft(draft.id)}
        aria-label="Open post"
      >
        <PostImage source={draft.images?.[0]} alt="" />
      </button>

      <div className="queue-details">
        <strong>{destinationName(draft)}</strong>
        <p>{draft.caption || 'No caption'}</p>
        <small>
          From @{draft.sourceAccountUsername || draft.username} · {folderName(draft.folderId)} ·{' '}
          {plural(draft.images?.length || 0, 'image')}
        </small>
        {draft.publishedAt && (
          <small>
            Published {formatDateTime(draft.publishedAt)}{' '}
            {draft.publishedVia === 'api' ? 'by InstaVault' : '(marked manually)'}
            {draft.publishedUrl && (
              <>
                {' · '}
                <a className="link" href={draft.publishedUrl} target="_blank" rel="noreferrer noopener">
                  View on Instagram ↗
                </a>
              </>
            )}
          </small>
        )}
      </div>

      <div className="queue-actions">{buttons}</div>
    </div>
  );

  return (
    <section className="section-block">
      <PageHeading
        eyebrow="FINAL STEP"
        title="Publishing centre"
        aside={
          <span className={`feature-status ${instagram.publishingReady ? 'ready' : ''}`}>
            {instagram.loading
              ? 'Checking…'
              : instagram.publishingReady
                ? `Direct publishing on · ${plural(instagram.connections.length, 'account')} connected`
                : 'Manual publishing'}
          </span>
        }
      >
        Approved posts wait here. Publish them straight to a connected
        Instagram account, or download them, post by hand and mark them
        as published.
      </PageHeading>

      {!instagram.loading && !instagram.publishingReady && (
        <div className="setup-card">
          <div className="setup-icon" aria-hidden="true">↗</div>
          <div>
            <h3>Direct publishing is not switched on</h3>
            <p>
              You can still use this page as a checklist: download each
              post, publish it in the Instagram app and mark it as
              published. To publish from InstaVault, the server needs a
              public https address (<code>PUBLIC_BASE_URL</code>) and each
              destination needs an Instagram access token — see
              docs/PUBLISHING.md in the project.
            </p>
          </div>
        </div>
      )}

      {instagram.publishingReady && instagram.connections.length === 0 && (
        <div className="notice notice-info">
          <span>No destination account is connected to Instagram yet.</span>
          <button className="text-button" type="button" onClick={() => navigate('accounts')}>
            Connect an account
          </button>
        </div>
      )}

      <div className="section-heading compact">
        <div>
          <h2>Ready to publish</h2>
          <p>{plural(approved.length, 'approved post')}</p>
        </div>
        {approved.length > 0 && (
          <button
            className="button button-secondary"
            type="button"
            disabled={post.downloading}
            onClick={() => post.download(approved, 'instavault-approved')}
          >
            {post.downloading ? 'Preparing…' : 'Download all as ZIP'}
          </button>
        )}
      </div>

      {approved.length ? (
        <div className="queue-list">
          {approved.map((draft) =>
            row(
              draft,
              <>
                {canPublish(draft) && (
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={Boolean(publishingId)}
                    onClick={() => publishNow(draft)}
                  >
                    {publishingId === draft.id ? (<><span className="spinner" /> Publishing…</>) : 'Publish now'}
                  </button>
                )}
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={post.downloading}
                  onClick={() => post.download([draft], `${destinationName(draft)}-post`)}
                >
                  Download
                </button>
                <button className="button button-secondary" type="button" onClick={() => post.copyCaption(draft.caption)}>
                  Copy caption
                </button>
                <button
                  className={`button ${canPublish(draft) ? 'button-secondary' : 'button-primary'}`}
                  type="button"
                  onClick={() => markPublished(draft)}
                >
                  Mark as published
                </button>
                <button className="button button-secondary" type="button" onClick={() => post.reopen(draft)}>
                  Reopen
                </button>
              </>
            )
          )}
        </div>
      ) : (
        <EmptyState
          icon="↗"
          title="Nothing is waiting to be published"
          action={
            <button className="button button-primary" type="button" onClick={() => navigate('queue')}>
              Open Approval Queue
            </button>
          }
        >
          Posts appear here once they are approved in the queue.
        </EmptyState>
      )}

      <div className="section-heading compact">
        <div>
          <h2>Published</h2>
          <p>{plural(published.length, 'post')} recorded as published</p>
        </div>
      </div>

      {published.length ? (
        <div className="queue-list">
          {published.map((draft) =>
            row(
              draft,
              <button className="button button-secondary" type="button" onClick={() => ui.openDraft(draft.id)}>
                View
              </button>
            )
          )}
        </div>
      ) : (
        <p className="small-note">Posts you publish or mark as published are listed here.</p>
      )}
    </section>
  );
}

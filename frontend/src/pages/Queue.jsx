import { EmptyState, PageHeading, PostImage } from '../components/common';
import { useUi, useWorkspace } from '../context/hooks';
import { usePostActions } from '../context/usePostActions';
import { formatDateTime, plural } from '../lib/format';
import { navigate } from '../lib/router';

export default function Queue() {
  const { queue, actions, folderName, destinationName, destinationId } = useWorkspace();
  const ui = useUi();
  const post = usePostActions();

  const ready = queue.filter((draft) => destinationId(draft));

  const approveAll = async () => {
    const waiting = queue.length - ready.length;
    const confirmed = await ui.confirm({
      title: `Approve ${plural(ready.length, 'post')}?`,
      message: 'Approved posts move to Publishing. Nothing is posted to Instagram yet.',
      details: waiting
        ? [`${plural(waiting, 'post')} without a destination will stay in the queue.`]
        : [],
      confirmLabel: 'Approve all',
    });
    if (!confirmed) return;

    ready.forEach((draft) => actions.approveDraft(draft.id));
    ui.notify(`${plural(ready.length, 'post')} approved.`, 'success');
  };

  return (
    <section className="section-block">
      <PageHeading
        eyebrow="REVIEW WORKFLOW"
        title="Approval queue"
        aside={
          <div className="queue-actions">
            <span className="queue-total">{queue.length} waiting</span>
            {ready.length > 1 && (
              <button className="button button-primary" type="button" onClick={approveAll}>
                Approve all ({ready.length})
              </button>
            )}
          </div>
        }
      >
        Give each edited post a final check. Approving needs a destination
        account, set on the post or on its folder.
      </PageHeading>

      {queue.length ? (
        <div className="queue-list">
          {queue.map((draft) => {
            const hasDestination = Boolean(destinationId(draft));

            return (
              <div className="queue-row" key={draft.id}>
                <button
                  type="button"
                  className="post-image-button"
                  onClick={() => ui.openDraft(draft.id)}
                  aria-label="Open queued post"
                >
                  <PostImage source={draft.images?.[0]} alt="" />
                </button>

                <div className="queue-details">
                  <strong>@{draft.sourceAccountUsername || draft.username}</strong>
                  <p>{draft.caption || 'No caption'}</p>
                  <small>
                    {folderName(draft.folderId)} · {plural(draft.images?.length || 0, 'image')} ·
                    queued {formatDateTime(draft.queuedAt)}
                  </small>
                  <small className={hasDestination ? '' : 'bad-text'}>
                    Destination: {destinationName(draft)}
                    {!hasDestination && ' — choose one before approving'}
                  </small>
                </div>

                <div className="queue-actions">
                  <button className="button button-secondary" type="button" onClick={() => ui.openDraft(draft.id)}>
                    Review / edit
                  </button>
                  <button className="button button-secondary" type="button" onClick={() => post.reopen(draft)}>
                    Send back
                  </button>
                  <button className="button button-primary" type="button" onClick={() => post.approve(draft)}>
                    Approve
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon="◷"
          title="Your queue is clear"
          action={
            <button className="button button-primary" type="button" onClick={() => navigate('moderation')}>
              Open Moderation
            </button>
          }
        >
          Add edited posts from Moderation when they are ready for a final check.
        </EmptyState>
      )}
    </section>
  );
}

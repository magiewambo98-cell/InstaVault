import { EmptyState, PageHeading } from '../components/common';
import PostGrid from '../components/PostGrid';
import { useUi, useWorkspace } from '../context/hooks';
import { usePostActions } from '../context/usePostActions';
import { plural } from '../lib/format';
import { navigate } from '../lib/router';

export default function Moderation() {
  const { review, folders, posts } = useWorkspace();
  const ui = useUi();
  const post = usePostActions();

  // Drafts whose folder was removed elsewhere still need a home.
  const known = new Set(folders.map((folder) => folder.id));
  const groups = [
    ...folders.map((folder) => ({
      id: folder.id,
      name: folder.name,
      drafts: review.filter((draft) => draft.folderId === folder.id),
    })),
    {
      id: 'none',
      name: 'No folder',
      drafts: review.filter((draft) => !known.has(draft.folderId)),
    },
  ].filter((group) => group.drafts.length);

  return (
    <section className="section-block">
      <PageHeading
        eyebrow="EDITED CONTENT"
        title="Moderation workspace"
        aside={<span className="queue-total">{plural(review.length, 'draft')} to review</span>}
      >
        Crop images and rewrite captions here, then send each draft to the
        approval queue. Originals are never changed.
      </PageHeading>

      {groups.length ? (
        groups.map((group) => (
          <section className="section-block" key={group.id}>
            <div className="section-heading compact">
              <div>
                <h2>▰ {group.name}</h2>
                <p>{plural(group.drafts.length, 'draft')} in this folder</p>
              </div>
            </div>

            <PostGrid
              kind="draft"
              items={group.drafts}
              footer={(draft) => (
                <div className="post-card-actions">
                  <button className="button button-secondary" type="button" onClick={() => ui.openDraft(draft.id)}>
                    Edit
                  </button>
                  <button className="button button-primary" type="button" onClick={() => post.queue(draft)}>
                    Add to queue
                  </button>
                  <button className="button button-danger-outline" type="button" onClick={() => post.deleteDraft(draft)}>
                    Delete
                  </button>
                </div>
              )}
            />
          </section>
        ))
      ) : (
        <EmptyState
          icon="◉"
          title="No drafts to review"
          action={
            <button className="button button-primary" type="button" onClick={() => navigate(posts.length ? 'library' : 'dashboard')}>
              {posts.length ? 'Open Content Library' : 'Fetch posts'}
            </button>
          }
        >
          {posts.length
            ? 'Open a post in the Content Library and choose “Create draft” to start editing.'
            : 'Fetch some posts first, then create drafts from them.'}
        </EmptyState>
      )}
    </section>
  );
}

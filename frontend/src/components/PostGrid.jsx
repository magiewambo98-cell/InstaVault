import { useUi, useWorkspace } from '../context/hooks';
import { formatDate, plural } from '../lib/format';
import { EmptyState, PostImage, StatusPill } from './common';

function Card({ item, kind, selection, footer }) {
  const { folderName, destinationName, draftForPost } = useWorkspace();
  const { openDraft, openOriginal } = useUi();

  const isOriginal = kind === 'original';
  const draft = isOriginal ? draftForPost(item.id) : null;
  const open = () => (isOriginal ? openOriginal(item.id) : openDraft(item.id));
  const imageCount = item.images?.length || 0;

  return (
    <article className="post-card">
      {selection && (
        <label className="check-control post-select">
          <input
            type="checkbox"
            checked={selection.selected.includes(item.id)}
            onChange={(event) => selection.toggle(item.id, event.target.checked)}
          />
          <span>Select</span>
        </label>
      )}

      <button
        className="post-image-button"
        type="button"
        onClick={open}
        aria-label={isOriginal ? 'View original post' : 'Open draft'}
      >
        <PostImage source={item.images?.[0]} alt="" />
        <span className="image-pill">
          {item.isVideo ? 'Video cover' : plural(imageCount, 'image')}
        </span>
      </button>

      <div className="post-card-body">
        <div className="post-card-top">
          <strong>@{item.sourceAccountUsername || item.username || 'unknown'}</strong>
          <StatusPill
            status={isOriginal ? (draft ? `Draft: ${draft.status}` : 'Original') : item.status}
          />
        </div>

        <p className="post-caption-preview">
          {item.caption || 'No caption.'}
        </p>

        <dl className="post-meta">
          <div><dt>Folder</dt><dd>{folderName(item.folderId)}</dd></div>
          <div><dt>Destination</dt><dd>{destinationName(item)}</dd></div>
          <div><dt>Posted</dt><dd>{formatDate(item.timestamp)}</dd></div>
        </dl>

        {footer?.(item, draft)}
      </div>
    </article>
  );
}

/**
 * Grid of post cards. `kind` is "original" (library posts) or "draft".
 * `footer(item, draft)` renders the action buttons for each card.
 */
export default function PostGrid({ items, kind = 'original', selection, footer, empty }) {
  if (!items.length) {
    return (
      empty || (
        <EmptyState icon="▣" title="No posts to show">
          Fetch posts into a folder to start reviewing content.
        </EmptyState>
      )
    );
  }

  return (
    <div className="post-grid">
      {items.map((item) => (
        <Card
          key={item.id}
          item={item}
          kind={kind}
          selection={selection}
          footer={footer}
        />
      ))}
    </div>
  );
}

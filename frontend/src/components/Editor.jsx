import { useEffect, useState } from 'react';
import { useUi, useWorkspace } from '../context/hooks';
import { usePostActions } from '../context/usePostActions';
import { formatDate, formatDateTime, plural } from '../lib/format';
import { isLocked, STATUS } from '../lib/workspace';
import { DestinationSelect, PostImage, StatusPill } from './common';
import CropPanel from './CropPanel';

const CAPTION_LIMIT = 2200;
const HASHTAG_LIMIT = 30;

/** Renders the open post, if any. Mounted once inside the Shell. */
export default function Editor() {
  const { editor } = useUi();
  const { posts, drafts } = useWorkspace();

  if (!editor) return null;

  const item = (editor.kind === 'draft' ? drafts : posts).find(
    (candidate) => candidate.id === editor.id
  );
  // The item may have been deleted while it was open.
  if (!item) return null;

  // `key` gives each post its own fresh caption / image state.
  return <EditorModal key={`${editor.kind}:${item.id}`} kind={editor.kind} item={item} />;
}

function EditorModal({ kind, item }) {
  const ui = useUi();
  const workspace = useWorkspace();
  const { actions, posts, destinationAccounts } = workspace;
  const post = usePostActions();

  const isDraft = kind === 'draft';
  const locked = isDraft && isLocked(item);
  const editable = isDraft && !locked;
  const images = item.images || [];

  const [position, setPosition] = useState(0);
  const [caption, setCaption] = useState(item.caption || '');
  const [cropping, setCropping] = useState(false);

  const index = Math.min(position, Math.max(images.length - 1, 0));
  const original = isDraft
    ? posts.find((candidate) => candidate.id === item.originalPostId)
    : null;
  const existingDraft = isDraft ? null : workspace.draftForPost(item.id);
  const hashtags = (caption.match(/#[\p{L}\p{N}_]+/gu) || []).length;

  const saveCaption = () => {
    if (editable && caption !== (item.caption || '')) {
      actions.updateDraft(item.id, { caption });
    }
  };

  const close = () => {
    saveCaption();
    ui.closeEditor();
  };

  // No dependency list: re-subscribing each render keeps `close` current.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      if (cropping) setCropping(false);
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const setImages = (next) => actions.updateDraft(item.id, { images: next });

  const moveImage = (offset) => {
    const target = index + offset;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    [next[index], next[target]] = [next[target], next[index]];
    setImages(next);
    setPosition(target);
  };

  const removeImage = () => {
    if (images.length <= 1) return;
    setImages(images.filter((_, current) => current !== index));
    setPosition(Math.max(index - 1, 0));
  };

  const resetToOriginal = async () => {
    const confirmed = await ui.confirm({
      title: 'Reset this draft?',
      message: 'The caption and all images go back to the original post. Your crops and edits are discarded.',
      confirmLabel: 'Reset draft',
      danger: true,
    });
    if (!confirmed) return;

    actions.updateDraft(item.id, {
      caption: original.caption || '',
      images: [...original.images],
    });
    setCaption(original.caption || '');
    setPosition(0);
    ui.notify('Draft reset to the original post.', 'success');
  };

  const title = isDraft ? 'EDITABLE DRAFT' : 'ORIGINAL POST · READ ONLY';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !cropping) close();
      }}
    >
      <section
        className="review-modal"
        role="dialog"
        aria-modal="true"
        aria-label={isDraft ? 'Edit draft' : 'View original post'}
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">{title}</span>
            <h2>
              @{item.sourceAccountUsername || item.username || 'unknown'}{' '}
              {isDraft && <StatusPill status={item.status} />}
            </h2>
            <small>
              Folder: {workspace.folderName(item.folderId)} · Destination:{' '}
              {workspace.destinationName(item)} · Posted {formatDate(item.timestamp)}
            </small>
          </div>

          <button className="icon-button" type="button" onClick={close} aria-label="Close">
            ×
          </button>
        </div>

        <div className="review-layout">
          <div className="review-media">
            <PostImage
              source={images[index]}
              alt={`Image ${index + 1} of ${images.length}`}
              loading="eager"
            />

            {images.length > 1 && (
              <>
                <button
                  className="media-arrow left"
                  type="button"
                  onClick={() => setPosition((index - 1 + images.length) % images.length)}
                  aria-label="Previous image"
                >
                  ‹
                </button>
                <button
                  className="media-arrow right"
                  type="button"
                  onClick={() => setPosition((index + 1) % images.length)}
                  aria-label="Next image"
                >
                  ›
                </button>
              </>
            )}

            <span className="media-counter">
              {images.length ? `${index + 1} / ${images.length}` : 'No images'}
            </span>
          </div>

          <div className="review-tools">
            {cropping ? (
              <CropPanel
                source={images[index]}
                onCancel={() => setCropping(false)}
                onError={(message) => ui.notify(message, 'error')}
                onApply={(reference) => {
                  setImages(images.map((image, current) =>
                    current === index ? reference : image
                  ));
                  setCropping(false);
                  ui.notify('Cropped image saved to this draft.', 'success');
                }}
              />
            ) : (
              <>
                {locked && (
                  <div className="notice notice-info">
                    <span>
                      {item.status === STATUS.PUBLISHED
                        ? `Published ${formatDateTime(item.publishedAt)}.`
                        : 'Approved and ready in Publishing.'}{' '}
                      Reopen it to make changes.
                    </span>
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => post.reopen(item)}
                    >
                      Reopen for editing
                    </button>
                  </div>
                )}

                <div className="tool-heading">
                  <h3>{isDraft ? 'Images in this draft' : 'Images'}</h3>
                  <span>{plural(images.length, 'image')}</span>
                </div>

                <div className="thumbnail-strip">
                  {images.map((image, current) => (
                    <button
                      className={`thumbnail-button ${current === index ? 'selected' : ''}`}
                      type="button"
                      key={`${image}-${current}`}
                      onClick={() => setPosition(current)}
                      aria-label={`Show image ${current + 1}`}
                    >
                      <PostImage source={image} alt="" />
                    </button>
                  ))}
                </div>

                {editable && (
                  <div className="image-tools">
                    <button
                      className="button button-primary"
                      type="button"
                      onClick={() => setCropping(true)}
                      disabled={!images.length}
                    >
                      ✂ Crop
                    </button>
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={() => moveImage(-1)}
                      disabled={index === 0}
                    >
                      ← Move earlier
                    </button>
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={() => moveImage(1)}
                      disabled={index >= images.length - 1}
                    >
                      Move later →
                    </button>
                    <button
                      className="button button-danger-outline"
                      type="button"
                      onClick={removeImage}
                      disabled={images.length <= 1}
                      title={images.length <= 1 ? 'A post needs at least one image' : undefined}
                    >
                      Remove
                    </button>
                  </div>
                )}

                <div className="caption-editor">
                  <div className="tool-heading">
                    <h3>Caption</h3>
                    <span className={caption.length > CAPTION_LIMIT || hashtags > HASHTAG_LIMIT ? 'bad-text' : ''}>
                      {caption.length} / {CAPTION_LIMIT} · {plural(hashtags, 'hashtag')}
                    </span>
                  </div>

                  <textarea
                    value={caption}
                    onChange={(event) => setCaption(event.target.value)}
                    onBlur={saveCaption}
                    readOnly={!editable}
                    rows={7}
                    placeholder={editable ? 'Write the caption…' : 'No caption.'}
                  />

                  {editable && (caption.length > CAPTION_LIMIT || hashtags > HASHTAG_LIMIT) && (
                    <small className="field-error">
                      Instagram allows {CAPTION_LIMIT} characters and {HASHTAG_LIMIT} hashtags per caption.
                    </small>
                  )}
                  {editable && <small className="small-note">Caption changes are saved automatically.</small>}
                </div>

                {editable && (
                  <label className="field destination-field">
                    <span>Destination Instagram account</span>
                    <DestinationSelect
                      value={item.destinationMode === 'individual' ? item.destinationAccountId : ''}
                      onChange={(value) => actions.setDraftDestination(item.id, value)}
                      accounts={destinationAccounts}
                      emptyLabel="Use the folder's default destination"
                    />
                    <small>
                      Choosing an account here overrides the folder default for this post only.
                    </small>
                  </label>
                )}

                <div className="modal-button-row">
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => post.copyCaption(caption)}
                  >
                    Copy caption
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={post.downloading}
                    onClick={() =>
                      post.download([{ ...item, caption }], `${item.sourceAccountUsername || 'post'}-${isDraft ? 'edited' : 'original'}`)
                    }
                  >
                    {post.downloading ? 'Preparing…' : 'Download ZIP'}
                  </button>
                </div>

                {!isDraft && (
                  <>
                    <button
                      className="button button-primary full-button"
                      type="button"
                      onClick={() => post.editOriginal(item)}
                    >
                      {existingDraft ? `Open draft (${existingDraft.status})` : 'Create editable draft'}
                    </button>
                    {item.postUrl && (
                      <a
                        className="button button-secondary full-button"
                        href={item.postUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        View on Instagram ↗
                      </a>
                    )}
                    <button
                      className="button button-danger-outline full-button"
                      type="button"
                      onClick={() => post.deleteOriginals([item.id])}
                    >
                      Delete from library
                    </button>
                  </>
                )}

                {editable && item.status === STATUS.REVIEW && (
                  <button
                    className="button button-primary full-button"
                    type="button"
                    onClick={() => {
                      saveCaption();
                      post.queue(item);
                      ui.closeEditor();
                    }}
                  >
                    Add to approval queue
                  </button>
                )}

                {editable && item.status === STATUS.QUEUED && (
                  <div className="modal-button-row">
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={() => post.reopen(item)}
                    >
                      Return to Moderation
                    </button>
                    <button
                      className="button button-primary"
                      type="button"
                      onClick={() => {
                        saveCaption();
                        if (post.approve(item)) ui.closeEditor();
                      }}
                    >
                      Approve
                    </button>
                  </div>
                )}

                {editable && (
                  <div className="modal-button-row">
                    <button
                      className="button button-secondary"
                      type="button"
                      onClick={resetToOriginal}
                      disabled={!original}
                      title={original ? undefined : 'The original post is no longer in the library'}
                    >
                      Reset to original
                    </button>
                    <button
                      className="button button-danger-outline"
                      type="button"
                      onClick={() => post.deleteDraft(item)}
                    >
                      Delete draft
                    </button>
                  </div>
                )}

                <p className="small-note">
                  {isDraft
                    ? 'This draft is a separate copy. Nothing you change here alters the original post in the Content Library.'
                    : 'Originals are kept exactly as fetched. Create a draft to crop images or rewrite the caption.'}
                </p>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

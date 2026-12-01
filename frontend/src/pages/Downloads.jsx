import { EmptyState, PageHeading } from '../components/common';
import { useWorkspace } from '../context/hooks';
import { usePostActions } from '../context/usePostActions';
import { plural, safeFileName } from '../lib/format';
import { navigate } from '../lib/router';
import { STATUS } from '../lib/workspace';

const imageCount = (items) =>
  items.reduce((sum, item) => sum + (item.images?.length || 0), 0);

export default function Downloads() {
  const { folders, posts, drafts } = useWorkspace();
  const post = usePostActions();

  const packs = (label, originals, edited) => [
    { key: 'originals', title: 'Originals', hint: 'As fetched from Instagram', items: originals, file: `${label}-originals` },
    { key: 'edited', title: 'All edited drafts', hint: 'Cropped images and rewritten captions', items: edited, file: `${label}-edited` },
    {
      key: 'approved',
      title: 'Approved only',
      hint: 'Ready to publish',
      items: edited.filter((draft) => draft.status === STATUS.APPROVED),
      file: `${label}-approved`,
    },
  ];

  const section = (title, subtitle, label, originals, edited) => (
    <article className="panel" key={label}>
      <h3 className="panel-title">{title}</h3>
      <p className="panel-subtitle">{subtitle}</p>

      <div className="download-grid">
        {packs(safeFileName(label), originals, edited).map((pack) => (
          <div className="download-tile" key={pack.key}>
            <strong>{pack.title}</strong>
            <small>{pack.hint}</small>
            <small>
              {plural(pack.items.length, 'post')} · {plural(imageCount(pack.items), 'image')}
            </small>
            <button
              className="button button-secondary"
              type="button"
              disabled={post.downloading || !imageCount(pack.items)}
              onClick={() => post.download(pack.items, pack.file)}
            >
              {post.downloading ? 'Preparing…' : '↓ Download ZIP'}
            </button>
          </div>
        ))}
      </div>
    </article>
  );

  return (
    <section className="section-block">
      <PageHeading eyebrow="YOUR SAVED MEDIA" title="Downloads">
        Download whole folders as ZIP files. Each post gets its own folder
        with numbered images and a caption.txt. To download a single post,
        open it and choose “Download ZIP”.
      </PageHeading>

      {posts.length || drafts.length ? (
        <>
          {section(
            'Everything',
            `${plural(folders.length, 'folder')} in this workspace`,
            'instavault-all',
            posts,
            drafts
          )}

          {folders.map((folder) =>
            section(
              `▰ ${folder.name}`,
              'One folder',
              folder.name,
              posts.filter((item) => item.folderId === folder.id),
              drafts.filter((item) => item.folderId === folder.id)
            )
          )}
        </>
      ) : (
        <EmptyState
          icon="↓"
          title="Nothing to download yet"
          action={
            <button className="button button-primary" type="button" onClick={() => navigate('dashboard')}>
              Fetch posts
            </button>
          }
        >
          Fetched posts and edited drafts become downloadable here.
        </EmptyState>
      )}
    </section>
  );
}

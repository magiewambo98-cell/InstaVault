import { useMemo, useState } from 'react';
import { DestinationSelect, EmptyState, PageHeading } from '../components/common';
import PostGrid from '../components/PostGrid';
import { useUi, useWorkspace } from '../context/hooks';
import { usePostActions } from '../context/usePostActions';
import { plural } from '../lib/format';
import { navigate } from '../lib/router';
import { STATUS } from '../lib/workspace';

const PAGE_SIZE = 60;

export default function Library() {
  const workspace = useWorkspace();
  const { posts, folders, sourceAccounts, destinationAccounts, actions } = workspace;
  const ui = useUi();
  const post = usePostActions();
  const { search, folderId, sourceId } = ui.libraryFilters;

  const [selected, setSelected] = useState([]);
  const [sort, setSort] = useState('fetched');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [bulkDestination, setBulkDestination] = useState('');
  const [olderThan, setOlderThan] = useState('');

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    const matches = posts.filter((item) =>
      (folderId === 'all' || item.folderId === folderId) &&
      (sourceId === 'all' || item.sourceAccountId === sourceId) &&
      (!query ||
        `${item.username} ${item.sourceAccountUsername} ${item.caption} ${workspace.folderName(item.folderId)}`
          .toLowerCase()
          .includes(query))
    );

    if (sort === 'fetched') return matches;
    const direction = sort === 'newest' ? -1 : 1;
    return [...matches].sort(
      (a, b) => direction * String(a.timestamp).localeCompare(String(b.timestamp))
    );
  }, [posts, search, folderId, sourceId, sort, workspace]);

  // Only count selections that still exist and are still in view.
  const visibleIds = new Set(filtered.map((item) => item.id));
  const selection = selected.filter((id) => visibleIds.has(id));
  const allSelected = filtered.length > 0 && selection.length === filtered.length;
  const filtersActive = search || folderId !== 'all' || sourceId !== 'all';

  const toggle = (id, checked) =>
    setSelected((current) =>
      checked ? [...new Set([...current, id])] : current.filter((item) => item !== id)
    );

  const applyDestination = () => {
    actions.setPostsDestination(selection, bulkDestination);
    ui.notify(
      bulkDestination
        ? `Destination set on ${plural(selection.length, 'post')}.`
        : `${plural(selection.length, 'post')} now use their folder's default destination.`,
      'success'
    );
    setSelected([]);
    setBulkDestination('');
  };

  const createDrafts = () => {
    const made = selection.filter((id) => actions.createDraft(id).created).length;
    ui.notify(
      made
        ? `${plural(made, 'draft')} created. Find them in Moderation.`
        : 'All selected posts already have drafts.',
      made ? 'success' : 'info'
    );
    setSelected([]);
  };

  const deleteSelected = async () => {
    if (await post.deleteOriginals(selection)) setSelected([]);
  };

  const deleteOlder = async () => {
    const cutoff = new Date(`${olderThan}T00:00:00`);
    const old = posts
      .filter((item) => item.timestamp && new Date(item.timestamp) < cutoff)
      .map((item) => item.id);

    if (!old.length) {
      ui.notify('No posts were published on Instagram before that date.', 'info');
      return;
    }
    if (await post.deleteOriginals(old)) setOlderThan('');
  };

  return (
    <section className="section-block">
      <PageHeading
        eyebrow="YOUR ORIGINAL CONTENT"
        title="Content library"
        aside={
          <button className="button button-primary" type="button" onClick={() => navigate('dashboard')}>
            + Fetch more
          </button>
        }
      >
        Originals stay exactly as fetched. Editing happens in separate drafts.
      </PageHeading>

      <div className="toolbar">
        <div className="search-box">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={search}
            onChange={(event) => ui.setLibraryFilters({ search: event.target.value })}
            placeholder="Search usernames, captions or folders…"
            aria-label="Search posts"
          />
        </div>

        <select
          className="select"
          value={folderId}
          onChange={(event) => ui.setLibraryFilters({ folderId: event.target.value })}
          aria-label="Filter by folder"
        >
          <option value="all">All folders</option>
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>{folder.name}</option>
          ))}
        </select>

        <select
          className="select"
          value={sourceId}
          onChange={(event) => ui.setLibraryFilters({ sourceId: event.target.value })}
          aria-label="Filter by source account"
        >
          <option value="all">All source accounts</option>
          {sourceAccounts.map((account) => (
            <option key={account.id} value={account.id}>@{account.username}</option>
          ))}
        </select>

        <select
          className="select"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
          aria-label="Sort posts"
        >
          <option value="fetched">Recently fetched</option>
          <option value="newest">Newest on Instagram</option>
          <option value="oldest">Oldest on Instagram</option>
        </select>

        <span className="result-count">
          {filtered.length === posts.length
            ? plural(posts.length, 'original post')
            : `${filtered.length} of ${plural(posts.length, 'original post')}`}
        </span>
      </div>

      {filtered.length > 0 && (
        <div className="panel bulk-bar">
          <label className="check-control">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) =>
                setSelected(event.target.checked ? filtered.map((item) => item.id) : [])
              }
            />
            <span>
              {selection.length
                ? `${selection.length} selected`
                : `Select all ${filtered.length}`}
            </span>
          </label>

          {selection.length > 0 && (
            <div className="bulk-actions">
              <DestinationSelect
                className="select"
                value={bulkDestination}
                onChange={setBulkDestination}
                accounts={destinationAccounts}
                emptyLabel="Use folder default"
                aria-label="Destination for selected posts"
              />
              <button className="button button-secondary" type="button" onClick={applyDestination}>
                Set destination
              </button>
              <button className="button button-secondary" type="button" onClick={createDrafts}>
                Create drafts
              </button>
              <button
                className="button button-secondary"
                type="button"
                disabled={post.downloading}
                onClick={() =>
                  post.download(
                    filtered.filter((item) => selection.includes(item.id)),
                    'instavault-originals'
                  )
                }
              >
                {post.downloading ? 'Preparing…' : 'Download ZIP'}
              </button>
              <button className="button button-danger-outline" type="button" onClick={deleteSelected}>
                Delete
              </button>
            </div>
          )}
        </div>
      )}

      <PostGrid
        items={filtered.slice(0, shown)}
        selection={{ selected: selection, toggle }}
        empty={
          posts.length ? (
            <EmptyState
              icon="⌕"
              title="No posts match these filters"
              action={
                <button className="button button-secondary" type="button" onClick={ui.resetLibraryFilters}>
                  Clear filters
                </button>
              }
            />
          ) : undefined
        }
        footer={(item, draft) => (
          <div className="post-card-actions">
            <button className="button button-secondary" type="button" onClick={() => post.editOriginal(item)}>
              {draft ? 'Open draft' : 'Create draft'}
            </button>
            {draft?.status === STATUS.REVIEW && (
              <button className="button button-primary" type="button" onClick={() => post.queue(draft)}>
                Add to queue
              </button>
            )}
            <button
              className="button button-danger-outline"
              type="button"
              onClick={() => post.deleteOriginals([item.id])}
            >
              Delete
            </button>
          </div>
        )}
      />

      {filtered.length > shown && (
        <div className="load-more">
          <button className="button button-secondary" type="button" onClick={() => setShown(shown + PAGE_SIZE)}>
            Show {Math.min(PAGE_SIZE, filtered.length - shown)} more
          </button>
        </div>
      )}

      {posts.length > 0 && (
        <details className="panel cleanup-panel">
          <summary>Clean up old content</summary>
          <p className="panel-subtitle">
            Delete every original that was published on Instagram before a
            date{filtersActive ? ' (across all folders, ignoring the filters above)' : ''}.
            Drafts made from those posts are deleted too. Nothing changes on Instagram.
          </p>
          <div className="inline-form">
            <label className="field">
              <span>Published before</span>
              <input
                type="date"
                value={olderThan}
                onChange={(event) => setOlderThan(event.target.value)}
              />
            </label>
            <button
              className="button button-danger-outline"
              type="button"
              onClick={deleteOlder}
              disabled={!olderThan}
            >
              Delete older posts
            </button>
          </div>
        </details>
      )}
    </section>
  );
}

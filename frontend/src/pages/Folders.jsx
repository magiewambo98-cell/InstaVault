import { useState } from 'react';
import { DestinationSelect, EmptyState, PageHeading } from '../components/common';
import { useUi, useWorkspace } from '../context/hooks';
import { plural } from '../lib/format';
import { navigate } from '../lib/router';
import { folderContents, validateFolderName } from '../lib/workspace';

export default function Folders() {
  const { data, folders, posts, drafts, sourceAccounts, destinationAccounts, actions, status } =
    useWorkspace();
  const ui = useUi();
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const create = (event) => {
    event.preventDefault();
    const checked = validateFolderName(data, name);
    if (checked.error) return setError(checked.error);

    const id = actions.createFolder(checked.name);
    ui.setFetchPreset({ folderId: id });
    setName('');
    setError('');
    return ui.notify(`Folder “${checked.name}” created. Fetch posts into it from the Dashboard.`, 'success');
  };

  const rename = async (folder) => {
    const next = await ui.prompt({
      title: 'Rename folder',
      label: 'Folder name',
      initialValue: folder.name,
      confirmLabel: 'Rename',
      validate: (value) => validateFolderName(data, value, folder.id).error,
    });
    if (next === null) return;

    actions.renameFolder(folder.id, validateFolderName(data, next, folder.id).name);
    ui.notify('Folder renamed.', 'success');
  };

  const remove = async (folder) => {
    const contents = folderContents(data, folder.id);

    const confirmed = await ui.confirm({
      title: `Delete “${folder.name}”?`,
      message: contents.posts.length || contents.drafts.length
        ? 'Everything inside this folder is permanently deleted from InstaVault:'
        : 'This folder is empty.',
      details: [
        contents.posts.length && plural(contents.posts.length, 'original post'),
        contents.drafts.length &&
          `${plural(contents.drafts.length, 'draft')}, including queued, approved and published ones`,
      ].filter(Boolean),
      confirmLabel: 'Delete folder',
      danger: true,
    });
    if (!confirmed) return;

    actions.deleteFolder(folder.id);
    if (ui.libraryFilters.folderId === folder.id) ui.setLibraryFilters({ folderId: 'all' });
    if (ui.fetchPreset.folderId === folder.id) ui.setFetchPreset({ folderId: '' });
    ui.notify(`Folder “${folder.name}” deleted.`, 'success');
  };

  return (
    <section className="section-block">
      <PageHeading eyebrow="CONTENT ORGANISATION" title="Your folders">
        Create folders for projects, clients or topics. Each folder can
        hold posts from several Instagram source accounts and has its own
        default destination.
      </PageHeading>

      <form className="panel" onSubmit={create}>
        <h3 className="panel-title">Create a new folder</h3>
        <div className="inline-form">
          <label className="field">
            <span>Folder name</span>
            <input
              value={name}
              maxLength={60}
              onChange={(event) => { setName(event.target.value); setError(''); }}
              placeholder="e.g. Kenyatta University"
            />
          </label>
          <button
            className="button button-primary"
            type="submit"
            disabled={status !== 'ready'}
          >
            + Create folder
          </button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>

      {folders.length ? (
        <div className="card-list">
          {folders.map((folder) => {
            const folderPosts = posts.filter((item) => item.folderId === folder.id);
            const draftCount = drafts.filter((item) => item.folderId === folder.id).length;
            const sources = sourceAccounts
              .map((account) => ({
                ...account,
                count: folderPosts.filter((item) => item.sourceAccountId === account.id).length,
              }))
              .filter((account) => account.count > 0);

            return (
              <article className="panel folder-card" key={folder.id}>
                <div className="folder-card-header">
                  <div>
                    <h3 className="panel-title">▰ {folder.name}</h3>
                    <p className="panel-subtitle">
                      {plural(folderPosts.length, 'original post')} · {plural(draftCount, 'draft')}
                    </p>
                  </div>

                  <div className="queue-actions">
                    <button
                      className="button button-primary"
                      type="button"
                      onClick={() => {
                        ui.setFetchPreset({ folderId: folder.id });
                        navigate('dashboard');
                      }}
                    >
                      Fetch into folder
                    </button>
                    <button
                      className="button button-secondary"
                      type="button"
                      disabled={!folderPosts.length}
                      onClick={() => {
                        ui.setLibraryFilters({ search: '', folderId: folder.id, sourceId: 'all' });
                        navigate('library');
                      }}
                    >
                      View posts
                    </button>
                    <button className="button button-secondary" type="button" onClick={() => rename(folder)}>
                      Rename
                    </button>
                    <button className="button button-danger-outline" type="button" onClick={() => remove(folder)}>
                      Delete
                    </button>
                  </div>
                </div>

                <div className="folder-card-body">
                  <label className="field">
                    <span>Default destination for this folder</span>
                    <DestinationSelect
                      value={folder.destinationAccountId || ''}
                      onChange={(value) => actions.setFolderDestination(folder.id, value)}
                      accounts={destinationAccounts}
                      emptyLabel="No default destination"
                    />
                    <small>
                      {destinationAccounts.length
                        ? 'Posts without their own destination use this account.'
                        : 'Add destination accounts on the Instagram Accounts page first.'}
                    </small>
                  </label>

                  <div className="field">
                    <span>Sources in this folder</span>
                    {sources.length ? (
                      <div className="chip-list">
                        {sources.map((account) => (
                          <button
                            className="chip"
                            type="button"
                            key={account.id}
                            title="Show these posts in the library"
                            onClick={() => {
                              ui.setLibraryFilters({ search: '', folderId: folder.id, sourceId: account.id });
                              navigate('library');
                            }}
                          >
                            @{account.username} <b>{account.count}</b>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <small>Nothing fetched into this folder yet.</small>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="▰" title="No folders yet">
          Create your first folder above to begin organising content.
        </EmptyState>
      )}
    </section>
  );
}

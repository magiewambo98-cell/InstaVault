import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as ws from '../lib/workspace';
import { WorkspaceStore } from '../lib/workspaceStore';
import { useUi, WorkspaceContext } from './hooks';

/**
 * Gives every page the workspace plus named actions. The rules live in
 * lib/workspace.js; loading and saving live in lib/workspaceStore.js.
 * Mounted once per signed-in user.
 */
export default function WorkspaceProvider({ children }) {
  const { notify } = useUi();

  const [store] = useState(
    () =>
      new WorkspaceStore({
        onConflict: () =>
          notify(
            'This workspace was changed in another tab or device. The latest version has been loaded.',
            'info'
          ),
      })
  );

  const { data, status, saveState } = useSyncExternalStore(
    store.subscribe,
    store.getState
  );

  useEffect(() => {
    store.start();

    const warnIfUnsaved = (event) => {
      if (store.hasUnsavedChanges()) event.preventDefault();
    };
    window.addEventListener('pagehide', store.saveOnExit);
    window.addEventListener('beforeunload', warnIfUnsaved);

    return () => {
      window.removeEventListener('pagehide', store.saveOnExit);
      window.removeEventListener('beforeunload', warnIfUnsaved);
      store.dispose();
    };
  }, [store]);

  const actions = useMemo(() => {
    const now = () => new Date().toISOString();
    const { apply } = store;

    return {
      createFolder(name) {
        const id = ws.makeId('folder');
        apply((d) => ws.addFolder(d, { id, name, now: now() }));
        return id;
      },
      renameFolder: (id, name) => apply((d) => ws.renameFolder(d, id, name)),
      deleteFolder: (id) => apply((d) => ws.deleteFolder(d, id)),
      setFolderDestination: (id, destinationId) =>
        apply((d) => ws.setFolderDestination(d, id, destinationId)),
      setFolderSource: (id, sourceId, included) =>
        apply((d) => ws.setFolderSource(d, id, sourceId, included)),

      /** Returns `{ added }`: how many of the fetched posts were new. */
      importPosts({ folderId, username, posts }) {
        const result = ws.importPosts(store.data, {
          folderId, username, posts, now: now(),
        });
        apply(() => result.data);
        return result;
      },
      deletePosts: (ids) => apply((d) => ws.deletePosts(d, ids)),
      setPostsDestination: (ids, destinationId) =>
        apply((d) => ws.setPostsDestination(d, ids, destinationId)),

      /** Returns `{ draftId, created }` for the new or existing draft. */
      createDraft(postId) {
        const result = ws.createDraft(store.data, {
          id: ws.makeId('draft'), postId, now: now(),
        });
        apply(() => result.data);
        return result;
      },
      updateDraft: (id, changes) =>
        apply((d) => ws.updateDraft(d, id, changes, now())),
      setDraftDestination: (id, destinationId) =>
        apply((d) => ws.setDraftDestination(d, id, destinationId, now())),
      queueDraft: (id) => apply((d) => ws.queueDraft(d, id, now())),
      reopenDraft: (id) => apply((d) => ws.reopenDraft(d, id, now())),
      approveDraft: (id) => apply((d) => ws.approveDraft(d, id, now())),
      markPublished: (id, details = {}) =>
        apply((d) => ws.markPublished(d, id, { ...details, now: now() })),
      deleteDrafts: (ids) => apply((d) => ws.deleteDrafts(d, ids)),

      deleteSource: (id) => apply((d) => ws.deleteSource(d, id)),
      addDestination: (id, username) =>
        apply((d) => ws.addDestination(d, { id, username, now: now() })),
      removeDestination: (id) => apply((d) => ws.removeDestination(d, id)),
    };
  }, [store]);

  const value = useMemo(() => {
    const folderById = new Map(data.folders.map((item) => [item.id, item]));
    const destinationById = new Map(
      data.destinationAccounts.map((item) => [item.id, item])
    );

    return {
      ...data,
      data,
      status,
      saveState,
      reload: store.load,
      /** Saves immediately; used before signing out. */
      flush: store.save,
      actions,

      review: ws.reviewDrafts(data),
      queue: ws.queuedDrafts(data),
      approved: ws.approvedDrafts(data),
      published: ws.publishedDrafts(data),

      folderName: (id) => folderById.get(id)?.name || 'No folder',
      destinationId: (item) => ws.effectiveDestinationId(data, item),
      destinationName(item) {
        const account = destinationById.get(ws.effectiveDestinationId(data, item));
        return account ? `@${account.username}` : 'Not assigned';
      },
      draftForPost: (postId) => ws.draftForPost(data, postId),
    };
  }, [data, status, saveState, store, actions]);

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

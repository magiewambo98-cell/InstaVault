/**
 * Pure workspace logic: no React, no network. Every function takes
 * the current workspace and returns a new one, which keeps the rules
 * (what gets deleted with what, who inherits which destination) in
 * one testable place.
 *
 * Shape (version 5):
 *   folders             { id, name, sourceAccountIds[], destinationAccountId, createdAt }
 *   sourceAccounts      { id, username, createdAt, lastFetched }
 *   destinationAccounts { id, username, createdAt }
 *   posts               originals fetched from Instagram — never edited
 *   drafts              editable copies; `status` drives the workflow:
 *                       Review → Queued → Approved → Published
 */

export const WORKSPACE_VERSION = 5;

export const STATUS = {
  REVIEW: 'Review',
  QUEUED: 'Queued',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
};

const STATUSES = Object.values(STATUS);

export const emptyWorkspace = () => ({
  folders: [],
  sourceAccounts: [],
  destinationAccounts: [],
  posts: [],
  drafts: [],
});

export const makeId = (prefix = 'item') =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const list = (value) => (Array.isArray(value) ? value : []);
const unique = (values) => [...new Set(values.filter(Boolean))];

// ---------------------------------------------------------------
// Loading and upgrading saved data
// ---------------------------------------------------------------

/**
 * Accepts whatever the server has stored (including workspaces saved
 * by InstaVault 4 and earlier) and returns a valid version-5 workspace.
 *
 * Older versions kept a separate `queue` array holding full copies of
 * drafts, plus `approvedIds`. Both are folded into `draft.status`.
 */
export function upgradeWorkspace(raw, newId = makeId) {
  const saved = raw || {};
  const now = new Date().toISOString();

  let folders = list(saved.folders).map((folder) => ({ ...folder }));
  const savedPosts = list(saved.posts);

  // Content from before folders existed goes into one catch-all folder.
  let fallbackFolderId = '';
  const needsFallback =
    savedPosts.some((post) => !post.folderId) ||
    list(saved.drafts).some((draft) => !draft.folderId) ||
    list(saved.queue).some((item) => !item.folderId);

  if (needsFallback) {
    fallbackFolderId = folders[0]?.id || '';
    if (!fallbackFolderId) {
      fallbackFolderId = newId('folder');
      folders.push({
        id: fallbackFolderId,
        name: 'Imported content',
        sourceAccountIds: [],
        destinationAccountId: '',
        createdAt: now,
      });
    }
  }

  const cleanItem = ({ folderName: _unused, ...item }) => ({
    ...item,
    folderId: item.folderId || fallbackFolderId,
    destinationAccountId: item.destinationAccountId || '',
    destinationMode:
      item.destinationMode ||
      (item.destinationAccountId ? 'individual' : 'inherit'),
    images: [...list(item.images)],
    caption: item.caption ?? '',
  });

  const posts = savedPosts.map((post) => ({
    ...cleanItem(post),
    status: 'Original',
  }));
  const postById = new Map(posts.map((post) => [post.id, post]));

  // Very old drafts reused the original post's id; give those their own.
  const renamed = new Map();

  const drafts = list(saved.drafts).map((draft) => {
    const original =
      postById.get(draft.originalPostId) || postById.get(draft.id);
    const independent =
      draft.originalPostId && draft.id !== draft.originalPostId;
    const id = independent ? draft.id : newId('draft');
    renamed.set(draft.id, id);

    return {
      ...cleanItem({ ...draft, folderId: draft.folderId || original?.folderId }),
      id,
      originalPostId: draft.originalPostId || original?.id || draft.id,
      sourceAccountId: draft.sourceAccountId || original?.sourceAccountId || '',
      sourceAccountUsername:
        draft.sourceAccountUsername ||
        original?.sourceAccountUsername ||
        original?.username ||
        draft.username ||
        '',
      caption: draft.caption ?? original?.caption ?? '',
      status: STATUSES.includes(draft.status) ? draft.status : STATUS.REVIEW,
    };
  });

  const draftById = new Map(drafts.map((draft) => [draft.id, draft]));

  list(saved.queue).forEach((item, index) => {
    let draft = draftById.get(renamed.get(item.id) || item.id);

    if (!draft) {
      draft = drafts.find(
        (candidate) =>
          candidate.originalPostId === item.originalPostId &&
          candidate.sourceAccountId === item.sourceAccountId
      );
    }

    if (!draft) {
      draft = {
        ...cleanItem(item),
        id: newId('draft'),
        originalPostId: item.originalPostId || item.id,
      };
      drafts.push(draft);
      draftById.set(draft.id, draft);
    }

    draft.status = STATUS.QUEUED;
    draft.queuedAt = draft.queuedAt || item.updatedAt || now;
    draft.queueOrder = index;
  });

  list(saved.approvedIds).forEach((id) => {
    const draft = draftById.get(renamed.get(id) || id);
    if (draft && draft.status !== STATUS.PUBLISHED) {
      draft.status = STATUS.APPROVED;
      draft.approvedAt = draft.approvedAt || draft.updatedAt || now;
    }
  });

  // A folder lists every source that has content in it.
  const sourcesByFolder = new Map(
    folders.map((folder) => [folder.id, new Set(list(folder.sourceAccountIds))])
  );
  [...posts, ...drafts].forEach((item) => {
    if (item.sourceAccountId && sourcesByFolder.has(item.folderId)) {
      sourcesByFolder.get(item.folderId).add(item.sourceAccountId);
    }
  });

  folders = folders.map((folder) => ({
    ...folder,
    destinationAccountId: folder.destinationAccountId || '',
    sourceAccountIds: [...sourcesByFolder.get(folder.id)],
  }));

  return {
    folders,
    sourceAccounts: list(saved.sourceAccounts),
    destinationAccounts: list(saved.destinationAccounts),
    posts,
    drafts,
  };
}

// ---------------------------------------------------------------
// Reading
// ---------------------------------------------------------------

const byStatus = (data, status) =>
  data.drafts.filter((draft) => draft.status === status);

export const reviewDrafts = (data) => byStatus(data, STATUS.REVIEW);

export const queuedDrafts = (data) =>
  byStatus(data, STATUS.QUEUED).sort((a, b) =>
    String(a.queuedAt || '').localeCompare(String(b.queuedAt || ''))
  );

export const approvedDrafts = (data) => byStatus(data, STATUS.APPROVED);

export const publishedDrafts = (data) =>
  byStatus(data, STATUS.PUBLISHED).sort((a, b) =>
    String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''))
  );

export const isLocked = (draft) =>
  draft.status === STATUS.APPROVED || draft.status === STATUS.PUBLISHED;

/** A post's own destination wins; otherwise it inherits its folder's. */
export function effectiveDestinationId(data, item) {
  if (!item) return '';
  if (item.destinationMode === 'individual' && item.destinationAccountId) {
    return item.destinationAccountId;
  }
  return (
    data.folders.find((folder) => folder.id === item.folderId)
      ?.destinationAccountId || ''
  );
}

export const draftForPost = (data, postId) =>
  data.drafts.find((draft) => draft.originalPostId === postId) || null;

export function destinationInUse(data, destinationId) {
  const pinned = (item) =>
    item.destinationMode === 'individual' &&
    item.destinationAccountId === destinationId;

  return (
    data.folders.some((folder) => folder.destinationAccountId === destinationId) ||
    data.posts.some(pinned) ||
    data.drafts.some(pinned)
  );
}

// ---------------------------------------------------------------
// Folders
// ---------------------------------------------------------------

export function validateFolderName(data, name, exceptId = '') {
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { error: 'Enter a folder name.' };
  if (clean.length > 60) return { error: 'Folder names can be up to 60 characters.' };
  const taken = data.folders.some(
    (folder) =>
      folder.id !== exceptId &&
      folder.name.toLowerCase() === clean.toLowerCase()
  );
  return taken ? { error: 'A folder with this name already exists.' } : { name: clean };
}

export function addFolder(data, { id, name, now }) {
  return {
    ...data,
    folders: [
      ...data.folders,
      {
        id,
        name,
        sourceAccountIds: [],
        destinationAccountId: '',
        createdAt: now,
      },
    ],
  };
}

const patchFolder = (data, folderId, change) => ({
  ...data,
  folders: data.folders.map((folder) =>
    folder.id === folderId ? { ...folder, ...change(folder) } : folder
  ),
});

export const renameFolder = (data, folderId, name) =>
  patchFolder(data, folderId, () => ({ name }));

export const setFolderDestination = (data, folderId, destinationAccountId) =>
  patchFolder(data, folderId, () => ({ destinationAccountId }));

export const setFolderSource = (data, folderId, sourceAccountId, included) =>
  patchFolder(data, folderId, (folder) => ({
    sourceAccountIds: included
      ? unique([...list(folder.sourceAccountIds), sourceAccountId])
      : list(folder.sourceAccountIds).filter((id) => id !== sourceAccountId),
  }));

/** What deleting a folder would remove, for the confirmation dialog. */
export function folderContents(data, folderId) {
  const posts = data.posts.filter((post) => post.folderId === folderId);
  const postIds = new Set(posts.map((post) => post.id));
  const drafts = data.drafts.filter(
    (draft) => draft.folderId === folderId || postIds.has(draft.originalPostId)
  );
  return { posts, drafts };
}

export function deleteFolder(data, folderId) {
  const { posts, drafts } = folderContents(data, folderId);
  const postIds = new Set(posts.map((post) => post.id));
  const draftIds = new Set(drafts.map((draft) => draft.id));

  return {
    ...data,
    folders: data.folders.filter((folder) => folder.id !== folderId),
    posts: data.posts.filter((post) => !postIds.has(post.id)),
    drafts: data.drafts.filter((draft) => !draftIds.has(draft.id)),
  };
}

// ---------------------------------------------------------------
// Fetched posts
// ---------------------------------------------------------------

/**
 * Adds freshly fetched posts to a folder. Posts already in that folder
 * are kept as they are. Returns the new workspace and how many were new.
 */
export function importPosts(data, { folderId, username, posts, now }) {
  const sourceAccountId = username.toLowerCase();
  const existing = new Set(data.posts.map((post) => post.id));

  const incoming = posts
    .map((post) => ({
      ...post,
      id: `${folderId}::${sourceAccountId}::${post.id || post.shortCode}`,
      originalPostId: String(post.id || post.shortCode),
      folderId,
      sourceAccountId,
      sourceAccountUsername: username,
      destinationAccountId: '',
      destinationMode: 'inherit',
      images: [...list(post.images)],
      caption: post.caption || '',
      status: 'Original',
      fetchedAt: now,
    }))
    .filter((post) => !existing.has(post.id));

  const known = data.sourceAccounts.some(
    (account) => account.id === sourceAccountId
  );

  const next = {
    ...data,
    sourceAccounts: known
      ? data.sourceAccounts.map((account) =>
          account.id === sourceAccountId
            ? { ...account, username, lastFetched: now }
            : account
        )
      : [
          ...data.sourceAccounts,
          { id: sourceAccountId, username, createdAt: now, lastFetched: now },
        ],
    posts: [...incoming, ...data.posts],
  };

  return {
    data: setFolderSource(next, folderId, sourceAccountId, true),
    added: incoming.length,
    sourceAccountId,
  };
}

/** Deletes originals together with every draft made from them. */
export function deletePosts(data, postIds) {
  const ids = new Set(postIds);
  return {
    ...data,
    posts: data.posts.filter((post) => !ids.has(post.id)),
    drafts: data.drafts.filter((draft) => !ids.has(draft.originalPostId)),
  };
}

export const countDraftsOf = (data, postIds) => {
  const ids = new Set(postIds);
  return data.drafts.filter((draft) => ids.has(draft.originalPostId)).length;
};

/** Pins a destination on posts (and their drafts); '' returns them to the folder default. */
export function setPostsDestination(data, postIds, destinationAccountId) {
  const ids = new Set(postIds);
  const change = {
    destinationAccountId,
    destinationMode: destinationAccountId ? 'individual' : 'inherit',
  };

  return {
    ...data,
    posts: data.posts.map((post) =>
      ids.has(post.id) ? { ...post, ...change } : post
    ),
    drafts: data.drafts.map((draft) =>
      ids.has(draft.originalPostId) ? { ...draft, ...change } : draft
    ),
  };
}

// ---------------------------------------------------------------
// Drafts and the approval workflow
// ---------------------------------------------------------------

/** Makes an editable copy of an original (or returns the existing one). */
export function createDraft(data, { id, postId, now }) {
  const existing = draftForPost(data, postId);
  if (existing) return { data, draftId: existing.id, created: false };

  const post = data.posts.find((item) => item.id === postId);
  if (!post) return { data, draftId: null, created: false };

  const draft = {
    ...post,
    id,
    originalPostId: post.id,
    images: [...post.images],
    status: STATUS.REVIEW,
    createdAt: now,
    updatedAt: now,
  };

  return {
    data: { ...data, drafts: [...data.drafts, draft] },
    draftId: id,
    created: true,
  };
}

export function updateDraft(data, draftId, changes, now) {
  return {
    ...data,
    drafts: data.drafts.map((draft) =>
      draft.id === draftId ? { ...draft, ...changes, updatedAt: now } : draft
    ),
  };
}

export function setDraftDestination(data, draftId, destinationAccountId, now) {
  return updateDraft(
    data,
    draftId,
    {
      destinationAccountId,
      destinationMode: destinationAccountId ? 'individual' : 'inherit',
    },
    now
  );
}

export const queueDraft = (data, draftId, now) =>
  updateDraft(data, draftId, { status: STATUS.QUEUED, queuedAt: now }, now);

/** Sends a draft back to Moderation from the queue, Approved or Published. */
export const reopenDraft = (data, draftId, now) =>
  updateDraft(
    data,
    draftId,
    { status: STATUS.REVIEW, queuedAt: null, approvedAt: null },
    now
  );

export const approveDraft = (data, draftId, now) =>
  updateDraft(data, draftId, { status: STATUS.APPROVED, approvedAt: now }, now);

export const markPublished = (data, draftId, { url = '', via = 'manual', now }) =>
  updateDraft(
    data,
    draftId,
    {
      status: STATUS.PUBLISHED,
      publishedAt: now,
      publishedUrl: url,
      publishedVia: via,
      publishedTo: effectiveDestinationId(
        data,
        data.drafts.find((draft) => draft.id === draftId)
      ),
    },
    now
  );

export function deleteDrafts(data, draftIds) {
  const ids = new Set(draftIds);
  return { ...data, drafts: data.drafts.filter((draft) => !ids.has(draft.id)) };
}

// ---------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------

export function deleteSource(data, sourceAccountId) {
  return {
    ...data,
    sourceAccounts: data.sourceAccounts.filter(
      (account) => account.id !== sourceAccountId
    ),
    folders: data.folders.map((folder) => ({
      ...folder,
      sourceAccountIds: list(folder.sourceAccountIds).filter(
        (id) => id !== sourceAccountId
      ),
    })),
    posts: data.posts.filter((post) => post.sourceAccountId !== sourceAccountId),
    drafts: data.drafts.filter(
      (draft) => draft.sourceAccountId !== sourceAccountId
    ),
  };
}

export function validateDestination(data, value) {
  const username = String(value || '').trim().replace(/^@/, '');
  if (!username) return { error: 'Enter a destination account username.' };
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) {
    return {
      error: 'Instagram usernames use letters, numbers, dots and underscores.',
    };
  }
  const id = `destination-${username.toLowerCase()}`;
  if (data.destinationAccounts.some((account) => account.id === id)) {
    return { error: 'This destination account already exists.' };
  }
  return { id, username };
}

export const addDestination = (data, { id, username, now }) => ({
  ...data,
  destinationAccounts: [
    ...data.destinationAccounts,
    { id, username, createdAt: now },
  ],
});

export const removeDestination = (data, destinationId) => ({
  ...data,
  destinationAccounts: data.destinationAccounts.filter(
    (account) => account.id !== destinationId
  ),
});

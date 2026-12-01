import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws from './workspace.js';

let counter = 0;
const id = (prefix) => `${prefix}-${++counter}`;
const now = '2026-12-01T10:00:00.000Z';

function sample() {
  let data = ws.emptyWorkspace();
  data = ws.addFolder(data, { id: 'f1', name: 'Clients', now });
  data = ws.addDestination(data, { id: 'destination-shop', username: 'shop', now });
  ({ data } = ws.importPosts(data, {
    folderId: 'f1',
    username: 'Nasa',
    now,
    posts: [
      { id: '1', caption: 'one', images: ['a.jpg'] },
      { id: '2', caption: 'two', images: ['b.jpg', 'c.jpg'] },
    ],
  }));
  return data;
}

test('upgrading a version-4 workspace folds queue and approvals into draft status', () => {
  const v4 = {
    version: 4,
    folders: [{ id: 'f1', name: 'Clients', sourceAccountIds: [] }],
    posts: [
      { id: 'p1', folderId: 'f1', folderName: 'Clients', sourceAccountId: 'nasa', images: ['a.jpg'], caption: 'orig' },
      { id: 'p2', folderId: 'f1', sourceAccountId: 'nasa', images: ['b.jpg'] },
      { id: 'p3', folderId: 'f1', sourceAccountId: 'esa', images: ['c.jpg'] },
    ],
    drafts: [
      { id: 'd1', originalPostId: 'p1', folderId: 'f1', sourceAccountId: 'nasa', caption: 'edited', images: ['a.jpg'], status: 'Queued' },
      { id: 'd2', originalPostId: 'p2', folderId: 'f1', sourceAccountId: 'nasa', images: ['b.jpg'], status: 'Approved' },
      { id: 'd3', originalPostId: 'p3', folderId: 'f1', sourceAccountId: 'esa', images: ['c.jpg'], status: 'Review' },
    ],
    queue: [{ id: 'd1', originalPostId: 'p1', sourceAccountId: 'nasa', caption: 'edited', images: ['a.jpg'] }],
    approvedIds: ['d2'],
  };

  const data = ws.upgradeWorkspace(v4, id);

  assert.equal(data.posts.length, 3);
  assert.equal(data.posts[0].folderName, undefined);
  assert.deepEqual(ws.queuedDrafts(data).map((d) => d.id), ['d1']);
  assert.deepEqual(ws.approvedDrafts(data).map((d) => d.id), ['d2']);
  assert.deepEqual(ws.reviewDrafts(data).map((d) => d.id), ['d3']);
  assert.equal(data.drafts[0].caption, 'edited');
  assert.deepEqual(data.folders[0].sourceAccountIds.sort(), ['esa', 'nasa']);

  // Upgrading twice changes nothing further.
  assert.deepEqual(ws.upgradeWorkspace(data, id), data);
});

test('upgrading keeps queue items that have no matching draft', () => {
  const data = ws.upgradeWorkspace({
    posts: [{ id: 'p1', images: ['a.jpg'] }],
    queue: [{ id: 'p1', caption: 'queued copy', images: ['a.jpg'] }],
  }, id);

  assert.equal(data.folders[0].name, 'Imported content');
  assert.equal(data.posts[0].folderId, data.folders[0].id);
  assert.equal(ws.queuedDrafts(data).length, 1);
  assert.equal(ws.queuedDrafts(data)[0].originalPostId, 'p1');
  assert.notEqual(ws.queuedDrafts(data)[0].id, 'p1');
});

test('an empty or missing workspace upgrades to an empty one', () => {
  assert.deepEqual(ws.upgradeWorkspace(null), ws.emptyWorkspace());
});

test('importing reports how many posts were new and skips duplicates', () => {
  const data = sample();
  assert.equal(data.posts.length, 2);
  assert.deepEqual(data.folders[0].sourceAccountIds, ['nasa']);
  assert.equal(data.sourceAccounts[0].username, 'Nasa');

  const again = ws.importPosts(data, {
    folderId: 'f1',
    username: 'nasa',
    now,
    posts: [{ id: '2', images: [] }, { id: '3', images: ['d.jpg'] }],
  });
  assert.equal(again.added, 1);
  assert.equal(again.data.posts.length, 3);
  assert.equal(again.data.sourceAccounts.length, 1);
});

test('the same post can live in two folders independently', () => {
  let data = ws.addFolder(sample(), { id: 'f2', name: 'Other', now });
  const result = ws.importPosts(data, {
    folderId: 'f2', username: 'nasa', now, posts: [{ id: '1', images: ['a.jpg'] }],
  });
  assert.equal(result.added, 1);
});

test('drafts copy the original, including a pinned destination, and never change it', () => {
  let data = sample();
  const postId = data.posts[0].id;
  data = ws.setPostsDestination(data, [postId], 'destination-shop');

  const made = ws.createDraft(data, { id: 'd1', postId, now });
  assert.equal(made.created, true);
  assert.equal(made.data.drafts[0].destinationAccountId, 'destination-shop');
  assert.equal(made.data.drafts[0].status, ws.STATUS.REVIEW);

  const repeat = ws.createDraft(made.data, { id: 'd2', postId, now });
  assert.equal(repeat.created, false);
  assert.equal(repeat.draftId, 'd1');

  const edited = ws.updateDraft(made.data, 'd1', { caption: 'new', images: ['x.jpg'] }, now);
  assert.equal(edited.posts.find((p) => p.id === postId).caption, data.posts[0].caption);
  assert.deepEqual(edited.posts.find((p) => p.id === postId).images, data.posts[0].images);
});

test('the workflow moves Review → Queued → Approved → Published and back', () => {
  let { data } = ws.createDraft(sample(), { id: 'd1', postId: sample().posts[0].id, now });

  data = ws.queueDraft(data, 'd1', now);
  assert.equal(ws.queuedDrafts(data).length, 1);
  assert.equal(ws.reviewDrafts(data).length, 0);

  data = ws.approveDraft(data, 'd1', now);
  assert.equal(ws.approvedDrafts(data).length, 1);
  assert.equal(ws.isLocked(data.drafts[0]), true);

  data = ws.setFolderDestination(data, 'f1', 'destination-shop');
  data = ws.markPublished(data, 'd1', { url: 'https://instagram.com/p/x', now });
  assert.equal(ws.publishedDrafts(data)[0].publishedTo, 'destination-shop');

  data = ws.reopenDraft(data, 'd1', now);
  assert.equal(ws.reviewDrafts(data).length, 1);
});

test('destinations: a post-level choice overrides the folder default', () => {
  let data = ws.setFolderDestination(sample(), 'f1', 'destination-shop');
  const post = data.posts[0];
  assert.equal(ws.effectiveDestinationId(data, post), 'destination-shop');

  data = ws.addDestination(data, { id: 'destination-other', username: 'other', now });
  data = ws.setPostsDestination(data, [post.id], 'destination-other');
  assert.equal(
    ws.effectiveDestinationId(data, data.posts.find((p) => p.id === post.id)),
    'destination-other'
  );
  assert.equal(ws.destinationInUse(data, 'destination-other'), true);

  data = ws.setPostsDestination(data, [post.id], '');
  assert.equal(ws.destinationInUse(data, 'destination-other'), false);
});

test('deleting cascades: posts take their drafts, folders and sources take everything', () => {
  const base = sample();
  const [first, second] = base.posts;
  let { data } = ws.createDraft(base, { id: 'd1', postId: first.id, now });
  ({ data } = ws.createDraft(data, { id: 'd2', postId: second.id, now }));

  const withoutPost = ws.deletePosts(data, [first.id]);
  assert.deepEqual(withoutPost.drafts.map((d) => d.id), ['d2']);

  const contents = ws.folderContents(data, 'f1');
  assert.equal(contents.posts.length, 2);
  assert.equal(contents.drafts.length, 2);

  const withoutFolder = ws.deleteFolder(data, 'f1');
  assert.equal(withoutFolder.posts.length + withoutFolder.drafts.length, 0);
  assert.equal(withoutFolder.destinationAccounts.length, 1);

  const withoutSource = ws.deleteSource(data, 'nasa');
  assert.equal(withoutSource.posts.length + withoutSource.drafts.length, 0);
  assert.deepEqual(withoutSource.folders[0].sourceAccountIds, []);
});

test('names are validated', () => {
  const data = sample();
  assert.ok(ws.validateFolderName(data, '  ').error);
  assert.ok(ws.validateFolderName(data, 'clients').error);
  assert.equal(ws.validateFolderName(data, 'clients', 'f1').name, 'clients');
  assert.ok(ws.validateDestination(data, '@Shop').error);
  assert.ok(ws.validateDestination(data, 'bad name').error);
  assert.equal(ws.validateDestination(data, '@New.One').id, 'destination-new.one');
});

import { useState } from 'react';
import { countDraftsOf } from '../lib/workspace';
import { downloadPostsZip } from '../lib/images';
import { plural } from '../lib/format';
import { useUi, useWorkspace } from './hooks';

/**
 * Actions on posts and drafts that several pages share, including
 * their confirmation dialogs and messages.
 */
export function usePostActions() {
  const { data, actions, destinationId } = useWorkspace();
  const ui = useUi();
  const [downloading, setDownloading] = useState(false);

  return {
    downloading,

    /** Opens the editable draft of an original, creating it if needed. */
    editOriginal(post) {
      const { draftId, created } = actions.createDraft(post.id);
      if (!draftId) return;
      ui.openDraft(draftId);
      if (created) {
        ui.notify('Draft created. The original stays unchanged in the library.', 'success');
      }
    },

    async deleteOriginals(postIds) {
      if (!postIds.length) return false;
      const drafts = countDraftsOf(data, postIds);

      const confirmed = await ui.confirm({
        title: `Delete ${plural(postIds.length, 'original post')}?`,
        message: 'This removes them from your InstaVault workspace. Nothing changes on Instagram.',
        details: drafts
          ? [`${plural(drafts, 'draft')} made from them will also be deleted, including queued, approved and published ones.`]
          : [],
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return false;

      actions.deletePosts(postIds);
      ui.notify(`${plural(postIds.length, 'post')} deleted.`, 'success');
      return true;
    },

    async deleteDraft(draft) {
      const confirmed = await ui.confirm({
        title: 'Delete this draft?',
        message: 'Your edits are removed. The original post stays in the Content Library.',
        confirmLabel: 'Delete draft',
        danger: true,
      });
      if (!confirmed) return false;

      actions.deleteDrafts([draft.id]);
      ui.notify('Draft deleted.', 'success');
      return true;
    },

    queue(draft) {
      actions.queueDraft(draft.id);
      ui.notify('Added to the approval queue.', 'success');
    },

    /** Approval needs to know where the post is going. */
    approve(draft) {
      if (!destinationId(draft)) {
        ui.notify(
          'Choose a destination account for this post or its folder before approving.',
          'error'
        );
        return false;
      }
      actions.approveDraft(draft.id);
      ui.notify('Approved. It is now ready in Publishing.', 'success');
      return true;
    },

    reopen(draft) {
      actions.reopenDraft(draft.id);
      ui.notify('Moved back to Moderation for editing.', 'success');
    },

    async download(posts, name) {
      const withImages = posts.filter((post) => post.images?.length);
      if (!withImages.length) {
        ui.notify('There are no images to download.', 'error');
        return;
      }

      setDownloading(true);
      ui.notify('Preparing your download…');

      try {
        const failed = await downloadPostsZip(withImages, name);
        ui.notify(
          failed
            ? `Download ready, but ${plural(failed, 'image')} could not be fetched.`
            : 'Download ready.',
          failed ? 'error' : 'success'
        );
      } catch (error) {
        ui.notify(error.message, 'error');
      } finally {
        setDownloading(false);
      }
    },

    async copyCaption(caption) {
      try {
        await navigator.clipboard.writeText(caption || '');
        ui.notify('Caption copied.', 'success');
      } catch {
        ui.notify('Your browser blocked copying. Select the text and copy it manually.', 'error');
      }
    },
  };
}

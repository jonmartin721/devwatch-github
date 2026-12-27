import { setListedRepos } from '../../shared/feed-mutations.js';
import { updateSyncItems } from '../../shared/storage-helpers.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';

const notifications = NotificationManager.getInstance();

export async function toggleMuteRepo(repoFullName, mute, state, renderCallback) {
  try {
    const { mutedRepos } = await updateSyncItems(['mutedRepos'], (stored) => ({
      mutedRepos: setListedRepos(stored.mutedRepos, [repoFullName], mute)
    }));
    state.mutedRepos = mutedRepos;
  } catch (error) {
    console.error(`[DevWatch] Failed to change mute for ${repoFullName}:`, error);
    notifications.error(`Failed to ${mute ? 'mute' : 'unmute'} ${repoFullName}`);
    return;
  }

  renderCallback?.();
  notifications.info(mute
    ? `Muted ${repoFullName}. It won't show in your feed.`
    : `Unmuted ${repoFullName}`);
}

export async function togglePinRepo(repoFullName, pin, state, renderCallback) {
  try {
    const { pinnedRepos } = await updateSyncItems(['pinnedRepos'], (stored) => ({
      pinnedRepos: setListedRepos(stored.pinnedRepos, [repoFullName], pin)
    }));
    state.pinnedRepos = pinnedRepos;
  } catch (error) {
    console.error(`[DevWatch] Failed to change pin for ${repoFullName}:`, error);
    notifications.error(`Failed to ${pin ? 'pin' : 'unpin'} ${repoFullName}`);
    return;
  }

  renderCallback?.();
  notifications.info(pin ? `Pinned ${repoFullName} to the top` : `Unpinned ${repoFullName}`);
}

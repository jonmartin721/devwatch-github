import { showError } from '../../shared/error-handler.js';
import { stateManager, useState, setState } from '../../shared/state-manager.js';
import { getLocalItems, updateLocalItems, updateSyncItems } from '../../shared/storage-helpers.js';
import {
  getAllActivityIds,
  getRepoUnreadActivityIds,
  markActivitiesAsRead,
  markActivityAsUnread,
  setListedRepos,
} from '../../shared/feed-mutations.js';

/**
 * Have the service worker change the saved feed
 * @param {Object} message - Action for the service worker
 * @throws {Error} If the change wasn't saved
 */
async function changeSavedFeed(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (response?.success === false) {
    throw new Error(response.error);
  }
}

async function setReposCollapsed(repos, isCollapsed) {
  const collapsedRepos = setListedRepos([...useState().collapsedRepos], repos, isCollapsed);
  setState({ collapsedRepos: new Set(collapsedRepos) });

  await updateLocalItems(['collapsedRepos'], (stored) => ({
    collapsedRepos: setListedRepos(stored.collapsedRepos, repos, isCollapsed),
  }));
}

/**
 * Toggles the collapsed state of a repository group
 * @param {string} repo - Repository name
 * @param {Set} collapsedRepos - Set of collapsed repository names
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function toggleRepoCollapse(repo, collapsedRepos, renderActivitiesCallback) {
  await setReposCollapsed([repo], !collapsedRepos.has(repo));
  renderActivitiesCallback?.();
}

/**
 * Toggles the pinned state of a repository
 * @param {string} repo - Repository name
 * @param {Array} pinnedRepos - Array of pinned repository names
 * @param {Function} setPinnedReposCallback - Callback to update pinned repos
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function togglePinRepo(repo, pinnedRepos, setPinnedReposCallback, renderActivitiesCallback) {
  try {
    const isPinned = !pinnedRepos.includes(repo);
    const updated = await updateSyncItems(['pinnedRepos'], (stored) => ({
      pinnedRepos: setListedRepos(stored.pinnedRepos, [repo], isPinned),
    }));
    setState(updated);
    setPinnedReposCallback?.(updated.pinnedRepos);
    renderActivitiesCallback?.();
  } catch (error) {
    showError('errorMessage', error, null, { action: 'toggle pin repository', repo }, 3000);
  }
}

/**
 * Snoozes a repository for a configured duration
 * @param {string} repo - Repository name
 * @param {Function} loadActivitiesCallback - Callback to reload activities
 */
export async function snoozeRepo(repo, loadActivitiesCallback) {
  try {
    await changeSavedFeed({ action: 'snoozeRepo', repo });
    await loadActivitiesCallback();
  } catch (error) {
    showError('errorMessage', error, null, { action: 'snooze repository', repo }, 3000);
  }
}

/**
 * Snoozes a repository with animation effect
 * @param {string} repo - Repository name
 * @param {HTMLElement} repoHeaderElement - The repository header DOM element
 * @param {HTMLElement} repoActivitiesElement - The repository activities DOM element
 * @param {Function} loadActivitiesCallback - Callback to reload activities after animation
 */
export function snoozeRepoWithAnimation(
  repo,
  repoHeaderElement,
  repoActivitiesElement,
  loadActivitiesCallback
) {
  // Add removing animation class to both elements
  repoHeaderElement.classList.add('removing');
  repoActivitiesElement.classList.add('removing');

  // Wait for animation to complete, then snooze the repo
  setTimeout(async () => {
    try {
      await snoozeRepo(repo, loadActivitiesCallback);
    } catch (error) {
      console.error('[snoozeRepoWithAnimation] Error:', error);
      // Reload activities anyway to remove animation classes
      await loadActivitiesCallback();
    }
  }, 300); // Match CSS transition duration
}

/**
 * Toggles read/unread state of an activity
 * @param {string} id - Activity ID
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function toggleReadState(id, renderActivitiesCallback) {
  const isRead = useState().readItems.includes(id);
  const action = isRead ? 'markAsUnread' : 'markAsRead';

  try {
    await changeSavedFeed({ action, id });
    const { readItems } = useState();
    setState({
      readItems: isRead ? markActivityAsUnread(readItems, id) : markActivitiesAsRead(readItems, [id]),
    });
    renderActivitiesCallback();
  } catch (error) {
    showError('errorMessage', error, null, { action: 'toggle read state' }, 3000);
  }
}

/**
 * Marks an activity as read
 * @param {string} id - Activity ID
 */
export async function markAsRead(id) {
  const state = useState();
  if (state.readItems.includes(id)) return;

  try {
    await changeSavedFeed({ action: 'markAsRead', id });
    setState({ readItems: markActivitiesAsRead(useState().readItems, [id]) });
  } catch (error) {
    showError('errorMessage', error, null, { action: 'mark as read' }, 3000);
  }
}

/**
 * Marks an activity as read with animation effect
 * @param {string} id - Activity ID
 * @param {HTMLElement} itemElement - The activity item DOM element
 * @param {Function} renderActivitiesCallback - Callback to re-render after animation
 */
export function markAsReadWithAnimation(id, itemElement, renderActivitiesCallback) {
  // Add removing animation class
  itemElement.classList.add('removing');

  // Wait for animation to complete, then mark as read
  setTimeout(async () => {
    try {
      await markAsRead(id);
      renderActivitiesCallback();
    } catch (error) {
      console.error('[markAsReadWithAnimation] Error:', error);
      // Re-render anyway to remove animation class
      renderActivitiesCallback();
    }
  }, 300); // Match CSS transition duration
}

/**
 * Marks all activities as read
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function handleMarkAllRead(renderActivitiesCallback) {
  try {
    const visibleActivityIds = getAllActivityIds(stateManager.getFilteredActivities());
    await changeSavedFeed({ action: 'markActivitiesAsRead', ids: visibleActivityIds });
    setState({ readItems: markActivitiesAsRead(useState().readItems, visibleActivityIds) });
    renderActivitiesCallback();
  } catch (error) {
    showError('errorMessage', error, null, { action: 'mark all as read' }, 3000);
  }
}

/**
 * Collapses or expands all repository groups
 * @param {Set} collapsedRepos - Set of collapsed repository names
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function handleCollapseAll(collapsedRepos, renderActivitiesCallback) {
  const visibleRepos = [...new Set(stateManager.getFilteredActivities().map((activity) => activity.repo))];
  const allCollapsed = visibleRepos.every((repo) => collapsedRepos.has(repo));

  await setReposCollapsed(visibleRepos, !allCollapsed);
  renderActivitiesCallback?.();
}

/**
 * Marks all unread activities in a repository as read
 * @param {string} repo - Repository name
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function markRepoAsRead(repo, renderActivitiesCallback) {
  try {
    const state = useState();
    const unreadItems = getRepoUnreadActivityIds(state.allActivities, state.readItems, repo);

    if (unreadItems.length === 0) {
      return; // Nothing to mark as read
    }

    await changeSavedFeed({ action: 'markRepoAsRead', repo });
    setState({ readItems: markActivitiesAsRead(useState().readItems, unreadItems) });
    renderActivitiesCallback();
  } catch (error) {
    console.error('[markRepoAsRead] Error:', error);
    showError('errorMessage', error, null, { action: 'mark repo as read' }, 3000);
  }
}

/**
 * Clears archived items, then shows what is saved now. A check can have added
 * new items since the popup opened.
 * @param {Function} renderActivitiesCallback - Callback to re-render activities
 */
export async function clearArchive(renderActivitiesCallback) {
  try {
    await changeSavedFeed({ action: 'clearArchive' });
    const { activities = [], readItems = [] } = await getLocalItems(['activities', 'readItems']);
    setState({ allActivities: activities, readItems });
    renderActivitiesCallback?.();
  } catch (error) {
    showError('errorMessage', error, null, { action: 'clear archive' }, 3000);
  }
}

import { showError } from '../../shared/error-handler.js';
import { getLocalItems, updateLocalItems, updateSyncItems } from '../../shared/storage-helpers.js';
import {
  getRepoUnreadActivityIds,
  markActivitiesAsRead,
  setListedRepos,
} from '../../shared/feed-mutations.js';
import { getState, getVisibleActivities, setState } from '../state.js';
import { loadFeed } from './activity-controller.js';

const FADE_MS = 300; // As long as the transition in popup.css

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

/** Runs a task, and says so in the popup when it fails */
async function attempt(action, task) {
  try {
    await task();
  } catch (error) {
    showError('errorMessage', error, null, { action }, 3000);
  }
}

async function fadeOut(element, task) {
  element.classList.add('removing');
  await new Promise((resolve) => setTimeout(resolve, FADE_MS));
  await task();
  // It is still on the page when the task failed
  element.classList.remove('removing');
}

async function saveAsRead(message, ids) {
  await changeSavedFeed(message);
  setState({ readItems: markActivitiesAsRead(getState().readItems, ids) });
}

/** @param {HTMLElement} item - The item in the feed */
export function markAsRead(item) {
  const { id } = item.dataset;
  return fadeOut(item, () => attempt('mark as read', () => saveAsRead({ action: 'markAsRead', id }, [id])));
}

export function markRepoAsRead(repo) {
  const { activities, readItems } = getState();
  const ids = getRepoUnreadActivityIds(activities, readItems, repo);
  return attempt('mark repo as read', () => saveAsRead({ action: 'markRepoAsRead', repo }, ids));
}

export function markAllAsRead() {
  const ids = getVisibleActivities().map(({ id }) => id);
  return attempt('mark all as read', () => saveAsRead({ action: 'markActivitiesAsRead', ids }, ids));
}

/**
 * Clears the archive, then shows what is saved now. A check can have added new
 * items since the popup opened.
 */
export function clearArchive() {
  return attempt('clear archive', async () => {
    await changeSavedFeed({ action: 'clearArchive' });
    const { activities = [], readItems = [] } = await getLocalItems(['activities', 'readItems']);
    setState({ activities, readItems });
  });
}

/** @param {HTMLElement} group - The repository in the feed */
export function snoozeRepo(group) {
  const { repo } = group.dataset;
  return fadeOut(group, () =>
    attempt('snooze repository', async () => {
      await changeSavedFeed({ action: 'snoozeRepo', repo });
      await loadFeed({ isRefresh: true });
    })
  );
}

export function togglePinRepo(repo) {
  const isPinned = !getState().pinnedRepos.includes(repo);
  return attempt('toggle pin repository', async () => {
    setState(
      await updateSyncItems(['pinnedRepos'], (stored) => ({
        pinnedRepos: setListedRepos(stored.pinnedRepos, [repo], isPinned),
      }))
    );
  });
}

function setReposCollapsed(repos, isCollapsed) {
  setState({ collapsedRepos: setListedRepos(getState().collapsedRepos, repos, isCollapsed) });

  return attempt('save which repositories are collapsed', () =>
    updateLocalItems(['collapsedRepos'], (stored) => ({
      collapsedRepos: setListedRepos(stored.collapsedRepos, repos, isCollapsed),
    }))
  );
}

export function toggleRepoCollapse(repo) {
  return setReposCollapsed([repo], !getState().collapsedRepos.includes(repo));
}

/** @returns {{repos: string[], areCollapsed: boolean}} What is on screen, and if all of it is collapsed */
export function getVisibleRepos() {
  const repos = [...new Set(getVisibleActivities().map(({ repo }) => repo))];
  return { repos, areCollapsed: repos.every((repo) => getState().collapsedRepos.includes(repo)) };
}

export function toggleAllCollapsed() {
  const { repos, areCollapsed } = getVisibleRepos();
  return setReposCollapsed(repos, !areCollapsed);
}

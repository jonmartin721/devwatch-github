import { getLocalItems, getSettings } from '../../shared/storage-helpers.js';
import { showError, clearError } from '../../shared/error-handler.js';
import { getButton } from '../../shared/dom.js';
import { setState } from '../state.js';

const MIN_REFRESH_SPIN_MS = 500;
const REFRESH_DONE_MS = 400;
const RECENT_ERROR_MS = 60000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isOffline = () => !navigator.onLine;

/**
 * Loads the saved feed. It is the same one online and offline.
 * @param {Object} [options]
 * @param {boolean} [options.isRefresh] - Keep the feed on screen until the new one is there
 */
export async function loadFeed({ isRefresh = false } = {}) {
  if (!isRefresh) {
    setState({ status: 'loading' });
  }
  showConnection(isOffline());

  try {
    const { watchedRepos, mutedRepos, snoozedRepos, pinnedRepos, itemExpiryHours } = await getSettings();
    const {
      activities = [],
      readItems = [],
      collapsedRepos = [],
      lastCheck = null,
      rateLimit = null,
      lastError,
    } = await getLocalItems([
      'activities',
      'readItems',
      'collapsedRepos',
      'lastCheck',
      'rateLimit',
      'lastError',
    ]);

    setState({
      status: 'ready',
      activities,
      readItems,
      collapsedRepos,
      watchedRepoNames: watchedRepos.map(({ fullName }) => fullName),
      mutedRepos,
      snoozedRepos,
      pinnedRepos,
      itemExpiryHours,
      lastCheck,
      rateLimit,
    });

    if (lastError && !isOffline() && Date.now() - lastError.timestamp <= RECENT_ERROR_MS) {
      showError('errorMessage', new Error(lastError.message), null, { repo: lastError.repo }, 10000);
    }
  } catch (error) {
    if (!isRefresh) {
      setState({ status: 'failed' });
    }
    showError('errorMessage', error, null, { action: 'load activities' }, 0);
  }
}

/**
 * Checks GitHub for new activity now, and shows it
 */
export async function checkGitHub() {
  if (isOffline()) {
    const error = new Error('Cannot refresh while offline');
    showError('errorMessage', error, null, { action: 'refresh activities' }, 3000);
    return;
  }

  const button = getButton('refreshBtn');
  const spun = wait(MIN_REFRESH_SPIN_MS);
  button.disabled = true;
  button.classList.add('spinning');

  try {
    clearError('errorMessage');
    await chrome.runtime.sendMessage({ action: 'checkNow' });
    await loadFeed({ isRefresh: true });
    await spun;
    button.classList.add('refresh-complete');
    setTimeout(() => button.classList.remove('refresh-complete'), REFRESH_DONE_MS);
  } catch (error) {
    showError('errorMessage', error, null, { action: 'refresh activities' }, 5000);
    await spun;
  }

  button.disabled = false;
  button.classList.remove('spinning');
}

function showConnection(offline) {
  clearError('errorMessage');
  const message = document.getElementById('errorMessage');
  message.classList.toggle('offline-message', offline);

  if (offline) {
    message.textContent = "You're offline. This is your saved activity.";
    message.classList.remove('hidden');
  }
}

/**
 * Says so when the connection is lost, and loads the feed when it is back
 */
export function followConnection() {
  window.addEventListener('offline', () => showConnection(true));
  window.addEventListener('online', () => loadFeed({ isRefresh: true }));
}

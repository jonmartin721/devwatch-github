import { getFilteringSettings, getLocalItem } from '../../shared/storage-helpers.js';
import { showError, clearError } from '../../shared/error-handler.js';
import { isOffline, showOfflineStatus } from '../../shared/offline-manager.js';
import { setState } from '../../shared/state-manager.js';
import { getButton } from '../../shared/dom.js';

const MIN_REFRESH_SPIN_MS = 500;

/**
 * Loads the saved feed. It is the same one online and offline.
 * @param {Function} renderActivitiesCallback - Callback to render activities after loading
 * @param {Object} [options] - Loading options
 * @param {boolean} [options.skipLoadingIndicator] - Don't show loading state if true (for refresh)
 */
export async function loadActivities(renderActivitiesCallback, options = {}) {
  const { skipLoadingIndicator = false } = options;
  const list = document.getElementById('activityList');

  if (!skipLoadingIndicator) {
    list.innerHTML = '<div class="loading" role="status" aria-live="polite">Loading...</div>';
  }

  clearError('errorMessage');
  showOfflineStatus('errorMessage');

  try {
    /** @type {Object<string, any>} */
    const data = await chrome.storage.local.get([
      'activities',
      'readItems',
      'rateLimit',
      'lastError',
      'collapsedRepos',
    ]);
    const { mutedRepos, snoozedRepos, pinnedRepos } = await getFilteringSettings();

    setState({
      allActivities: data.activities || [],
      readItems: data.readItems || [],
      mutedRepos,
      snoozedRepos,
      pinnedRepos,
      collapsedRepos: new Set(data.collapsedRepos || []),
    });

    renderActivitiesCallback();
    updateRateLimit(data.rateLimit);
    await updateLastUpdated();
    if (data.lastError && !isOffline()) {
      showStoredError(data.lastError);
    }
  } catch (error) {
    if (!skipLoadingIndicator) {
      list.innerHTML = '<div class="empty-state"><p>Unable to load activities</p></div>';
    }
    showError('errorMessage', error, null, { action: 'load activities' }, 0);
  }
}

/**
 * Handles manual refresh button click
 * @param {Function} loadActivitiesCallback - Callback to load activities after refresh
 */
export async function handleRefresh(loadActivitiesCallback) {
  if (isOffline()) {
    showError(
      'errorMessage',
      new Error('Cannot refresh while offline'),
      null,
      { action: 'refresh activities' },
      3000
    );
    return;
  }

  const btn = getButton('refreshBtn');
  const refreshStartedAt = Date.now();
  let refreshSucceeded = false;

  btn.disabled = true;
  btn.classList.remove('refresh-complete');
  btn.classList.add('spinning');

  try {
    clearError('errorMessage');
    await chrome.runtime.sendMessage({ action: 'checkNow' });
    // Pass skipLoadingIndicator to avoid clearing the existing feed
    await loadActivitiesCallback({ skipLoadingIndicator: true });
    refreshSucceeded = true;
  } catch (error) {
    showError('errorMessage', error, null, { action: 'refresh activities' }, 5000);
  } finally {
    const elapsed = Date.now() - refreshStartedAt;
    if (elapsed < MIN_REFRESH_SPIN_MS) {
      await new Promise((resolve) => setTimeout(resolve, MIN_REFRESH_SPIN_MS - elapsed));
    }

    btn.disabled = false;
    btn.classList.remove('spinning');

    if (refreshSucceeded) {
      btn.classList.add('refresh-complete');
      setTimeout(() => {
        btn.classList.remove('refresh-complete');
      }, 400);
    }
  }
}

/**
 * Updates the "last updated" timestamp in the menu
 */
export async function updateLastUpdated() {
  const lastCheck = await getLocalItem('lastCheck');

  if (!lastCheck) {
    document.getElementById('lastUpdated').textContent = 'Never updated';
    return;
  }

  const lastCheckDate = new Date(lastCheck);
  const timeString = lastCheckDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  document.getElementById('lastUpdated').textContent = `Updated ${timeString}`;
}

/**
 * Updates the rate limit display in the menu
 * Only shows when remaining API calls are low (<= 1000)
 */
export function updateRateLimit(rateLimit) {
  const rateLimitInfo = document.getElementById('rateLimitInfo');

  // Only show rate limit when remaining <= 1000
  if (!rateLimit || rateLimit.remaining > 1000) {
    rateLimitInfo.textContent = '';
    rateLimitInfo.classList.add('hidden');
    rateLimitInfo.classList.remove('warning');
    return;
  }

  const minutesUntilReset = rateLimit.reset
    ? Math.ceil((new Date(rateLimit.reset).getTime() - Date.now()) / 60000)
    : 0;
  const resetText = minutesUntilReset > 0 ? `, resets in ${minutesUntilReset}m` : '';

  rateLimitInfo.textContent = `${rateLimit.remaining} of ${rateLimit.limit} GitHub requests left${resetText}`;
  rateLimitInfo.classList.add('warning');
  rateLimitInfo.classList.remove('hidden');
}

/**
 * Shows stored error from previous API call if still recent
 */
export function showStoredError(lastError) {
  if (!lastError || Date.now() - lastError.timestamp > 60000) {
    clearError('errorMessage');
    return;
  }

  // Use the enhanced error notification system with sanitized error message
  const error = new Error(lastError.message);
  const context = lastError.repo ? { repo: lastError.repo } : {};
  showError('errorMessage', error, null, context, 10000);
}

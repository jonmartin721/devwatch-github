import { stateManager, useState } from '../../shared/state-manager.js';
import { showError } from '../../shared/error-handler.js';
import { safelyOpenUrl } from '../../shared/security.js';
import { ARROW_LEFT_ICON, createSvg } from '../../shared/icons.js';

const OPTIONS_REPOSITORIES_URL = 'options/options.html?showAdd=true#repositories';

const EMPTY_FEED_MESSAGES = {
  all: 'No new activity',
  pr: 'No new pull requests',
  issue: 'No new issues',
  release: 'No new releases',
};

function getArchiveBar(archivedCount) {
  return `
    <div class="archive-bar">
      <button id="closeArchiveBtn" class="header-btn" title="Back to feed" aria-label="Back to feed">${createSvg(ARROW_LEFT_ICON)}</button>
      <h2>Archive</h2>
      ${archivedCount > 0 ? '<button id="clearArchiveBtn" class="text-btn">Clear archive</button>' : ''}
    </div>
  `;
}

function getEmptyState(state, hasWatchedRepos) {
  const addRepositories = '<button id="optionsLink" class="text-btn">Add repositories</button>';

  if (state.searchQuery) {
    return '<p>No matching activity</p>';
  }

  if (state.showArchive) {
    return '<p>Archive is empty</p><small>Items you mark as read show up here.</small>';
  }

  if (!hasWatchedRepos) {
    return `<p>No repositories yet</p>${addRepositories}`;
  }

  return `<p>${EMPTY_FEED_MESSAGES[state.currentFilter] ?? EMPTY_FEED_MESSAGES.all}</p>${addRepositories}`;
}

/**
 * Renders the filtered activity list
 * @param {Object} activityRenderer - The ActivityListRenderer instance (can be null)
 * @param {Object} view - What to render
 * @param {Set} view.collapsedRepos - Collapsed repository names
 * @param {Array} view.pinnedRepos - Pinned repository names
 * @param {Array} view.watchedRepoNames - Watched repository names in list order
 * @param {Object} actions - Callbacks for the feed's controls
 */
export function renderActivities(
  activityRenderer,
  { collapsedRepos, pinnedRepos, watchedRepoNames },
  actions
) {
  const list = document.getElementById('activityList');
  const state = useState();
  const filtered = stateManager.getFilteredActivities();

  if (filtered.length === 0) {
    list.innerHTML = `
      ${state.showArchive ? getArchiveBar(0) : ''}
      <div class="empty-state">${getEmptyState(state, watchedRepoNames.length > 0)}</div>
    `;

    // The renderer didn't write this, so its cache no longer matches the page
    if (activityRenderer) {
      activityRenderer.lastRenderedData = null;
    }

    attachEventListeners(list, actions);
    return;
  }

  if (!activityRenderer) return;

  activityRenderer.render(filtered, {
    groupByRepo: true,
    maxItems: 50,
    collapsedRepos,
    pinnedRepos,
    readItems: state.readItems,
    watchedRepoNames,
  });

  list.querySelector('.archive-bar')?.remove();
  if (state.showArchive) {
    list.insertAdjacentHTML('afterbegin', getArchiveBar(filtered.length));
  }

  attachEventListeners(list, actions);
}

/**
 * Attaches event listeners to the activity list using event delegation.
 * Listeners from the previous render are replaced, so they never double up.
 * @param {HTMLElement} list - The activity list container
 * @param {Object} actions - Callbacks for the feed's controls
 */
function attachEventListeners(list, actions) {
  const existingListener = list._delegationListener;
  if (existingListener) {
    list.removeEventListener('click', existingListener);
  }

  // Create unified event delegation handler
  const delegationHandler = (e) => {
    if (e.target.closest('#closeArchiveBtn')) {
      actions.toggleArchive();
      return;
    }

    if (e.target.closest('#clearArchiveBtn')) {
      actions.clearArchive();
      return;
    }

    // Anywhere on the repo header except its action buttons expands or collapses it
    const repoHeader = e.target.closest('.repo-group-header');
    if (repoHeader && !e.target.closest('.repo-group-actions')) {
      const repo = repoHeader.dataset.repo;
      if (repo) {
        actions.toggleRepoCollapse(repo);
      }
      return;
    }

    // Handle pin button clicks
    const pinBtn = e.target.closest('.repo-pin-btn');
    if (pinBtn) {
      e.stopPropagation();
      const repo = pinBtn.dataset.repo;
      if (repo) {
        actions.togglePinRepo(repo);
      }
      return;
    }

    // Handle snooze button clicks
    const snoozeBtn = e.target.closest('.repo-snooze-btn');
    if (snoozeBtn) {
      e.stopPropagation();
      const repo = snoozeBtn.dataset.repo;
      if (repo) {
        actions.snoozeRepo(repo);
      }
      return;
    }

    // Handle mark repo as read button clicks
    const markRepoReadBtn = e.target.closest('.repo-mark-read-btn');
    if (markRepoReadBtn) {
      e.stopPropagation();
      const repo = markRepoReadBtn.dataset.repo;
      if (repo) {
        actions.markRepoAsRead(repo);
      }
      return;
    }

    // Handle activity item clicks
    const activityItem = e.target.closest('.activity-item');
    if (activityItem) {
      // Handle action button clicks (mark as read)
      const actionBtn = e.target.closest('.action-btn');
      if (actionBtn) {
        e.stopPropagation();
        const action = actionBtn.dataset.action;
        const id = activityItem.dataset.id;

        if (action === 'mark-read') {
          actions.markAsReadWithAnimation(id, activityItem);
        }
        return;
      }

      openActivity(activityItem);
      return;
    }

    // Handle options link in empty state
    if (e.target.closest('#optionsLink')) {
      e.preventDefault();
      chrome.tabs.create({ url: chrome.runtime.getURL(OPTIONS_REPOSITORIES_URL) });
    }
  };

  // Add the delegation listener to the list container
  list.addEventListener('click', delegationHandler);

  // Store reference to prevent duplicate listeners
  list._delegationListener = delegationHandler;

  // Add keyboard support for activity items (role="button")
  const keydownHandler = (e) => {
    if (e.target.classList.contains('activity-item') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openActivity(e.target);
    }
  };

  // Remove existing keyboard listener if present
  const existingKeydownListener = list._keydownListener;
  if (existingKeydownListener) {
    list.removeEventListener('keydown', existingKeydownListener);
  }

  // Add keyboard event delegation
  list.addEventListener('keydown', keydownHandler);
  list._keydownListener = keydownHandler;
}

function openActivity(activityItem) {
  // safelyOpenUrl rejects javascript: and data: URLs
  safelyOpenUrl(activityItem.dataset.url).then((opened) => {
    if (!opened) {
      showError('errorMessage', new Error('Invalid URL detected'), null, { action: 'open link' }, 3000);
    }
  });
}

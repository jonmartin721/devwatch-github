import { applyTheme, applyColorTheme, DEFAULT_THEME } from '../shared/utils.js';
import {
  dismissReconnectNotice,
  getSyncItem,
  getWatchedRepos,
  needsReconnectNotice,
} from '../shared/storage-helpers.js';
import { showError } from '../shared/error-handler.js';
import { showOfflineStatus, setupOfflineListeners } from '../shared/offline-manager.js';
import { stateManager, useState, setState, subscribe } from '../shared/state-manager.js';
import { ActivityListRenderer } from '../shared/dom-optimizer.js';
import { OnboardingManager } from '../shared/onboarding.js';

// Import controllers
import {
  loadActivities as loadActivitiesController,
  handleRefresh as handleRefreshController,
} from './controllers/activity-controller.js';
import {
  clearArchive as clearArchiveController,
  toggleRepoCollapse as toggleRepoCollapseController,
  togglePinRepo as togglePinRepoController,
  snoozeRepo as snoozeRepoController,
  snoozeRepoWithAnimation as snoozeRepoWithAnimationController,
  markAsReadWithAnimation,
  markRepoAsRead,
  handleMarkAllRead as handleMarkAllReadController,
  handleCollapseAll as handleCollapseAllController,
} from './controllers/repository-controller.js';
import {
  setupKeyboardNavigation as setupKeyboardNavigationController,
  updateFilterButtonAria,
} from './controllers/keyboard-controller.js';
import { closeMenu, isMenuOpen, setupMenu, updateMenu } from './controllers/menu-controller.js';
import { toggleDarkMode, updateDarkModeLabel } from './controllers/theme-controller.js';

// Import views
import { renderActivities as renderActivitiesView } from './views/activity-list-view.js';
import { showOnboarding } from './views/onboarding-view.js';

// Onboarding manager
const onboardingManager = new OnboardingManager();

// Optimized DOM renderer
let activityRenderer = null;

// Watched repository names in list order, which decides each repository's color
let watchedRepoNames = [];

async function initializePopup() {
  try {
    // Initialize state manager first
    await stateManager.initialize();

    // Initialize optimized DOM renderer
    const activityList = document.getElementById('activityList');
    if (activityList) {
      activityRenderer = new ActivityListRenderer(activityList);
    }

    // Setup state change subscription
    subscribe((currentState, previousState) => {
      // Re-render activities when relevant state changes
      const relevantKeys = [
        'allActivities',
        'currentFilter',
        'searchQuery',
        'showArchive',
        'readItems',
        'mutedRepos',
        'snoozedRepos',
        'collapsedRepos',
        'pinnedRepos',
      ];
      const hasRelevantChanges = relevantKeys.some((key) => currentState[key] !== previousState[key]);

      if (hasRelevantChanges) {
        renderActivities();
      }
    });

    // Check if onboarding is needed
    if (await onboardingManager.isInOnboarding()) {
      await showOnboarding(() => loadActivities());
    } else {
      document.querySelector('header')?.classList.remove('hidden');
      document.getElementById('activityList')?.classList.remove('hidden');

      loadActivities();
    }

    setupEventListeners();
    setupKeyboardNavigation();
    setupOfflineHandlers();
  } catch (error) {
    console.error('Failed to initialize popup:', error);
    showError('errorMessage', 'Failed to load extension data');
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', async () => {
    await initializePopup();
  });
}

function setupEventListeners() {
  document.getElementById('refreshBtn').addEventListener('click', handleRefresh);
  document.getElementById('searchBtn').addEventListener('click', toggleSearch);

  setupMenu();
  document.getElementById('markAllReadBtn')?.addEventListener('click', handleMarkAllRead);
  document.getElementById('collapseAllBtn')?.addEventListener('click', handleCollapseAll);
  document.getElementById('archiveBtn').addEventListener('click', toggleArchive);
  document.getElementById('darkModeBtn')?.addEventListener('click', () => toggleDarkMode());
  document.getElementById('settingsLink').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
  document.getElementById('reconnectBtn')?.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#setup') });
  });
  document.getElementById('dismissReconnectBtn')?.addEventListener('click', async () => {
    await dismissReconnectNotice();
    await updateReconnectNotice();
  });
  document.getElementById('helpBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://github.com/jonmartin721/devwatch-github#readme' });
  });

  document.getElementById('searchInput').addEventListener('input', (e) => {
    setState({ searchQuery: e.target.value.toLowerCase() });
  });

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      setState({ currentFilter: btn.dataset.type });
    });
  });

  // Load the theme, and save the default the first time the popup opens
  loadAndApplyThemes().catch((error) => {
    console.error('Failed to load theme preferences:', error);
  });
}

async function loadAndApplyThemes() {
  const savedTheme = await getSyncItem('theme', null);
  const theme = savedTheme ?? DEFAULT_THEME;

  if (savedTheme === null) {
    await chrome.storage.sync.set({ theme });
  }

  applyTheme(theme);

  const colorTheme = await getSyncItem('colorTheme', 'polar');
  applyColorTheme(colorTheme);

  await updateDarkModeLabel();
}

// Wrapper for handleRefresh to pass loadActivities callback
async function handleRefresh() {
  await handleRefreshController((...args) => loadActivities(...args));
}

function updateRepoCount() {
  const count = watchedRepoNames.length;
  const repoCountEl = document.getElementById('repoCount');
  if (repoCountEl) {
    const repoLabel = count === 0 ? 'No repos' : `${count} ${count === 1 ? 'repo' : 'repos'}`;
    const fullLabel =
      count === 0 ? 'Not watching any repos' : `Watching ${count} ${count === 1 ? 'repo' : 'repos'}`;

    repoCountEl.textContent = repoLabel;
    repoCountEl.title = fullLabel;
    repoCountEl.setAttribute('aria-label', fullLabel);
  }
}

// Wrapper for loadActivities to pass callbacks and update global state
async function loadActivities(options = {}) {
  const watchedRepos = await getWatchedRepos();
  watchedRepoNames = watchedRepos.map((repo) => repo.fullName);
  updateRepoCount();
  await updateReconnectNotice();

  // The loading message replaces the list, so its cache no longer matches
  if (activityRenderer && !options.skipLoadingIndicator) {
    activityRenderer.lastRenderedData = null;
  }

  await loadActivitiesController(() => renderActivities(), options);
}

async function updateReconnectNotice() {
  const isNeeded = await needsReconnectNotice();
  document.getElementById('reconnectNotice')?.classList.toggle('hidden', !isNeeded);
}

// Wrapper for renderActivities to pass all necessary callbacks
function renderActivities() {
  const { collapsedRepos, pinnedRepos, readItems, showArchive } = useState();

  renderActivitiesView(
    activityRenderer,
    { collapsedRepos, pinnedRepos, watchedRepoNames },
    {
      markAsReadWithAnimation: (id, item) => markAsReadWithAnimation(id, item, () => renderActivities()),
      clearArchive: () => clearArchive(),
      toggleArchive: () => toggleArchive(),
      toggleRepoCollapse: (repo) => toggleRepoCollapse(repo),
      togglePinRepo: (repo) => togglePinRepo(repo),
      snoozeRepo: (repo) => handleSnoozeRepo(repo),
      markRepoAsRead: (repo) => markRepoAsRead(repo, () => renderActivities()),
    }
  );

  const visible = stateManager.getFilteredActivities();
  const visibleRepos = [...new Set(visible.map((activity) => activity.repo))];
  updateMenu({
    unreadCount: visible.filter((activity) => !readItems.includes(activity.id)).length,
    repoCount: visibleRepos.length,
    allCollapsed: visibleRepos.every((repo) => collapsedRepos.has(repo)),
    showArchive,
  });

  updateFilterCounts();
  updateFilterButtonAria();
}

function updateFilterCounts() {
  const counts = stateManager.getFilterCounts();

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    const countEl = btn.querySelector?.('.filter-count');
    if (countEl) countEl.textContent = String(counts[btn.dataset.type] ?? 0);
  });
}

function toggleSearch() {
  const searchBox = document.getElementById('searchBox');
  const searchBtn = document.getElementById('searchBtn');
  const searchInput = document.getElementById('searchInput');

  if (searchBox.classList.contains('hidden')) {
    searchBox.classList.remove('hidden');
    searchBtn.classList.add('active');
    searchBtn.setAttribute('aria-expanded', 'true');
    searchInput.focus();
  } else {
    searchBox.classList.add('hidden');
    searchBtn.classList.remove('active');
    searchBtn.setAttribute('aria-expanded', 'false');
    setState({ searchQuery: '' });
    searchInput.value = '';
    // Note: renderActivities() is called automatically by the state subscription
  }
}

function toggleArchive() {
  setState({ showArchive: !useState().showArchive });
  // Note: renderActivities() is called automatically by the state subscription
}

// Wrapper for toggleRepoCollapse
async function toggleRepoCollapse(repo) {
  await toggleRepoCollapseController(repo, useState().collapsedRepos, () => renderActivities());
}

// Wrapper for togglePinRepo
async function togglePinRepo(repo) {
  await togglePinRepoController(repo, useState().pinnedRepos, null, () => renderActivities());
}

// Wrapper for snoozeRepo
async function snoozeRepo(repo) {
  await snoozeRepoController(repo, () => loadActivities());
}

// Wrapper for snoozeRepoWithAnimation
async function handleSnoozeRepo(repo) {
  // Find the DOM elements for this repo
  const repoHeader = document.querySelector(`.repo-group-header[data-repo="${repo}"]`);
  const repoActivities = document.querySelector(`.repo-activities[data-repo="${repo}"]`);

  if (repoHeader && repoActivities) {
    await snoozeRepoWithAnimationController(repo, repoHeader, repoActivities, () => loadActivities());
  } else {
    // Fallback to non-animated snooze if elements not found
    await snoozeRepoController(repo, () => loadActivities());
  }
}

// Wrapper for handleMarkAllRead
async function handleMarkAllRead() {
  await handleMarkAllReadController(() => renderActivities());
}

// Wrapper for handleCollapseAll
async function handleCollapseAll() {
  await handleCollapseAllController(useState().collapsedRepos, () => renderActivities());
}

async function clearArchive() {
  await clearArchiveController(() => renderActivities());
}

// Wrapper for setupKeyboardNavigation
function setupKeyboardNavigation() {
  setupKeyboardNavigationController(
    () => handleRefresh(),
    () => toggleSearch(),
    () => toggleArchive(),
    () => {
      if (!isMenuOpen()) return false;
      closeMenu({ returnFocus: true });
      return true;
    }
  );
}

function setupOfflineHandlers() {
  // Handle offline/online events
  setupOfflineListeners(
    // When coming back online
    () => {
      showOfflineStatus('errorMessage', false);
      setTimeout(() => {
        loadActivities();
      }, 1000);
    },
    // When going offline
    () => {
      showOfflineStatus('errorMessage', true);
    }
  );
}

// Export functions for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    initializePopup,
    loadActivities,
    renderActivities,
    toggleRepoCollapse,
    togglePinRepo,
    snoozeRepo,
    handleSnoozeRepo,
    toggleDarkMode,
    updateDarkModeLabel,
    showError,
    handleMarkAllRead,
    handleCollapseAll,
    clearArchive,
    toggleSearch,
    toggleArchive,
  };
}

// ES6 exports for tests
export {
  initializePopup,
  loadActivities,
  renderActivities,
  toggleRepoCollapse,
  togglePinRepo,
  snoozeRepo,
  handleSnoozeRepo,
  toggleDarkMode,
  updateDarkModeLabel,
  showError,
  handleMarkAllRead,
  handleCollapseAll,
  clearArchive,
  toggleSearch,
  toggleArchive,
};

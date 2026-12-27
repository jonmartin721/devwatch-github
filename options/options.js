import { applyTheme, applyColorTheme, formatDateVerbose } from '../shared/utils.js';
import { escapeHtml } from '../shared/sanitize.js';
import { isValidGitHubUrl } from '../shared/security.js';
import {
  addWatchedRepos,
  clearActivityData,
  clearAuthSession,
  getAuthSession,
  getAccessToken,
  getLocalItem,
  getSettings,
  removeWatchedRepo,
  updateLocalItems,
  updateSettings,
  updateSyncItems,
  withStorageLock,
} from '../shared/storage-helpers.js';
import { hasPrivateRepoAccess } from '../shared/auth.js';
import {
  normalizeWatchedRepos,
  resolveWatchedRepoInput,
  validateWatchedRepo,
} from '../shared/repo-service.js';
import { CATEGORY_SETTINGS, createCategorySettings, getDefaultSettings } from '../shared/settings-schema.js';
import { NotificationManager } from '../shared/ui/notification-manager.js';
import { OnboardingManager } from '../shared/onboarding.js';

// Controllers
import { setupThemeListener } from './controllers/theme-controller.js';
import {
  applyStoredConnection,
  cancelSignIn,
  clearToken,
  connectGitHub,
  isSigningIn,
  updatePrivateReposHelp,
} from './controllers/token-controller.js';
import { toggleMuteRepo, togglePinRepo } from './controllers/repository-controller.js';
import {
  openImportModal,
  closeImportModal,
  filterImportRepos,
  importSelectedRepos,
  updateSelectedCount,
} from './controllers/import-controller.js';
import { exportSettings, handleImportFile } from './controllers/export-import-controller.js';
import { renderSnoozedRepos } from './controllers/snooze-controller.js';

// Views
import { renderRepoList } from './views/repository-list-view.js';
import { renderRepoSummary } from './views/repository-summary.js';

// Global toast manager instance (singleton)
const toastManager = NotificationManager.getInstance();
const onboardingManager = new OnboardingManager();
const LATEST_RELEASE_API_URL = 'https://api.github.com/repos/jonmartin721/devwatch-github/releases/latest';
const CHANGELOG_GITHUB_URL = 'https://github.com/jonmartin721/devwatch-github/releases';
const DEFAULT_RELEASE_SECTION_TITLE = 'Release notes';
const CATEGORY_NAMES = { prs: 'Pull requests', issues: 'Issues', releases: 'Releases' };

const state = {
  watchedRepos: [],
  popularRepos: [],
  mutedRepos: [],
  pinnedRepos: [],
  currentPage: 1,
  reposPerPage: 10,
  searchQuery: '',
  hidePinnedRepos: false,
};

let sidebarStatusStorageListener = null;

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', async () => {
    // Initialize toast manager first
    toastManager.init();

    await loadSettings();
    setupSidebarStatusAutoRefresh();
    setupEventListeners();
    setupThemeListener();
    setupSnoozedReposAutoRefresh();
    setupStoredSettingsAutoRefresh();

    // Handle URL parameters for enhanced navigation
    handleUrlParameters();

    // Load version and changelog for Help tab
    await loadVersionAndChangelog();
  });
}

// Theme listener imported from controllers/theme-controller.js

function setupTabNavigation() {
  const tabButtons = Array.from(document.querySelectorAll('.tab-button'));
  const tabPanels = Array.from(document.querySelectorAll('.tab-panel'));

  if (tabButtons.length === 0 || tabPanels.length === 0) {
    return;
  }

  const validTabs = tabButtons.map((button) => button.dataset.tab).filter(Boolean);

  function getTabButton(tabName) {
    return tabButtons.find((button) => button.dataset.tab === tabName);
  }

  function switchTab(tabName, { focusTab = false } = {}) {
    if (!validTabs.includes(tabName)) {
      return;
    }

    // Update buttons
    tabButtons.forEach((btn) => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.tabIndex = isActive ? 0 : -1;
    });

    // Update panels
    tabPanels.forEach((panel) => {
      const isActive = panel.dataset.tab === tabName;
      panel.hidden = !isActive;
    });

    // Save to localStorage
    localStorage.setItem('activeTab', tabName);

    // Update URL hash without scrolling
    history.replaceState(null, null, `#${tabName}`);

    if (focusTab) {
      getTabButton(tabName)?.focus();
    }
  }

  // Add click listeners to tab buttons
  tabButtons.forEach((button, index) => {
    button.addEventListener('click', () => {
      switchTab(button.dataset.tab);
    });

    button.addEventListener('keydown', (event) => {
      let targetIndex;

      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowLeft':
          targetIndex = (index - 1 + tabButtons.length) % tabButtons.length;
          break;
        case 'ArrowDown':
        case 'ArrowRight':
          targetIndex = (index + 1) % tabButtons.length;
          break;
        case 'Home':
          targetIndex = 0;
          break;
        case 'End':
          targetIndex = tabButtons.length - 1;
          break;
        default:
          return;
      }

      event.preventDefault();
      switchTab(tabButtons[targetIndex].dataset.tab, { focusTab: true });
    });
  });

  // Add click listeners to clickable setup steps
  const bindTabTrigger = (element) => {
    element.addEventListener('click', (event) => {
      event.preventDefault();
      const tabName = element.dataset.tab;
      if (tabName) {
        switchTab(tabName, { focusTab: true });
      }
    });
  };

  const clickableSetupSteps = document.querySelectorAll('.setup-step.clickable');
  clickableSetupSteps.forEach(bindTabTrigger);

  const setupTabLinks = document.querySelectorAll('.setup-inline-link[data-tab]');
  setupTabLinks.forEach(bindTabTrigger);

  // Initialize active tab from localStorage or URL hash
  const hash = window.location.hash.substring(1);
  const savedTab = localStorage.getItem('activeTab');
  const initialTab = hash || savedTab || 'repositories';

  const tabToActivate = validTabs.includes(initialTab) ? initialTab : 'repositories';

  switchTab(tabToActivate);
}

function handleUrlParameters() {
  // Check for URL parameters to enhance user experience
  const urlParams = new URLSearchParams(window.location.search);

  // Focus on repo input if showAdd parameter is present
  if (urlParams.get('showAdd') === 'true') {
    // Wait a bit for DOM to be fully ready
    setTimeout(() => {
      const repoInput = document.getElementById('repoInput');
      if (repoInput) {
        repoInput.focus();
      }
    }, 100);
  }
}

function togglePopularReposPanel(forceOpen = null) {
  const panel = document.getElementById('popularReposPanel');
  const button = document.getElementById('togglePopularReposBtn');

  if (!panel || !button) {
    return;
  }

  const shouldOpen = forceOpen === null ? !panel.classList.contains('show') : forceOpen;
  panel.classList.toggle('show', shouldOpen);
  button.classList.toggle('active', shouldOpen);
  button.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
}

function getPopularRepoFullName(repo) {
  return `${repo?.owner?.login || 'unknown'}/${repo?.name || 'unknown'}`;
}

function renderPopularReposSection() {
  const popularReposState = document.getElementById('popularReposState');
  const popularReposList = document.getElementById('popularReposList');

  if (!popularReposState || !popularReposList) {
    return;
  }

  const watchedRepoNames = new Set(state.watchedRepos.map((repo) => repo.fullName.toLowerCase()));
  const visibleRepos = state.popularRepos
    .filter((repo) => !watchedRepoNames.has(getPopularRepoFullName(repo).toLowerCase()))
    .slice(0, 3);

  if (visibleRepos.length === 0) {
    popularReposState.textContent =
      state.popularRepos.length > 0
        ? 'You already watch all of these.'
        : "Couldn't load popular repositories.";
    popularReposState.classList.remove('hidden');
    popularReposList.classList.add('hidden');
    popularReposList.innerHTML = '';
    return;
  }

  popularReposState.classList.add('hidden');
  popularReposList.classList.remove('hidden');
  popularReposList.innerHTML = visibleRepos
    .map((repo) => {
      const fullName = getPopularRepoFullName(repo);

      return `
      <div class="repo-item">
        ${renderRepoSummary({
          fullName,
          description: repo.description,
          language: repo.language,
          stars: repo.stargazers_count,
        })}
        <button type="button" class="button popular-repo-add-btn" data-popular-repo="${escapeHtml(fullName)}" aria-label="Add ${escapeHtml(fullName)}">Add</button>
      </div>
    `;
    })
    .join('');

  popularReposList.querySelectorAll('.popular-repo-add-btn').forEach((button) => {
    button.addEventListener('click', async () => {
      const repoFullName = button.dataset.popularRepo;
      if (!repoFullName) {
        return;
      }

      button.disabled = true;

      try {
        const githubToken = await getAccessToken();
        const resolution = await resolveWatchedRepoInput(repoFullName, {
          githubToken,
          existingRepos: state.watchedRepos,
        });

        if (!resolution.valid) {
          showRepoError(resolution.error || 'Repository validation failed');
          button.disabled = false;
          return;
        }

        await saveNewRepo(resolution.record);
      } catch (error) {
        showAddError(error);
        button.disabled = false;
      }
    });
  });
}

async function loadPopularRepos() {
  const popularReposState = document.getElementById('popularReposState');
  const popularReposList = document.getElementById('popularReposList');

  if (!popularReposState || !popularReposList) {
    return;
  }

  popularReposState.textContent = 'Loading popular repositories...';
  popularReposState.classList.remove('hidden');
  popularReposList.classList.add('hidden');

  try {
    state.popularRepos = await onboardingManager.getPopularRepos();
    renderPopularReposSection();
  } catch (error) {
    console.error('Error loading popular repositories:', error);
    state.popularRepos = [];
    popularReposState.textContent = "Couldn't load popular repositories.";
    popularReposState.classList.remove('hidden');
    popularReposList.classList.add('hidden');
  }
}

function syncTokenUiWithStoredCredential(hasStoredToken) {
  applyStoredConnection(hasStoredToken ? { accessToken: 'stored-session' } : null);
}

function shouldClearStoredToken(validationResult) {
  return !validationResult.isValid && validationResult.reason === 'invalid';
}

function getThemeDisplayName(theme) {
  const themeNames = {
    light: 'Light Mode',
    dark: 'Dark Mode',
    system: 'System Theme',
  };

  return themeNames[theme] || theme;
}

function getColorThemeDisplayName(colorTheme) {
  const themeNames = {
    polar: 'Polar',
    graphite: 'Graphite',
    nightfall: 'Nightfall',
    obsidian: 'Obsidian',
    sand: 'Sand',
    'terminal-ledger': 'Terminal Ledger',
  };

  return themeNames[colorTheme] || colorTheme;
}

function formatSidebarTimestamp(timestamp) {
  if (!timestamp) {
    return '';
  }

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function getSidebarAuthMeta(authSession, isRejected) {
  if (!authSession?.accessToken) {
    return '';
  }

  if (isRejected) {
    return 'Reconnect GitHub in Setup';
  }

  return hasPrivateRepoAccess(authSession) ? 'Private repositories included' : 'Public repositories only';
}

function renderSidebarStatus(authSession, rateLimit, isRejected) {
  const accountEl = document.getElementById('sidebarAuthAccount');
  const authMetaEl = document.getElementById('sidebarAuthMeta');
  const rateValueEl = document.getElementById('sidebarRateLimitValue');
  const rateMetaEl = document.getElementById('sidebarRateLimitMeta');

  if (!accountEl || !authMetaEl || !rateValueEl || !rateMetaEl) {
    return;
  }

  const isConnected = Boolean(authSession?.accessToken);
  accountEl.textContent = isConnected ? `@${authSession.username || 'Connected'}` : 'Not connected';
  authMetaEl.textContent = getSidebarAuthMeta(authSession, isRejected);

  const hasRateLimit = Number.isFinite(rateLimit?.remaining) && Number.isFinite(rateLimit?.limit);
  const resetTime = hasRateLimit ? formatSidebarTimestamp(rateLimit.reset) : '';

  rateValueEl.textContent = hasRateLimit ? `${rateLimit.remaining} of ${rateLimit.limit} requests left` : '';
  rateMetaEl.textContent = resetTime ? `Resets ${resetTime}` : '';
}

let latestSidebarRefresh = 0;

async function refreshSidebarStatus(overrides = {}) {
  // Reading the sign-in takes a while, and it can change in the meantime
  const refresh = ++latestSidebarRefresh;
  const authSession = overrides.authSession !== undefined ? overrides.authSession : await getAuthSession();
  const rateLimit =
    overrides.rateLimit !== undefined ? overrides.rateLimit : await getLocalItem('rateLimit', null);

  const isRejected = await isSignInRejected();

  if (refresh === latestSidebarRefresh) {
    renderSidebarStatus(authSession, rateLimit, isRejected);
  }
}

async function isSignInRejected() {
  const lastError = await getLocalItem('lastError', null);
  return lastError?.signInRejected === true;
}

function teardownSidebarStatusAutoRefresh() {
  if (sidebarStatusStorageListener && chrome?.storage?.onChanged) {
    chrome.storage.onChanged.removeListener(sidebarStatusStorageListener);
    sidebarStatusStorageListener = null;
  }
}

function setupSidebarStatusAutoRefresh() {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return;
  }

  teardownSidebarStatusAutoRefresh();

  sidebarStatusStorageListener = async (changes, areaName) => {
    const authChanged = (areaName === 'local' || areaName === 'session') && changes.githubAuthSession;
    const rateLimitChanged = areaName === 'local' && changes.rateLimit;
    const rejectionChanged =
      areaName === 'local' &&
      changes.lastError &&
      changes.lastError.oldValue?.signInRejected !== changes.lastError.newValue?.signInRejected;

    if (!authChanged && !rateLimitChanged && !rejectionChanged) {
      return;
    }

    try {
      if (rejectionChanged && !isSigningIn()) {
        applyStoredConnection(await getAuthSession(), { isRejected: await isSignInRejected() });
      }
      await refreshSidebarStatus({
        rateLimit: rateLimitChanged ? (changes.rateLimit.newValue ?? null) : undefined,
      });
    } catch (error) {
      console.error('Failed to refresh sidebar status:', error);
    }
  };

  chrome.storage.onChanged.addListener(sidebarStatusStorageListener);

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', teardownSidebarStatusAutoRefresh, { once: true });
  }
}

// Changes one type of activity. The others can have changed on another computer.
function saveCategory(key, { isTracked, isNotified }) {
  return updateSyncItems(['filters', 'notifications'], ({ filters, notifications }) =>
    createCategorySettings({ ...filters, [key]: isTracked }, { ...notifications, [key]: isNotified })
  );
}

function applyCategorySettingsToOptions(settings) {
  CATEGORY_SETTINGS.forEach(({ key, optionsTrackId, optionsNotifyId }) => {
    const trackToggle = document.getElementById(optionsTrackId);
    const notifyToggle = document.getElementById(optionsNotifyId);

    if (trackToggle) {
      trackToggle.checked = settings.filters[key] !== false;
    }

    if (notifyToggle) {
      notifyToggle.checked = settings.notifications[key] !== false;
    }
  });
}

function applySettingsToUi(settings) {
  applyTheme(settings.theme);
  applyColorTheme(settings.colorTheme);

  const themeRadio = document.getElementById(`theme-${settings.theme}`);
  if (themeRadio) {
    themeRadio.checked = true;
  }

  const colorThemeRadio = document.getElementById(`color-${settings.colorTheme}`);
  if (colorThemeRadio) {
    colorThemeRadio.checked = true;
  }

  const intervalRadio = document.getElementById(`interval-${settings.checkInterval}`);
  if (intervalRadio) {
    intervalRadio.checked = true;
  }

  const snoozeRadio = document.getElementById(`snooze-${settings.snoozeHours}`);
  if (snoozeRadio) {
    snoozeRadio.checked = true;
  }

  applyCategorySettingsToOptions(settings);

  const itemExpiryEnabled = settings.itemExpiryHours !== null && settings.itemExpiryHours !== undefined;
  document.getElementById('itemExpiryEnabled').checked = itemExpiryEnabled;
  document.getElementById('itemExpiryInputRow').classList.toggle('d-none', !itemExpiryEnabled);
  if (itemExpiryEnabled) {
    document.getElementById('itemExpiryHours').value = settings.itemExpiryHours;
  }

  document.getElementById('markReadOnSnooze').checked = settings.markReadOnSnooze === true;
  document.getElementById('allowUnlimitedRepos').checked = settings.allowUnlimitedRepos === true;
  updateNotificationToggleStates();
}

function setupEventListeners() {
  // Tab navigation
  setupTabNavigation();

  document.getElementById('addRepoBtn').addEventListener('click', addRepo);
  document.getElementById('connectGitHubBtn').addEventListener('click', async () => {
    const result = await connectGitHub();
    await refreshSidebarStatus({
      authSession: result?.authSession ?? undefined,
    });
  });
  document.getElementById('includePrivateRepos').addEventListener('change', async () => {
    await updatePrivateReposHelp({ isRejected: await isSignInRejected() });
  });
  document.getElementById('clearTokenBtn').addEventListener('click', async () => {
    const cleared = await clearToken();
    if (cleared) {
      await refreshSidebarStatus({ authSession: null });
    }
  });

  // Action button toggles
  const hidePinnedToggleBtn = document.getElementById('hidePinnedToggleBtn2');

  if (hidePinnedToggleBtn) {
    hidePinnedToggleBtn.addEventListener('click', toggleHidePinned);
  }

  // Import repos buttons
  document
    .getElementById('importWatchedBtn')
    .addEventListener('click', () => openImportModal('watched', state.watchedRepos));
  document
    .getElementById('importStarredBtn')
    .addEventListener('click', () => openImportModal('starred', state.watchedRepos));
  document
    .getElementById('importParticipatingBtn')
    .addEventListener('click', () => openImportModal('participating', state.watchedRepos));
  document
    .getElementById('importMineBtn')
    .addEventListener('click', () => openImportModal('mine', state.watchedRepos));
  document.getElementById('togglePopularReposBtn').addEventListener('click', async () => {
    togglePopularReposPanel();

    if (state.popularRepos.length === 0) {
      await loadPopularRepos();
    }
  });

  // Import/Export settings buttons
  document.getElementById('importBtn').addEventListener('click', () => {
    document.getElementById('importFileInput').click();
  });
  document.getElementById('importFileInput').addEventListener('change', handleImportFile);
  document.getElementById('exportBtn').addEventListener('click', exportSettings);

  document.getElementById('repoInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addRepo();
    }
  });

  // Search functionality
  const repoSearchInput = document.getElementById('repoSearch');
  const repoSearchClear = document.getElementById('repoSearchClear');

  repoSearchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value.toLowerCase();
    state.currentPage = 1; // Reset to first page when searching
    renderRepoListWrapper();

    // Show/hide clear button
    repoSearchClear.classList.toggle('hidden', !e.target.value);
  });

  repoSearchClear.addEventListener('click', () => {
    repoSearchInput.value = '';
    state.searchQuery = '';
    state.currentPage = 1;
    renderRepoListWrapper();
    repoSearchClear.classList.add('hidden');
    repoSearchInput.focus();
  });

  // Listen for custom hide pinned toggle event
  document.addEventListener('hidePinnedToggle', (e) => {
    state.hidePinnedRepos = e.detail.hidden;
    state.currentPage = 1; // Reset to first page
    renderRepoListWrapper();
  });

  // Pagination controls
  document.getElementById('prevPage').addEventListener('click', () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      renderRepoListWrapper();
    }
  });

  document.getElementById('nextPage').addEventListener('click', () => {
    const filteredRepos = getFilteredRepos();
    const totalPages = Math.ceil(filteredRepos.length / state.reposPerPage);
    if (state.currentPage < totalPages) {
      state.currentPage++;
      renderRepoListWrapper();
    }
  });

  function bindRadioSetting(groupName, key, { formatToast, onChange } = {}) {
    document.querySelectorAll(`input[name="${groupName}"]`).forEach((radio) => {
      radio.addEventListener('change', async (e) => {
        const rawValue = e.target.value;
        const value = groupName === 'theme' || groupName === 'colorTheme' ? rawValue : parseInt(rawValue, 10);

        await updateSettings({ [key]: value });
        await onChange?.(value);

        if (formatToast) {
          toastManager.info(formatToast(value));
        }
      });
    });
  }

  function bindCheckboxSetting(id, key, { onChange } = {}) {
    document.getElementById(id).addEventListener('change', async (e) => {
      const value = e.target.checked;
      await updateSettings({ [key]: value });
      await onChange?.(value);
    });
  }

  bindRadioSetting('theme', 'theme', {
    onChange: async (theme) => applyTheme(theme),
    formatToast: (theme) => `Theme changed to ${getThemeDisplayName(theme)}`,
  });

  bindRadioSetting('colorTheme', 'colorTheme', {
    onChange: async (colorTheme) => applyColorTheme(colorTheme),
    formatToast: (colorTheme) => `Color theme changed to ${getColorThemeDisplayName(colorTheme)}`,
  });

  bindRadioSetting('checkInterval', 'checkInterval', {
    onChange: async (interval) => {
      chrome.runtime.sendMessage({
        action: 'updateInterval',
        interval,
      });
    },
    formatToast: (interval) => `Check interval changed to ${interval} minutes`,
  });

  bindRadioSetting('snoozeHours', 'snoozeHours', {
    formatToast: (snoozeHours) =>
      `Default snooze duration changed to ${snoozeHours} hour${snoozeHours > 1 ? 's' : ''}`,
  });

  // Auto-save itemExpiryHours changes
  const itemExpiryEnabledCheckbox = document.getElementById('itemExpiryEnabled');
  const itemExpiryHoursInput = document.getElementById('itemExpiryHours');
  const itemExpiryInputRow = document.getElementById('itemExpiryInputRow');

  itemExpiryEnabledCheckbox.addEventListener('change', async (e) => {
    const isEnabled = e.target.checked;
    if (isEnabled) {
      itemExpiryInputRow.classList.remove('d-none');
      const hours = parseInt(itemExpiryHoursInput.value) || 24;
      itemExpiryHoursInput.value = hours;
      await updateSettings({ itemExpiryHours: hours });
      toastManager.info(`Activity older than ${hours} hours will be removed`);
    } else {
      itemExpiryInputRow.classList.add('d-none');
      await updateSettings({ itemExpiryHours: null });
      toastManager.info('Old activity stays in your feed');
    }
  });

  itemExpiryHoursInput.addEventListener('change', async (e) => {
    let hours = parseInt(e.target.value);
    if (isNaN(hours) || hours < 1) {
      hours = 1;
      e.target.value = 1;
    } else if (hours > 168) {
      hours = 168;
      e.target.value = 168;
    }
    await updateSettings({ itemExpiryHours: hours });
    toastManager.info(`Activity older than ${hours} hours will be removed`);
  });

  bindCheckboxSetting('markReadOnSnooze', 'markReadOnSnooze', {
    onChange: async (markReadOnSnooze) => {
      toastManager.info(
        markReadOnSnooze ? 'Snoozing marks activity as read' : 'Snoozing keeps activity unread'
      );
    },
  });

  bindCheckboxSetting('allowUnlimitedRepos', 'allowUnlimitedRepos', {
    onChange: async (allowUnlimitedRepos) => {
      if (allowUnlimitedRepos) {
        toastManager.warning('You can watch more than 50 repositories');
      } else {
        toastManager.info('Repository limit set to 50');
      }
    },
  });

  CATEGORY_SETTINGS.forEach(({ key, optionsTrackId, optionsNotifyId }) => {
    const trackToggle = document.getElementById(optionsTrackId);
    const notifyToggle = document.getElementById(optionsNotifyId);

    trackToggle?.addEventListener('change', async () => {
      if (!trackToggle.checked && notifyToggle?.checked) {
        notifyToggle.checked = false;
      }

      await saveCategory(key, { isTracked: trackToggle.checked, isNotified: notifyToggle?.checked === true });
      updateNotificationToggleStates();
      toastManager.info(
        `${CATEGORY_NAMES[key]} ${trackToggle.checked ? 'show in your feed' : 'hidden from your feed'}`
      );
    });

    notifyToggle?.addEventListener('change', async () => {
      if (notifyToggle.checked && !trackToggle?.checked) {
        notifyToggle.checked = false;
        return;
      }

      await saveCategory(key, { isTracked: true, isNotified: notifyToggle.checked });
      updateNotificationToggleStates();
    });
  });

  // Import modal event listeners
  document.getElementById('closeImportModal').addEventListener('click', closeImportModal);
  document.getElementById('cancelImportBtn').addEventListener('click', closeImportModal);
  document.getElementById('confirmImportBtn').addEventListener('click', async () => {
    const confirmImportBtn = document.getElementById('confirmImportBtn');
    confirmImportBtn.disabled = true;

    try {
      await importSelectedRepos((watchedRepos) => {
        state.watchedRepos = watchedRepos;
        renderRepoListWrapper();
        toastManager.show('Repositories imported successfully', 'success');
      });
    } catch (error) {
      toastManager.error(error.message || 'Failed to import repositories');
      updateSelectedCount();
    }
  });

  document.getElementById('selectAllImport').addEventListener('change', (e) => {
    const cards = document.querySelectorAll('.repo-item.import-variant:not(.already-added)');
    cards.forEach((card) => {
      if (e.target.checked) {
        card.classList.add('selected');
      } else {
        card.classList.remove('selected');
      }
    });
    updateSelectedCount();
  });

  const importSearchInput = document.getElementById('importRepoSearch');
  const importSearchClear = document.getElementById('importSearchClear');

  importSearchInput.addEventListener('input', (e) => {
    filterImportRepos();
    // Show/hide clear button
    importSearchClear.classList.toggle('hidden', !e.target.value);
  });

  importSearchClear.addEventListener('click', () => {
    importSearchInput.value = '';
    filterImportRepos();
    importSearchClear.classList.add('hidden');
    importSearchInput.focus();
  });

  // Close modal when clicking outside
  document.getElementById('importModal').addEventListener('click', (e) => {
    if (e.target.id === 'importModal') {
      closeImportModal();
    }
  });

  // Data Management buttons
  document.getElementById('clearCacheBtn').addEventListener('click', clearCacheData);
  document.getElementById('clearAllDataBtn').addEventListener('click', clearAllData);
  document.getElementById('resetSettingsBtn').addEventListener('click', resetSettings);
}

// Panel toggle functionality (removed Add panel toggle, keeping search panel always visible)

function toggleHidePinned() {
  const btn = document.getElementById('hidePinnedToggleBtn2');
  btn.classList.toggle('active');

  // Trigger existing hide pinned functionality
  const event = new CustomEvent('hidePinnedToggle', {
    detail: { hidden: btn.classList.contains('active') },
  });
  document.dispatchEvent(event);
}

function updateNotificationToggleStates() {
  // Update notification toggle states based on filter states
  CATEGORY_SETTINGS.forEach(({ optionsTrackId, optionsNotifyId }) => {
    const filterToggle = document.getElementById(optionsTrackId);
    const notifyToggle = document.getElementById(optionsNotifyId);
    const notifyToggleLabel = notifyToggle.closest('.notification-toggle');

    if (filterToggle && notifyToggle && notifyToggleLabel) {
      if (filterToggle.checked) {
        // Category is enabled, notification toggle is active
        notifyToggleLabel.classList.remove('disabled');
        notifyToggle.disabled = false;
      } else {
        // Category is disabled, notification toggle is disabled
        notifyToggleLabel.classList.add('disabled');
        notifyToggle.disabled = true;
        // Make sure notification is also unchecked when disabled
        if (notifyToggle.checked) {
          notifyToggle.checked = false;
        }
      }
    }
  });
}

// Token functions imported from controllers/token-controller.js

async function loadSettings() {
  try {
    // Check if running in a Chrome extension context
    if (typeof chrome === 'undefined' || !chrome.storage) {
      console.warn('Not running in Chrome extension context. Using default settings.');
      // Use default values for demo/testing purposes
      state.watchedRepos = [];
      state.mutedRepos = [];
      state.pinnedRepos = [];
      renderRepoListWrapper();
      return;
    }

    const authSession = await getAuthSession();
    const settings = await getSettings();

    if (authSession?.accessToken) {
      applyStoredConnection(authSession, { isRejected: await isSignInRejected() });
    } else {
      syncTokenUiWithStoredCredential(false);
    }

    state.watchedRepos = settings.watchedRepos;
    state.mutedRepos = settings.mutedRepos;
    state.pinnedRepos = settings.pinnedRepos;

    renderRepoListWrapper();
    applySettingsToUi(settings);
    await refreshSidebarStatus({ authSession });

    // Load and display current snoozes
    renderSnoozedRepos(settings.snoozedRepos || []);
  } catch (error) {
    console.error('Error loading settings:', error);
    // Set defaults even if error occurs
    state.watchedRepos = state.watchedRepos || [];
    state.mutedRepos = state.mutedRepos || [];
    state.pinnedRepos = state.pinnedRepos || [];
    renderRepoListWrapper();
    renderPopularReposSection();
    await refreshSidebarStatus().catch(() => {});
  }
}

/**
 * Add a repository and show the page of the list it is on
 * @param {Object} record - From resolveWatchedRepoInput
 */
async function saveNewRepo(record) {
  const { watchedRepos, added } = await addWatchedRepos([record]);
  state.watchedRepos = watchedRepos;
  state.currentPage = Math.ceil(watchedRepos.length / state.reposPerPage);
  renderRepoListWrapper();

  // Another page can have added it during the lookup
  if (added.length > 0) {
    toastManager.success(`Added ${record.fullName}`);
  } else {
    toastManager.info(`${record.fullName} is already on your list`);
  }
}

function showAddError(error) {
  if (error.code === 'repo_limit') {
    showRepoError(error.message);
    return;
  }

  console.error('Error adding repository:', error);
  showRepoError('Failed to add repository. Please try again.');
}

async function addRepo() {
  const input = document.getElementById('repoInput');
  const statusEl = document.getElementById('repoValidationStatus');
  const errorEl = document.getElementById('repoError');
  const repoInput = input.value.trim();

  // Clear previous error state
  input.classList.remove('error');
  errorEl.textContent = '';

  if (!repoInput) {
    return;
  }

  // Show checking indicator
  statusEl.className = 'repo-validation-status checking';

  try {
    const githubToken = await getAccessToken();
    const resolution = await resolveWatchedRepoInput(repoInput, {
      githubToken,
      existingRepos: state.watchedRepos,
    });

    if (!resolution.valid) {
      showRepoError(resolution.error || 'Repository validation failed');
      statusEl.className = 'repo-validation-status error';
      return;
    }

    await saveNewRepo(resolution.record);
    input.value = resolution.normalizedRepo;
    statusEl.className = 'repo-validation-status success';
  } catch (error) {
    showAddError(error);
    return;
  }

  // Clear input and success indicator after brief delay
  setTimeout(() => {
    input.value = '';
    statusEl.className = 'repo-validation-status';
  }, 800);
}

function showRepoError(message) {
  const input = document.getElementById('repoInput');
  const statusEl = document.getElementById('repoValidationStatus');
  const errorEl = document.getElementById('repoError');

  // Show visual error indication
  input.classList.add('error');
  statusEl.className = 'repo-validation-status error';
  errorEl.textContent = message;

  // Show toast notification
  toastManager.error(message);

  // Remove error class after animation
  setTimeout(() => {
    input.classList.remove('error');
  }, 500);
}

/**
 * Validates a GitHub repository using simplified validation logic
 *
 * This function provides streamlined validation that focuses on:
 * - Quick format validation using regex patterns
 * - Single API call to verify repository existence
 * - Essential metadata extraction for UI display
 * - Proper error handling with user-friendly messages
 *
 * @param {string} repo - Repository identifier in format "owner/repo"
 * @returns {Promise<Object|null>} Repository data if valid, null if invalid
 *
 * @example
 * // Valid repository
 * const repo = await validateRepo('microsoft/vscode');
 * // Returns: { fullName: 'microsoft/vscode', stars: 140000, ... }
 *
 * // Invalid repository
 * const invalid = await validateRepo('invalid/repo');
 * // Returns: null
 */
async function validateRepo(repo) {
  const githubToken = await getAccessToken();
  return validateWatchedRepo(repo, githubToken);
}

async function removeRepo(repoFullName) {
  try {
    state.watchedRepos = await removeWatchedRepo(repoFullName);
  } catch (error) {
    console.error(`[DevWatch] Failed to remove ${repoFullName}:`, error);
    toastManager.error(`Failed to remove ${repoFullName}`);
    return;
  }

  // Adjust current page if we deleted the last item on a page
  const totalPages = Math.ceil(state.watchedRepos.length / state.reposPerPage);
  if (state.currentPage > totalPages && state.currentPage > 1) {
    state.currentPage = totalPages;
  }

  renderRepoListWrapper();
  toastManager.success(`Removed ${repoFullName}`);

  // Clean up notifications and activities for the removed repository
  await cleanupRepoNotifications(repoFullName);
}

async function cleanupRepoNotifications(repoFullName) {
  try {
    await chrome.runtime.sendMessage({ action: 'removeRepoData', repo: repoFullName });
  } catch (error) {
    console.error(`[DevWatch] Error cleaning up notifications for ${repoFullName}:`, error);
    // Don't show an error message to the user since this is cleanup logic
    // The repo removal was successful even if cleanup failed
  }
}

function getFilteredRepos() {
  let repos = state.watchedRepos;

  // Filter out pinned repos if hide pinned is enabled
  if (state.hidePinnedRepos) {
    repos = repos.filter((repo) => {
      return !state.pinnedRepos.includes(repo.fullName);
    });
  }

  // Apply search filter
  if (!state.searchQuery) {
    return repos;
  }

  return repos.filter((repo) => {
    const description = repo.description || '';
    const language = repo.language || '';

    return (
      repo.fullName.toLowerCase().includes(state.searchQuery) ||
      description.toLowerCase().includes(state.searchQuery) ||
      language.toLowerCase().includes(state.searchQuery)
    );
  });
}

function formatNumber(num) {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + 'M';
  } else if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'k';
  }
  return num.toString();
}

// Wrapper for renderRepoList to pass callbacks
function renderRepoListWrapper() {
  renderRepoList(
    state,
    (repo, mute) => toggleMuteRepo(repo, mute, state, renderRepoListWrapper),
    (repo, pin) => togglePinRepo(repo, pin, state, renderRepoListWrapper),
    (repo) => removeRepo(repo)
  );
  renderPopularReposSection();
}

// Global wrapper for external calls
window.renderRepoList = renderRepoListWrapper;

// Import modal wrappers to pass state
window.openImportModalWrapper = (type) => openImportModal(type, state.watchedRepos);
window.closeImportModalWrapper = closeImportModal;
window.filterImportReposWrapper = filterImportRepos;
window.importSelectedReposWrapper = () =>
  importSelectedRepos((watchedRepos) => {
    state.watchedRepos = watchedRepos;
    renderRepoListWrapper();
  });

// Export/import wrappers
window.exportSettingsWrapper = exportSettings;
window.handleImportFileWrapper = (event) => handleImportFile(event, loadSettings);

// Make updateSelectedCount available globally for inline event handlers
window.updateSelectedCount = updateSelectedCount;

// Export functions for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    state,
    addRepo,
    validateRepo,
    removeRepo,
    cleanupRepoNotifications,
    toggleMuteRepo,
    getFilteredRepos,
    renderRepoList,
    formatNumber,
    formatDate: formatDateVerbose, // Export verbose formatter for tests
    exportSettings,
    handleImportFile,
    clearCacheData,
    clearAllData,
    resetSettings,
  };
}

// Snooze functions are now imported from controllers/snooze-controller.js

// Data Management Functions
/**
 * Clear cache data (activities only, preserves settings and repos)
 */
async function clearCacheData() {
  try {
    await updateLocalItems([], () => ({ activities: [], readItems: [] }));

    // Reset badge count
    chrome.runtime.sendMessage({ action: 'clearBadge' });

    toastManager.success('Cache cleared');
  } catch (error) {
    console.error('Error clearing cache:', error);
    toastManager.error('Failed to clear cache');
  }
}

/**
 * Clear all data (activities and activity history, preserves settings and repos)
 */
async function clearAllData() {
  // Show confirmation dialog
  const confirmed = confirm(
    'This will clear all cached data and activity history, but preserve your settings and repositories.\n\nAre you sure you want to continue?'
  );

  if (!confirmed) {
    return;
  }

  try {
    await clearActivityData();

    // Reset badge count
    chrome.runtime.sendMessage({ action: 'clearBadge' });

    toastManager.success('Data cleared');
  } catch (error) {
    console.error('Error clearing all data:', error);
    toastManager.error('Failed to clear data');
  }
}

/**
 * Reset all settings to defaults (clears everything)
 */
async function resetSettings() {
  // Show confirmation dialog
  const confirmed = confirm(
    'This will reset ALL settings to defaults and clear your GitHub connection and repositories.\n\nThis action cannot be undone. Are you sure?'
  );

  if (!confirmed) {
    return;
  }

  try {
    await cancelSignIn();
    await withStorageLock(async () => {
      await clearAuthSession();
      await chrome.storage.sync.clear();
      await chrome.storage.local.clear();
    });

    // Reset badge count
    chrome.runtime.sendMessage({ action: 'clearBadge' });
    chrome.runtime.sendMessage({ action: 'updateInterval', interval: getDefaultSettings().checkInterval });

    toastManager.success('Settings reset to defaults');

    // Reload the page to show default state
    setTimeout(() => {
      window.location.reload();
    }, 1000);
  } catch (error) {
    console.error('Error resetting settings:', error);
    toastManager.error('Failed to reset settings');
  }
}

/**
 * Load and display version information and changelog
 */
async function loadVersionAndChangelog() {
  const versionInfo = document.getElementById('versionInfo');
  const changelogContent = document.getElementById('changelogContent');
  const installedVersion = chrome.runtime.getManifest().version;

  try {
    const release = await fetchLatestRelease();

    if (versionInfo) {
      versionInfo.textContent =
        release.tag_name && release.tag_name !== `v${installedVersion}`
          ? `v${installedVersion} installed, ${release.tag_name} available`
          : `v${installedVersion} installed`;
    }

    if (changelogContent) {
      changelogContent.innerHTML = buildReleaseNotesHtml(release);
    }
  } catch (error) {
    console.error('Error loading version/changelog:', error);

    if (versionInfo) {
      versionInfo.textContent = `v${installedVersion} installed`;
    }
    if (changelogContent) {
      changelogContent.innerHTML = await buildBundledReleaseNotesHtml(installedVersion);
    }
  }
}

async function fetchLatestRelease() {
  const response = await fetch(LATEST_RELEASE_API_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch latest release: ${response.status}`);
  }

  return response.json();
}

// The changelog that ships with the extension, for when GitHub can't be reached
async function buildBundledReleaseNotesHtml(installedVersion) {
  try {
    const response = await fetch(chrome.runtime.getURL('CHANGELOG.md'));
    const changelog = (await response.text()).replace(/\r\n/g, '\n');
    const releaseBody = changelog
      .split(/^(?=## )/m)
      .find((part) => part.startsWith(`## [${installedVersion}]`))
      ?.replace(/^.*\n/, '');

    return buildReleaseNotesHtml({ tag_name: `v${installedVersion}`, body: releaseBody });
  } catch (error) {
    console.error('Failed to load the bundled changelog:', error);
    return buildReleaseNotesHtml({});
  }
}

function buildReleaseNotesHtml(release) {
  const releaseUrl = isValidGitHubUrl(release.html_url) ? release.html_url : CHANGELOG_GITHUB_URL;
  const sections = parseReleaseSections(release.body, release.tag_name)
    .map(
      (section, index) => `
      ${index === 0 && section.title === DEFAULT_RELEASE_SECTION_TITLE ? '' : `<h3>${escapeHtml(section.title)}</h3>`}
      ${section.paragraphs.map((paragraph) => `<p>${renderReleaseInlineMarkdown(paragraph)}</p>`).join('')}
      ${
        section.items.length > 0
          ? `<ul>${section.items.map((item) => `<li>${renderReleaseInlineMarkdown(item)}</li>`).join('')}</ul>`
          : ''
      }
    `
    )
    .join('');

  return `
    ${sections || "<p>Couldn't load release notes.</p>"}
    <p class="changelog-footer">
      <a href="${escapeHtml(releaseUrl)}" target="_blank" rel="noopener noreferrer">View on GitHub</a>
    </p>
  `;
}

function parseReleaseSections(markdown, releaseTag = '') {
  const normalizedMarkdown = (markdown || '').replace(/\r\n/g, '\n');
  const lines = normalizedMarkdown.split('\n');
  const sections = [];
  let currentSection = null;

  function ensureSection(title = DEFAULT_RELEASE_SECTION_TITLE) {
    if (!currentSection) {
      currentSection = { title, paragraphs: [], items: [] };
      sections.push(currentSection);
    }
    return currentSection;
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const levelThreeHeading = line.match(/^###\s+(.+)$/);
    if (levelThreeHeading) {
      currentSection = {
        title: cleanReleaseHeading(levelThreeHeading[1]),
        paragraphs: [],
        items: [],
      };
      sections.push(currentSection);
      continue;
    }

    const levelTwoHeading = line.match(/^##\s+(.+)$/);
    if (levelTwoHeading) {
      const title = cleanReleaseHeading(levelTwoHeading[1]);
      if (shouldSkipReleaseHeading(title, releaseTag)) {
        continue;
      }

      currentSection = {
        title,
        paragraphs: [],
        items: [],
      };
      sections.push(currentSection);
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      ensureSection().items.push(line.replace(/^[-*]\s+/, '').trim());
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      ensureSection().items.push(line.replace(/^\d+\.\s+/, '').trim());
      continue;
    }

    ensureSection().paragraphs.push(line);
  }

  const nonEmptySections = sections.filter(
    (section) => section.items.length > 0 || section.paragraphs.length > 0
  );
  if (nonEmptySections.length === 0 && normalizedMarkdown.trim()) {
    return [
      {
        title: DEFAULT_RELEASE_SECTION_TITLE,
        paragraphs: [normalizedMarkdown.trim()],
        items: [],
      },
    ];
  }

  return nonEmptySections;
}

function cleanReleaseHeading(heading) {
  return heading.replace(/\s+[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, '').trim();
}

function shouldSkipReleaseHeading(heading, releaseTag) {
  const normalizedHeading = heading.toLowerCase();
  const normalizedTag = releaseTag.toLowerCase();

  return Boolean(
    normalizedHeading === 'changelog' ||
    (normalizedTag && normalizedHeading.startsWith(normalizedTag)) ||
    /^v?\d+\.\d+\.\d+\b/i.test(heading)
  );
}

function renderReleaseInlineMarkdown(text) {
  let html = escapeHtml(text || '');

  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  return html;
}

// The popup, the service worker and other computers change these too
function setupStoredSettingsAutoRefresh() {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return;
  }

  chrome.storage.onChanged.addListener(async (changes, areaName) => {
    if (areaName === 'sync' && (changes.filters || changes.notifications)) {
      applyCategorySettingsToOptions(await getSettings());
      updateNotificationToggleStates();
    }

    if (areaName === 'local' && changes.watchedRepos) {
      state.watchedRepos = normalizeWatchedRepos(changes.watchedRepos.newValue);
    } else if (areaName === 'sync' && (changes.mutedRepos || changes.pinnedRepos)) {
      state.mutedRepos = changes.mutedRepos ? changes.mutedRepos.newValue || [] : state.mutedRepos;
      state.pinnedRepos = changes.pinnedRepos ? changes.pinnedRepos.newValue || [] : state.pinnedRepos;
    } else {
      return;
    }

    renderRepoListWrapper();
  });
}

// Auto-refresh snoozed repos list:
// - storage.onChanged: react instantly when snoozes are added/removed
// - interval: tick down "time remaining" so expired snoozes drop off the list
let snoozedReposRefreshIntervalId = null;
let snoozedReposStorageListener = null;

function setupSnoozedReposAutoRefresh() {
  if (typeof chrome === 'undefined' || !chrome.storage) {
    return;
  }

  const refresh = async () => {
    try {
      const settings = await chrome.storage.sync.get(['snoozedRepos']);
      renderSnoozedRepos(settings.snoozedRepos || []);
    } catch (error) {
      console.error('Failed to refresh snoozed repos:', error);
    }
  };

  snoozedReposStorageListener = (changes, areaName) => {
    if (areaName === 'sync' && changes.snoozedRepos) {
      renderSnoozedRepos(changes.snoozedRepos.newValue || []);
    }
  };
  chrome.storage.onChanged.addListener(snoozedReposStorageListener);

  snoozedReposRefreshIntervalId = setInterval(refresh, 300000);

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', teardownSnoozedReposAutoRefresh, { once: true });
  }
}

function teardownSnoozedReposAutoRefresh() {
  if (snoozedReposRefreshIntervalId !== null) {
    clearInterval(snoozedReposRefreshIntervalId);
    snoozedReposRefreshIntervalId = null;
  }
  if (snoozedReposStorageListener && chrome?.storage?.onChanged) {
    chrome.storage.onChanged.removeListener(snoozedReposStorageListener);
    snoozedReposStorageListener = null;
  }
}

// ES6 exports for tests
export {
  state,
  setupTabNavigation,
  loadSettings,
  setupEventListeners,
  addRepo,
  validateRepo,
  removeRepo,
  cleanupRepoNotifications,
  getFilteredRepos,
  renderRepoList,
  shouldClearStoredToken,
  syncTokenUiWithStoredCredential,
  formatNumber,
  formatDateVerbose as formatDate, // Export verbose formatter for tests
  exportSettings,
  handleImportFile,
  clearCacheData,
  clearAllData,
  resetSettings,
};

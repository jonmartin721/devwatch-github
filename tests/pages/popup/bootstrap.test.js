import { describe, test, expect, beforeEach, vi } from 'vitest';

const mockApplyTheme = vi.fn();
const mockApplyColorTheme = vi.fn();
const mockGetSyncItem = vi.fn();
const mockGetWatchedRepos = vi.fn();
const mockNeedsReconnectNotice = vi.fn();
const mockDismissReconnectNotice = vi.fn();
const mockShowError = vi.fn();
const mockShowOfflineStatus = vi.fn();
const mockSetupOfflineListeners = vi.fn();
const mockStateManagerInitialize = vi.fn();
const mockSetState = vi.fn();
const mockUseState = vi.fn();
const mockSubscribe = vi.fn();
const mockRendererCtor = vi.fn();
const mockOnboardingIsInOnboarding = vi.fn();
const mockOnboardingComplete = vi.fn();
const mockLoadActivitiesController = vi.fn();
const mockHandleRefreshController = vi.fn();
const mockClearArchiveController = vi.fn();
const mockToggleRepoCollapseController = vi.fn();
const mockTogglePinRepoController = vi.fn();
const mockSnoozeRepoController = vi.fn();
const mockSnoozeRepoWithAnimationController = vi.fn();
const mockMarkAsReadWithAnimation = vi.fn();
const mockMarkRepoAsRead = vi.fn();
const mockHandleMarkAllReadController = vi.fn();
const mockHandleCollapseAllController = vi.fn();
const mockSetupKeyboardNavigationController = vi.fn();
const mockUpdateFilterButtonAria = vi.fn();
const mockRenderActivitiesView = vi.fn();
const mockShowOnboarding = vi.fn();
const mockExitOnboarding = vi.fn();
const mockToggleDarkMode = vi.fn();
const mockUpdateDarkModeLabel = vi.fn();

let subscribedCallback = null;

const popupState = {
  allActivities: [],
  currentFilter: 'all',
  searchQuery: '',
  showArchive: false,
  readItems: [],
  collapsedRepos: new Set(),
  pinnedRepos: [],
};

vi.doMock('../../../shared/utils.js', () => ({
  applyTheme: mockApplyTheme,
  applyColorTheme: mockApplyColorTheme,
  DEFAULT_THEME: 'dark',
}));

vi.doMock('../../../shared/storage-helpers.js', () => ({
  dismissReconnectNotice: mockDismissReconnectNotice,
  getSyncItem: mockGetSyncItem,
  getWatchedRepos: mockGetWatchedRepos,
  needsReconnectNotice: mockNeedsReconnectNotice,
}));

vi.doMock('../../../shared/error-handler.js', () => ({
  showError: mockShowError,
}));

vi.doMock('../../../shared/offline-manager.js', () => ({
  showOfflineStatus: mockShowOfflineStatus,
  setupOfflineListeners: mockSetupOfflineListeners,
}));

vi.doMock('../../../shared/state-manager.js', () => ({
  stateManager: {
    initialize: mockStateManagerInitialize,
    getFilteredActivities: vi.fn(() => []),
    getFilterCounts: vi.fn(() => ({ all: 0, pr: 0, issue: 0, release: 0 })),
  },
  useState: mockUseState,
  setState: mockSetState,
  subscribe: mockSubscribe,
}));

vi.doMock('../../../popup/views/activity-list-renderer.js', () => ({
  ActivityListRenderer: class {
    constructor(element) {
      this.element = element;
      mockRendererCtor(element);
    }
  },
}));

vi.doMock('../../../shared/onboarding.js', () => ({
  OnboardingManager: class {
    async isInOnboarding() {
      return mockOnboardingIsInOnboarding();
    }

    async completeOnboarding() {
      return mockOnboardingComplete();
    }
  },
}));

vi.doMock('../../../popup/controllers/activity-controller.js', () => ({
  loadActivities: mockLoadActivitiesController,
  handleRefresh: mockHandleRefreshController,
}));

vi.doMock('../../../popup/controllers/repository-controller.js', () => ({
  clearArchive: mockClearArchiveController,
  toggleRepoCollapse: mockToggleRepoCollapseController,
  togglePinRepo: mockTogglePinRepoController,
  snoozeRepo: mockSnoozeRepoController,
  snoozeRepoWithAnimation: mockSnoozeRepoWithAnimationController,
  markAsReadWithAnimation: mockMarkAsReadWithAnimation,
  markRepoAsRead: mockMarkRepoAsRead,
  handleMarkAllRead: mockHandleMarkAllReadController,
  handleCollapseAll: mockHandleCollapseAllController,
}));

vi.doMock('../../../popup/controllers/keyboard-controller.js', () => ({
  setupKeyboardNavigation: mockSetupKeyboardNavigationController,
  updateFilterButtonAria: mockUpdateFilterButtonAria,
}));

vi.doMock('../../../popup/views/activity-list-view.js', () => ({
  renderActivities: mockRenderActivitiesView,
}));

vi.doMock('../../../popup/views/onboarding-view.js', () => ({
  showOnboarding: mockShowOnboarding,
  exitOnboarding: mockExitOnboarding,
}));

vi.doMock('../../../popup/controllers/theme-controller.js', () => ({
  toggleDarkMode: mockToggleDarkMode,
  updateDarkModeLabel: mockUpdateDarkModeLabel,
}));

function renderPopupDom() {
  document.body.innerHTML = `
    <header class="hidden"></header>
    <div id="activityList" class="hidden"></div>
    <div id="errorMessage"></div>
    <div id="searchBox" class="hidden"></div>
    <button id="refreshBtn"></button>
    <button id="darkModeBtn"></button>
    <button id="settingsLink"></button>
    <button id="helpBtn"></button>
    <button id="searchBtn"></button>
    <button id="archiveBtn"></button>
    <input id="searchInput" />
    <div id="repoCount"></div>
    <button class="filter-btn active" data-type="all">All</button>
    <button class="filter-btn" data-type="pr">PRs</button>
  `;
}

async function firePopupLoad() {
  const { initializePopup } = await import('../../../popup/popup.js');
  await initializePopup();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.resetModules();
  subscribedCallback = null;
  Object.assign(popupState, {
    allActivities: [],
    currentFilter: 'all',
    searchQuery: '',
    showArchive: false,
    readItems: [],
    collapsedRepos: new Set(),
    pinnedRepos: [],
  });

  renderPopupDom();

  mockGetSyncItem.mockImplementation(async (key, defaultValue) => {
    if (key === 'theme') {
      return 'dark';
    }

    if (key === 'colorTheme') {
      return 'graphite';
    }

    return defaultValue;
  });
  mockGetWatchedRepos.mockResolvedValue([{ fullName: 'facebook/react' }, { fullName: 'vuejs/core' }]);
  mockNeedsReconnectNotice.mockResolvedValue(false);
  mockDismissReconnectNotice.mockResolvedValue();
  mockStateManagerInitialize.mockResolvedValue();
  mockUseState.mockImplementation(() => popupState);
  mockSubscribe.mockImplementation((callback) => {
    subscribedCallback = callback;
    return vi.fn();
  });
  mockOnboardingIsInOnboarding.mockResolvedValue(false);
  mockOnboardingComplete.mockResolvedValue();
  mockLoadActivitiesController.mockResolvedValue();
  mockHandleRefreshController.mockResolvedValue();
  mockClearArchiveController.mockResolvedValue();
  mockToggleRepoCollapseController.mockResolvedValue();
  mockTogglePinRepoController.mockResolvedValue();
  mockSnoozeRepoController.mockResolvedValue();
  mockSnoozeRepoWithAnimationController.mockResolvedValue();
  mockMarkAsReadWithAnimation.mockResolvedValue();
  mockMarkRepoAsRead.mockResolvedValue();
  mockHandleMarkAllReadController.mockResolvedValue();
  mockHandleCollapseAllController.mockResolvedValue();

  chrome.runtime.openOptionsPage = vi.fn();
  chrome.tabs.create = vi.fn();
  chrome.storage.sync.set = vi.fn((items, callback) => {
    callback?.();
    return Promise.resolve();
  });
});

describe('popup bootstrap integration', () => {
  test('initializes the main popup flow on DOMContentLoaded', async () => {
    await firePopupLoad();
    await vi.advanceTimersByTimeAsync(50);

    expect(mockStateManagerInitialize).toHaveBeenCalled();
    expect(mockRendererCtor).toHaveBeenCalledWith(document.getElementById('activityList'));
    expect(mockSubscribe).toHaveBeenCalled();
    expect(mockLoadActivitiesController).toHaveBeenCalledWith(expect.any(Function), {});
    expect(mockSetupKeyboardNavigationController).toHaveBeenCalled();
    expect(mockSetupOfflineListeners).toHaveBeenCalled();
    expect(document.querySelector('header').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('activityList').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('repoCount').textContent).toBe('2 repos');
    expect(mockApplyTheme).toHaveBeenCalledWith('dark');
    expect(mockApplyColorTheme).toHaveBeenCalledWith('graphite');
    expect(mockUpdateDarkModeLabel).toHaveBeenCalled();
  });

  test('shows onboarding instead of loading activities when setup is incomplete', async () => {
    mockOnboardingIsInOnboarding.mockResolvedValue(true);

    await firePopupLoad();

    expect(mockShowOnboarding).toHaveBeenCalledWith(expect.any(Function));
    expect(mockLoadActivitiesController).not.toHaveBeenCalled();
  });

  test('wires toolbar and filter interactions after initialization', async () => {
    await firePopupLoad();

    document.getElementById('settingsLink').click();
    document.getElementById('helpBtn').click();
    document.getElementById('darkModeBtn').click();

    const searchInput = document.getElementById('searchInput');
    searchInput.value = 'MiXeD';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));

    document.querySelector('[data-type="pr"]').click();

    expect(chrome.runtime.openOptionsPage).toHaveBeenCalled();
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: 'https://github.com/jonmartin721/devwatch-github#readme',
    });
    expect(mockToggleDarkMode).toHaveBeenCalled();
    expect(mockSetState).toHaveBeenCalledWith({ searchQuery: 'mixed' });
    expect(mockSetState).toHaveBeenCalledWith({ currentFilter: 'pr' });
    expect(document.querySelector('[data-type="pr"]').classList.contains('active')).toBe(true);
  });

  test('re-renders only for relevant subscribed state changes', async () => {
    await firePopupLoad();
    mockRenderActivitiesView.mockClear();

    const previousState = {
      ...popupState,
      collapsedRepos: new Set(),
      pinnedRepos: [],
    };

    subscribedCallback(
      {
        ...previousState,
        searchQuery: 'react',
      },
      previousState
    );

    expect(mockRenderActivitiesView).toHaveBeenCalledTimes(1);

    mockRenderActivitiesView.mockClear();
    subscribedCallback(
      {
        ...previousState,
        someOtherKey: 'ignored',
      },
      previousState
    );

    expect(mockRenderActivitiesView).not.toHaveBeenCalled();
  });

  test('handles offline callbacks', async () => {
    await firePopupLoad();

    const [onlineCallback, offlineCallback] = mockSetupOfflineListeners.mock.calls[0];
    offlineCallback();
    expect(mockShowOfflineStatus).toHaveBeenCalledWith('errorMessage', true);

    onlineCallback();
    expect(mockShowOfflineStatus).toHaveBeenCalledWith('errorMessage', false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockLoadActivitiesController).toHaveBeenCalledTimes(2);
  });
});

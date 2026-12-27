import { jest, describe, test, beforeEach, expect } from '@jest/globals';

const mockGetSyncItems = jest.fn(async () => ({}));
const mockGetLocalItems = jest.fn(async () => ({}));
const mockGetSettings = jest.fn(async () => ({
  watchedRepos: [],
  mutedRepos: [],
  snoozedRepos: [],
  pinnedRepos: [],
  filters: { prs: true, issues: true, releases: true },
  notifications: { prs: true, issues: true, releases: true },
  checkInterval: 15,
  snoozeHours: 1,
  theme: 'system',
  colorTheme: 'polar',
  itemExpiryHours: null,
  markReadOnSnooze: false,
  allowUnlimitedRepos: false,
}));
const mockGetActivityData = jest.fn(async () => ({
  activities: [],
  readItems: [],
  collapsedRepos: [],
}));
const mockGetWatchedRepos = jest.fn(async () => []);
const mockSetWatchedRepos = jest.fn(async () => {});
const mockGetExcludedRepos = jest.fn((mutedRepos = [], snoozedRepos = []) => {
  const now = Date.now();
  return new Set([
    ...mutedRepos,
    ...snoozedRepos.filter((repo) => repo.expiresAt > now).map((repo) => repo.repo),
  ]);
});

// Mock Chrome APIs before importing
global.chrome = {
  storage: {
    sync: {
      get: jest.fn((keys, callback) => callback({})),
      set: jest.fn((items, callback) => callback()),
    },
    local: {
      get: jest.fn((keys, callback) => callback({})),
      set: jest.fn((items, callback) => callback()),
    },
  },
  runtime: {
    lastError: null,
  },
};

// Mock storage helpers
jest.unstable_mockModule('../shared/storage-helpers.js', () => ({
  getSyncItems: mockGetSyncItems,
  getLocalItems: mockGetLocalItems,
  getSettings: mockGetSettings,
  getActivityData: mockGetActivityData,
  getWatchedRepos: mockGetWatchedRepos,
  setWatchedRepos: mockSetWatchedRepos,
  getExcludedRepos: mockGetExcludedRepos,
  STORAGE_KEYS: {
    SETTINGS: [
      'watchedRepos',
      'mutedRepos',
      'snoozedRepos',
      'pinnedRepos',
      'filters',
      'notifications',
      'checkInterval',
      'theme',
      'itemExpiryHours',
    ],
    ACTIVITY: ['activities', 'readItems', 'collapsedRepos'],
  },
  STORAGE_DEFAULTS: {
    watchedRepos: [],
    mutedRepos: [],
    snoozedRepos: [],
    pinnedRepos: [],
    collapsedRepos: [],
    filters: { prs: true, issues: true, releases: true },
    notifications: { prs: true, issues: true, releases: true },
    checkInterval: 15,
    snoozeHours: 1,
    theme: 'system',
    colorTheme: 'polar',
    itemExpiryHours: null,
    markReadOnSnooze: false,
    allowUnlimitedRepos: false,
    activities: [],
    readItems: [],
  },
}));

const { stateManager } = await import('../shared/state-manager.js');

describe('state-manager', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    chrome.storage.sync.set.mockImplementation((items, callback) => callback());
    chrome.storage.local.set.mockImplementation((items, callback) => callback());
    chrome.runtime.lastError = null;
    mockGetSettings.mockResolvedValue({
      watchedRepos: [],
      mutedRepos: [],
      snoozedRepos: [],
      pinnedRepos: [],
      filters: { prs: true, issues: true, releases: true },
      notifications: { prs: true, issues: true, releases: true },
      checkInterval: 15,
      snoozeHours: 1,
      theme: 'system',
      colorTheme: 'polar',
      itemExpiryHours: null,
      markReadOnSnooze: false,
      allowUnlimitedRepos: false,
    });
    mockGetActivityData.mockResolvedValue({
      activities: [],
      readItems: [],
      collapsedRepos: [],
    });

    // Reset state manager
    stateManager.initialized = false;
    stateManager.initializationLock = null;
    stateManager.state = {
      currentFilter: 'all',
      searchQuery: '',
      showArchive: false,
      allActivities: [],
      readItems: [],
      watchedRepos: [],
      mutedRepos: [],
      snoozedRepos: [],
      pinnedRepos: [],
      collapsedRepos: new Set(),
      filters: { prs: true, issues: true, releases: true },
      notifications: { prs: true, issues: true, releases: true },
      checkInterval: 15,
      snoozeHours: 1,
      theme: 'system',
      colorTheme: 'polar',
      itemExpiryHours: null,
      markReadOnSnooze: false,
      allowUnlimitedRepos: false,
      isLoading: false,
      error: null,
    };
    stateManager.subscribers = new Map();
  });

  describe('getFilteredActivities', () => {
    beforeEach(async () => {
      stateManager.initialized = true;
      const now = Date.now();

      stateManager.state.allActivities = [
        {
          id: '1',
          type: 'pr',
          title: 'Add feature',
          repo: 'facebook/react',
          createdAt: new Date(now - 1000).toISOString(),
        },
        {
          id: '2',
          type: 'issue',
          title: 'Bug report',
          repo: 'facebook/react',
          createdAt: new Date(now - 2000).toISOString(),
        },
        {
          id: '3',
          type: 'release',
          title: 'v1.0.0',
          repo: 'vuejs/vue',
          createdAt: new Date(now - 3000).toISOString(),
        },
        {
          id: '4',
          type: 'pr',
          title: 'Fix bug',
          repo: 'vuejs/vue',
          createdAt: new Date(now - 4000).toISOString(),
        },
      ];
      stateManager.state.readItems = ['2'];
    });

    test('returns all unread activities by default', () => {
      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(3);
      expect(filtered.map((a) => a.id)).toEqual(['1', '3', '4']);
    });

    test('filters by type', () => {
      stateManager.state.currentFilter = 'pr';
      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(2);
      expect(filtered.every((a) => a.type === 'pr')).toBe(true);
    });

    test('counts every type whichever filter is selected', () => {
      stateManager.state.currentFilter = 'pr';

      expect(stateManager.getFilterCounts()).toEqual({ all: 3, pr: 2, issue: 0, release: 1 });
      expect(stateManager.state.currentFilter).toBe('pr');
    });

    test('filters by search query', () => {
      stateManager.state.searchQuery = 'bug';
      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(1);
      expect(filtered[0].id).toBe('4');
    });

    test('shows only read items in archive view', () => {
      stateManager.state.showArchive = true;
      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(1);
      expect(filtered[0].id).toBe('2');
    });

    test('filters by repository name', () => {
      stateManager.state.searchQuery = 'vue';
      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(2);
      expect(filtered.every((a) => a.repo === 'vuejs/vue')).toBe(true);
    });

    test('applies time-based expiry filter', () => {
      const now = Date.now();
      stateManager.state.allActivities = [
        {
          id: '1',
          type: 'pr',
          title: 'Recent',
          repo: 'test/repo',
          createdAt: new Date(now - 1000).toISOString(),
        },
        {
          id: '2',
          type: 'pr',
          title: 'Old',
          repo: 'test/repo',
          createdAt: new Date(now - 25 * 60 * 60 * 1000).toISOString(),
        },
      ];
      stateManager.state.itemExpiryHours = 24;
      stateManager.state.readItems = [];

      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(1);
      expect(filtered[0].id).toBe('1');
    });

    test('filters excluded repositories from the feed', () => {
      stateManager.state.mutedRepos = ['facebook/react'];

      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(2);
      expect(filtered.every((activity) => activity.repo === 'vuejs/vue')).toBe(true);
    });

    test('combines multiple filters', () => {
      stateManager.state.currentFilter = 'pr';
      stateManager.state.searchQuery = 'feature';
      const filtered = stateManager.getFilteredActivities();

      expect(filtered).toHaveLength(1);
      expect(filtered[0].id).toBe('1');
    });
  });

  describe('subscribe', () => {
    beforeEach(() => {
      stateManager.initialized = true;
    });

    test('calls callback on state change', () => {
      const callback = jest.fn();
      stateManager.subscribe(callback);

      stateManager.setState({ searchQuery: 'test' });

      expect(callback).toHaveBeenCalled();
    });

    test('only calls callback for watched keys', () => {
      const callback = jest.fn();
      stateManager.subscribe(callback, ['searchQuery']);

      stateManager.setState({ currentFilter: 'pr' });
      expect(callback).not.toHaveBeenCalled();

      stateManager.setState({ searchQuery: 'test' });
      expect(callback).toHaveBeenCalled();
    });

    test('unsubscribe removes callback', () => {
      const callback = jest.fn();
      const unsubscribe = stateManager.subscribe(callback);

      unsubscribe();
      stateManager.setState({ searchQuery: 'test' });

      expect(callback).not.toHaveBeenCalled();
    });

    test('handles callback errors gracefully', () => {
      allowUnexpectedConsole('error');
      const errorCallback = jest.fn(() => {
        throw new Error('Test error');
      });
      const goodCallback = jest.fn();

      stateManager.subscribe(errorCallback);
      stateManager.subscribe(goodCallback);

      stateManager.setState({ searchQuery: 'test' });

      expect(goodCallback).toHaveBeenCalled();
    });
  });

  describe('initialize', () => {
    test('coalesces concurrent initialize calls behind a single lock', async () => {
      let resolveSettings;
      const settingsPromise = new Promise((resolve) => {
        resolveSettings = resolve;
      });
      mockGetSettings.mockReturnValue(settingsPromise);

      const firstInitialize = stateManager.initialize();
      const secondInitialize = stateManager.initialize();

      expect(mockGetSettings).toHaveBeenCalledTimes(1);
      expect(stateManager.initializationLock).toBeTruthy();

      resolveSettings({
        watchedRepos: ['facebook/react'],
        mutedRepos: [],
        snoozedRepos: [],
        pinnedRepos: [],
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: true, issues: true, releases: true },
        checkInterval: 15,
        snoozeHours: 1,
        theme: 'dark',
        colorTheme: 'graphite',
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false,
      });

      await Promise.all([firstInitialize, secondInitialize]);

      expect(mockGetSettings).toHaveBeenCalledTimes(1);
      expect(mockGetActivityData).toHaveBeenCalledTimes(1);
      expect(stateManager.getState('watchedRepos')).toEqual(['facebook/react']);
      expect(stateManager.initializationLock).toBeNull();
    });

    test('returns immediately when already initialized', async () => {
      stateManager.initialized = true;

      await stateManager.initialize();

      expect(mockGetSettings).not.toHaveBeenCalled();
      expect(mockGetActivityData).not.toHaveBeenCalled();
    });
  });

  describe('setState', () => {
    beforeEach(() => {
      stateManager.initialized = true;
    });

    test('supports functional updater callbacks', () => {
      stateManager.setState((currentState) => ({
        ...currentState,
        searchQuery: `${currentState.searchQuery}react`,
      }));

      expect(stateManager.getState('searchQuery')).toBe('react');
    });

    test('never writes what is shown back to storage', () => {
      stateManager.setState({
        allActivities: [],
        readItems: [],
        pinnedRepos: [],
        collapsedRepos: new Set(),
        theme: 'light',
        watchedRepos: [],
      });

      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
      expect(mockSetWatchedRepos).not.toHaveBeenCalled();
    });

    test('skips subscriber notifications when notify is false', () => {
      const callback = jest.fn();
      stateManager.subscribe(callback);

      stateManager.setState({ searchQuery: 'silent' }, { notify: false });

      expect(callback).not.toHaveBeenCalled();
    });
  });
});

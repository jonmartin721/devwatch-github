/**
 * What the popup is showing. This is a copy that can be older than what is
 * saved, so it is never written back. Changes are saved through storage-helpers
 * or the service worker.
 */

import { getActivityData, getSettings, getExcludedRepos } from './storage-helpers.js';
import { STORAGE_DEFAULTS } from './storage-helpers.js';
import { filterVisibleActivities } from './feed-policy.js';

/**
 * State manager with reactive updates
 */
class StateManager {
  constructor() {
    this.state = {
      // UI State
      currentFilter: 'all',
      searchQuery: '',
      showArchive: false,

      // Activity State
      allActivities: [],
      readItems: [],

      // Settings State
      watchedRepos: [],
      mutedRepos: [],
      snoozedRepos: [],
      pinnedRepos: [...STORAGE_DEFAULTS.pinnedRepos],
      collapsedRepos: new Set(STORAGE_DEFAULTS.collapsedRepos),
      filters: { ...STORAGE_DEFAULTS.filters },
      notifications: { ...STORAGE_DEFAULTS.notifications },
      checkInterval: STORAGE_DEFAULTS.checkInterval,
      snoozeHours: STORAGE_DEFAULTS.snoozeHours,
      theme: STORAGE_DEFAULTS.theme,
      colorTheme: STORAGE_DEFAULTS.colorTheme,
      itemExpiryHours: STORAGE_DEFAULTS.itemExpiryHours,
      markReadOnSnooze: STORAGE_DEFAULTS.markReadOnSnooze,
      allowUnlimitedRepos: STORAGE_DEFAULTS.allowUnlimitedRepos,

      // Loading/Error State
      isLoading: false,
      error: null,
    };

    this.subscribers = new Map();
    this.initialized = false;
    this.initializationLock = null; // Promise-based lock
  }

  /**
   * Initialize state manager with data from storage
   * Uses a promise-based lock to prevent concurrent initialization
   * @returns {Promise<void>}
   */
  async initialize() {
    // If already initialized, return immediately
    if (this.initialized) return;

    // If initialization is in progress, wait for it to complete
    if (this.initializationLock) {
      await this.initializationLock;
      return;
    }

    // Create initialization lock
    this.initializationLock = (async () => {
      try {
        // Double-check initialized flag in case another context just finished
        if (this.initialized) {
          return;
        }

        // Load settings from storage
        const settings = await getSettings();
        const activityData = await getActivityData();

        // Update state with loaded data
        this.state = {
          ...this.state,
          watchedRepos: settings.watchedRepos,
          mutedRepos: settings.mutedRepos || STORAGE_DEFAULTS.mutedRepos,
          snoozedRepos: settings.snoozedRepos || STORAGE_DEFAULTS.snoozedRepos,
          pinnedRepos: settings.pinnedRepos || STORAGE_DEFAULTS.pinnedRepos,
          collapsedRepos: new Set(activityData.collapsedRepos || STORAGE_DEFAULTS.collapsedRepos),
          filters: { ...STORAGE_DEFAULTS.filters, ...settings.filters },
          notifications: { ...STORAGE_DEFAULTS.notifications, ...settings.notifications },
          checkInterval: settings.checkInterval || STORAGE_DEFAULTS.checkInterval,
          snoozeHours: settings.snoozeHours || STORAGE_DEFAULTS.snoozeHours,
          theme: settings.theme || STORAGE_DEFAULTS.theme,
          colorTheme: settings.colorTheme || STORAGE_DEFAULTS.colorTheme,
          itemExpiryHours:
            settings.itemExpiryHours !== undefined
              ? settings.itemExpiryHours
              : STORAGE_DEFAULTS.itemExpiryHours,
          markReadOnSnooze: settings.markReadOnSnooze === true,
          allowUnlimitedRepos: settings.allowUnlimitedRepos === true,
          allActivities: activityData.activities || STORAGE_DEFAULTS.activities,
          readItems: activityData.readItems || STORAGE_DEFAULTS.readItems,
        };

        this.initialized = true;
      } catch (error) {
        console.error('[StateManager] Failed to initialize state:', error);
        throw error;
      } finally {
        // Release the lock
        this.initializationLock = null;
      }
    })();

    // Wait for initialization to complete
    await this.initializationLock;
  }

  /**
   * Get current state or specific state property
   * @param {string} [key] - Optional key to get specific property
   * @returns {*} State value or entire state object
   */
  getState(key) {
    if (!this.initialized) {
      return key ? undefined : {};
    }
    return key ? this.state[key] : { ...this.state };
  }

  /**
   * Update what is shown
   * @param {Object|Function} updates - State updates or updater function
   * @param {Object} [options] - Update options
   * @param {boolean} [options.notify] - Whether to notify subscribers
   */
  setState(updates, options = {}) {
    const { notify = true } = options;

    if (!this.initialized) {
      return;
    }

    const previousState = { ...this.state };

    // Apply updates
    if (typeof updates === 'function') {
      this.state = updates(this.state);
    } else {
      this.state = { ...this.state, ...updates };
    }

    // Notify subscribers of changes
    if (notify) {
      this.notifySubscribers(previousState, this.state);
    }
  }

  /**
   * Subscribe to state changes
   * @param {Function} callback - Callback function called on state changes
   * @param {Array<string>} [keys] - Optional array of keys to watch
   * @returns {Function} Unsubscribe function
   */
  subscribe(callback, keys = null) {
    const id = Symbol('subscriber');
    this.subscribers.set(id, { callback, keys });

    return () => {
      this.subscribers.delete(id);
    };
  }

  /**
   * Notify all subscribers of state changes
   * @param {Object} previousState - Previous state
   * @param {Object} currentState - Current state
   */
  notifySubscribers(previousState, currentState) {
    for (const [, { callback, keys }] of this.subscribers) {
      try {
        // Check if any watched keys changed
        const hasChanges = !keys || keys.some((key) => previousState[key] !== currentState[key]);

        if (hasChanges) {
          callback(currentState, previousState);
        }
      } catch (error) {
        console.error('[StateManager] Error in subscriber callback:', error);
      }
    }
  }

  /**
   * Get filtered activities based on current filters
   * @returns {Array<Object>} Filtered activities
   */
  getFilteredActivities(overrides = {}) {
    const {
      allActivities,
      currentFilter,
      searchQuery,
      showArchive,
      readItems,
      mutedRepos,
      snoozedRepos,
      itemExpiryHours,
    } = { ...this.state, ...overrides };

    const excludedRepos = getExcludedRepos(mutedRepos, snoozedRepos);

    return filterVisibleActivities(allActivities, {
      excludedRepos,
      itemExpiryHours,
      currentFilter,
      searchQuery,
      showArchive,
      readItems,
    });
  }

  /**
   * Count what each filter tab would show, with the current search and archive applied
   * @returns {{all: number, pr: number, issue: number, release: number}}
   */
  getFilterCounts() {
    const counts = { all: 0, pr: 0, issue: 0, release: 0 };

    this.getFilteredActivities({ currentFilter: 'all' }).forEach(({ type }) => {
      counts.all += 1;
      if (type in counts) counts[type] += 1;
    });

    return counts;
  }
}

// Create singleton instance
export const stateManager = new StateManager();

// Export convenience functions for common operations
export const useState = () => stateManager.getState();
export const setState = (updates, options) => stateManager.setState(updates, options);
export const subscribe = (callback, keys) => stateManager.subscribe(callback, keys);
export const getFilteredActivities = () => stateManager.getFilteredActivities();

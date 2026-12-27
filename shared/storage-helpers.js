/**
 * Chrome storage helper functions with promisified APIs
 */

import {
  SETTINGS_SYNC_KEYS,
  getDefaultSettings,
  normalizeSettings,
  pickSyncSettings,
} from './settings-schema.js';
import { isWatchedRepoDuplicate, normalizeWatchedRepos } from './repo-service.js';
import { STORAGE_CONFIG } from './config.js';
import { decryptAuthSession, encryptAuthSession, isEncryptedAuthSession } from './auth-encryption.js';

const AUTH_SESSION_CACHE_KEY = 'githubAuthSession';
const LEGACY_AUTH_STORAGE_KEYS = ['encryptedGithubToken', 'encryptedGithubAuthSession', 'encryptionKey'];
const WATCHED_REPOS_STORAGE_KEY = 'watchedRepos';
const RECONNECT_NOTICE_KEY = 'reconnectNotice';
const API_STATUS_KEYS = ['rateLimit', 'rateLimitPause', 'lastError'];
const ACTIVITY_DATA_KEYS = ['activities', 'readItems', 'collapsedRepos', ...API_STATUS_KEYS];
// Every page and the service worker share this lock
const STORAGE_LOCK = 'devwatch-storage';
let legacyAuthStorageChecked = false;

/**
 * Check if running in Chrome extension context
 * @returns {boolean} True if Chrome APIs are available
 */
function isChromeExtension() {
  return typeof chrome !== 'undefined' && chrome.storage !== undefined;
}

/**
 * Run a task while nothing else can change storage. A change has to read and
 * write inside one task, or two of them can undo each other. The lock can't be
 * taken twice, so a task must not call another function that takes it.
 * @param {() => *} task - Reads and writes storage
 * @returns {Promise<*>} What the task returns
 */
export function withStorageLock(task) {
  return navigator.locks.request(STORAGE_LOCK, task);
}

async function clearLegacyAuthStorage(force = false) {
  if (!isChromeExtension()) {
    return;
  }

  if (legacyAuthStorageChecked && !force) {
    return;
  }

  if (!chrome.storage.local?.remove) {
    legacyAuthStorageChecked = true;
    return;
  }

  await new Promise((resolve) => {
    chrome.storage.local.remove(LEGACY_AUTH_STORAGE_KEYS, () => {
      legacyAuthStorageChecked = true;
      resolve();
    });
  });
}

// GitHub counts signed-in and anonymous requests separately, so a stored
// limit or error from before a sign-in change no longer applies.
function clearApiStatus() {
  if (!isChromeExtension() || !chrome.storage.local?.remove) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    chrome.storage.local.remove(API_STATUS_KEYS, () => resolve());
  });
}

function getSessionAuthStorageItem() {
  if (!isChromeExtension() || !chrome.storage.session?.get) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    chrome.storage.session.get([AUTH_SESSION_CACHE_KEY], (result) => {
      resolve(result?.[AUTH_SESSION_CACHE_KEY] ?? null);
    });
  });
}

function clearSessionAuthStorage() {
  if (!isChromeExtension() || !chrome.storage.session?.remove) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    chrome.storage.session.remove([AUTH_SESSION_CACHE_KEY], () => resolve());
  });
}

/**
 * Get an item from chrome.storage.sync with Promise API
 * @param {string} key - Storage key
 * @param {*} defaultValue - Default value if key doesn't exist
 * @returns {Promise<*>} Stored value or default
 */
export function getSyncItem(key, defaultValue = null) {
  if (!isChromeExtension()) {
    return Promise.resolve(defaultValue);
  }
  return new Promise((resolve) => {
    chrome.storage.sync.get([key], (result) => {
      resolve(result[key] !== undefined ? result[key] : defaultValue);
    });
  });
}

/**
 * Get an item from chrome.storage.local with Promise API
 * @param {string} key - Storage key
 * @param {*} defaultValue - Default value if key doesn't exist
 * @returns {Promise<*>} Stored value or default
 */
export function getLocalItem(key, defaultValue = null) {
  if (!isChromeExtension()) {
    return Promise.resolve(defaultValue);
  }
  return new Promise((resolve, reject) => {
    chrome.storage.local.get([key], (result) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result[key] !== undefined ? result[key] : defaultValue);
      }
    });
  });
}

/**
 * Get multiple items from chrome.storage.sync with Promise API
 * @param {Array<string>} keys - Array of storage keys
 * @returns {Promise<Object>} Object with all keys and values
 */
export function getSyncItems(keys) {
  if (!isChromeExtension()) {
    return Promise.resolve({});
  }
  return new Promise((resolve, reject) => {
    chrome.storage.sync.get(keys, (result) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result);
      }
    });
  });
}

/**
 * Get multiple items from chrome.storage.local with Promise API
 * @param {Array<string>} keys - Array of storage keys
 * @returns {Promise<Object>} Object with all keys and values
 */
export function getLocalItems(keys) {
  if (!isChromeExtension()) {
    return Promise.resolve({});
  }
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result);
      }
    });
  });
}

function setItems(areaName, items) {
  if (!isChromeExtension()) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    chrome.storage[areaName].set(items, () => {
      const error = chrome.runtime?.lastError;

      if (!error) {
        resolve();
      } else if (/quota/i.test(error.message)) {
        reject(
          new Error(
            areaName === 'sync'
              ? 'Sync storage quota exceeded. Too much data to sync.'
              : 'Storage quota exceeded. Please clear old data.'
          )
        );
      } else {
        reject(new Error(`Storage write failed: ${error.message}`));
      }
    });
  });
}

/**
 * Save several items to chrome.storage.sync. Chrome saves all of them or none.
 * @param {Object} items - Values by storage key
 * @returns {Promise<void>}
 * @throws {Error} If storage quota exceeded or write fails
 */
export function setSyncItems(items) {
  return setItems('sync', items);
}

/**
 * Save several items to chrome.storage.local. Chrome saves all of them or none.
 * @param {Object} items - Values by storage key
 * @returns {Promise<void>}
 * @throws {Error} If storage quota exceeded or write fails
 */
export function setLocalItems(items) {
  return setItems('local', items);
}

/**
 * Set an item in chrome.storage.sync with Promise API
 * @param {string} key - Storage key
 * @param {*} value - Value to store
 * @returns {Promise<void>}
 * @throws {Error} If storage quota exceeded or write fails
 */
export function setSyncItem(key, value) {
  return setSyncItems({ [key]: value });
}

/**
 * Set an item in chrome.storage.local with Promise API
 * @param {string} key - Storage key
 * @param {*} value - Value to store
 * @returns {Promise<void>}
 * @throws {Error} If storage quota exceeded or write fails
 */
export function setLocalItem(key, value) {
  return setLocalItems({ [key]: value });
}

/**
 * Change synced items based on their latest saved values.
 * @param {Array<string>} keys - Storage keys the change needs
 * @param {(saved: Object<string, any>) => Object<string, any>} change - Gets the saved values, returns the ones to save
 * @returns {Promise<Object>} The values that were saved
 */
export function updateSyncItems(keys, change) {
  return withStorageLock(async () => {
    const updates = change(await getSyncItems(keys));
    await setSyncItems(updates);
    return updates;
  });
}

/**
 * Change local items based on their latest saved values.
 * @param {Array<string>} keys - Storage keys the change needs
 * @param {(saved: Object<string, any>) => Object<string, any>} change - Gets the saved values, returns the ones to save
 * @returns {Promise<Object>} The values that were saved
 */
export function updateLocalItems(keys, change) {
  return withStorageLock(async () => {
    const updates = change(await getLocalItems(keys));
    await setLocalItems(updates);
    return updates;
  });
}

// Versions before 1.1.0 synced the watch list. The old copy stays, because
// another computer that hasn't updated yet still needs it to move its own list.
async function readWatchedRepos() {
  const localRepos = await getLocalItem(WATCHED_REPOS_STORAGE_KEY, null);
  if (Array.isArray(localRepos)) {
    return { watchedRepos: normalizeWatchedRepos(localRepos), isLegacy: false };
  }

  const legacyRepos = normalizeWatchedRepos(await getSyncItem(WATCHED_REPOS_STORAGE_KEY, []));
  return { watchedRepos: legacyRepos, isLegacy: legacyRepos.length > 0 };
}

/**
 * Get watched repositories from local storage, with a sync-storage fallback for legacy installs.
 * @returns {Promise<Array>} Watched repository records
 */
export async function getWatchedRepos() {
  const { watchedRepos, isLegacy } = await readWatchedRepos();
  return isLegacy ? updateWatchedRepos((repos) => repos) : watchedRepos;
}

/**
 * Change the watch list based on what is saved now.
 * @param {Function} change - Gets the saved repository records, returns the new list
 * @returns {Promise<Array>} The list that was saved
 */
export function updateWatchedRepos(change) {
  return withStorageLock(async () => {
    const { watchedRepos } = await readWatchedRepos();
    const updatedRepos = normalizeWatchedRepos(change(watchedRepos));
    await setLocalItem(WATCHED_REPOS_STORAGE_KEY, updatedRepos);
    return updatedRepos;
  });
}

/**
 * Replace the whole watch list. Use addWatchedRepos or removeWatchedRepo to
 * change part of it.
 * @param {Array} watchedRepos - Repository records to store
 * @returns {Promise<Array>} The list that was saved
 */
export function setWatchedRepos(watchedRepos = []) {
  return updateWatchedRepos(() => watchedRepos);
}

/**
 * Add repositories to the watch list, skipping the ones already in it.
 * @param {Array} records - Repository records to add
 * @returns {Promise<{watchedRepos: Array, added: Array}>} The saved list and what was new in it
 * @throws {Error} With code 'repo_limit' when the list would get too long
 */
export async function addWatchedRepos(records) {
  const allowUnlimitedRepos = await getSyncItem('allowUnlimitedRepos', false);
  let added = [];

  const watchedRepos = await updateWatchedRepos((repos) => {
    const openSlots = Math.max(STORAGE_CONFIG.MAX_WATCHED_REPOS - repos.length, 0);
    added = records.filter((record) => !isWatchedRepoDuplicate(repos, record.fullName));

    if (allowUnlimitedRepos !== true && added.length > openSlots) {
      const error = new Error(
        `Maximum of ${STORAGE_CONFIG.MAX_WATCHED_REPOS} repositories allowed. Enable "Unlimited Repositories" in Advanced settings to watch more.`
      );
      throw Object.assign(error, { code: 'repo_limit', openSlots });
    }

    return [...repos, ...added];
  });

  return { watchedRepos, added };
}

/**
 * Remove a repository from the watch list
 * @param {string} fullName - Repository name (owner/repo)
 * @returns {Promise<Array>} The list that was saved
 */
export function removeWatchedRepo(fullName) {
  return updateWatchedRepos((repos) => repos.filter((repo) => repo.fullName !== fullName));
}

/**
 * Calculate the set of excluded repositories (muted + snoozed)
 * @param {Array<string>} mutedRepos - Array of muted repository names
 * @param {Array<Object>} snoozedRepos - Array of snoozed repo objects with 'repo' and 'expiresAt'
 * @returns {Set<string>} Set of excluded repository names
 */
export function getExcludedRepos(mutedRepos = [], snoozedRepos = []) {
  const now = Date.now();
  const activeSnoozedRepos = snoozedRepos.filter((s) => s.expiresAt > now).map((s) => s.repo);

  return new Set([...(mutedRepos || []), ...activeSnoozedRepos]);
}

async function readEncryptedAuthSession(encryptedSession) {
  try {
    return await decryptAuthSession(encryptedSession);
  } catch (error) {
    console.warn('Could not read the saved GitHub sign-in:', error);
    return null;
  }
}

// Versions 1.1.0 and 1.2.0 saved the sign-in without encrypting it
async function encryptStoredAuthSession(session) {
  try {
    await setLocalItem(AUTH_SESSION_CACHE_KEY, await encryptAuthSession(session));
  } catch (error) {
    console.warn('Could not encrypt the saved GitHub sign-in:', error);
  }
}

/**
 * Get the stored GitHub auth session
 * Auth sessions are kept encrypted in local storage for this browser profile.
 * Auth data from older versions is encrypted or cleared on access.
 * @returns {Promise<Object|null>} Auth session or null
 */
export async function getAuthSession() {
  const persistedSession = await getLocalItem(AUTH_SESSION_CACHE_KEY, null);
  if (persistedSession && typeof persistedSession === 'object') {
    await clearSessionAuthStorage();
    await clearLegacyAuthStorage();

    if (isEncryptedAuthSession(persistedSession)) {
      return readEncryptedAuthSession(persistedSession);
    }

    await encryptStoredAuthSession(persistedSession);
    return persistedSession;
  }

  const sessionSession = await getSessionAuthStorageItem();
  if (sessionSession && typeof sessionSession === 'object') {
    await setLocalItem(AUTH_SESSION_CACHE_KEY, await encryptAuthSession(sessionSession));
    await clearSessionAuthStorage();
    await clearLegacyAuthStorage(true);
    return sessionSession;
  }

  await noteRemovedAccessToken();
  await clearLegacyAuthStorage();
  return null;
}

// Versions before 1.1.0 signed in with a personal access token. It can't be
// used anymore, and without a notice private repositories would just go quiet.
async function noteRemovedAccessToken() {
  if (legacyAuthStorageChecked) {
    return;
  }

  const { encryptedGithubToken, encryptedGithubAuthSession } = await getLocalItems(LEGACY_AUTH_STORAGE_KEYS);
  if (encryptedGithubToken || encryptedGithubAuthSession) {
    await showReconnectNotice();
  }
}

/**
 * Ask people to connect GitHub again, unless they already answered.
 * @returns {Promise<void>}
 */
export async function showReconnectNotice() {
  await updateLocalItems([RECONNECT_NOTICE_KEY], (stored) => ({
    [RECONNECT_NOTICE_KEY]: stored[RECONNECT_NOTICE_KEY] ?? true,
  }));
}

/**
 * Stop asking people to connect GitHub again
 * @returns {Promise<void>}
 */
export function dismissReconnectNotice() {
  return setLocalItem(RECONNECT_NOTICE_KEY, false);
}

/**
 * @returns {Promise<boolean>} Whether to ask people to connect GitHub again
 */
export async function needsReconnectNotice() {
  return (await getLocalItem(RECONNECT_NOTICE_KEY, false)) === true;
}

/**
 * Persist a GitHub auth session
 * @param {Object|null} session - Auth session to store
 * @returns {Promise<void>}
 */
export async function setAuthSession(session) {
  if (!session || typeof session !== 'object' || !session.accessToken) {
    await clearAuthSession();
    return;
  }

  await setLocalItem(AUTH_SESSION_CACHE_KEY, await encryptAuthSession(session));
  await dismissReconnectNotice();
  await clearApiStatus();
  await clearSessionAuthStorage();
  await clearLegacyAuthStorage(true);
}

/**
 * Clear the stored GitHub auth session
 * @returns {Promise<void>}
 */
export async function clearAuthSession() {
  if (isChromeExtension() && chrome.storage.local?.remove) {
    await new Promise((resolve) => {
      chrome.storage.local.remove([AUTH_SESSION_CACHE_KEY], () => resolve());
    });
  }

  await clearApiStatus();
  await clearSessionAuthStorage();
  await clearLegacyAuthStorage(true);
}

/**
 * Remove stored activity and its caches. The GitHub connection, watched
 * repositories and setup state share local storage, so it can't be cleared whole.
 * @returns {Promise<void>}
 */
export function clearActivityData() {
  if (!isChromeExtension()) {
    return Promise.resolve();
  }

  return withStorageLock(
    () =>
      new Promise((resolve, reject) => {
        chrome.storage.local.remove(ACTIVITY_DATA_KEYS, () => {
          if (chrome.runtime?.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      })
  );
}

/**
 * Get the access token used for GitHub API requests
 * Prefers the OAuth auth session when present.
 * @returns {Promise<string|null>} Access token or null
 */
export async function getAccessToken() {
  const authSession = await getAuthSession();
  if (authSession?.accessToken) {
    return authSession.accessToken;
  }

  return null;
}

// Storage configuration objects for batch operations
export const STORAGE_KEYS = {
  SETTINGS: [...SETTINGS_SYNC_KEYS],
  ACTIVITY: ['activities', 'lastCheck', 'readItems', 'collapsedRepos'],
  FILTERING: ['mutedRepos', 'snoozedRepos', 'pinnedRepos'],
  USER_PREFERENCES: ['filters', 'notifications', 'checkInterval', 'theme', 'colorTheme'],
};

// Default values for storage items
export const STORAGE_DEFAULTS = {
  watchedRepos: [],
  lastCheck: 0,
  ...getDefaultSettings(),
  activities: [],
  readItems: [],
  collapsedRepos: [],
  itemExpiryHours: null, // null means disabled, otherwise number of hours
};

/**
 * Get settings with typed return and defaults
 * @returns {Promise<Object>} Settings object with all properties
 */
export async function getSettings() {
  const result = await getSyncItems(STORAGE_KEYS.SETTINGS);
  const watchedRepos = await getWatchedRepos();
  const normalizedSettings = normalizeSettings(result);

  return {
    watchedRepos,
    ...normalizedSettings,
  };
}

/**
 * Get filtering settings with defaults
 * @returns {Promise<Object>} Filtering settings
 */
export async function getFilteringSettings() {
  const result = await getSyncItems(STORAGE_KEYS.FILTERING);
  const normalized = normalizeSettings(result);

  return {
    mutedRepos: normalized.mutedRepos,
    snoozedRepos: normalized.snoozedRepos,
    pinnedRepos: normalized.pinnedRepos,
  };
}

/**
 * Get user preferences with defaults
 * @returns {Promise<Object>} User preferences
 */
export async function getUserPreferences() {
  const result = await getSyncItems(STORAGE_KEYS.USER_PREFERENCES);
  const normalized = normalizeSettings(result);

  return {
    filters: normalized.filters,
    notifications: normalized.notifications,
    checkInterval: normalized.checkInterval,
    theme: normalized.theme,
    colorTheme: normalized.colorTheme,
  };
}

/**
 * Get activity data with defaults
 * @returns {Promise<Object>} Activity data
 */
export async function getActivityData() {
  const result = await getLocalItems(STORAGE_KEYS.ACTIVITY);

  return {
    activities: result.activities || STORAGE_DEFAULTS.activities,
    lastCheck: result.lastCheck || STORAGE_DEFAULTS.lastCheck,
    readItems: result.readItems || STORAGE_DEFAULTS.readItems,
    collapsedRepos: result.collapsedRepos || STORAGE_DEFAULTS.collapsedRepos,
  };
}

/**
 * Batch update multiple settings
 * @param {Object} updates - Settings to update
 * @returns {Promise<void>}
 */
export async function updateSettings(updates) {
  if ('watchedRepos' in updates) {
    await setWatchedRepos(updates.watchedRepos);
  }

  const syncSettings = pickSyncSettings(updates);

  if (Object.keys(syncSettings).length > 0) {
    await setSyncItems(syncSettings);
  }
}

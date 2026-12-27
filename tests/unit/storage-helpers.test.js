/**
 * Chrome storage helper functions tests
 */

import { describe, test, expect, beforeEach, vi } from 'vitest';
import { createFakeIndexedDB } from '../support/fake-indexed-db.js';
import { decryptAuthSession } from '../../shared/auth-encryption.js';

// Dynamic import after mocking
const {
  getSyncItem,
  getLocalItem,
  getSyncItems,
  getLocalItems,
  setSyncItem,
  setLocalItem,
  getExcludedRepos,
  getAuthSession,
  getSettings,
  setAuthSession,
  clearActivityData,
  clearAuthSession,
  getAccessToken,
  updateSettings,
} = await import('../../shared/storage-helpers.js');

describe('Storage Helpers', () => {
  let mockSyncStorage;
  let mockLocalStorage;
  let mockSessionStorage;

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();

    // Mock storage with in-memory objects
    mockSyncStorage = {};
    mockLocalStorage = {};
    mockSessionStorage = {};

    // Mock chrome.storage.sync
    global.chrome = {
      storage: {
        sync: {
          get: vi.fn((keys, callback) => {
            const result = {};
            const keyArray = Array.isArray(keys) ? keys : [keys];
            keyArray.forEach((key) => {
              if (Object.prototype.hasOwnProperty.call(mockSyncStorage, key)) {
                result[key] = mockSyncStorage[key];
              }
            });
            callback(result);
          }),
          set: vi.fn((items, callback) => {
            Object.assign(mockSyncStorage, items);
            if (callback) callback();
          }),
          remove: vi.fn((keys, callback) => {
            const keyArray = Array.isArray(keys) ? keys : [keys];
            keyArray.forEach((key) => {
              delete mockSyncStorage[key];
            });
            if (callback) callback();
          }),
        },
        local: {
          get: vi.fn((keys, callback) => {
            const result = {};
            const keyArray = Array.isArray(keys) ? keys : [keys];
            keyArray.forEach((key) => {
              if (Object.prototype.hasOwnProperty.call(mockLocalStorage, key)) {
                result[key] = mockLocalStorage[key];
              }
            });
            callback(result);
          }),
          set: vi.fn((items, callback) => {
            Object.assign(mockLocalStorage, items);
            if (callback) callback();
          }),
          remove: vi.fn((keys, callback) => {
            const keyArray = Array.isArray(keys) ? keys : [keys];
            keyArray.forEach((key) => {
              delete mockLocalStorage[key];
            });
            if (callback) callback();
          }),
        },
        session: {
          get: vi.fn((keys, callback) => {
            const result = {};
            const keyArray = Array.isArray(keys) ? keys : [keys];
            keyArray.forEach((key) => {
              if (Object.prototype.hasOwnProperty.call(mockSessionStorage, key)) {
                result[key] = mockSessionStorage[key];
              }
            });
            callback(result);
          }),
          set: vi.fn((items, callback) => {
            Object.assign(mockSessionStorage, items);
            if (callback) callback();
          }),
          remove: vi.fn((keys, callback) => {
            const keyArray = Array.isArray(keys) ? keys : [keys];
            keyArray.forEach((key) => {
              delete mockSessionStorage[key];
            });
            if (callback) callback();
          }),
        },
      },
    };
  });

  describe('getSyncItem', () => {
    test('gets existing item from sync storage', async () => {
      mockSyncStorage.testKey = 'testValue';

      const result = await getSyncItem('testKey');

      expect(result).toBe('testValue');
      expect(chrome.storage.sync.get).toHaveBeenCalledWith(['testKey'], expect.any(Function));
    });

    test('returns default value for non-existent key', async () => {
      const result = await getSyncItem('nonExistent', 'default');

      expect(result).toBe('default');
    });

    test('returns null if no default provided', async () => {
      const result = await getSyncItem('nonExistent');

      expect(result).toBeNull();
    });

    test('returns 0 as valid value (not default)', async () => {
      mockSyncStorage.numberKey = 0;

      const result = await getSyncItem('numberKey', 'default');

      expect(result).toBe(0);
    });

    test('returns empty string as valid value (not default)', async () => {
      mockSyncStorage.emptyKey = '';

      const result = await getSyncItem('emptyKey', 'default');

      expect(result).toBe('');
    });

    test('returns the default when chrome extension APIs are unavailable', async () => {
      const originalChrome = global.chrome;
      delete global.chrome;

      const result = await getSyncItem('missingKey', 'fallback');

      expect(result).toBe('fallback');
      global.chrome = originalChrome;
    });
  });

  describe('getLocalItem', () => {
    test('gets existing item from local storage', async () => {
      mockLocalStorage.testKey = { data: 'value' };

      const result = await getLocalItem('testKey');

      expect(result).toEqual({ data: 'value' });
      expect(chrome.storage.local.get).toHaveBeenCalledWith(['testKey'], expect.any(Function));
    });

    test('returns default value for non-existent key', async () => {
      const result = await getLocalItem('nonExistent', 'default');

      expect(result).toBe('default');
    });

    test('returns null if no default provided', async () => {
      const result = await getLocalItem('nonExistent');

      expect(result).toBeNull();
    });

    test('handles arrays', async () => {
      mockLocalStorage.arrayKey = [1, 2, 3];

      const result = await getLocalItem('arrayKey');

      expect(result).toEqual([1, 2, 3]);
    });

    test('rejects when chrome reports a runtime error', async () => {
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        chrome.runtime = { lastError: { message: 'local failure' } };
        callback({});
        chrome.runtime.lastError = null;
      });

      await expect(getLocalItem('broken')).rejects.toThrow('local failure');
    });
  });

  describe('getSyncItems', () => {
    test('gets multiple items from sync storage', async () => {
      mockSyncStorage.key1 = 'value1';
      mockSyncStorage.key2 = 'value2';
      mockSyncStorage.key3 = 'value3';

      const result = await getSyncItems(['key1', 'key2']);

      expect(result).toEqual({
        key1: 'value1',
        key2: 'value2',
      });
    });

    test('returns empty object for non-existent keys', async () => {
      const result = await getSyncItems(['nonExistent1', 'nonExistent2']);

      expect(result).toEqual({});
    });

    test('returns partial results for mixed existent/non-existent keys', async () => {
      mockSyncStorage.exists = 'value';

      const result = await getSyncItems(['exists', 'nonExistent']);

      expect(result).toEqual({
        exists: 'value',
      });
    });
  });

  describe('getLocalItems', () => {
    test('gets multiple items from local storage', async () => {
      mockLocalStorage.setting1 = true;
      mockLocalStorage.setting2 = false;

      const result = await getLocalItems(['setting1', 'setting2']);

      expect(result).toEqual({
        setting1: true,
        setting2: false,
      });
    });

    test('handles empty array', async () => {
      const result = await getLocalItems([]);

      expect(result).toEqual({});
    });
  });

  describe('setSyncItem', () => {
    test('sets item in sync storage', async () => {
      await setSyncItem('newKey', 'newValue');

      expect(mockSyncStorage.newKey).toBe('newValue');
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({ newKey: 'newValue' }, expect.any(Function));
    });

    test('overwrites existing item', async () => {
      mockSyncStorage.existingKey = 'oldValue';

      await setSyncItem('existingKey', 'newValue');

      expect(mockSyncStorage.existingKey).toBe('newValue');
    });

    test('stores objects', async () => {
      const obj = { nested: { data: 'value' } };

      await setSyncItem('objectKey', obj);

      expect(mockSyncStorage.objectKey).toEqual(obj);
    });

    test('translates quota failures into a clearer sync-storage error', async () => {
      chrome.storage.sync.set.mockImplementation((items, callback) => {
        chrome.runtime = { lastError: { message: 'QUOTA_EXCEEDED per item' } };
        callback();
        chrome.runtime.lastError = null;
      });

      await expect(setSyncItem('oversized', 'value')).rejects.toThrow('Sync storage quota exceeded');
    });
  });

  describe('setLocalItem', () => {
    test('sets item in local storage', async () => {
      await setLocalItem('localKey', 'localValue');

      expect(mockLocalStorage.localKey).toBe('localValue');
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ localKey: 'localValue' }, expect.any(Function));
    });

    test('stores arrays', async () => {
      const arr = [1, 2, 3];

      await setLocalItem('arrayKey', arr);

      expect(mockLocalStorage.arrayKey).toEqual(arr);
    });

    test('translates quota failures into a clearer local-storage error', async () => {
      chrome.storage.local.set.mockImplementation((items, callback) => {
        chrome.runtime = { lastError: { message: 'QUOTA_EXCEEDED bytes' } };
        callback();
        chrome.runtime.lastError = null;
      });

      await expect(setLocalItem('oversized', ['value'])).rejects.toThrow('Storage quota exceeded');
    });
  });

  describe('watched repository helpers', () => {
    test('merges watched repositories into getSettings results', async () => {
      mockLocalStorage.watchedRepos = [{ fullName: 'vuejs/core' }];
      mockSyncStorage.filters = { prs: false, issues: true, releases: true };

      const settings = await getSettings();

      expect(settings.watchedRepos).toEqual([expect.objectContaining({ fullName: 'vuejs/core' })]);
      expect(settings.filters).toEqual({ prs: false, issues: true, releases: true });
    });
  });

  describe('getExcludedRepos', () => {
    test('returns empty set when no repos provided', () => {
      const result = getExcludedRepos();

      expect(result).toBeInstanceOf(Set);
      expect(result.size).toBe(0);
    });

    test('includes all muted repos', () => {
      const mutedRepos = ['repo1', 'repo2', 'repo3'];

      const result = getExcludedRepos(mutedRepos, []);

      expect(result.size).toBe(3);
      expect(result.has('repo1')).toBe(true);
      expect(result.has('repo2')).toBe(true);
      expect(result.has('repo3')).toBe(true);
    });

    test('includes active snoozed repos', () => {
      const now = Date.now();
      const snoozedRepos = [
        { repo: 'snoozed1', expiresAt: now + 60000 }, // Expires in 1 minute (active)
        { repo: 'snoozed2', expiresAt: now + 3600000 }, // Expires in 1 hour (active)
      ];

      const result = getExcludedRepos([], snoozedRepos);

      expect(result.size).toBe(2);
      expect(result.has('snoozed1')).toBe(true);
      expect(result.has('snoozed2')).toBe(true);
    });

    test('excludes expired snoozed repos', () => {
      const now = Date.now();
      const snoozedRepos = [
        { repo: 'active', expiresAt: now + 60000 }, // Active
        { repo: 'expired1', expiresAt: now - 60000 }, // Expired
        { repo: 'expired2', expiresAt: now - 3600000 }, // Expired
      ];

      const result = getExcludedRepos([], snoozedRepos);

      expect(result.size).toBe(1);
      expect(result.has('active')).toBe(true);
      expect(result.has('expired1')).toBe(false);
      expect(result.has('expired2')).toBe(false);
    });

    test('combines muted and snoozed repos', () => {
      const now = Date.now();
      const mutedRepos = ['muted1', 'muted2'];
      const snoozedRepos = [
        { repo: 'snoozed1', expiresAt: now + 60000 },
        { repo: 'snoozed2', expiresAt: now + 3600000 },
      ];

      const result = getExcludedRepos(mutedRepos, snoozedRepos);

      expect(result.size).toBe(4);
      expect(result.has('muted1')).toBe(true);
      expect(result.has('muted2')).toBe(true);
      expect(result.has('snoozed1')).toBe(true);
      expect(result.has('snoozed2')).toBe(true);
    });

    test('handles duplicates between muted and snoozed', () => {
      const now = Date.now();
      const mutedRepos = ['repo1', 'repo2'];
      const snoozedRepos = [
        { repo: 'repo1', expiresAt: now + 60000 }, // Also in muted
        { repo: 'repo3', expiresAt: now + 60000 },
      ];

      const result = getExcludedRepos(mutedRepos, snoozedRepos);

      // Should not have duplicates
      expect(result.size).toBe(3);
      expect(result.has('repo1')).toBe(true);
      expect(result.has('repo2')).toBe(true);
      expect(result.has('repo3')).toBe(true);
    });

    test('handles null muted repos', () => {
      const now = Date.now();
      const snoozedRepos = [{ repo: 'snoozed', expiresAt: now + 60000 }];

      const result = getExcludedRepos(null, snoozedRepos);

      expect(result.size).toBe(1);
      expect(result.has('snoozed')).toBe(true);
    });
  });

  describe('auth session helpers', () => {
    test('encrypts a sign-in that an older version saved as plain text', async () => {
      const session = { accessToken: 'oauth-token', username: 'octocat' };
      mockLocalStorage.githubAuthSession = session;

      expect(await getAuthSession()).toEqual(session);
      expect(JSON.stringify(mockLocalStorage)).not.toContain('oauth-token');
      expect(await getAuthSession()).toEqual(session);
      expect(chrome.storage.session.remove).toHaveBeenCalledWith(['githubAuthSession'], expect.any(Function));
      expect(chrome.storage.local.remove).toHaveBeenCalledWith(
        ['encryptedGithubToken', 'encryptedGithubAuthSession', 'encryptionKey'],
        expect.any(Function)
      );
    });

    test('acts signed out when the saved sign-in cannot be decrypted', async () => {
      allowUnexpectedConsole('warn');
      await setAuthSession({ accessToken: 'oauth-token' });
      const saved = mockLocalStorage.githubAuthSession;
      global.indexedDB = createFakeIndexedDB();

      expect(await getAuthSession()).toBeNull();
      expect(await getAccessToken()).toBeNull();
      expect(mockLocalStorage.githubAuthSession).toBe(saved);

      await setAuthSession({ accessToken: 'new-token' });
      expect(await getAccessToken()).toBe('new-token');
    });

    test('migrates a session-stored auth session into persistent local storage', async () => {
      mockSessionStorage.githubAuthSession = {
        accessToken: 'oauth-token',
        username: 'octocat',
      };

      const result = await getAuthSession();

      expect(result).toEqual({
        accessToken: 'oauth-token',
        username: 'octocat',
      });
      expect(await decryptAuthSession(mockLocalStorage.githubAuthSession)).toEqual({
        accessToken: 'oauth-token',
        username: 'octocat',
      });
      expect(mockSessionStorage.githubAuthSession).toBeUndefined();
    });

    test('clears legacy persisted auth data when no session exists', async () => {
      mockLocalStorage.encryptedGithubAuthSession = { iv: [1], data: [2] };
      mockLocalStorage.encryptionKey = [3, 4, 5];

      const result = await getAuthSession();

      expect(result).toBeNull();
    });

    test.each([
      ['connecting', () => setAuthSession({ accessToken: 'oauth-token' })],
      ['disconnecting', () => clearAuthSession()],
    ])('drops the previous rate limit and error when %s GitHub', async (_label, changeSession) => {
      mockLocalStorage.rateLimit = { remaining: 0, limit: 60, reset: Date.now() + 3600000 };
      mockLocalStorage.lastError = { message: 'limit', timestamp: Date.now() };

      await changeSession();

      expect(mockLocalStorage.rateLimit).toBeUndefined();
      expect(mockLocalStorage.lastError).toBeUndefined();
    });

    test('stores auth session in persistent local storage', async () => {
      await setAuthSession({
        accessToken: 'oauth-token',
        username: 'octocat',
      });

      expect(JSON.stringify(mockLocalStorage)).not.toContain('oauth-token');
      expect(await decryptAuthSession(mockLocalStorage.githubAuthSession)).toEqual({
        accessToken: 'oauth-token',
        username: 'octocat',
      });
      expect(mockSessionStorage.githubAuthSession).toBeUndefined();
      expect(chrome.storage.local.remove).toHaveBeenCalledWith(
        ['encryptedGithubToken', 'encryptedGithubAuthSession', 'encryptionKey'],
        expect.any(Function)
      );
    });

    test('clears the session when the payload is invalid', async () => {
      mockLocalStorage.githubAuthSession = { accessToken: 'old-token' };

      await setAuthSession({ username: 'octocat' });

      expect(mockLocalStorage.githubAuthSession).toBeUndefined();
    });

    test('clears auth session from local and session storage and removes legacy persisted data', async () => {
      mockLocalStorage.githubAuthSession = { accessToken: 'oauth-token' };
      mockSessionStorage.githubAuthSession = { accessToken: 'oauth-token' };
      mockLocalStorage.encryptedGithubAuthSession = { iv: [], data: [] };
      mockLocalStorage.encryptionKey = [1, 2, 3];

      await clearAuthSession();

      expect(mockLocalStorage.githubAuthSession).toBeUndefined();
      expect(mockSessionStorage.githubAuthSession).toBeUndefined();
      expect(chrome.storage.local.remove).toHaveBeenCalledWith(
        ['encryptedGithubToken', 'encryptedGithubAuthSession', 'encryptionKey'],
        expect.any(Function)
      );
    });

    test('clears activity data without touching the connection, repositories or setup', async () => {
      const kept = {
        githubAuthSession: { accessToken: 'oauth-token' },
        watchedRepos: [{ fullName: 'owner/repo' }],
        onboarding_state: { completed: true },
      };
      Object.assign(mockLocalStorage, kept, {
        activities: [{ id: 'pr-1' }],
        readItems: ['pr-1'],
        collapsedRepos: ['owner/repo'],
        rateLimit: { remaining: 0 },
        lastError: { message: 'old error' },
      });

      await clearActivityData();

      expect(mockLocalStorage).toEqual(kept);
    });

    test('returns the access token from the current auth session', async () => {
      mockLocalStorage.githubAuthSession = {
        accessToken: 'oauth-token',
        username: 'octocat',
      };

      const result = await getAccessToken();

      expect(result).toBe('oauth-token');
    });

    test('returns null when no auth session is stored', async () => {
      const result = await getAccessToken();

      expect(result).toBeNull();
    });
  });

  describe('updateSettings', () => {
    test('saves the watch list locally and syncs the settings', async () => {
      await updateSettings({ watchedRepos: ['facebook/react'], theme: 'dark', unknown: true });

      expect(mockLocalStorage).toEqual({
        watchedRepos: [expect.objectContaining({ fullName: 'facebook/react' })],
      });
      expect(mockSyncStorage).toEqual({ theme: 'dark' });
    });

    test('preserves unrelated stored settings when applying a partial update', async () => {
      Object.assign(mockSyncStorage, {
        filters: { prs: false, issues: true, releases: false },
        notifications: { prs: false, issues: false, releases: true },
        snoozeHours: 4,
        colorTheme: 'sand',
      });

      await updateSettings({ theme: 'dark' });

      expect(mockSyncStorage.theme).toBe('dark');
      expect(mockSyncStorage.filters).toEqual({ prs: false, issues: true, releases: false });
      expect(mockSyncStorage.notifications).toEqual({ prs: false, issues: false, releases: true });
      expect(mockSyncStorage.snoozeHours).toBe(4);
      expect(mockSyncStorage.colorTheme).toBe('sand');
    });
  });
});

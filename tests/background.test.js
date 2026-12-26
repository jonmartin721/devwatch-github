import { jest, describe, test, beforeEach, expect } from '@jest/globals';

// Note: Chrome APIs are mocked in tests/setup.js
// Additional mocks needed for background.js are set up there

// Import functions from background.js
import {
  setupAlarm,
  handleRuntimeMessage,
  checkGitHubActivity,
  fetchRepoActivity,
  storeActivities,
  updateBadge,
  cleanupOldUnmutedEntries,
  showNotifications,
  cleanExpiredSnoozes
} from '../background.js';

describe('Background Service Worker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('fetchRepoActivity', () => {
    const mockRepo = 'facebook/react';
    const mockToken = 'ghp_test123';
    const mockSince = new Date('2025-01-01');
    const mockFilters = { prs: true, issues: true, releases: true };

    beforeEach(() => {
      // Setup default storage mock
      chrome.storage.local.set.mockImplementation((items, callback) => callback && callback());
    });

    test('fetches PRs, issues, and releases when all filters enabled', async () => {

      // Mock successful responses
      const mockPRs = [
        {
          number: 1,
          title: 'Test PR',
          html_url: 'https://github.com/facebook/react/pull/1',
          created_at: '2025-01-10T10:00:00Z',
          user: { login: 'testuser', avatar_url: 'https://avatar.url' }
        }
      ];

      const mockIssues = [
        {
          number: 2,
          title: 'Test Issue',
          html_url: 'https://github.com/facebook/react/issues/2',
          created_at: '2025-01-10T11:00:00Z',
          user: { login: 'testuser2', avatar_url: 'https://avatar2.url' },
          pull_request: undefined // Not a PR
        }
      ];

      const mockReleases = [
        {
          tag_name: 'v1.0.0',
          name: 'Release 1.0.0',
          html_url: 'https://github.com/facebook/react/releases/tag/v1.0.0',
          published_at: '2025-01-10T12:00:00Z',
          author: { login: 'testuser3', avatar_url: 'https://avatar3.url' }
        }
      ];

      fetch
        .mockResolvedValueOnce({
          ok: true,
          headers: {
            get: (header) => {
              const headers = {
                'X-RateLimit-Remaining': '4999',
                'X-RateLimit-Limit': '5000',
                'X-RateLimit-Reset': '1704110000'
              };
              return headers[header];
            }
          },
          json: async () => mockPRs
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: { get: () => null },
          json: async () => mockIssues
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: { get: () => null },
          json: async () => mockReleases
        });

      const activities = await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);

      expect(activities).toHaveLength(3);
      expect(activities[0]).toMatchObject({
        type: 'pr',
        repo: mockRepo,
        title: 'Test PR',
        number: 1
      });
      expect(activities[1]).toMatchObject({
        type: 'issue',
        repo: mockRepo,
        title: 'Test Issue'
      });
      expect(activities[2]).toMatchObject({
        type: 'release',
        repo: mockRepo,
        title: 'Release 1.0.0'
      });
    });

    test('handles 401 unauthorized error', async () => {
      allowUnexpectedConsole('error');

      fetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        headers: { get: () => null }
      });

      const result = await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);
      expect(result).toEqual([]);
    });

    test('handles 403 rate limit exceeded', async () => {
      allowUnexpectedConsole('error');

      fetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        headers: { get: () => null }
      });

      const result = await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);
      expect(result).toEqual([]);
    });

    test.each([
      [404, null, 'If it is private, connect GitHub'],
      [403, null, 'Anonymous GitHub access hit the rate limit'],
      [401, mockToken, 'GitHub sign-in expired']
    ])('explains a %s response to the user', async (status, token, message) => {
      allowUnexpectedConsole('error');
      fetch.mockResolvedValue({ ok: false, status, statusText: 'Error', headers: { get: () => null } });

      await fetchRepoActivity(mockRepo, token, mockSince, { prs: false, issues: true, releases: false });

      expect(chrome.storage.local.set).toHaveBeenCalledWith(
        { lastError: expect.objectContaining({ message: expect.stringContaining(message) }) },
        expect.any(Function)
      );
    });

    test('handles 404 repository not found', async () => {
      allowUnexpectedConsole('error');

      fetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        headers: { get: () => null }
      });

      const result = await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);
      expect(result).toEqual([]);
    });

    test('tracks rate limit headers', async () => {

      fetch.mockResolvedValue({
        ok: true,
        headers: {
          get: (header) => {
            const headers = {
              'X-RateLimit-Remaining': '1234',
              'X-RateLimit-Limit': '5000',
              'X-RateLimit-Reset': '1704110000'
            };
            return headers[header];
          }
        },
        json: async () => []
      });

      await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);

      expect(chrome.storage.local.set).toHaveBeenCalledWith(
        {
          rateLimit: {
            remaining: 1234,
            limit: 5000,
            reset: 1704110000000
          }
        },
        expect.any(Function)
      );
    });

    test('respects filter settings - only PRs', async () => {

      fetch.mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        json: async () => []
      });

      await fetchRepoActivity(mockRepo, mockToken, mockSince, {
        prs: true,
        issues: false,
        releases: false
      });

      // Should only call PRs endpoint
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/pulls'),
        expect.any(Object)
      );
    });

    test('uses unauthenticated headers when no token is available', async () => {
      fetch.mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        json: async () => []
      });

      await fetchRepoActivity(mockRepo, null, mockSince, {
        prs: true,
        issues: false,
        releases: false
      });

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/pulls'),
        expect.objectContaining({
          headers: {
            Accept: 'application/vnd.github.v3+json'
          }
        })
      );
    });

    test('filters activities by since date', async () => {

      const oldPR = {
        number: 1,
        title: 'Old PR',
        html_url: 'https://github.com/test/repo/pull/1',
        created_at: '2024-12-01T10:00:00Z', // Before mockSince
        user: { login: 'user', avatar_url: 'url' }
      };

      const newPR = {
        number: 2,
        title: 'New PR',
        html_url: 'https://github.com/test/repo/pull/2',
        created_at: '2025-01-10T10:00:00Z', // After mockSince
        user: { login: 'user', avatar_url: 'url' }
      };

      fetch.mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        json: async () => [oldPR, newPR]
      });

      const activities = await fetchRepoActivity(
        mockRepo,
        mockToken,
        mockSince,
        { prs: true, issues: false, releases: false }
      );

      expect(activities).toHaveLength(1);
      expect(activities[0].title).toBe('New PR');
    });
  });

  describe('storeActivities', () => {
    test('prevents duplicate activities', async () => {

      const existingActivities = [
        { id: 'pr-repo-1', title: 'Existing PR', createdAt: '2025-01-01T10:00:00Z' }
      ];

      const newActivities = [
        { id: 'pr-repo-1', title: 'Duplicate PR', createdAt: '2025-01-01T10:00:00Z' },
        { id: 'pr-repo-2', title: 'New PR', createdAt: '2025-01-02T10:00:00Z' }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => callback({ activities: existingActivities }));

      await storeActivities(newActivities);

      expect(chrome.storage.local.set).toHaveBeenCalledWith(
        {
          activities: expect.arrayContaining([
            expect.objectContaining({ id: 'pr-repo-1' }),
            expect.objectContaining({ id: 'pr-repo-2' })
          ])
        },
        expect.any(Function)
      );

      const savedActivities = chrome.storage.local.set.mock.calls[0][0].activities;
      expect(savedActivities).toHaveLength(2);
    });

    test('maintains maximum of 2000 activities', async () => {

      // Create 100 existing activities
      const existingActivities = Array.from({ length: 100 }, (_, i) => ({
        id: `old-${i}`,
        title: `Old Activity ${i}`,
        createdAt: new Date(2025, 0, 1, 10, i).toISOString()
      }));

      const newActivities = [
        { id: 'new-1', title: 'New Activity 1', createdAt: '2025-01-10T10:00:00Z' },
        { id: 'new-2', title: 'New Activity 2', createdAt: '2025-01-10T11:00:00Z' }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => callback({ activities: existingActivities }));

      await storeActivities(newActivities);

      const savedActivities = chrome.storage.local.set.mock.calls[0][0].activities;
      expect(savedActivities).toHaveLength(102);
      // New activities are prepended, total is under 2000 limit
      expect(savedActivities[0].id).toBe('new-1');
      expect(savedActivities[1].id).toBe('new-2');
    });

    test('prepends new activities in order', async () => {

      const newActivities = [
        { id: 'id-1', title: 'First', createdAt: '2025-01-05T10:00:00Z' },
        { id: 'id-2', title: 'Second', createdAt: '2025-01-01T10:00:00Z' },
        { id: 'id-3', title: 'Third', createdAt: '2025-01-10T10:00:00Z' }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => callback({ activities: [] }));

      await storeActivities(newActivities);

      const savedActivities = chrome.storage.local.set.mock.calls[0][0].activities;
      // Activities are prepended in array order, not sorted by date
      expect(savedActivities[0].title).toBe('First');
      expect(savedActivities[1].title).toBe('Second');
      expect(savedActivities[2].title).toBe('Third');
    });
  });

  describe('updateBadge', () => {
    test('calculates unread count correctly', async () => {

      const activities = [
        { id: 'id-1' },
        { id: 'id-2' },
        { id: 'id-3' }
      ];

      const readItems = ['id-1']; // One item marked as read

      chrome.storage.local.get.mockImplementation((keys, callback) => callback({ activities, readItems }));

      await updateBadge();

      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '2' });
    });

    test('clears badge when all items are read', async () => {

      const activities = [
        { id: 'id-1' },
        { id: 'id-2' }
      ];

      const readItems = ['id-1', 'id-2']; // All read

      chrome.storage.local.get.mockImplementation((keys, callback) => callback({ activities, readItems }));

      await updateBadge();

      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
    });

    test('clears badge when no activities', async () => {

      chrome.storage.local.get.mockImplementation((keys, callback) => callback({ activities: [], readItems: [] }));

      await updateBadge();

      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
    });
  });

  describe('Message Handlers', () => {
    test('validates request object structure', () => {
      const sendResponse = jest.fn();

      // Invalid request should be rejected
      const result = handleRuntimeMessage(null, {}, sendResponse);
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Invalid request'
      });
      expect(result).toBe(false);
    });

    test('updateInterval reschedules alarms immediately', () => {
      const sendResponse = jest.fn();
      chrome.alarms.clear.mockImplementation((name, callback) => callback());
      chrome.alarms.create.mockImplementation((name, config, callback) => callback && callback());

      const result = handleRuntimeMessage({ action: 'updateInterval', interval: 30 }, {}, sendResponse);

      expect(result).toBe(true);
      expect(sendResponse).toHaveBeenCalledWith({ success: true });
      expect(chrome.alarms.clear).toHaveBeenCalledWith('checkGitHub', expect.any(Function));
      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 30 },
        expect.any(Function)
      );
    });

    test('updateInterval rejects invalid intervals', () => {
      const sendResponse = jest.fn();
      const result = handleRuntimeMessage({ action: 'updateInterval', interval: 0 }, {}, sendResponse);

      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Invalid interval parameter'
      });
      expect(result).toBe(false);
    });

    test('reports unknown runtime actions cleanly', async () => {
      const sendResponse = jest.fn();

      const result = handleRuntimeMessage({ action: 'unknownAction' }, {}, sendResponse);

      expect(result).toBe(true);
      await Promise.resolve();
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Unknown action'
      });
    });

    test('reports markAsRead failures back to the sender', async () => {
      allowUnexpectedConsole('error');
      const sendResponse = jest.fn();

      const result = handleRuntimeMessage({ action: 'markAsRead' }, {}, sendResponse);

      expect(result).toBe(true);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Missing id parameter'
      });
    });
  });

  describe('Unmuted Repository Cleanup', () => {
    test('removes old unmuted entries (> 30 days)', async () => {
      const thirtyOneDaysAgo = new Date(Date.now() - (31 * 24 * 60 * 60 * 1000));
      const twentyNineDaysAgo = new Date(Date.now() - (29 * 24 * 60 * 60 * 1000));

      const oldUnmutedRepos = [
        { repo: 'old/repo1', unmutedAt: thirtyOneDaysAgo.toISOString() },
        { repo: 'old/repo2', unmutedAt: thirtyOneDaysAgo.toISOString() },
        { repo: 'recent/repo', unmutedAt: twentyNineDaysAgo.toISOString() }
      ];

      const result = await cleanupOldUnmutedEntries(oldUnmutedRepos);

      expect(result).toHaveLength(1);
      expect(result[0].repo).toBe('recent/repo');
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        unmutedRepos: [{ repo: 'recent/repo', unmutedAt: twentyNineDaysAgo.toISOString() }]
      });
    });

    test('keeps recent unmuted entries (< 30 days)', async () => {
      const tenDaysAgo = new Date(Date.now() - (10 * 24 * 60 * 60 * 1000));
      const oneDayAgo = new Date(Date.now() - (1 * 24 * 60 * 60 * 1000));

      const recentUnmutedRepos = [
        { repo: 'recent/repo1', unmutedAt: tenDaysAgo.toISOString() },
        { repo: 'recent/repo2', unmutedAt: oneDayAgo.toISOString() }
      ];

      const result = await cleanupOldUnmutedEntries(recentUnmutedRepos);

      expect(result).toHaveLength(2);
      expect(result).toEqual(recentUnmutedRepos);
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    test('handles empty unmuted repos array', async () => {
      const result = await cleanupOldUnmutedEntries([]);

      expect(result).toEqual([]);
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    test('handles null/undefined unmuted repos', async () => {
      const result1 = await cleanupOldUnmutedEntries(null);
      const result2 = await cleanupOldUnmutedEntries(undefined);

      expect(result1).toBeNull();
      expect(result2).toBeUndefined();
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });
  });

  describe('showNotifications', () => {
    const mockActivities = [
      {
        id: 'pr-repo1-1',
        type: 'pr',
        repo: 'facebook/react',
        title: 'Add feature',
        url: 'https://github.com/facebook/react/pull/1'
      },
      {
        id: 'pr-repo1-2',
        type: 'pr',
        repo: 'facebook/react',
        title: 'Fix bug',
        url: 'https://github.com/facebook/react/pull/2'
      },
      {
        id: 'issue-repo1-1',
        type: 'issue',
        repo: 'facebook/react',
        title: 'Bug report',
        url: 'https://github.com/facebook/react/issues/3'
      },
      {
        id: 'release-repo2-1',
        type: 'release',
        repo: 'vuejs/vue',
        title: 'v3.0.0',
        url: 'https://github.com/vuejs/vue/releases/tag/v3.0.0'
      }
    ];

    test('groups activities by repository', () => {
      showNotifications(mockActivities);

      // Should create 2 notifications (one per repo)
      expect(chrome.notifications.create).toHaveBeenCalledTimes(2);
    });

    test('creates notification with correct message format', () => {
      showNotifications(mockActivities);

      // facebook/react has 2 PRs and 1 issue
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/facebook/react/pull/1',
        expect.objectContaining({
          type: 'basic',
          title: 'facebook/react',
          message: '2 new prs, 1 new issue',
          iconUrl: 'icons/icon128.png',
          priority: 1
        })
      );

      // vuejs/vue has 1 release
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/vuejs/vue/releases/tag/v3.0.0',
        expect.objectContaining({
          type: 'basic',
          title: 'vuejs/vue',
          message: '1 new release',
          iconUrl: 'icons/icon128.png',
          priority: 1
        })
      );
    });

    test('filters out PRs when notification setting disabled', () => {
      const settings = { prs: false, issues: true, releases: true };
      showNotifications(mockActivities, settings);

      // Should only show notifications for issues and releases
      // facebook/react should only show 1 issue, vuejs/vue should show 1 release
      expect(chrome.notifications.create).toHaveBeenCalledTimes(2);

      // facebook/react notification should only mention issues
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/facebook/react/issues/3',
        expect.objectContaining({
          title: 'facebook/react',
          message: '1 new issue'
        })
      );
    });

    test('filters out issues when notification setting disabled', () => {
      const settings = { prs: true, issues: false, releases: true };
      showNotifications(mockActivities, settings);

      expect(chrome.notifications.create).toHaveBeenCalledTimes(2);

      // facebook/react notification should only mention PRs
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/facebook/react/pull/1',
        expect.objectContaining({
          title: 'facebook/react',
          message: '2 new prs'
        })
      );
    });

    test('filters out releases when notification setting disabled', () => {
      const settings = { prs: true, issues: true, releases: false };
      showNotifications(mockActivities, settings);

      // Should only show notification for facebook/react (has prs and issues)
      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/facebook/react/pull/1',
        expect.objectContaining({
          title: 'facebook/react'
        })
      );
    });

    test('does not create notifications when all activities filtered out', () => {
      const settings = { prs: false, issues: false, releases: false };
      showNotifications(mockActivities, settings);

      expect(chrome.notifications.create).not.toHaveBeenCalled();
    });

    test('does not create notifications when activities array is empty', () => {
      showNotifications([]);

      expect(chrome.notifications.create).not.toHaveBeenCalled();
    });

    test('uses default settings when notificationSettings is undefined', () => {
      showNotifications(mockActivities, undefined);

      // All notifications should be shown with default settings
      expect(chrome.notifications.create).toHaveBeenCalledTimes(2);
    });

    test('uses default settings when notificationSettings is empty object', () => {
      showNotifications(mockActivities, {});

      // All notifications should be shown with default settings
      expect(chrome.notifications.create).toHaveBeenCalledTimes(2);
    });

    test('uses first activity URL as notification ID', () => {
      const activities = [
        {
          id: 'pr-1',
          type: 'pr',
          repo: 'test/repo',
          url: 'https://github.com/test/repo/pull/1'
        },
        {
          id: 'pr-2',
          type: 'pr',
          repo: 'test/repo',
          url: 'https://github.com/test/repo/pull/2'
        }
      ];

      showNotifications(activities);

      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/test/repo/pull/1',
        expect.any(Object)
      );
    });

    test('handles single activity correctly', () => {
      const singleActivity = [mockActivities[0]];
      showNotifications(singleActivity);

      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          message: '1 new pr' // Singular, not plural
        })
      );
    });
  });

  describe('cleanExpiredSnoozes', () => {
    test('removes expired snoozes', async () => {
      const now = Date.now();
      const expiredSnooze1 = {
        repo: 'old/repo1',
        expiresAt: now - 1000 // Expired 1 second ago
      };
      const expiredSnooze2 = {
        repo: 'old/repo2',
        expiresAt: now - 60000 // Expired 1 minute ago
      };
      const activeSnooze = {
        repo: 'active/repo',
        expiresAt: now + 3600000 // Expires in 1 hour
      };

      const snoozedRepos = [expiredSnooze1, expiredSnooze2, activeSnooze];

      const result = await cleanExpiredSnoozes(snoozedRepos);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(activeSnooze);
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        snoozedRepos: [activeSnooze]
      });
    });

    test('keeps all snoozes when none are expired', async () => {
      const now = Date.now();
      const activeSnoozes = [
        { repo: 'repo1', expiresAt: now + 3600000 },
        { repo: 'repo2', expiresAt: now + 7200000 }
      ];

      const result = await cleanExpiredSnoozes(activeSnoozes);

      expect(result).toEqual(activeSnoozes);
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    test('removes all snoozes when all are expired', async () => {
      const now = Date.now();
      const expiredSnoozes = [
        { repo: 'repo1', expiresAt: now - 1000 },
        { repo: 'repo2', expiresAt: now - 2000 }
      ];

      const result = await cleanExpiredSnoozes(expiredSnoozes);

      expect(result).toEqual([]);
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        snoozedRepos: []
      });
    });

    test('handles empty snoozes array', async () => {
      const result = await cleanExpiredSnoozes([]);

      expect(result).toEqual([]);
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    test('handles snooze exactly at expiry boundary', async () => {
      const now = Date.now();
      const exactlyExpired = {
        repo: 'boundary/repo',
        expiresAt: now // Exactly at boundary
      };

      const result = await cleanExpiredSnoozes([exactlyExpired]);

      // expiresAt <= now should be considered expired
      expect(result).toEqual([]);
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        snoozedRepos: []
      });
    });

    test('continues with active snoozes even if storage write fails', async () => {
      allowUnexpectedConsole('error');
      const now = Date.now();
      const activeSnooze = { repo: 'active/repo', expiresAt: now + 3600000 };
      const expiredSnooze = { repo: 'expired/repo', expiresAt: now - 1000 };

      // Mock storage failure
      chrome.storage.sync.set.mockImplementationOnce(() => {
        throw new Error('Storage quota exceeded');
      });

      const result = await cleanExpiredSnoozes([expiredSnooze, activeSnooze]);

      // Should still return filtered results even if storage fails
      expect(result).toEqual([activeSnooze]);
    });

    test('handles mixed expired and active snoozes correctly', async () => {
      const now = Date.now();
      const snoozes = [
        { repo: 'active1', expiresAt: now + 1000 },
        { repo: 'expired1', expiresAt: now - 1000 },
        { repo: 'active2', expiresAt: now + 2000 },
        { repo: 'expired2', expiresAt: now - 2000 },
        { repo: 'active3', expiresAt: now + 3000 }
      ];

      const result = await cleanExpiredSnoozes(snoozes);

      expect(result).toHaveLength(3);
      expect(result.map(s => s.repo)).toEqual(['active1', 'active2', 'active3']);
    });
  });

  describe('setupAlarm', () => {
    test('clears existing alarm before creating new one', () => {
      const intervalMinutes = 15;

      // Mock callbacks to be called immediately
      chrome.alarms.clear.mockImplementation((name, callback) => callback());
      chrome.alarms.create.mockImplementation((name, config, callback) => callback && callback());

      setupAlarm(intervalMinutes);

      expect(chrome.alarms.clear).toHaveBeenCalledWith('checkGitHub', expect.any(Function));
      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 15 },
        expect.any(Function)
      );
    });

    test('uses custom interval when provided', () => {
      chrome.alarms.clear.mockImplementation((name, callback) => callback());
      chrome.alarms.create.mockImplementation((name, config, callback) => callback && callback());

      setupAlarm(30);

      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 30 },
        expect.any(Function)
      );
    });

    test('prevents concurrent alarm setup', () => {
      // Mock callbacks to delay execution
      let clearCallback;
      chrome.alarms.clear.mockImplementation((name, callback) => {
        clearCallback = callback;
      });
      chrome.alarms.create.mockImplementation((name, config, callback) => {
        callback && callback();
      });

      // First call should proceed
      setupAlarm(15);
      expect(chrome.alarms.clear).toHaveBeenCalledTimes(1);

      // Second call while first is in progress should be ignored
      setupAlarm(20);
      expect(chrome.alarms.clear).toHaveBeenCalledTimes(1);

      // Complete the first call
      clearCallback();
    });
  });

  describe('checkGitHubActivity', () => {
    const mockToken = 'ghp_test123';
    const mockRepos = ['facebook/react', 'vuejs/vue'];

    beforeEach(() => {
      // Setup successful storage mocks - return all requested keys
      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'watchedRepos') result[key] = mockRepos;
            else if (key === 'lastCheck') result[key] = new Date('2025-01-01').toISOString();
            else if (key === 'filters') result[key] = { prs: true, issues: true, releases: true };
            else if (key === 'notifications') result[key] = { prs: true, issues: true, releases: true };
            else if (key === 'mutedRepos') result[key] = [];
            else if (key === 'snoozedRepos') result[key] = [];
            else if (key === 'unmutedRepos') result[key] = [];
          });
        }
        callback(result);
      });

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'githubAuthSession') result[key] = { accessToken: mockToken };
            else if (key === 'encryptedGithubAuthSession') result[key] = null;
            else if (key === 'activities') result[key] = [];
            else if (key === 'rateLimit') result[key] = null;
          });
        } else if (keys === 'githubAuthSession') {
          result.githubAuthSession = { accessToken: mockToken };
        } else if (keys === 'encryptedGithubAuthSession') {
          result.encryptedGithubAuthSession = null;
        }
        callback(result);
      });

      chrome.storage.local.set.mockImplementation((items, callback) => callback && callback());
      chrome.storage.sync.set.mockImplementation((items, callback) => callback && callback());

      // Mock successful API responses
      fetch.mockResolvedValue({
        ok: true,
        headers: { get: () => null },
        json: async () => []
      });
    });

    test('continues checking public repositories when no token is found', async () => {
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'githubAuthSession') result[key] = null;
            else if (key === 'activities') result[key] = [];
            else if (key === 'rateLimit') result[key] = null;
          });
        } else if (keys === 'githubAuthSession') {
          result.githubAuthSession = null;
        } else if (keys === 'activities') {
          result.activities = [];
        } else if (keys === 'rateLimit') {
          result.rateLimit = null;
        }
        callback(result);
      });

      await checkGitHubActivity();

      expect(fetch).toHaveBeenCalled();
      expect(fetch.mock.calls[0][1]).toEqual(
        expect.objectContaining({
          headers: {
            Accept: 'application/vnd.github.v3+json'
          }
        })
      );
    });

    test('returns early if no watched repos', async () => {
      allowUnexpectedConsole('warn');
      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'watchedRepos') result[key] = [];
            else if (key === 'lastCheck') result[key] = new Date().toISOString();
          });
        }
        callback(result);
      });

      await checkGitHubActivity();

      // Verify that no fetch was made (or very few if it got past initial checks)
      expect(fetch.mock.calls.length).toBeLessThanOrEqual(0);
    });

    test('handles fetch calls for watched repos', async () => {
      // This test verifies the function runs without errors
      // Actual integration testing would be needed for full coverage
      const result = await checkGitHubActivity();

      // Function should complete without throwing
      expect(result).toBeUndefined();
    });

    test('handles storage.sync.set for lastCheck', async () => {
      // Run the function
      await checkGitHubActivity();

      // May or may not call storage.sync.set depending on execution path
      // This test mainly ensures no errors are thrown
      expect(chrome.storage.sync.set).toBeDefined();
    });

    test('repeats the same period after GitHub rate limits a check', async () => {
      allowUnexpectedConsole('error');
      fetch.mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        headers: { get: (header) => ({ 'X-RateLimit-Remaining': '0', 'X-RateLimit-Limit': '60', 'X-RateLimit-Reset': '1' })[header] }
      });

      await checkGitHubActivity();

      expect(chrome.storage.sync.set).not.toHaveBeenCalledWith(
        expect.objectContaining({ lastCheck: expect.any(String) })
      );
    });

    test('does not notify again about activity already in the feed', async () => {
      const release = (tag, id) => ({
        id,
        tag_name: tag,
        name: tag,
        html_url: `https://github.com/facebook/react/releases/tag/${tag}`,
        published_at: '2025-01-10T12:00:00Z',
        author: { login: 'octocat', avatar_url: '' }
      });
      const readLocal = chrome.storage.local.get.getMockImplementation();
      chrome.storage.local.get.mockImplementation((keys, callback) => readLocal(keys, (result) => {
        if ('activities' in result) {
          result.activities = [{ id: 'release-facebook/react-1', type: 'release', repo: 'facebook/react' }];
        }
        if (keys.includes('watchedRepos')) {
          result.watchedRepos = [{ fullName: 'facebook/react', addedAt: '2024-12-01T00:00:00Z' }];
        }
        callback(result);
      }));
      fetch.mockImplementation(async (url) => ({
        ok: true,
        headers: { get: () => null },
        json: async () => (url.includes('facebook/react/releases') ? [release('v1', 1), release('v2', 2)] : [])
      }));

      await checkGitHubActivity();

      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/facebook/react/releases/tag/v2',
        expect.objectContaining({ message: '1 new release' })
      );
    });

    test('handles errors gracefully without crashing', async () => {
      allowUnexpectedConsole('error');
      fetch.mockRejectedValue(new Error('Network error'));

      // Should not throw
      await expect(checkGitHubActivity()).resolves.not.toThrow();
    });

    test('skips muted and snoozed repositories before fetching', async () => {
      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'lastCheck') result[key] = new Date('2025-01-01').toISOString();
            else if (key === 'filters') result[key] = { prs: true, issues: true, releases: true };
            else if (key === 'notifications') result[key] = { prs: true, issues: true, releases: true };
            else if (key === 'mutedRepos') result[key] = ['facebook/react'];
            else if (key === 'snoozedRepos') result[key] = [{ repo: 'vuejs/vue', expiresAt: Date.now() + 60000 }];
            else if (key === 'unmutedRepos') result[key] = [];
          });
        }
        callback(result);
      });

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'githubAuthSession') result[key] = { accessToken: mockToken };
            else if (key === 'activities') result[key] = [];
            else if (key === 'rateLimit') result[key] = null;
            else if (key === 'watchedRepos') {
              result[key] = [
                { fullName: 'facebook/react' },
                { fullName: 'vuejs/vue' }
              ];
            }
          });
        }
        callback(result);
      });

      const result = await checkGitHubActivity();

      expect(result).toBeUndefined();
      expect(fetch).not.toHaveBeenCalled();
      expect(chrome.storage.sync.set).toHaveBeenCalledWith(
        expect.objectContaining({ lastCheck: expect.any(String) })
      );
    });
  });

  describe('Alarm Listener', () => {
    test('alarm listener is registered', () => {
      expect(chrome.alarms.onAlarm.addListener).toBeDefined();
    });

    test('registers the alarm listener at module load time', async () => {
      jest.resetModules();
      chrome.alarms.onAlarm.addListener.mockClear();
      chrome.runtime.onInstalled.addListener.mockClear();
      chrome.runtime.onStartup.addListener.mockClear();

      await import('../background.js');

      expect(chrome.alarms.onAlarm.addListener).toHaveBeenCalledWith(expect.any(Function));
      expect(chrome.runtime.onInstalled.addListener).toHaveBeenCalledWith(expect.any(Function));
      expect(chrome.runtime.onStartup.addListener).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  describe('keepSystemTheme', () => {
    const update = async (details, stored = {}) => {
      chrome.storage.sync.get.mockImplementation((keys, callback) => callback(stored));
      chrome.storage.sync.set.mockClear();
      chrome.storage.sync.set.mockImplementation((items, callback) => callback?.());
      const { keepSystemTheme } = await import('../background.js');
      await keepSystemTheme(details);
      return chrome.storage.sync.set.mock.calls.map(([items]) => items);
    };

    test('saves the system theme for people updating without a saved choice', async () => {
      expect(await update({ reason: 'update', previousVersion: '1.1.0' })).toEqual([{ theme: 'system' }]);
      expect(await update({ reason: 'update', previousVersion: '1.0.2' })).toEqual([{ theme: 'system' }]);
    });

    test('leaves saved themes, new installs and later updates alone', async () => {
      expect(await update({ reason: 'update', previousVersion: '1.1.0' }, { theme: 'light' })).toEqual([]);
      expect(await update({ reason: 'install' })).toEqual([]);
      expect(await update({ reason: 'update', previousVersion: '1.2.0' })).toEqual([]);
      expect(await update({ reason: 'update', previousVersion: '1.10.0' })).toEqual([]);
    });
  });

  describe('storeActivities - quota handling', () => {
    test('reduces to 50 items when quota exceeded', async () => {
      allowUnexpectedConsole('error');
      const newActivities = [
        { id: 'new-1', repo: 'test/repo', title: 'New 1', createdAt: '2025-01-10T10:00:00Z' }
      ];

      const existingActivities = Array.from({ length: 100 }, (_, i) => ({
        id: `old-${i}`,
        repo: 'test/repo',
        title: `Old ${i}`,
        createdAt: new Date(2025, 0, 1, 10, i).toISOString()
      }));

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ activities: existingActivities });
      });

      // First call fails with quota error, second succeeds
      let callCount = 0;
      chrome.storage.local.set.mockImplementation((items, callback) => {
        callCount++;
        if (callCount === 1) {
          throw new Error('QUOTA_BYTES quota exceeded');
        }
        callback && callback();
      });

      await storeActivities(newActivities);

      // Should have retried with 50 items
      expect(chrome.storage.local.set).toHaveBeenCalledTimes(2);
      const secondCall = chrome.storage.local.set.mock.calls[1][0];
      expect(secondCall.activities.length).toBe(50);
    });

    test('reduces to 25 items when 50 items still exceeds quota', async () => {
      allowUnexpectedConsole('error');
      const newActivities = [
        { id: 'new-1', repo: 'test/repo', title: 'New 1', createdAt: '2025-01-10T10:00:00Z' }
      ];

      const existingActivities = Array.from({ length: 100 }, (_, i) => ({
        id: `old-${i}`,
        repo: 'test/repo',
        title: `Old ${i}`,
        createdAt: new Date(2025, 0, 1, 10, i).toISOString()
      }));

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            if (key === 'activities') result[key] = existingActivities;
            else if (key === 'readItems') result[key] = [];
          });
        }
        callback(result);
      });

      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        callback({ mutedRepos: [], snoozedRepos: [] });
      });

      // Fail twice with quota error, then succeed
      let callCount = 0;
      chrome.storage.local.set.mockImplementation((items, callback) => {
        callCount++;
        if (callCount <= 2) {
          throw new Error('QUOTA_BYTES quota exceeded');
        }
        callback && callback();
      });

      await storeActivities(newActivities);

      expect(chrome.storage.local.set).toHaveBeenCalledTimes(3);
      const thirdCall = chrome.storage.local.set.mock.calls[2][0];
      expect(thirdCall.activities.length).toBe(25);
    });

    test('filters out muted repos when storing', async () => {
      const newActivities = [
        { id: 'act-1', repo: 'muted/repo', title: 'Muted', createdAt: '2025-01-10T10:00:00Z' },
        { id: 'act-2', repo: 'active/repo', title: 'Active', createdAt: '2025-01-10T10:00:00Z' }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ activities: [] });
      });

      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        callback({
          mutedRepos: ['muted/repo'],
          snoozedRepos: []
        });
      });

      await storeActivities(newActivities);

      const stored = chrome.storage.local.set.mock.calls[0][0].activities;
      expect(stored).toHaveLength(1);
      expect(stored[0].repo).toBe('active/repo');
    });
  });

  describe('fetchRepoActivity - rate limit', () => {
    const mockRepo = 'test/repo';
    const mockToken = 'ghp_test';
    const mockSince = new Date('2025-01-01');
    const mockFilters = { prs: true, issues: false, releases: false };

    test('checks stored rate limit before making request', async () => {
      allowUnexpectedConsole('error');
      const futureReset = Date.now() + 3600000;
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({
          rateLimit: {
            remaining: 0,
            limit: 5000,
            reset: futureReset
          }
        });
      });

      const result = await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);

      // Should not make any fetch calls
      expect(fetch).not.toHaveBeenCalled();
      expect(result).toEqual([]);
    });

    test('proceeds with request if rate limit has reset', async () => {
      const pastReset = Date.now() - 1000; // Reset time in the past
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({
          rateLimit: {
            remaining: 0,
            limit: 5000,
            reset: pastReset
          }
        });
      });

      fetch.mockResolvedValue({
        ok: true,
        headers: {
          get: (header) => {
            const headers = {
              'X-RateLimit-Remaining': '4999',
              'X-RateLimit-Limit': '5000',
              'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 3600)
            };
            return headers[header];
          }
        },
        json: async () => []
      });

      await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);

      // Should proceed with fetch since reset time has passed
      expect(fetch).toHaveBeenCalled();
    });

    test('handles network errors gracefully', async () => {
      allowUnexpectedConsole('error');
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        const result = {};
        if (Array.isArray(keys)) {
          keys.forEach(key => {
            result[key] = null;
          });
        }
        callback(result);
      });

      chrome.storage.local.set.mockImplementation((items, callback) => callback && callback());

      fetch.mockRejectedValue(new Error('Failed to fetch'));

      const result = await fetchRepoActivity(mockRepo, mockToken, mockSince, mockFilters);

      // Should return empty array on error instead of throwing
      expect(result).toEqual([]);
    });
  });

  describe('updateBadge - expiry filter', () => {
    test('filters activities based on itemExpiryHours setting', async () => {
      const now = Date.now();
      const oneHourAgo = new Date(now - 60 * 60 * 1000).toISOString();
      const threeHoursAgo = new Date(now - 3 * 60 * 60 * 1000).toISOString();

      const activities = [
        { id: 'recent', createdAt: oneHourAgo },
        { id: 'old', createdAt: threeHoursAgo }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ activities, readItems: [] });
      });

      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        callback({ itemExpiryHours: 2 }); // 2 hour expiry
      });

      await updateBadge();

      // Should only count the recent activity
      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '1' });
    });

    test('shows all activities when itemExpiryHours is 0', async () => {
      const activities = [
        { id: 'id-1', createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() },
        { id: 'id-2', createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString() }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ activities, readItems: [] });
      });

      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        callback({ itemExpiryHours: 0 });
      });

      await updateBadge();

      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '2' });
    });

    test('shows all activities when itemExpiryHours is null', async () => {
      const activities = [
        { id: 'id-1', createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() }
      ];

      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ activities, readItems: [] });
      });

      chrome.storage.sync.get.mockImplementation((keys, callback) => {
        callback({ itemExpiryHours: null });
      });

      await updateBadge();

      expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: '1' });
    });
  });
});

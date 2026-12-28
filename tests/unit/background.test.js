import { describe, test, expect, beforeEach, vi } from 'vitest';

// Checks and feed changes are in background-check.test.js
import {
  setupAlarm,
  handleRuntimeMessage,
  showNotifications,
  cleanExpiredSnoozes,
} from '../../background.js';
import { useFakeStorage } from '../support/fake-storage.js';

// Chrome gets this listener when the service worker starts
const clickNotification = chrome.notifications.onClicked.addListener.mock.calls[0][0];

describe('Background Service Worker', () => {
  let storage;

  beforeEach(() => {
    vi.clearAllMocks();
    storage = useFakeStorage();
  });

  describe('Message Handlers', () => {
    test('validates request object structure', () => {
      const sendResponse = vi.fn();

      // Invalid request should be rejected
      const result = handleRuntimeMessage(null, {}, sendResponse);
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Invalid request',
      });
      expect(result).toBe(false);
    });

    test('updateInterval reschedules alarms immediately', () => {
      const sendResponse = vi.fn();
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
      const sendResponse = vi.fn();
      const result = handleRuntimeMessage({ action: 'updateInterval', interval: 0 }, {}, sendResponse);

      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Invalid interval parameter',
      });
      expect(result).toBe(false);
    });

    test('reports unknown runtime actions cleanly', async () => {
      const sendResponse = vi.fn();

      const result = handleRuntimeMessage({ action: 'unknownAction' }, {}, sendResponse);

      expect(result).toBe(true);
      await Promise.resolve();
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Unknown action',
      });
    });

    test('reports markAsRead failures back to the sender', async () => {
      allowUnexpectedConsole('error');
      const sendResponse = vi.fn();

      const result = handleRuntimeMessage({ action: 'markAsRead' }, {}, sendResponse);

      expect(result).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: 'Missing id parameter',
      });
    });
  });

  describe('showNotifications', () => {
    const mockActivities = [
      {
        id: 'pr-repo1-1',
        type: 'pr',
        repo: 'facebook/react',
        title: 'Add feature',
        url: 'https://github.com/facebook/react/pull/1',
      },
      {
        id: 'pr-repo1-2',
        type: 'pr',
        repo: 'facebook/react',
        title: 'Fix bug',
        url: 'https://github.com/facebook/react/pull/2',
      },
      {
        id: 'issue-repo1-1',
        type: 'issue',
        repo: 'facebook/react',
        title: 'Bug report',
        url: 'https://github.com/facebook/react/issues/3',
      },
      {
        id: 'release-repo2-1',
        type: 'release',
        repo: 'vuejs/vue',
        title: 'v3.0.0',
        url: 'https://github.com/vuejs/vue/releases/tag/v3.0.0',
      },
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
          priority: 1,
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
          priority: 1,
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
          message: '1 new issue',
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
          message: '2 new prs',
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
          title: 'facebook/react',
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
          url: 'https://github.com/test/repo/pull/1',
        },
        {
          id: 'pr-2',
          type: 'pr',
          repo: 'test/repo',
          url: 'https://github.com/test/repo/pull/2',
        },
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
          message: '1 new pr', // Singular, not plural
        })
      );
    });
  });

  describe('clicking a notification', () => {
    test('opens the activity on GitHub and takes the notification away', async () => {
      showNotifications([
        { id: '1', type: 'pr', repo: 'octo/one', url: 'https://github.com/octo/one/pull/1' },
      ]);
      const [[id]] = chrome.notifications.create.mock.calls;
      await clickNotification(id);

      expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://github.com/octo/one/pull/1' });
      expect(chrome.notifications.clear).toHaveBeenCalledWith(id);
    });

    test('opens nothing outside GitHub', async () => {
      allowUnexpectedConsole('error', 'warn');
      await clickNotification('https://example.com/octo/one');
      await clickNotification('another-notification');

      expect(chrome.tabs.create).not.toHaveBeenCalled();
      expect(chrome.notifications.clear).not.toHaveBeenCalled();
    });
  });

  describe('cleanExpiredSnoozes', () => {
    test('removes expired snoozes', async () => {
      const now = Date.now();
      const expiredSnooze1 = {
        repo: 'old/repo1',
        expiresAt: now - 1000, // Expired 1 second ago
      };
      const expiredSnooze2 = {
        repo: 'old/repo2',
        expiresAt: now - 60000, // Expired 1 minute ago
      };
      const activeSnooze = {
        repo: 'active/repo',
        expiresAt: now + 3600000, // Expires in 1 hour
      };

      const snoozedRepos = [expiredSnooze1, expiredSnooze2, activeSnooze];
      const addedMeanwhile = { repo: 'new/repo', expiresAt: now + 7200000 };
      storage = useFakeStorage({ sync: { snoozedRepos: [...snoozedRepos, addedMeanwhile] } });

      const result = await cleanExpiredSnoozes(snoozedRepos);

      expect(result).toEqual([activeSnooze]);
      expect(storage.sync.read()).toEqual({ snoozedRepos: [activeSnooze, addedMeanwhile] });
    });

    test('keeps all snoozes when none are expired', async () => {
      const now = Date.now();
      const activeSnoozes = [
        { repo: 'repo1', expiresAt: now + 3600000 },
        { repo: 'repo2', expiresAt: now + 7200000 },
      ];

      const result = await cleanExpiredSnoozes(activeSnoozes);

      expect(result).toEqual(activeSnoozes);
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    test('removes all snoozes when all are expired', async () => {
      const now = Date.now();
      const expiredSnoozes = [
        { repo: 'repo1', expiresAt: now - 1000 },
        { repo: 'repo2', expiresAt: now - 2000 },
      ];
      storage = useFakeStorage({ sync: { snoozedRepos: expiredSnoozes } });

      const result = await cleanExpiredSnoozes(expiredSnoozes);

      expect(result).toEqual([]);
      expect(storage.sync.read()).toEqual({ snoozedRepos: [] });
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
        expiresAt: now, // Exactly at boundary
      };
      storage = useFakeStorage({ sync: { snoozedRepos: [exactlyExpired] } });

      const result = await cleanExpiredSnoozes([exactlyExpired]);

      // expiresAt <= now should be considered expired
      expect(result).toEqual([]);
      expect(storage.sync.read()).toEqual({ snoozedRepos: [] });
    });

    test('continues with active snoozes even if storage write fails', async () => {
      allowUnexpectedConsole('error');
      const now = Date.now();
      const activeSnooze = { repo: 'active/repo', expiresAt: now + 3600000 };
      const expiredSnooze = { repo: 'expired/repo', expiresAt: now - 1000 };

      storage.sync.onSet = () => {
        throw new Error('Storage quota exceeded');
      };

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
        { repo: 'active3', expiresAt: now + 3000 },
      ];

      const result = await cleanExpiredSnoozes(snoozes);

      expect(result).toHaveLength(3);
      expect(result.map((s) => s.repo)).toEqual(['active1', 'active2', 'active3']);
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
});

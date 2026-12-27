import { jest, describe, test, beforeEach, afterEach, expect } from '@jest/globals';

import { stateManager, useState } from '../shared/state-manager.js';
import {
  handleRefresh,
  loadActivities,
  showStoredError,
  updateLastUpdated,
  updateRateLimit,
} from '../popup/controllers/activity-controller.js';
import { useFakeStorage } from './fake-storage.js';

const activity = (id, repo) => ({
  id,
  repo,
  type: 'issue',
  title: id,
  createdAt: new Date(Date.now() - 60000).toISOString(),
});
const byId = (id) => document.getElementById(id);

let storage;

async function start(initial) {
  storage = useFakeStorage(initial);
  stateManager.initialized = false;
  await stateManager.initialize();
}

describe('popup feed', () => {
  beforeEach(async () => {
    navigator.onLine = true;
    chrome.runtime.sendMessage.mockResolvedValue({ success: true });
    document.body.innerHTML = `
      <div id="activityList"></div>
      <div id="lastUpdated"></div>
      <div id="rateLimitInfo"></div>
      <div id="errorMessage"></div>
      <button id="refreshBtn"></button>
    `;
    await start();
  });

  afterEach(() => {
    jest.useRealTimers();
    navigator.onLine = true;
  });

  describe('loading', () => {
    const local = () => ({
      activities: [
        activity('muted', 'octo/muted'),
        activity('snoozed', 'octo/snoozed'),
        activity('shown', 'octo/one'),
      ],
      readItems: ['shown-before'],
      collapsedRepos: ['octo/one'],
      rateLimit: { remaining: 500, limit: 5000, reset: Date.now() + 5 * 60000 },
      lastCheck: '2025-01-15T10:30:00.000Z',
    });
    const sync = () => ({
      mutedRepos: ['octo/muted'],
      snoozedRepos: [{ repo: 'octo/snoozed', expiresAt: Date.now() + 60000 }],
      pinnedRepos: ['octo/one'],
    });

    test.each([[true], [false]])(
      'hides muted and snoozed repositories but never deletes them, online: %s',
      async (onLine) => {
        await start({ local: local(), sync: sync() });
        const before = storage.local.read();
        navigator.onLine = onLine;
        const render = jest.fn();
        await loadActivities(render);

        expect(render).toHaveBeenCalled();
        expect(stateManager.getFilteredActivities().map(({ id }) => id)).toEqual(['shown']);
        expect(useState().pinnedRepos).toEqual(['octo/one']);
        expect(useState().collapsedRepos).toEqual(new Set(['octo/one']));
        expect(storage.local.read()).toEqual(before);
        expect(storage.local.set).not.toHaveBeenCalled();
      }
    );

    test('shows a repository again after its snooze', async () => {
      await start({ local: local(), sync: sync() });
      await loadActivities(jest.fn());
      await storage.sync.set({ snoozedRepos: [] });
      await loadActivities(jest.fn());

      expect(stateManager.getFilteredActivities().map(({ id }) => id)).toEqual(['snoozed', 'shown']);
    });

    test('says that it is offline, without an old error on top', async () => {
      await start({ local: { ...local(), lastError: { message: 'old', timestamp: Date.now() } } });
      navigator.onLine = false;
      await loadActivities(jest.fn());

      expect(byId('errorMessage').textContent).toContain("You're offline");
    });

    test('shows the last error, requests left and time', async () => {
      allowUnexpectedConsole('error');
      await start({
        local: { ...local(), lastError: { message: 'GitHub rate limit exceeded.', timestamp: Date.now() } },
      });
      await loadActivities(jest.fn());

      expect(byId('errorMessage').classList.contains('hidden')).toBe(false);
      expect(byId('errorMessage').textContent).not.toBe('');
      expect(byId('rateLimitInfo').textContent).toBe('500 of 5000 GitHub requests left, resets in 5m');
      expect(byId('lastUpdated').textContent).toMatch(/^Updated \d{1,2}:\d{2}/);
    });

    test('keeps the feed on screen while it refreshes', async () => {
      byId('activityList').innerHTML = '<div>Existing feed</div>';
      await loadActivities(jest.fn(), { skipLoadingIndicator: true });
      expect(byId('activityList').innerHTML).toBe('<div>Existing feed</div>');

      const loading = loadActivities(jest.fn());
      expect(byId('activityList').textContent).toBe('Loading...');
      await loading;
    });

    test('says so when the feed cannot be read', async () => {
      allowUnexpectedConsole('error');
      storage.local.get.mockRejectedValueOnce(new Error('disk error'));
      await loadActivities(jest.fn());

      expect(byId('activityList').textContent).toBe('Unable to load activities');
      expect(byId('errorMessage').textContent).not.toBe('');
    });
  });

  describe('refreshing', () => {
    test('checks GitHub, then reloads and stops spinning', async () => {
      jest.useFakeTimers();
      const load = jest.fn().mockResolvedValue();
      const refresh = handleRefresh(load);
      expect(byId('refreshBtn').disabled).toBe(true);

      await jest.advanceTimersByTimeAsync(499);
      expect(byId('refreshBtn').classList.contains('spinning')).toBe(true);
      await jest.advanceTimersByTimeAsync(1);
      await refresh;

      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'checkNow' });
      expect(load).toHaveBeenCalledWith({ skipLoadingIndicator: true });
      expect(byId('refreshBtn').disabled).toBe(false);
      expect(byId('refreshBtn').className).toBe('refresh-complete');
      await jest.advanceTimersByTimeAsync(400);
      expect(byId('refreshBtn').className).toBe('');
    });

    test('says so and restores the button when it fails', async () => {
      allowUnexpectedConsole('error');
      jest.useFakeTimers();
      chrome.runtime.sendMessage.mockRejectedValue(new Error('refresh failed'));
      const load = jest.fn();
      const refresh = handleRefresh(load);
      await jest.advanceTimersByTimeAsync(500);
      await refresh;

      expect(load).not.toHaveBeenCalled();
      expect(byId('errorMessage').textContent).not.toBe('');
      expect(byId('refreshBtn').disabled).toBe(false);
      expect(byId('refreshBtn').className).toBe('');
    });

    test('does not ask GitHub while offline', async () => {
      allowUnexpectedConsole('error');
      navigator.onLine = false;
      await handleRefresh(jest.fn());

      expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
      expect(byId('errorMessage').textContent).not.toBe('');
    });
  });

  describe('last check', () => {
    test('shows when it was', async () => {
      await start({ local: { lastCheck: '2025-01-15T11:45:00.000Z' } });
      await updateLastUpdated();

      expect(byId('lastUpdated').textContent).toMatch(/^Updated \d{1,2}:45/);
    });

    test('says when there was none', async () => {
      await updateLastUpdated();

      expect(byId('lastUpdated').textContent).toBe('Never updated');
    });
  });

  test('hides the requests left while there are plenty', () => {
    updateRateLimit({ remaining: 5000, limit: 5000 });

    expect(byId('rateLimitInfo').classList.contains('hidden')).toBe(true);
  });

  test('does not show an old error', () => {
    showStoredError({ message: 'stale', timestamp: Date.now() - 61000 });

    expect(byId('errorMessage').textContent).toBe('');
  });
});

import { readFileSync } from 'node:fs';
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

import '../../../background.js';
import { getAuthSession, setAuthSession } from '../../../shared/storage-helpers.js';
import { createResponse } from '../../support/fake-github.js';
import { useFakeStorage } from '../../support/fake-storage.js';

// The real page with real storage and the real service worker behind it
const optionsHtml = readFileSync('options/options.html', 'utf8').replace(/<!DOCTYPE html>/, '');
const onMessage = chrome.runtime.onMessage.addListener.mock.calls[0][0];
const byId = (id) => document.getElementById(id);
const watch = (fullName) => ({ fullName, addedAt: '2026-01-01T00:00:00.000Z' });
const names = (repos) => repos.map(({ fullName }) => fullName);

let storage;
let page;
let github;

async function openSettings({ local = {}, sync = {} } = {}) {
  storage = useFakeStorage({ local, sync });
  await loadPage();
}

async function loadPage() {
  document.documentElement.innerHTML = optionsHtml;
  history.replaceState(null, '', '/options/options.html');
  const listeners = [];
  const addListener = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'DOMContentLoaded') listeners.push(listener);
  });
  vi.resetModules();
  page = await import('../../../options/options.js');
  addListener.mockRestore();
  await Promise.all(listeners.map((listener) => listener()));
}

function change(id, value) {
  const input = byId(id);
  if (input.type === 'checkbox' || input.type === 'radio') {
    input.checked = value;
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

const getLocal = (key) => storage.local.read()[key];
const getSync = (key) => storage.sync.read()[key];
const getToasts = () => byId('toastContainer').textContent;
const answer = (body) => createResponse({ body });

beforeEach(() => {
  localStorage.clear();
  window.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  navigator.clipboard = { writeText: vi.fn(async () => undefined) };
  global.confirm = vi.fn(() => true);
  chrome.runtime.sendMessage.mockImplementation(
    (message) => new Promise((resolve) => onMessage(message, {}, resolve))
  );
  chrome.runtime.getURL = (path) => path;
  chrome.runtime.getManifest = () => ({ version: '1.3.0' });
  chrome.tabs.create = vi.fn();
  chrome.alarms.clear.mockImplementation((_name, callback) => callback());
  chrome.alarms.create.mockImplementation((_name, _options, callback) => callback());
  github = {};
  global.fetch = vi.fn(async (url) => {
    const [, route] = Object.entries(github).find(([part]) => url.includes(part)) ?? [];
    if (route) return typeof route === 'function' ? route(url) : route;
    const fullName = url.match(/\/repos\/([^/]+\/[^/?]+)$/)?.[1];
    return answer(
      fullName
        ? { full_name: fullName, name: fullName.split('/')[1], owner: { login: fullName.split('/')[0] } }
        : {}
    );
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('settings page, watch list', () => {
  test('keeps a repository that another page added after this one opened', async () => {
    await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    await storage.local.set({ watchedRepos: [watch('octo/one'), watch('octo/elsewhere')] });

    byId('repoInput').value = 'octo/two';
    byId('addRepoBtn').click();
    await vi.waitFor(() =>
      expect(names(getLocal('watchedRepos'))).toEqual(['octo/one', 'octo/elsewhere', 'octo/two'])
    );
    await vi.waitFor(() =>
      expect(names(page.state.watchedRepos)).toEqual(['octo/one', 'octo/elsewhere', 'octo/two'])
    );
    expect(getToasts()).toContain('Added octo/two');
  });

  test('shows repositories that another page adds', async () => {
    await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    await storage.local.set({ watchedRepos: [watch('octo/one'), watch('octo/elsewhere')] });

    await vi.waitFor(() => expect(byId('repoList').textContent).toContain('elsewhere'));
  });

  test('works without a GitHub connection', async () => {
    await openSettings();
    byId('repoInput').value = 'https://github.com/octo/one';
    byId('addRepoBtn').click();

    await vi.waitFor(() => expect(names(getLocal('watchedRepos'))).toEqual(['octo/one']));
    expect(getLocal('watchedRepos')[0].addedAt).toEqual(expect.any(String));
  });

  test('says when another page took the last place', async () => {
    const full = Array.from({ length: 50 }, (_, index) => watch(`octo/repo${index}`));
    await openSettings({ local: { watchedRepos: full.slice(0, 49) } });
    github['/repos/octo/two'] = async () => {
      await storage.local.set({ watchedRepos: full });
      return answer({ full_name: 'octo/two', name: 'two', owner: { login: 'octo' } });
    };
    byId('repoInput').value = 'octo/two';
    byId('addRepoBtn').click();

    await vi.waitFor(() => expect(byId('repoError').textContent).toContain('Maximum of 50 repositories'));
    expect(getLocal('watchedRepos')).toHaveLength(50);
  });

  test('removes one repository with its activity, and nothing else', async () => {
    await openSettings({
      local: {
        watchedRepos: [watch('octo/one'), watch('octo/two')],
        activities: [
          { id: 'a', repo: 'octo/one', type: 'pr' },
          { id: 'b', repo: 'octo/two', type: 'pr' },
        ],
        readItems: ['a', 'b'],
      },
    });
    await storage.local.set({
      watchedRepos: [watch('octo/one'), watch('octo/two'), watch('octo/elsewhere')],
    });
    await page.removeRepo('octo/one');

    expect(names(getLocal('watchedRepos'))).toEqual(['octo/two', 'octo/elsewhere']);
    await vi.waitFor(() => expect(getLocal('activities').map(({ id }) => id)).toEqual(['b']));
    expect(getLocal('readItems')).toEqual(['b']);
  });

  test('keeps showing a repository that could not be removed', async () => {
    allowUnexpectedConsole('error');
    await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    storage.local.onSet = () => {
      throw new Error('disk error');
    };
    await page.removeRepo('octo/one');

    expect(names(page.state.watchedRepos)).toEqual(['octo/one']);
    expect(getToasts()).toContain('Failed to remove octo/one');
  });
});

describe('settings page, preferences', () => {
  test('opens with the saved theme', async () => {
    await openSettings({ sync: { theme: 'dark', colorTheme: 'graphite' } });

    expect(byId('theme-dark').checked).toBe(true);
    expect(byId('color-graphite').checked).toBe(true);
    expect(document.documentElement.getAttribute('data-color-theme')).toBe('graphite');
  });

  test.each([
    ['theme-light', true, 'theme', 'light'],
    ['color-sand', true, 'colorTheme', 'sand'],
    ['interval-30', true, 'checkInterval', 30],
    ['snooze-4', true, 'snoozeHours', 4],
    ['markReadOnSnooze', true, 'markReadOnSnooze', true],
    ['allowUnlimitedRepos', true, 'allowUnlimitedRepos', true],
    ['itemExpiryEnabled', true, 'itemExpiryHours', 24],
  ])('%s saves only that setting', async (id, value, key, saved) => {
    await openSettings({ sync: { mutedRepos: ['octo/muted'] } });
    change(id, value);

    await vi.waitFor(() => expect(storage.sync.read()).toEqual({ mutedRepos: ['octo/muted'], [key]: saved }));
  });

  test('uses a new check interval right away', async () => {
    await openSettings();
    change('interval-30', true);

    await vi.waitFor(() =>
      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 30 },
        expect.any(Function)
      )
    );
  });

  test('keeps the hours between 1 and 168', async () => {
    await openSettings({ sync: { itemExpiryHours: 24 } });
    change('itemExpiryHours', '999');
    await vi.waitFor(() => expect(getSync('itemExpiryHours')).toBe(168));
    expect(byId('itemExpiryHours').value).toBe('168');

    change('itemExpiryHours', '0');
    await vi.waitFor(() => expect(getSync('itemExpiryHours')).toBe(1));
    change('itemExpiryEnabled', false);
    await vi.waitFor(() => expect(getSync('itemExpiryHours')).toBeNull());
  });

  test('changing one type keeps what another computer chose for the others', async () => {
    const all = { prs: true, issues: true, releases: true };
    await openSettings({ sync: { filters: all, notifications: all } });
    await storage.sync.set({
      filters: { ...all, releases: false },
      notifications: { ...all, issues: false, releases: false },
    });
    change('filterPrs', false);

    await vi.waitFor(() =>
      expect(storage.sync.read()).toEqual({
        filters: { prs: false, issues: true, releases: false },
        notifications: { prs: false, issues: false, releases: false },
      })
    );
    expect(byId('notifyPrs').checked).toBe(false);
    expect(byId('notifyPrs').disabled).toBe(true);
  });
});

describe('settings page, activity switches', () => {
  test('follow choices made in setup while the page is open', async () => {
    await openSettings();
    expect(byId('notifyIssues').checked).toBe(true);

    await storage.sync.set({
      filters: { prs: true, issues: true, releases: false },
      notifications: { prs: true, issues: false, releases: false },
    });

    await vi.waitFor(() => expect(byId('notifyIssues').checked).toBe(false));
    expect(byId('notifyPrs').checked).toBe(true);
    expect(byId('filterReleases').checked).toBe(false);
    expect(byId('notifyReleases').disabled).toBe(true);
  });
});

describe('settings page, repository switches', () => {
  test('muting and pinning keep changes from another page', async () => {
    await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    await storage.sync.set({ mutedRepos: ['octo/elsewhere'], pinnedRepos: ['octo/elsewhere'] });
    byId('repoList').querySelector('.mute-btn').click();
    await vi.waitFor(() => expect(getSync('mutedRepos')).toEqual(['octo/elsewhere', 'octo/one']));
    byId('repoList').querySelector('.pin-btn').click();
    await vi.waitFor(() => expect(getSync('pinnedRepos')).toEqual(['octo/elsewhere', 'octo/one']));
  });

  test('ends exactly the snooze that was clicked', async () => {
    const snooze = (repo) => ({ repo, expiresAt: Date.now() + 3600000 });
    const snoozedRepos = [snooze('octo/one'), snooze('octo/two'), snooze('octo/three')];
    await openSettings({ sync: { snoozedRepos } });
    byId('snoozedReposList').querySelector('[data-repo="octo/two"]').click();

    await vi.waitFor(() => expect(getSync('snoozedRepos')).toEqual([snoozedRepos[0], snoozedRepos[2]]));
    await vi.waitFor(() => expect(byId('snoozedReposList').textContent).not.toContain('octo/two'));
    expect(byId('snoozedReposList').textContent).toContain('octo/one');
  });
});

describe('settings page, clearing data', () => {
  const local = () => ({
    watchedRepos: [watch('octo/one')],
    activities: [{ id: 'a', repo: 'octo/one', type: 'pr' }],
    readItems: ['a'],
    collapsedRepos: ['octo/one'],
  });

  test('clearing the cache keeps repositories and settings', async () => {
    await openSettings({ local: local(), sync: { theme: 'light' } });
    byId('clearCacheBtn').click();

    await vi.waitFor(() => expect(getLocal('activities')).toEqual([]));
    expect(getLocal('readItems')).toEqual([]);
    expect(names(getLocal('watchedRepos'))).toEqual(['octo/one']);
    expect(storage.sync.read()).toEqual({ theme: 'light' });
  });

  test('clearing all data asks first, then keeps repositories, settings and the sign-in', async () => {
    await openSettings({ local: local(), sync: { theme: 'light' } });
    await setAuthSession({ accessToken: 'gho_old', username: 'octocat' });
    confirm.mockReturnValueOnce(false);
    await page.clearAllData();
    expect(getLocal('activities')).toHaveLength(1);

    await page.clearAllData();
    expect(getLocal('activities') ?? []).toEqual([]);
    expect(names(getLocal('watchedRepos'))).toEqual(['octo/one']);
    expect(storage.sync.read()).toEqual({ theme: 'light' });
    expect((await getAuthSession()).accessToken).toBe('gho_old');
  });

  test('resetting asks first, then clears everything', async () => {
    await openSettings({ local: local(), sync: { theme: 'light' } });
    confirm.mockReturnValueOnce(false);
    await page.resetSettings();
    expect(names(getLocal('watchedRepos'))).toEqual(['octo/one']);

    await page.resetSettings();
    expect(storage.local.read()).toEqual({});
    expect(storage.sync.read()).toEqual({});
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'updateInterval', interval: 15 });
  });
});

import { jest, describe, test, beforeEach, afterEach, expect } from '@jest/globals';

import '../background.js';
import { setAuthSession } from '../shared/storage-helpers.js';
import { useFakeStorage } from './fake-storage.js';
import {
  createIssue,
  createPullRequest,
  createRelease,
  getRequestedPaths,
  mockGitHub,
} from './fake-github.js';
import { waitFor } from './wait-for.js';

// Everything here goes through the listeners that Chrome calls
const onAlarm = chrome.alarms.onAlarm.addListener.mock.calls[0][0];
const onMessage = chrome.runtime.onMessage.addListener.mock.calls[0][0];
const onInstalled = chrome.runtime.onInstalled.addListener.mock.calls[0][0];
const onStartup = chrome.runtime.onStartup.addListener.mock.calls[0][0];
const onStorageChanged = chrome.storage.onChanged.addListener.mock.calls[0][0];

const NOW = Date.parse('2026-06-01T12:00:00Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const watch = (fullName, addedAt = ago(24 * 30 * HOUR)) => ({ fullName, addedAt });
const activity = (id, repo = 'octo/one', createdAt = ago(HOUR)) => ({
  id,
  repo,
  createdAt,
  type: 'issue',
  title: id,
  url: `https://github.com/${repo}/issues/1`,
});
const everything = (from, seen = []) =>
  Object.fromEntries(['prs', 'issues', 'releases'].map((type) => [type, { from, seen }]));

let storage;

function start({ local = {}, sync = {} } = {}) {
  storage = useFakeStorage({ local: { watchedRepos: [watch('octo/one')], ...local }, sync });
  storage.onChanged.addListener(onStorageChanged);
  return storage;
}

function send(message) {
  return new Promise((resolve) => onMessage(message, {}, resolve));
}

const check = () => send({ action: 'checkNow' });
const getStoredIds = () => (storage.local.read().activities ?? []).map(({ id }) => id);
const getBadge = () => chrome.action.setBadgeText.mock.calls.at(-1)?.[0].text;
const passTime = (ms) => jest.setSystemTime(Date.now() + ms);

describe('checking GitHub for new activity', () => {
  beforeEach(() => {
    // Only the clock is fake, so promises and timeouts keep working
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'hrtime',
        'performance',
      ],
    });
    navigator.onLine = true;
    chrome.alarms.clear.mockImplementation((_name, callback) => callback());
    chrome.alarms.create.mockImplementation((_name, _info, callback) => callback());
    mockGitHub();
    start();
  });

  afterEach(() => {
    jest.useRealTimers();
    navigator.onLine = true;
  });

  describe('when it runs', () => {
    test('the alarm finds and saves new activity', async () => {
      mockGitHub([['octo/one/issues', { body: [createIssue('octo/one', 7, ago(5 * MINUTE))] }]]);
      onAlarm({ name: 'checkGitHub' });

      await waitFor(() => expect(getStoredIds()).toEqual(['issue-octo/one-7']));
    });

    test('other alarms are ignored', async () => {
      onAlarm({ name: 'somethingElse' });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(fetch).not.toHaveBeenCalled();
    });

    test('starting Chrome sets the chosen interval and checks right away', async () => {
      start({ sync: { checkInterval: 60 } });
      await onStartup();

      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 60 },
        expect.any(Function)
      );
      expect(getRequestedPaths()).toContain('octo/one/issues');
    });

    test('checks still run when the cleanup after an update fails', async () => {
      allowUnexpectedConsole('error');
      storage.local.onSet = (items) => {
        if (Object.keys(items).length === 0) throw new Error('disk error');
      };
      await onInstalled({ reason: 'update' });

      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 15 },
        expect.any(Function)
      );
    });

    test('asking twice at once checks and notifies once', async () => {
      mockGitHub([['/issues', { body: [createIssue('octo/one', 7, ago(5 * MINUTE))] }]]);
      await Promise.all([check(), check()]);

      expect(getRequestedPaths()).toEqual(['octo/one/pulls', 'octo/one/issues', 'octo/one/releases']);
      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
      expect(getStoredIds()).toEqual(['issue-octo/one-7']);
    });

    test('asking during a check covers a repository that was just added', async () => {
      let isFirst = true;
      mockGitHub([
        [
          'octo/one/pulls',
          async () => {
            if (isFirst) {
              isFirst = false;
              await storage.local.set({ watchedRepos: [watch('octo/one'), watch('octo/two')] });
              answers.push(check(), check());
            }
            return {};
          },
        ],
      ]);
      const answers = [];
      onAlarm({ name: 'checkGitHub' });
      await waitFor(() => expect(answers).toHaveLength(2));
      await Promise.all(answers);

      const count = (path) => getRequestedPaths().filter((requested) => requested === path).length;
      expect(count('octo/two/pulls')).toBe(1);
      expect(count('octo/one/pulls')).toBe(2);
    });

    test('keeps the worker running while it waits for GitHub', async () => {
      jest.useRealTimers();
      jest.useFakeTimers({ now: NOW });
      let answer;
      mockGitHub([
        [
          '',
          () =>
            new Promise((resolve) => {
              answer = () => resolve({});
            }),
        ],
      ]);
      const isDone = jest.fn();
      check().then(isDone);

      // Chrome stops it after 30 seconds without a call
      await jest.advanceTimersByTimeAsync(65 * 1000);
      expect(chrome.runtime.getPlatformInfo).toHaveBeenCalledTimes(3);

      for (let type = 0; type < 3; type++) {
        answer();
        await jest.advanceTimersByTimeAsync(10);
      }
      expect(isDone).toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(5 * MINUTE);
      expect(chrome.runtime.getPlatformInfo).toHaveBeenCalledTimes(3);
    });

    test('a finished check does not block the next one', async () => {
      await check();
      await check();

      expect(fetch).toHaveBeenCalledTimes(6);
    });

    test('does nothing without repositories', async () => {
      allowUnexpectedConsole('warn');
      start({ local: { watchedRepos: [] } });
      await check();

      expect(fetch).not.toHaveBeenCalled();
    });

    test('public repositories are checked without a GitHub connection', async () => {
      await check();

      expect(fetch.mock.calls[0][1].headers).toEqual({ Accept: 'application/vnd.github.v3+json' });
    });

    test('every request can time out and gets a fresh answer', async () => {
      await check();

      expect(fetch.mock.calls.every(([, options]) => options.signal instanceof AbortSignal)).toBe(true);
      expect(fetch.mock.calls.every(([, options]) => options.cache === 'no-cache')).toBe(true);
    });
  });

  describe('what counts as new', () => {
    test('only what happened since the last check', async () => {
      start({ local: { watchedRepos: [watch('octo/one', ago(24 * HOUR))], lastCheck: ago(10 * MINUTE) } });
      mockGitHub([
        [
          '/issues',
          {
            body: [createIssue('octo/one', 2, ago(5 * MINUTE)), createIssue('octo/one', 1, ago(20 * MINUTE))],
          },
        ],
      ]);
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/one-2']);
    });

    test('only what happened after the repository was added', async () => {
      start({ local: { watchedRepos: [watch('octo/one', ago(HOUR))], lastCheck: ago(3 * HOUR) } });
      mockGitHub([
        [
          '/issues',
          {
            body: [createIssue('octo/one', 2, ago(HOUR / 2)), createIssue('octo/one', 1, ago(2 * HOUR))],
          },
        ],
      ]);
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/one-2']);
    });

    // Import, another computer and the switch all change only this list
    test.each([
      ['a repository was muted', { mutedRepos: ['octo/one'] }, { mutedRepos: [] }],
      [
        'every type was turned off',
        { filters: { prs: false, issues: false, releases: false } },
        { filters: { prs: true, issues: true, releases: true } },
      ],
    ])('not what happened while %s', async (_name, off, on) => {
      const issues = [];
      mockGitHub([
        ['/issues', () => ({ body: [...issues].reverse(), headers: { Date: new Date().toUTCString() } })],
      ]);
      await check();
      await storage.sync.set(off);
      for (let day = 1; day <= 5; day++) {
        issues.push(createIssue('octo/one', day, ago(-HOUR)));
        passTime(24 * HOUR);
        await check();
      }
      await storage.sync.set(on);
      passTime(10 * MINUTE);
      issues.push(createIssue('octo/one', 6, ago(MINUTE)));
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/one-6']);
    });

    test('not what happened while a repository was muted, even when the other one is gone', async () => {
      allowUnexpectedConsole('warn');
      start({
        local: { watchedRepos: [watch('octo/one'), watch('octo/gone')], lastCheck: ago(HOUR) },
        sync: { mutedRepos: ['octo/one'] },
      });
      mockGitHub([
        ['octo/gone/', { status: 404 }],
        ['octo/one/issues', { body: [createIssue('octo/one', 1, ago(MINUTE))] }],
      ]);
      passTime(HOUR);
      await check();
      await storage.sync.set({ mutedRepos: [] });
      await check();

      expect(getStoredIds()).toEqual([]);
    });

    test('a release counts from when it was published, not created', async () => {
      start({ local: { lastCheck: ago(HOUR) } });
      mockGitHub([
        [
          '/releases',
          {
            body: [createRelease('octo/one', 3, ago(MINUTE), { created_at: ago(500 * HOUR) })],
          },
        ],
      ]);
      await check();

      expect(getStoredIds()).toEqual(['release-octo/one-3']);
    });

    test('a draft release does not count', async () => {
      mockGitHub([
        ['/releases', { body: [createRelease('octo/one', 3, null, { created_at: ago(MINUTE) })] }],
      ]);
      await check();

      expect(getStoredIds()).toEqual([]);
    });

    test('a pull request is not an issue too', async () => {
      const pullRequest = createPullRequest('octo/one', 5, ago(MINUTE));
      mockGitHub([
        ['/pulls', { body: [pullRequest] }],
        [
          '/issues',
          { body: [{ ...pullRequest, pull_request: {} }, createIssue('octo/one', 4, ago(MINUTE))] },
        ],
      ]);
      await check();

      expect(getStoredIds().sort()).toEqual(['issue-octo/one-4', 'pr-octo/one-5']);
    });

    test('turned off types are not requested', async () => {
      start({ sync: { filters: { prs: true, issues: false, releases: false } } });
      await check();

      expect(getRequestedPaths()).toEqual(['octo/one/pulls']);
    });

    test('all repositories are used, newest activity first', async () => {
      start({ local: { watchedRepos: [watch('octo/quiet'), watch('octo/one'), watch('octo/two')] } });
      mockGitHub([
        ['octo/one/issues', { body: [createIssue('octo/one', 1, ago(HOUR))] }],
        ['octo/two/issues', { body: [createIssue('octo/two', 2, ago(MINUTE))] }],
      ]);
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/two-2', 'issue-octo/one-1']);
    });

    test('activity already in the feed is not announced again', async () => {
      start({ local: { lastCheck: ago(HOUR), activities: [activity('release-octo/one-1')] } });
      mockGitHub([
        [
          '/releases',
          {
            body: [createRelease('octo/one', 2, ago(MINUTE)), createRelease('octo/one', 1, ago(2 * MINUTE))],
          },
        ],
      ]);
      await check();

      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
      expect(chrome.notifications.create).toHaveBeenCalledWith(
        'https://github.com/octo/one/releases/tag/v2',
        expect.objectContaining({ message: '1 new release' })
      );
    });
  });

  describe('not missing anything', () => {
    test('waits for the network and then catches up', async () => {
      start({ local: { lastCheck: ago(8 * HOUR) } });
      const before = storage.local.read();
      navigator.onLine = false;
      await check();
      expect(fetch).not.toHaveBeenCalled();
      expect(storage.local.read()).toEqual(before);

      navigator.onLine = true;
      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(3 * HOUR))] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
    });

    test('catches up after GitHub could not be reached', async () => {
      allowUnexpectedConsole('warn');
      start({ local: { lastCheck: ago(8 * HOUR) } });
      mockGitHub([['', new TypeError('Failed to fetch')]]);
      await check();
      expect(storage.local.read().lastError.message).toMatch('Network connection error');
      expect(storage.local.read().lastCheck).toBe(ago(8 * HOUR));

      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(3 * HOUR))] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
      expect(storage.local.read().lastError).toBeNull();
    });

    test('keeps the starting point of a first check that failed', async () => {
      allowUnexpectedConsole('warn');
      mockGitHub([['', { status: 502 }]]);
      await check();
      passTime(30 * HOUR);

      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(40 * HOUR))] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
    });

    test('one failing type holds back only itself', async () => {
      allowUnexpectedConsole('warn');
      start({ local: { lastCheck: ago(8 * HOUR) } });
      mockGitHub([
        ['/pulls', { status: 503 }],
        ['/issues', { body: [createIssue('octo/one', 2, ago(HOUR))] }],
        ['/releases', { body: [createRelease('octo/one', 3, ago(HOUR))] }],
      ]);
      await check();
      expect(getStoredIds().sort()).toEqual(['issue-octo/one-2', 'release-octo/one-3']);
      expect(storage.local.read().lastError).toMatchObject({ repo: 'octo/one' });

      passTime(15 * MINUTE);
      mockGitHub([['/pulls', { body: [createPullRequest('octo/one', 1, ago(5 * HOUR))] }]]);
      await check();
      expect(getStoredIds()).toContain('pr-octo/one-1');
    });

    test('finds what appears while a slow check is running', async () => {
      start({ local: { watchedRepos: [watch('octo/one'), watch('octo/slow')] } });
      let bornAt;
      mockGitHub([
        [
          'octo/slow/pulls',
          async () => {
            await waitFor(() => expect(getRequestedPaths()).toContain('octo/one/releases'));
            bornAt = new Date(Date.now() + 1000).toISOString();
            passTime(10 * MINUTE);
            return {};
          },
        ],
      ]);
      await check();

      mockGitHub([['octo/one/issues', { body: [createIssue('octo/one', 1, bornAt)] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
    });

    test('keeps what came in before a repository was muted by mistake', async () => {
      await check();
      passTime(10 * MINUTE);
      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(5 * MINUTE))] }]]);
      await storage.sync.set({ mutedRepos: ['octo/one'] });
      await storage.sync.set({ mutedRepos: [] });
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
    });

    test('keeps what a check found while a repository was muted by mistake', async () => {
      await check();
      passTime(10 * MINUTE);
      mockGitHub([
        [
          '/issues',
          async () => {
            await storage.sync.set({ mutedRepos: ['octo/one'] });
            return { body: [createIssue('octo/one', 1, new Date(NOW + 5 * MINUTE).toISOString())] };
          },
        ],
      ]);
      await check();
      expect(getStoredIds()).toEqual([]);

      await storage.sync.set({ mutedRepos: [] });
      mockGitHub([
        ['/issues', { body: [createIssue('octo/one', 1, new Date(NOW + 5 * MINUTE).toISOString())] }],
      ]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
    });

    test.each([
      ['ahead', 6 * HOUR],
      ['behind', -HOUR],
    ])('works after the clock was %s', async (_name, offset) => {
      const realTime = (ms) => new Date(NOW + ms).toISOString();
      const github = (time, ...items) =>
        mockGitHub([
          ['/issues', { body: items, headers: { Date: new Date(NOW + time).toUTCString() } }],
          ['', { headers: { Date: new Date(NOW + time).toUTCString() } }],
        ]);
      jest.setSystemTime(NOW + offset);
      start({ local: { watchedRepos: [watch('octo/one', ago(0))] } });
      github(0);
      await check();

      jest.setSystemTime(NOW + 15 * MINUTE);
      github(15 * MINUTE, createIssue('octo/one', 1, realTime(10 * MINUTE)));
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
    });

    test('does not bring back cleared items while the clock is behind', async () => {
      const issue = createIssue('octo/one', 1, new Date(NOW + 50 * MINUTE).toISOString());
      const github = (time) =>
        mockGitHub([
          [
            '',
            (url) => ({
              body: url.includes('/issues') ? [issue] : [],
              headers: { Date: new Date(time).toUTCString() },
            }),
          ],
        ]);
      github(NOW + HOUR);
      await check();
      await send({ action: 'markAsRead', id: 'issue-octo/one-1' });
      await send({ action: 'clearArchive' });

      for (let count = 1; count <= 6; count++) {
        passTime(15 * MINUTE);
        github(Date.now() + HOUR);
        await check();
        expect(getStoredIds()).toEqual([]);
      }
    });

    test('gives up when the connection drops halfway', async () => {
      allowUnexpectedConsole('warn');
      start({
        local: { watchedRepos: Array.from({ length: 30 }, (_, index) => watch(`octo/repo-${index}`)) },
      });
      let answers = 0;
      mockGitHub([
        [
          '',
          () => {
            answers += 1;
            return answers > 12 ? new TypeError('Failed to fetch') : {};
          },
        ],
      ]);
      await check();

      expect(fetch.mock.calls.length).toBeLessThan(25);
      expect(storage.local.read().lastError.message).toMatch('Network connection error');
    });

    test('goes on when single requests fail', async () => {
      allowUnexpectedConsole('warn');
      start({
        local: { watchedRepos: Array.from({ length: 30 }, (_, index) => watch(`octo/repo-${index}`)) },
      });
      mockGitHub(
        [0, 7, 14, 21, 28].map((index) => [`octo/repo-${index}/pulls`, new TypeError('Failed to fetch')])
      );
      await check();

      expect(fetch).toHaveBeenCalledTimes(90);
    });

    test('follows every page until it reaches known activity', async () => {
      start({ local: { lastCheck: ago(10 * HOUR) } });
      const next = { Link: '<https://api.github.com/next>; rel="next"' };
      const issues = (first, count, age) =>
        Array.from({ length: count }, (_, index) => createIssue('octo/one', first - index, ago(age)));
      mockGitHub([
        [
          'issues?state=open&sort=created&direction=desc&per_page=100&since=2026-06-01T02:00:00Z&page=2',
          { body: issues(200, 100, 2 * HOUR), headers: next },
        ],
        ['&page=3', { body: [...issues(100, 5, 3 * HOUR), ...issues(95, 5, 20 * HOUR)], headers: next }],
        ['/issues', { body: issues(300, 100, HOUR), headers: next }],
      ]);
      await check();

      expect(getStoredIds()).toHaveLength(205);
      expect(getRequestedPaths().filter((path) => path.endsWith('/issues'))).toHaveLength(3);
    });

    test('uses the clock of GitHub and looks back two minutes', async () => {
      mockGitHub([['', { headers: { Date: 'Mon, 01 Jun 2026 11:50:00 GMT' } }]]);
      await check();

      expect(storage.local.read().checkpoints).toEqual({
        'octo/one': everything('2026-06-01T11:48:00.000Z'),
      });
      expect(storage.local.read().lastCheck).toBe('2026-06-01T12:00:00.000Z');
    });

    test('does not find the same item again in those two minutes, even when it was cleared', async () => {
      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(MINUTE))] }]]);
      await check();
      await send({ action: 'markAsRead', id: 'issue-octo/one-1' });
      await send({ action: 'clearArchive' });
      chrome.notifications.create.mockClear();

      passTime(MINUTE / 2);
      await check();
      expect(getStoredIds()).toEqual([]);
      expect(chrome.notifications.create).not.toHaveBeenCalled();
    });

    test('a check on another computer changes nothing here', async () => {
      start({
        local: { checkpoints: { 'octo/one': everything(ago(5 * HOUR)) }, lastCheck: ago(5 * HOUR) },
        sync: { lastCheck: ago(10 * MINUTE) },
      });
      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(3 * HOUR))] }]]);
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
      expect(storage.sync.set).not.toHaveBeenCalled();
    });

    test('continues from the synced time that older versions saved', async () => {
      start({
        sync: { lastCheck: ago(50 * HOUR), unmutedRepos: [{ repo: 'octo/one', unmutedAt: ago(60 * HOUR) }] },
      });
      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(48 * HOUR))] }]]);
      await check();

      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
      // A computer that is new later on shouldn't start from there
      expect(storage.sync.read()).toEqual({});
    });

    test('a snoozed repository catches up when its snooze is over', async () => {
      start({
        local: { checkpoints: { 'octo/one': everything(ago(HOUR)) } },
        sync: { snoozedRepos: [{ repo: 'octo/one', expiresAt: NOW + 2 * HOUR }] },
      });
      await check();
      expect(fetch).not.toHaveBeenCalled();
      expect(storage.local.read().checkpoints).toEqual({ 'octo/one': everything(ago(HOUR)) });

      passTime(3 * HOUR);
      mockGitHub([['/issues', { body: [createIssue('octo/one', 1, ago(2 * HOUR))] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-1']);
      expect(storage.sync.read().snoozedRepos).toEqual([]);
    });

    test('checks the repository that waited longest first, six at a time', async () => {
      const names = Array.from({ length: 9 }, (_, index) => `octo/repo-${index}`);
      start({
        local: {
          watchedRepos: names.map((name) => watch(name)),
          checkpoints: Object.fromEntries(
            names.map((name, index) => [name, everything(ago((index + 1) * HOUR))])
          ),
        },
      });
      let running = 0;
      let mostRunning = 0;
      mockGitHub([
        [
          '',
          async () => {
            running += 1;
            mostRunning = Math.max(mostRunning, running);
            await new Promise((resolve) => setTimeout(resolve, 2));
            running -= 1;
            return {};
          },
        ],
      ]);
      await check();

      expect(getRequestedPaths()[0]).toBe('octo/repo-8/pulls');
      expect(mostRunning).toBe(6);
      expect(fetch).toHaveBeenCalledTimes(27);
    });

    test('forgets checkpoints of removed repositories and turned off types', async () => {
      start({
        local: { checkpoints: { 'octo/one': everything(ago(HOUR)), 'octo/gone': everything(ago(HOUR)) } },
        sync: { filters: { prs: true, issues: false, releases: true } },
      });
      await check();

      const { checkpoints } = storage.local.read();
      expect(Object.keys(checkpoints)).toEqual(['octo/one']);
      expect(Object.keys(checkpoints['octo/one'])).toEqual(['prs', 'releases']);
    });
  });

  describe('when GitHub limits requests', () => {
    beforeEach(() => {
      allowUnexpectedConsole('warn');
      start({ local: { watchedRepos: [watch('octo/one'), watch('octo/two')], lastCheck: ago(HOUR) } });
    });

    test.each([
      [
        'no requests left',
        {
          status: 403,
          headers: {
            'X-RateLimit-Remaining': 0,
            'X-RateLimit-Limit': 60,
            'X-RateLimit-Reset': (NOW + 20 * MINUTE) / 1000,
          },
        },
        20 * MINUTE,
      ],
      [
        'a time to wait, with requests left',
        { status: 403, headers: { 'X-RateLimit-Remaining': 4000, 'Retry-After': 300 } },
        5 * MINUTE,
      ],
      ['429 and nothing else', { status: 429 }, MINUTE],
      [
        'only a message',
        {
          status: 403,
          body: { message: 'You have exceeded a secondary rate limit.' },
          headers: { 'X-RateLimit-Remaining': 4000 },
        },
        MINUTE,
      ],
    ])('%s: waits, then finds what it missed', async (_name, answer, delay) => {
      mockGitHub([['', answer]]);
      await check();
      expect(storage.local.read().lastCheck).toBe(ago(HOUR));
      expect(storage.local.read().rateLimitPause).toEqual({ until: NOW + delay, failures: 1 });

      fetch.mockClear();
      passTime(delay - 1000);
      await check();
      expect(fetch).not.toHaveBeenCalled();

      passTime(2000);
      mockGitHub([['octo/two/issues', { body: [createIssue('octo/two', 1, ago(delay + 10 * MINUTE))] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/two-1']);
      expect(storage.local.read().rateLimitPause).toBeNull();
    });

    test('waits longer every time when GitHub does not say how long', async () => {
      mockGitHub([['', { status: 429 }]]);
      const waits = [];
      for (let attempt = 0; attempt < 8; attempt++) {
        await check();
        const { until } = storage.local.read().rateLimitPause;
        waits.push((until - Date.now()) / MINUTE);
        jest.setSystemTime(until);
      }

      expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
    });

    test('sends no more requests in the same check', async () => {
      start({
        local: { watchedRepos: Array.from({ length: 30 }, (_, index) => watch(`octo/repo-${index}`)) },
      });
      mockGitHub([['', { status: 429 }]]);
      await check();

      // Only the ones that were already on their way
      expect(fetch.mock.calls.length).toBeLessThanOrEqual(6);
    });

    test('missing permission is not a rate limit', async () => {
      mockGitHub([['octo/one/', { status: 403, body: { message: 'Resource not accessible' } }]]);
      await check();

      expect(getRequestedPaths()).toContain('octo/two/releases');
      expect(storage.local.read().rateLimitPause).toBeNull();
    });

    test('shows the requests that are left', async () => {
      mockGitHub([
        [
          '',
          {
            headers: {
              'X-RateLimit-Remaining': 4990,
              'X-RateLimit-Limit': 5000,
              'X-RateLimit-Reset': 1780320000,
            },
          },
        ],
      ]);
      await check();

      expect(storage.local.read().rateLimit).toEqual({ remaining: 4990, limit: 5000, reset: 1780320000000 });
    });
  });

  describe('explaining what went wrong', () => {
    const connected = { githubAuthSession: { accessToken: 'gho_test', username: 'octocat' } };

    test.each([
      [404, {}, {}, 'If it is private, connect GitHub with private repositories included'],
      [
        404,
        connected,
        { 'X-OAuth-Scopes': 'read:user' },
        'reconnect GitHub with private repositories included',
      ],
      [404, connected, { 'X-OAuth-Scopes': 'repo, read:user' }, 'Repository not found or access denied'],
      [401, connected, {}, 'GitHub sign-in expired or was revoked'],
      [403, {}, {}, 'Anonymous GitHub access hit the rate limit'],
      [403, connected, {}, 'Its organization may restrict outside apps'],
      [403, connected, { 'X-RateLimit-Remaining': 0 }, 'GitHub rate limit exceeded'],
      [500, connected, {}, 'Unable to fetch repository activity'],
    ])('explains a %i answer', async (status, local, headers, message) => {
      allowUnexpectedConsole('warn');
      start({ local });
      mockGitHub([['', { status, headers }]]);
      await check();

      expect(storage.local.read().lastError.message).toContain(message);
    });

    test('a problem with the connection comes before one with a repository', async () => {
      allowUnexpectedConsole('warn');
      start({ local: { ...connected, watchedRepos: [watch('octo/gone'), watch('octo/one')] } });
      mockGitHub([
        ['octo/gone/', { status: 404 }],
        ['octo/one/', { status: 401 }],
      ]);
      await check();

      expect(storage.local.read().lastError.message).toMatch('GitHub sign-in expired');
      expect(storage.local.read().lastError.repo).toBeUndefined();
      expect(storage.local.read().lastError.signInRejected).toBe(true);
    });

    test('a rejected sign-in stays rejected until GitHub accepts one', async () => {
      allowUnexpectedConsole('warn');
      const isRejected = () => storage.local.read().lastError?.signInRejected;
      start({ local: { ...connected } });
      mockGitHub([['', { status: 401 }]]);
      await check();
      expect(isRejected()).toBe(true);

      mockGitHub([['', new TypeError('Failed to fetch')]]);
      await check();
      expect(storage.local.read().lastError.message).toMatch('Network connection error');
      expect(isRejected()).toBe(true);

      mockGitHub([['', { status: 429, headers: { 'Retry-After': 60 } }]]);
      await check();
      expect(isRejected()).toBe(true);
      await check();
      expect(storage.local.read().lastError.message).toMatch('rate limit');
      expect(isRejected()).toBe(true);

      passTime(5 * MINUTE);
      mockGitHub([['/pulls', { status: 404 }]]);
      await check();
      expect(isRejected()).toBe(false);
    });

    test('an error from before the sign-in changed is not blamed on the new one', async () => {
      allowUnexpectedConsole('warn');
      start({ local: { ...connected } });
      mockGitHub([
        [
          '/pulls',
          async () => {
            await setAuthSession({ accessToken: 'gho_new', username: 'octocat' });
            return { status: 401 };
          },
        ],
      ]);
      await check();

      expect(storage.local.read().checkpoints).toBeDefined();
      expect(storage.local.read().lastError).toBeUndefined();
    });
  });

  describe('saving a check', () => {
    const newIssue = () => createIssue('octo/one', 9, ago(MINUTE));

    test('nothing moves forward and nobody is notified when saving fails', async () => {
      allowUnexpectedConsole('error');
      start({ local: { lastCheck: ago(HOUR) } });
      const before = storage.local.read();
      mockGitHub([['/issues', { body: [newIssue()] }]]);
      storage.local.onSet = () => {
        throw new Error('disk error');
      };
      await check();
      expect(storage.local.read()).toEqual(before);
      expect(chrome.notifications.create).not.toHaveBeenCalled();

      storage.local.onSet = null;
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-9']);
      expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
    });

    test.each([[50], [25]])('keeps the newest %i items when more do not fit', async (limit) => {
      allowUnexpectedConsole('warn');
      start({
        local: {
          lastCheck: ago(HOUR),
          activities: Array.from({ length: 80 }, (_, index) => activity(`old-${index}`)),
        },
      });
      mockGitHub([['/issues', { body: [newIssue()] }]]);
      storage.local.onSet = ({ activities = [] }) => {
        if (activities.length > limit) throw new Error('QUOTA_BYTES quota exceeded');
      };
      await check();

      expect(getStoredIds()).toEqual([
        'issue-octo/one-9',
        ...Array.from({ length: limit - 1 }, (_, index) => `old-${index}`),
      ]);
      expect(storage.local.read().checkpoints['octo/one']).toBeDefined();
    });

    test('keeps the newest 2000 items', async () => {
      start({
        local: {
          lastCheck: ago(HOUR),
          activities: Array.from({ length: 1999 }, (_, index) => activity(`old-${index}`)),
        },
      });
      mockGitHub([['/issues', { body: [newIssue(), createIssue('octo/one', 8, ago(2 * MINUTE))] }]]);
      await check();

      expect(getStoredIds()).toHaveLength(2000);
      expect(getStoredIds().slice(0, 2)).toEqual(['issue-octo/one-9', 'issue-octo/one-8']);
      expect(getStoredIds().at(-1)).toBe('old-1997');
    });

    test('keeps activity of muted and snoozed repositories', async () => {
      start({
        local: {
          watchedRepos: [watch('octo/one'), watch('octo/muted'), watch('octo/snoozed')],
          activities: [activity('muted-1', 'octo/muted'), activity('snoozed-1', 'octo/snoozed')],
        },
        sync: { mutedRepos: ['octo/muted'], snoozedRepos: [{ repo: 'octo/snoozed', expiresAt: NOW + HOUR }] },
      });
      mockGitHub([['octo/one/issues', { body: [newIssue()] }]]);
      await check();

      expect(getRequestedPaths().every((path) => path.startsWith('octo/one/'))).toBe(true);
      expect(getStoredIds()).toEqual(['issue-octo/one-9', 'muted-1', 'snoozed-1']);
    });

    // What people do while requests are still running
    function duringCheck(change) {
      mockGitHub([
        [
          'octo/one/issues',
          async () => {
            await change();
            return { body: [newIssue()] };
          },
        ],
      ]);
      return check();
    }

    test('a repository removed during the check stays gone', async () => {
      start({ local: { watchedRepos: [watch('octo/one'), watch('octo/two')] } });
      await duringCheck(() => storage.local.set({ watchedRepos: [watch('octo/two')] }));

      expect(getStoredIds()).toEqual([]);
      expect(Object.keys(storage.local.read().checkpoints)).toEqual(['octo/two']);
      expect(chrome.notifications.create).not.toHaveBeenCalled();
    });

    test('nothing is written after everything was reset during the check', async () => {
      await duringCheck(() => storage.local.clear());

      expect(storage.local.read()).toEqual({});
    });

    test('a repository snoozed during the check is found later', async () => {
      const snoozedRepos = [{ repo: 'octo/one', expiresAt: NOW + HOUR }];
      await duringCheck(() => storage.sync.set({ snoozedRepos }));
      expect(getStoredIds()).toEqual([]);

      passTime(2 * HOUR);
      mockGitHub([['octo/one/issues', { body: [createIssue('octo/one', 9, ago(2 * HOUR + MINUTE))] }]]);
      await check();
      expect(getStoredIds()).toEqual(['issue-octo/one-9']);
    });

    test('items marked as read during the check stay read', async () => {
      start({ local: { activities: [activity('old-1')], readItems: [] } });
      await duringCheck(() => send({ action: 'markAsRead', id: 'old-1' }));

      expect(getStoredIds()).toEqual(['issue-octo/one-9', 'old-1']);
      expect(storage.local.read().readItems).toEqual(['old-1']);
    });
  });

  describe('the badge', () => {
    const feed = [
      activity('a1'),
      activity('a2'),
      activity('muted-1', 'octo/muted'),
      activity('snoozed-1', 'octo/snoozed'),
    ];

    test('counts unread items after a check without anything new', async () => {
      start({ local: { activities: feed.slice(0, 2), readItems: ['a2'] } });
      await check();

      expect(getBadge()).toBe('1');
    });

    test('counts new items', async () => {
      mockGitHub([
        [
          '/issues',
          { body: [createIssue('octo/one', 1, ago(MINUTE)), createIssue('octo/one', 2, ago(MINUTE))] },
        ],
      ]);
      await check();

      expect(getBadge()).toBe('2');
    });

    test('is right again when Chrome starts offline', async () => {
      start({ local: { activities: feed.slice(0, 2) } });
      navigator.onLine = false;
      await onStartup();

      expect(getBadge()).toBe('2');
    });

    test('leaves out muted and snoozed repositories until they are back', async () => {
      start({
        local: { activities: feed },
        sync: { mutedRepos: ['octo/muted'], snoozedRepos: [{ repo: 'octo/snoozed', expiresAt: NOW + HOUR }] },
      });
      await check();
      expect(getBadge()).toBe('2');

      await storage.sync.set({ mutedRepos: [] });
      await waitFor(() => expect(getBadge()).toBe('3'));
    });

    test('leaves out items older than the chosen age', async () => {
      start({
        local: {
          activities: [activity('new', 'octo/one', ago(HOUR)), activity('old', 'octo/one', ago(30 * HOUR))],
        },
        sync: { itemExpiryHours: 24 },
      });
      await check();

      expect(getBadge()).toBe('1');
    });

    test('follows the feed right away and is empty when everything is read', async () => {
      start({ local: { activities: feed.slice(0, 1), readItems: [] } });
      await send({ action: 'markAsRead', id: 'a1' });

      await waitFor(() => expect(getBadge()).toBe(''));
    });

    test('ignores changes that do not affect it', async () => {
      await storage.local.set({ rateLimit: null });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(chrome.action.setBadgeText).not.toHaveBeenCalled();
    });
  });

  describe('changing the feed from the popup', () => {
    const feed = () => ({
      activities: [activity('a1'), activity('a2'), activity('b1', 'octo/two')],
      readItems: ['a2'],
    });
    const getReadItems = () => storage.local.read().readItems.sort();

    beforeEach(() => {
      start({ local: feed() });
    });

    test('marks one item as read and unread', async () => {
      await send({ action: 'markAsRead', id: 'a1' });
      expect(getReadItems()).toEqual(['a1', 'a2']);

      await send({ action: 'markAsUnread', id: 'a2' });
      expect(getReadItems()).toEqual(['a1']);
    });

    test('marks a list or a repository as read', async () => {
      await send({ action: 'markActivitiesAsRead', ids: ['b1'] });
      expect(getReadItems()).toEqual(['a2', 'b1']);

      await send({ action: 'markRepoAsRead', repo: 'octo/one' });
      expect(getReadItems()).toEqual(['a1', 'a2', 'b1']);
    });

    test('keeps every change when many arrive at once', async () => {
      await Promise.all([
        send({ action: 'markAsRead', id: 'a1' }),
        send({ action: 'markAsRead', id: 'b1' }),
        send({ action: 'markAsUnread', id: 'a2' }),
      ]);

      expect(getReadItems()).toEqual(['a1', 'b1']);
    });

    test('clearing the archive keeps unread items', async () => {
      await send({ action: 'clearArchive' });

      expect(getStoredIds()).toEqual(['a1', 'b1']);
      expect(getReadItems()).toEqual([]);
    });

    test('removes the data of one repository', async () => {
      await send({ action: 'removeRepoData', repo: 'octo/one' });

      expect(getStoredIds()).toEqual(['b1']);
    });

    test.each([
      [false, ['a2']],
      [true, ['a1', 'a2']],
    ])('snoozes for the chosen hours, with "mark as read" %s', async (markReadOnSnooze, readItems) => {
      start({ local: feed(), sync: { snoozeHours: 4, markReadOnSnooze } });
      await send({ action: 'snoozeRepo', repo: 'octo/one' });

      expect(storage.sync.read().snoozedRepos).toEqual([{ repo: 'octo/one', expiresAt: NOW + 4 * HOUR }]);
      expect(getReadItems()).toEqual(readItems);
      expect(getStoredIds()).toEqual(['a1', 'a2', 'b1']);
    });

    test.each([
      ['markAsRead', 'Missing id parameter'],
      ['markAsUnread', 'Missing id parameter'],
      ['markRepoAsRead', 'Missing repo parameter'],
      ['snoozeRepo', 'Missing repo parameter'],
      ['removeRepoData', 'Missing repo parameter'],
    ])('%s says what is missing', async (action, error) => {
      allowUnexpectedConsole('error');

      expect(await send({ action })).toEqual({ success: false, error });
    });

    test('says when a change could not be saved', async () => {
      allowUnexpectedConsole('error');
      storage.local.onSet = () => {
        throw new Error('disk error');
      };

      expect(await send({ action: 'markAsRead', id: 'a1' })).toMatchObject({ success: false });
    });
  });

  describe('updating from an older version', () => {
    const setup = (token) => ({
      currentStep: 4,
      completed: true,
      skippedSteps: [],
      data: { token, repos: ['x'] },
    });

    test('asks to reconnect after setup with a personal access token, and removes the copy', async () => {
      start({
        local: {
          onboarding_state: setup({ token: 'ghp_old', validated: true, username: 'octocat' }),
          activities_cache: { data: [] },
          readItems_cache: { data: [] },
        },
      });
      await onInstalled({ reason: 'update' });

      const local = storage.local.read();
      expect(local.reconnectNotice).toBe(true);
      expect(local.onboarding_state).toEqual(setup({}));
      expect(local).not.toHaveProperty('activities_cache');
      expect(local).not.toHaveProperty('readItems_cache');
    });

    test.each([
      ['connected through GitHub', { validated: true, username: 'octocat', authType: 'oauth_device' }],
      ['skipped the connection', { validated: false, skipped: true }],
      ['never got to that step', undefined],
    ])('says nothing to people who %s', async (_name, token) => {
      start({ local: { onboarding_state: setup(token) } });
      await onInstalled({ reason: 'update' });

      expect(storage.local.read().reconnectNotice).toBeUndefined();
      expect(storage.local.read().onboarding_state).toEqual(JSON.parse(JSON.stringify(setup(token))));
    });

    test('says nothing to people who already connected again', async () => {
      start({
        local: {
          onboarding_state: setup({ validated: true, username: 'octocat' }),
          githubAuthSession: { accessToken: 'gho_test', username: 'octocat' },
        },
      });
      await onInstalled({ reason: 'update' });

      expect(storage.local.read().reconnectNotice).toBeFalsy();
    });
  });
});

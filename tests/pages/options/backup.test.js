import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

import { byId, getNames, getToasts, openSettings, watch } from '../../support/settings-page.js';

const session = { accessToken: 'gho_secret', username: 'octocat', scopes: ['read:user'] };
const local = { watchedRepos: [watch('octo/one'), watch('octo/two')] };
const sync = {
  theme: 'light',
  checkInterval: 60,
  mutedRepos: ['octo/two'],
  filters: { prs: true, issues: false, releases: true },
};

let storage;

const waitForMessage = (message) => vi.waitFor(() => expect(getToasts()).toEqual([message]));
const getAlarms = () => chrome.alarms.create.mock.calls.map(([, { periodInMinutes }]) => periodInMinutes);

async function importFile(content) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  const input = byId('importFileInput');
  Object.defineProperty(input, 'files', { value: [{ text: async () => text }], configurable: true });
  Object.defineProperty(input, 'value', { value: 'settings.json', configurable: true, writable: true });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(getToasts()).toHaveLength(1));
  // The same file can be picked again
  expect(input.value).toBe('');
}

function expectNothingChanged() {
  expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
  expect(storage.sync.read()).toEqual(sync);
}

beforeEach(async () => {
  storage = await openSettings({ session, local, sync });
  // The page reloads 1.5 seconds after an import
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('exporting settings', () => {
  let exported;
  let link;

  beforeEach(() => {
    exported = [];
    global.Blob = vi.fn(function Blob([content]) {
      exported.push(JSON.parse(content));
    });
    URL.createObjectURL = vi.fn(() => 'blob:settings');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      link = this;
    });
  });

  test('saves the repositories and settings to a dated file', async () => {
    byId('exportBtn').click();
    await waitForMessage('Settings exported successfully');

    expect(exported[0].settings).toEqual(expect.objectContaining({ ...sync, snoozeHours: 1 }));
    expect(getNames(exported[0].settings.watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(link.download).toBe(`github-devwatch-settings-${new Date().toISOString().slice(0, 10)}.json`);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:settings');
  });

  test('never puts the GitHub sign-in in the file', async () => {
    byId('exportBtn').click();
    await waitForMessage('Settings exported successfully');

    expect(Object.keys(exported[0])).toEqual(['version', 'exportedAt', 'settings']);
    expect(JSON.stringify(exported)).not.toMatch(/gho_secret|octocat|githubAuthSession/);
  });

  test('a file can be imported again', async () => {
    byId('exportBtn').click();
    await waitForMessage('Settings exported successfully');
    storage = await openSettings();
    await importFile(exported[0]);

    expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(storage.sync.read()).toEqual(expect.objectContaining(sync));
  });

  test('says so when it fails', async () => {
    allowUnexpectedConsole('error');
    storage.sync.onGet = () => {
      throw new Error('disk error');
    };
    byId('exportBtn').click();

    await waitForMessage('Failed to export settings');
  });
});

describe('importing settings', () => {
  test('replaces what is in the file', async () => {
    const settings = {
      watchedRepos: ['octo/three', { fullName: 'octo/four' }],
      mutedRepos: ['octo/three'],
      pinnedRepos: ['octo/four'],
      filters: { prs: false, issues: true, releases: false },
      notifications: { prs: false, issues: false, releases: false },
      theme: 'dark',
      checkInterval: 30,
      snoozeHours: 4,
      snoozedRepos: [{ repo: 'octo/four', expiresAt: 1800000000000 }],
    };
    await importFile({ settings });

    const { watchedRepos, ...syncSettings } = settings;
    expect(watchedRepos).toHaveLength(2);
    expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/three', 'octo/four']);
    expect(storage.sync.read()).toEqual(syncSettings);
    expect(getAlarms()).toEqual([30]);
    expect(getToasts()).toEqual(['Settings imported successfully - reloading page...']);
  });

  test('leaves everything the file does not have as it is', async () => {
    await importFile({ settings: { snoozeHours: 4 } });

    expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(storage.sync.read()).toEqual({ ...sync, snoozeHours: 4 });
    expect(getAlarms()).toEqual([]);
  });

  test('empties the list only when the file has an empty list', async () => {
    await importFile({ settings: { watchedRepos: [] } });

    expect(storage.local.read().watchedRepos).toEqual([]);
    expect(storage.sync.read()).toEqual(sync);
  });

  test('skips one invalid name', async () => {
    await importFile({ settings: { watchedRepos: ['octo/three', 'nope'] } });

    expect(getToasts()).toEqual(['Settings imported. Skipped 1 invalid repository name.']);
  });

  test('opens the file picker', () => {
    const open = vi.spyOn(byId('importFileInput'), 'click').mockImplementation(() => {});
    byId('importBtn').click();

    expect(open).toHaveBeenCalledTimes(1);
  });

  test('says how many repositories it replaces before it does', async () => {
    confirm.mockImplementation(() => {
      expectNothingChanged();
      return false;
    });
    await importFile({ settings: { watchedRepos: ['octo/three'], theme: 'dark' } });

    expect(confirm.mock.calls[0][0]).toContain(
      'Your 2 watched repositories will be replaced with the 1 in this file.'
    );
    expectNothingChanged();
    expect(getToasts()).toEqual(['Import cancelled']);
  });

  test('says that repositories stay when the file has none', async () => {
    await importFile({ settings: { theme: 'dark' } });

    expect(confirm.mock.calls[0][0]).toContain('Your watched repositories stay the same');
  });

  test('skips invalid names and replaces invalid settings', async () => {
    await importFile({
      settings: {
        watchedRepos: ['octo/three', { fullName: 'octo/four' }, '../user', 'octo/..', 'octo/repo?x=1', null],
        checkInterval: 0.0001,
        theme: 'neon',
      },
    });

    expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/three', 'octo/four']);
    expect(storage.sync.read()).toEqual({ ...sync, checkInterval: 15, theme: 'dark' });
    expect(getToasts()).toEqual(['Settings imported. Skipped 4 invalid repository names.']);
  });

  test.each([
    ['text that is not JSON', 'not json', /not valid JSON/],
    ['another JSON file', { name: 'package', version: '1.0.0' }, 'This file has no DevWatch settings.'],
    ['null', null, 'This file has no DevWatch settings.'],
    ['a list', [], 'This file has no DevWatch settings.'],
    ['no settings', { settings: {} }, 'This file has no DevWatch settings.'],
    ['settings of another app', { settings: { fontSize: 12 } }, 'This file has no DevWatch settings.'],
    ['settings as text', { settings: 'dark' }, 'This file has no DevWatch settings.'],
    [
      'only invalid names',
      { settings: { watchedRepos: ['../user', 'nope'], theme: 'dark' } },
      'None of the repositories in this file have a valid name.',
    ],
  ])('rejects %s without asking or changing anything', async (_name, content, reason) => {
    allowUnexpectedConsole('error');
    await importFile(content);

    expect(confirm).not.toHaveBeenCalled();
    expectNothingChanged();
    expect(getToasts()[0]).toMatch(/^Failed to import settings: /);
    expect(getToasts()[0]).toMatch(reason);
  });

  test('puts the settings back when the repositories cannot be saved', async () => {
    allowUnexpectedConsole('error');
    storage.local.onSet = () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    await importFile({ settings: { watchedRepos: ['octo/three'], theme: 'dark', checkInterval: 5 } });

    expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(storage.sync.read()).toEqual(expect.objectContaining(sync));
    expect(getAlarms()).toEqual([]);
    expect(getToasts()[0]).toContain('Storage quota exceeded');
  });

  test('changes nothing when the settings cannot be saved', async () => {
    allowUnexpectedConsole('error');
    storage.sync.onSet = () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    await importFile({ settings: { watchedRepos: ['octo/three'], theme: 'dark' } });

    expectNothingChanged();
    expect(getToasts()[0]).toMatch(/^Failed to import settings/);
  });

  test('does nothing without a file', async () => {
    byId('importFileInput').dispatchEvent(new Event('change'));
    await Promise.resolve();

    expect(getToasts()).toEqual([]);
    expect(confirm).not.toHaveBeenCalled();
    expectNothingChanged();
  });
});

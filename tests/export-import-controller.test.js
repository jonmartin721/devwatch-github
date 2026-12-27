import { jest, describe, test, beforeEach, afterEach, expect } from '@jest/globals';

import { exportSettings, handleImportFile } from '../options/controllers/export-import-controller.js';
import { NotificationManager } from '../shared/ui/notification-manager.js';
import { useFakeStorage } from './fake-storage.js';

const notifications = NotificationManager.getInstance();
const watch = (fullName) => ({ fullName, addedAt: '2026-01-01T00:00:00.000Z' });
const names = (repos) => repos.map(({ fullName }) => fullName);

let storage;

const local = () => ({ watchedRepos: [watch('octo/one'), watch('octo/two')] });
const sync = () => ({
  theme: 'light',
  checkInterval: 60,
  mutedRepos: ['octo/two'],
  filters: { prs: true, issues: false, releases: true },
});

async function importFile(content, callback) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  const event = { target: { files: [{ text: async () => text }], value: 'settings.json' } };
  await handleImportFile(event, callback);
  return event;
}

function expectNothingChanged() {
  expect(names(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
  expect(storage.sync.read()).toEqual(sync());
}

beforeEach(() => {
  // The page reloads 1.5 seconds after an import
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  storage = useFakeStorage({ local: local(), sync: sync() });
  ['success', 'error', 'info', 'warning'].forEach((type) =>
    jest.spyOn(notifications, type).mockImplementation(() => {})
  );
  global.confirm = jest.fn(() => true);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('exporting settings', () => {
  let exported;
  let link;

  beforeEach(() => {
    exported = [];
    global.Blob = jest.fn(([content]) => {
      exported.push(JSON.parse(content));
    });
    URL.createObjectURL = jest.fn(() => 'blob:settings');
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      link = this;
    });
  });

  test('saves the repositories and settings to a dated file', async () => {
    await exportSettings();

    expect(exported[0].settings).toEqual(expect.objectContaining({ ...sync(), snoozeHours: 1 }));
    expect(names(exported[0].settings.watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(link.download).toBe(`github-devwatch-settings-${new Date().toISOString().slice(0, 10)}.json`);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:settings');
    expect(notifications.success).toHaveBeenCalledWith('Settings exported successfully');
  });

  test('never puts the GitHub sign-in in the file', async () => {
    await storage.local.set({ githubAuthSession: { accessToken: 'gho_secret' } });
    await exportSettings();

    expect(JSON.stringify(exported)).not.toContain('gho_secret');
  });

  test('a file can be imported again', async () => {
    await exportSettings();
    storage = useFakeStorage();
    await importFile(exported[0]);

    expect(names(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(storage.sync.read()).toEqual(expect.objectContaining(sync()));
  });

  test('says so when it fails', async () => {
    allowUnexpectedConsole('error');
    storage.sync.get.mockImplementation(() => {
      throw new Error('disk error');
    });
    await exportSettings();

    expect(notifications.error).toHaveBeenCalledWith('Failed to export settings');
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
    const event = await importFile({ settings });

    const { watchedRepos, ...syncSettings } = settings;
    expect(watchedRepos).toHaveLength(2);
    expect(names(storage.local.read().watchedRepos)).toEqual(['octo/three', 'octo/four']);
    expect(storage.sync.read()).toEqual(syncSettings);
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'updateInterval', interval: 30 });
    expect(notifications.success).toHaveBeenCalledWith('Settings imported successfully - reloading page...');
    expect(event.target.value).toBe('');
  });

  test('leaves everything the file does not have as it is', async () => {
    await importFile({ settings: { snoozeHours: 4 } });

    expect(names(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(storage.sync.read()).toEqual({ ...sync(), snoozeHours: 4 });
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });

  test('empties the list only when the file has an empty list', async () => {
    await importFile({ settings: { watchedRepos: [] } });

    expect(storage.local.read().watchedRepos).toEqual([]);
    expect(storage.sync.read()).toEqual(sync());
  });

  test('says how many repositories it replaces before it does', async () => {
    confirm.mockImplementation(() => {
      expectNothingChanged();
      return false;
    });
    const event = await importFile({ settings: { watchedRepos: ['octo/three'], theme: 'dark' } });

    expect(confirm.mock.calls[0][0]).toContain(
      'Your 2 watched repositories will be replaced with the 1 in this file.'
    );
    expectNothingChanged();
    expect(notifications.info).toHaveBeenCalledWith('Import cancelled');
    expect(event.target.value).toBe('');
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

    expect(names(storage.local.read().watchedRepos)).toEqual(['octo/three', 'octo/four']);
    expect(storage.sync.read()).toEqual({ ...sync(), checkInterval: 15, theme: 'dark' });
    expect(notifications.warning).toHaveBeenCalledWith(
      'Settings imported. Skipped 4 invalid repository names.'
    );
  });

  test.each([
    ['text that is not JSON', 'not json'],
    ['another JSON file', { name: 'package', version: '1.0.0' }],
    ['null', null],
    ['a list', []],
    ['no settings', { settings: {} }],
    ['settings of another app', { settings: { fontSize: 12 } }],
    ['settings as text', { settings: 'dark' }],
    ['only invalid names', { settings: { watchedRepos: ['../user', 'nope'], theme: 'dark' } }],
  ])('rejects %s without asking or changing anything', async (_name, content) => {
    allowUnexpectedConsole('error');
    const event = await importFile(content);

    expect(confirm).not.toHaveBeenCalled();
    expectNothingChanged();
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining('Failed to import settings'));
    expect(event.target.value).toBe('');
  });

  test('puts the settings back when the repositories cannot be saved', async () => {
    allowUnexpectedConsole('error');
    storage.local.onSet = () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    await importFile({ settings: { watchedRepos: ['octo/three'], theme: 'dark', checkInterval: 5 } });

    expect(names(storage.local.read().watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(storage.sync.read()).toEqual(expect.objectContaining(sync()));
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining('Storage quota exceeded'));
  });

  test('changes nothing when the settings cannot be saved', async () => {
    allowUnexpectedConsole('error');
    storage.sync.onSet = () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    await importFile({ settings: { watchedRepos: ['octo/three'], theme: 'dark' } });

    expectNothingChanged();
    expect(notifications.error).toHaveBeenCalled();
  });

  test('does nothing without a file', async () => {
    await handleImportFile({ target: { files: [] } });

    expect(confirm).not.toHaveBeenCalled();
    expectNothingChanged();
  });

  test('loads the new settings into the page', async () => {
    const callback = jest.fn(async () => expect(storage.sync.read().theme).toBe('dark'));
    await importFile({ settings: { theme: 'dark' } }, callback);

    expect(callback).toHaveBeenCalled();
  });
});

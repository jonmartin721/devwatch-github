import { describe, test, expect, vi } from 'vitest';

import { getAuthSession } from '../../../shared/storage-helpers.js';
import { byId, getNames, getToasts, openSettings, watch } from '../../support/settings-page.js';
import { settle } from '../../support/settle.js';

const saved = {
  session: { accessToken: 'gho_test', username: 'octocat', scopes: ['read:user'] },
  local: {
    watchedRepos: [watch('octo/one')],
    activities: [{ id: 'a', repo: 'octo/one', type: 'pr' }],
    readItems: ['a'],
    collapsedRepos: ['octo/one'],
  },
  sync: { theme: 'light' },
};
const waitForMessage = (message) => vi.waitFor(() => expect(getToasts()).toEqual([message]));

async function expectOnlyActivityGone(storage) {
  expect(storage.local.read().activities ?? []).toEqual([]);
  expect(storage.local.read().readItems ?? []).toEqual([]);
  expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one']);
  expect(storage.sync.read()).toEqual({ theme: 'light' });
  expect((await getAuthSession()).accessToken).toBe('gho_test');
  expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
}

describe('clearing data', () => {
  test('clearing the cache removes the activity', async () => {
    const storage = await openSettings(saved);
    byId('clearCacheBtn').click();

    await waitForMessage('Cache cleared');
    await expectOnlyActivityGone(storage);
    expect(storage.local.read().collapsedRepos).toEqual(['octo/one']);
    expect(confirm).not.toHaveBeenCalled();
  });

  test('clearing all data removes the activity and its history', async () => {
    const storage = await openSettings(saved);
    byId('clearAllDataBtn').click();

    await waitForMessage('Data cleared');
    await expectOnlyActivityGone(storage);
    expect(storage.local.read().collapsedRepos ?? []).toEqual([]);
  });

  test('resetting removes everything', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const storage = await openSettings(saved);
    vi.useRealTimers();
    byId('resetSettingsBtn').click();

    await waitForMessage('Settings reset to defaults');
    expect(storage.local.read()).toEqual({});
    expect(storage.sync.read()).toEqual({});
    expect(await getAuthSession()).toBeNull();
    expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
    expect(chrome.alarms.create).toHaveBeenLastCalledWith(
      'checkGitHub',
      { periodInMinutes: 15 },
      expect.any(Function)
    );
  });

  test.each(['clearAllDataBtn', 'resetSettingsBtn'])('%s does nothing without a yes', async (id) => {
    const storage = await openSettings(saved);
    const before = [storage.local.read(), storage.sync.read()];
    confirm.mockReturnValue(false);
    byId(id).click();
    await settle();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect([storage.local.read(), storage.sync.read()]).toEqual(before);
    expect(getToasts()).toEqual([]);
  });

  test.each([
    ['clearCacheBtn', 'Failed to clear cache'],
    ['clearAllDataBtn', 'Failed to clear data'],
    ['resetSettingsBtn', 'Failed to reset settings'],
  ])('%s says so when it fails', async (id, message) => {
    allowUnexpectedConsole('error');
    const storage = await openSettings(saved);
    const fail = () => {
      throw new Error('disk error');
    };
    storage.local.onSet = fail;
    storage.local.onRemove = fail;
    storage.sync.clear.mockRejectedValue(new Error('disk error'));
    byId(id).click();

    await waitForMessage(message);
  });
});

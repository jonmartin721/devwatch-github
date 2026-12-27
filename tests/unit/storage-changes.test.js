import { describe, test, expect, beforeEach, vi } from 'vitest';

import { useFakeStorage } from '../support/fake-storage.js';

const watch = (fullName) => ({ fullName, addedAt: '2026-01-01T00:00:00.000Z' });
const names = (repos) => repos.map(({ fullName }) => fullName);

let storage;
let popup;
let settings;

// Two pages of the extension, each with its own copy of the module
async function openPages(initial) {
  storage = useFakeStorage(initial);
  vi.resetModules();
  popup = await import('../../shared/storage-helpers.js');
  vi.resetModules();
  settings = await import('../../shared/storage-helpers.js');
}

beforeEach(() => openPages());

describe('changes from two pages at the same time', () => {
  test('to local items are both kept', async () => {
    const add =
      (id) =>
      ({ readItems = [] }) => ({ readItems: [...readItems, id] });
    await Promise.all([
      popup.updateLocalItems(['readItems'], add('a')),
      settings.updateLocalItems(['readItems'], add('b')),
      popup.updateLocalItems(['readItems'], add('c')),
    ]);

    expect(storage.local.read()).toEqual({ readItems: ['a', 'b', 'c'] });
  });

  test('to synced items are both kept', async () => {
    await Promise.all([
      popup.updateSyncItems(['pinnedRepos'], ({ pinnedRepos = [] }) => ({
        pinnedRepos: [...pinnedRepos, 'octo/one'],
      })),
      settings.updateSyncItems(['pinnedRepos'], ({ pinnedRepos = [] }) => ({
        pinnedRepos: [...pinnedRepos, 'octo/two'],
      })),
    ]);

    expect(storage.sync.read()).toEqual({ pinnedRepos: ['octo/one', 'octo/two'] });
  });

  test('to the watch list are both kept', async () => {
    await openPages({ local: { watchedRepos: [watch('octo/one'), watch('octo/two')] } });
    await Promise.all([
      popup.addWatchedRepos([watch('octo/three')]),
      settings.removeWatchedRepo('octo/one'),
      popup.addWatchedRepos([watch('octo/four')]),
    ]);

    expect(names(storage.local.read().watchedRepos)).toEqual(['octo/two', 'octo/three', 'octo/four']);
  });

  test('continue after one of them fails', async () => {
    const failing = popup.updateLocalItems([], () => {
      throw new Error('bad change');
    });
    const working = settings.updateLocalItems([], () => ({ readItems: ['a'] }));

    await expect(failing).rejects.toThrow('bad change');
    await working;
    expect(storage.local.read()).toEqual({ readItems: ['a'] });
  });
});

describe('saving', () => {
  test('several items use one write, so they are saved together or not at all', async () => {
    await popup.updateLocalItems([], () => ({ activities: [], readItems: [] }));
    expect(storage.local.set).toHaveBeenCalledTimes(1);

    storage.local.onSet = () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    await expect(popup.updateLocalItems([], () => ({ activities: [1], readItems: [2] }))).rejects.toThrow(
      'Storage quota exceeded. Please clear old data.'
    );
    expect(storage.local.read()).toEqual({ activities: [], readItems: [] });
  });

  test('gives back what was saved', async () => {
    await expect(popup.updateSyncItems(['theme'], () => ({ theme: 'light' }))).resolves.toEqual({
      theme: 'light',
    });
  });
});

describe('watch list', () => {
  test('adding skips repositories that are already there, whatever the case', async () => {
    await openPages({ local: { watchedRepos: [watch('octo/one')] } });
    const { watchedRepos, added } = await popup.addWatchedRepos([watch('Octo/One'), watch('octo/two')]);

    expect(names(watchedRepos)).toEqual(['octo/one', 'octo/two']);
    expect(names(added)).toEqual(['octo/two']);
  });

  test('stops at 50 repositories without adding some of them', async () => {
    const full = Array.from({ length: 49 }, (_, index) => watch(`octo/repo${index}`));
    await openPages({ local: { watchedRepos: full } });

    await expect(popup.addWatchedRepos([watch('octo/one'), watch('octo/two')])).rejects.toMatchObject({
      code: 'repo_limit',
      openSlots: 1,
    });
    expect(storage.local.read().watchedRepos).toHaveLength(49);

    await storage.sync.set({ allowUnlimitedRepos: true });
    await popup.addWatchedRepos([watch('octo/one'), watch('octo/two')]);
    expect(storage.local.read().watchedRepos).toHaveLength(51);
  });

  describe('from version 1.0', () => {
    const legacy = [
      'octo/text',
      { fullName: 'octo/flat', addedAt: '2025-01-01T00:00:00.000Z' },
      { metadata: { fullName: 'octo/nested', description: 'Nested' }, addedAt: '2025-01-02T00:00:00.000Z' },
      { fullName: 'Octo/Text' },
      null,
      { name: 'broken' },
    ];

    test('moves here, and stays synced for computers that did not update yet', async () => {
      await openPages({ sync: { watchedRepos: legacy } });
      const repos = await popup.getWatchedRepos();

      expect(names(repos)).toEqual(['octo/text', 'octo/flat', 'octo/nested']);
      expect(names(storage.local.read().watchedRepos)).toEqual(['octo/text', 'octo/flat', 'octo/nested']);
      expect(repos[1].addedAt).toBe('2025-01-01T00:00:00.000Z');
      expect(repos[2]).toEqual(
        expect.objectContaining({ description: 'Nested', addedAt: '2025-01-02T00:00:00.000Z' })
      );
      expect(storage.sync.read().watchedRepos).toEqual(legacy);
    });

    test('does not get an invented date', async () => {
      await openPages({ sync: { watchedRepos: ['octo/text'] } });

      expect((await popup.getWatchedRepos())[0].addedAt).toBeNull();
    });

    test('does not come back after the list was emptied here', async () => {
      await openPages({ local: { watchedRepos: [] }, sync: { watchedRepos: legacy } });

      expect(await popup.getWatchedRepos()).toEqual([]);
    });

    test('is part of the first change, even before anything read it', async () => {
      await openPages({ sync: { watchedRepos: legacy } });
      await popup.addWatchedRepos([watch('octo/new')]);

      expect(names(storage.local.read().watchedRepos)).toEqual([
        'octo/text',
        'octo/flat',
        'octo/nested',
        'octo/new',
      ]);
    });
  });
});

describe('reconnect notice', () => {
  const oldToken = { encryptedGithubToken: { iv: [1], data: [2] }, encryptionKey: [3] };

  test('shows once after a personal access token was removed', async () => {
    await openPages({ local: oldToken });
    expect(await popup.getAuthSession()).toBeNull();

    expect(await popup.needsReconnectNotice()).toBe(true);
    expect(storage.local.read()).toEqual({ reconnectNotice: true });
  });

  test('stays away after it was dismissed', async () => {
    await openPages({ local: { ...oldToken, reconnectNotice: false } });
    await popup.getAuthSession();

    expect(await popup.needsReconnectNotice()).toBe(false);
  });

  test('ends with a new sign-in', async () => {
    await openPages({ local: oldToken });
    await popup.getAuthSession();
    await popup.setAuthSession({ accessToken: 'gho_new', username: 'octocat' });

    expect(await popup.needsReconnectNotice()).toBe(false);
  });

  test('is not for people who never had a token, or who are signed in', async () => {
    await popup.getAuthSession();
    expect(await popup.needsReconnectNotice()).toBe(false);

    await openPages({ local: oldToken });
    await popup.setAuthSession({ accessToken: 'gho_new', username: 'octocat' });
    await openPages({ local: { ...storage.local.read(), ...oldToken } });
    await popup.getAuthSession();
    expect(await popup.needsReconnectNotice()).toBe(false);
  });
});

describe('signing in or out', () => {
  test.each([
    ['a new sign-in', () => popup.setAuthSession({ accessToken: 'gho_new' })],
    ['a disconnect', () => popup.clearAuthSession()],
  ])('%s forgets limits and errors of the old one', async (_name, change) => {
    await openPages({
      local: {
        rateLimit: { remaining: 0 },
        rateLimitPause: { until: 1 },
        lastError: { signInRejected: true },
        readItems: ['a'],
      },
    });
    await change();

    const { githubAuthSession, reconnectNotice, ...rest } = storage.local.read();
    expect(rest).toEqual({ readItems: ['a'] });
    expect(githubAuthSession?.accessToken).toBeUndefined();
    expect(reconnectNotice).not.toBe(true);
  });
});

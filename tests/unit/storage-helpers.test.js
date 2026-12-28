import { describe, test, expect, beforeEach } from 'vitest';

import { decryptAuthSession } from '../../shared/auth-encryption.js';
import {
  clearActivityData,
  clearAuthSession,
  getAccessToken,
  getAuthSession,
  getExcludedRepos,
  getLocalItem,
  getLocalItems,
  getSettings,
  getSyncItem,
  getSyncItems,
  setAuthSession,
  setLocalItem,
  setSyncItem,
  updateSettings,
} from '../../shared/storage-helpers.js';
import { createFakeIndexedDB } from '../support/fake-indexed-db.js';
import { useFakeStorage } from '../support/fake-storage.js';

const session = { accessToken: 'oauth-token', username: 'octocat' };
const HOUR = 60 * 60 * 1000;

let storage;

const store = (items) => {
  storage = useFakeStorage(items);
};
const fail = (message) => () => {
  throw new Error(message);
};

beforeEach(() => store({}));

describe.each([
  ['sync', getSyncItem, getSyncItems, setSyncItem, 'Sync storage quota exceeded'],
  ['local', getLocalItem, getLocalItems, setLocalItem, 'Storage quota exceeded'],
])('%s storage', (area, getItem, getItems, setItem, quotaError) => {
  test('gives back what was saved', async () => {
    await setItem('list', [1, 2]);
    await setItem('list', [3]);

    expect(await getItem('list')).toEqual([3]);
    expect(storage[area].read()).toEqual({ list: [3] });
  });

  test('gives the default only when nothing was saved', async () => {
    store({ [area]: { zero: 0, empty: '' } });

    expect(await getItem('missing', 'default')).toBe('default');
    expect(await getItem('missing')).toBeNull();
    expect(await getItem('zero', 'default')).toBe(0);
    expect(await getItem('empty', 'default')).toBe('');
  });

  test('gives only the items that exist when asked for several', async () => {
    store({ [area]: { a: 1, b: false, c: 3 } });

    expect(await getItems(['a', 'b', 'missing'])).toEqual({ a: 1, b: false });
    expect(await getItems([])).toEqual({});
  });

  test('says so when it is full', async () => {
    storage[area].onSet = fail('QUOTA_BYTES quota exceeded');

    await expect(setItem('big', 'value')).rejects.toThrow(quotaError);
  });

  test('says so when it cannot be read', async () => {
    storage[area].onGet = fail('IO error');

    await expect(getItem('theme')).rejects.toThrow('IO error');
    await expect(getItems(['theme'])).rejects.toThrow('IO error');
  });
});

test('a page without extension APIs gets the default', async () => {
  const { chrome } = global;
  delete global.chrome;
  try {
    expect(await getSyncItem('theme', 'dark')).toBe('dark');
  } finally {
    global.chrome = chrome;
  }
});

describe('settings', () => {
  test('come from both storage areas', async () => {
    const filters = { prs: false, issues: true, releases: true };
    store({ local: { watchedRepos: [{ fullName: 'vuejs/core' }] }, sync: { filters } });
    const settings = await getSettings();

    expect(settings.watchedRepos).toEqual([expect.objectContaining({ fullName: 'vuejs/core' })]);
    expect(settings.filters).toEqual(filters);
  });

  test('are saved without the watch list or anything unknown in sync storage', async () => {
    await updateSettings({ watchedRepos: ['facebook/react'], theme: 'dark', unknown: true });

    expect(storage.local.read()).toEqual({
      watchedRepos: [expect.objectContaining({ fullName: 'facebook/react' })],
    });
    expect(storage.sync.read()).toEqual({ theme: 'dark' });
  });

  test('that did not change stay as they are', async () => {
    const saved = { filters: { prs: false, issues: true, releases: false }, snoozeHours: 4 };
    store({ sync: saved });
    await updateSettings({ theme: 'dark' });

    expect(storage.sync.read()).toEqual({ ...saved, theme: 'dark' });
  });
});

describe('repositories left out of the feed', () => {
  test.each([
    ['none', undefined, undefined, []],
    ['muted', ['a', 'b'], [], ['a', 'b']],
    ['snoozed', [], [{ repo: 'c', in: HOUR }], ['c']],
    ['not once a snooze has ended', [], [{ repo: 'c', in: -HOUR }], []],
    ['muted and snoozed, once', ['a', 'b'], [{ repo: 'a', in: HOUR }], ['a', 'b']],
    ['snoozed without a mute list', null, [{ repo: 'c', in: HOUR }], ['c']],
  ])('%s', (_name, muted, snoozed, expected) => {
    const now = Date.now();
    const repos = getExcludedRepos(
      muted,
      snoozed?.map((snooze) => ({ repo: snooze.repo, expiresAt: now + snooze.in }))
    );

    expect([...repos]).toEqual(expected);
  });
});

describe('the GitHub sign-in', () => {
  test('is saved encrypted', async () => {
    await setAuthSession(session);

    expect(JSON.stringify(storage.local.read())).not.toContain('oauth-token');
    expect(await decryptAuthSession(storage.local.read().githubAuthSession)).toEqual(session);
    expect(await getAuthSession()).toEqual(session);
    expect(await getAccessToken()).toBe('oauth-token');
  });

  test('gets encrypted when an older version saved it as plain text', async () => {
    store({ local: { githubAuthSession: session } });

    expect(await getAuthSession()).toEqual(session);
    expect(JSON.stringify(storage.local.read())).not.toContain('oauth-token');
    expect(await getAuthSession()).toEqual(session);
  });

  test('moves over from the session storage of an older version', async () => {
    await storage.session.set({ githubAuthSession: session });

    expect(await getAuthSession()).toEqual(session);
    expect(storage.session.read()).toEqual({});
    expect(await decryptAuthSession(storage.local.read().githubAuthSession)).toEqual(session);
  });

  test('counts as signed out when it cannot be decrypted, and stays until the next sign-in', async () => {
    allowUnexpectedConsole('warn');
    await setAuthSession(session);
    const saved = storage.local.read().githubAuthSession;
    global.indexedDB = createFakeIndexedDB();

    expect(await getAuthSession()).toBeNull();
    expect(await getAccessToken()).toBeNull();
    expect(storage.local.read().githubAuthSession).toEqual(saved);

    await setAuthSession({ accessToken: 'new-token' });
    expect(await getAccessToken()).toBe('new-token');
  });

  test('is nothing when nobody signed in', async () => {
    store({ local: { encryptedGithubAuthSession: { iv: [1], data: [2] } } });

    expect(await getAuthSession()).toBeNull();
    expect(await getAccessToken()).toBeNull();
  });

  test('is removed when the new one has no token', async () => {
    store({ local: { githubAuthSession: session } });
    await setAuthSession({ username: 'octocat' });

    expect(storage.local.read()).toEqual({});
  });

  test('is removed everywhere, with what older versions left behind', async () => {
    store({
      local: {
        githubAuthSession: session,
        encryptedGithubToken: 'x',
        encryptedGithubAuthSession: { iv: [], data: [] },
        encryptionKey: [1, 2, 3],
      },
    });
    await storage.session.set({ githubAuthSession: session });
    await clearAuthSession();

    expect(storage.local.read()).toEqual({});
    expect(storage.session.read()).toEqual({});
  });

  test.each([
    ['connecting', () => setAuthSession(session)],
    ['disconnecting', () => clearAuthSession()],
  ])('drops the previous rate limit and error when %s', async (_name, changeSession) => {
    store({ local: { rateLimit: { remaining: 0 }, lastError: { message: 'limit' } } });
    await changeSession();

    expect(storage.local.read()).not.toHaveProperty('rateLimit');
    expect(storage.local.read()).not.toHaveProperty('lastError');
  });
});

test('clearing activity keeps the connection, repositories and setup', async () => {
  const kept = {
    githubAuthSession: session,
    watchedRepos: [{ fullName: 'owner/repo' }],
    onboarding_state: { completed: true },
  };
  store({
    local: {
      ...kept,
      activities: [{ id: 'pr-1' }],
      readItems: ['pr-1'],
      collapsedRepos: ['owner/repo'],
      rateLimit: { remaining: 0 },
      lastError: { message: 'old error' },
    },
  });
  await clearActivityData();

  expect(storage.local.read()).toEqual(kept);
});

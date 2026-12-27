import { describe, test, expect, beforeEach, vi } from 'vitest';

import { useFakeStorage } from '../support/fake-storage.js';

const HOUR = 60 * 60 * 1000;
const activity = (id, type, repo, title, age = 1000) => ({
  id,
  type,
  repo,
  title,
  createdAt: new Date(Date.now() - age).toISOString(),
});

let stateManager;
let storage;

async function start({ local = {}, sync = {} } = {}) {
  storage = useFakeStorage({ local, sync });
  vi.resetModules();
  ({ stateManager } = await import('../../shared/state-manager.js'));
  await stateManager.initialize();
}

const getShownIds = () => stateManager.getFilteredActivities().map(({ id }) => id);

describe('loading', () => {
  test('reads storage once, however many parts of the popup ask', async () => {
    await start({ local: { watchedRepos: [{ fullName: 'octo/one' }] }, sync: { theme: 'dark' } });
    stateManager.initialized = false;
    storage.sync.get.mockClear();
    await Promise.all([stateManager.initialize(), stateManager.initialize()]);
    const reads = storage.sync.get.mock.calls.length;
    await stateManager.initialize();

    expect(storage.sync.get).toHaveBeenCalledTimes(reads);
    expect(stateManager.getState('theme')).toBe('dark');
    expect(stateManager.getState('watchedRepos')).toEqual([
      expect.objectContaining({ fullName: 'octo/one' }),
    ]);
  });

  test('can try again after storage failed', async () => {
    allowUnexpectedConsole('error');
    await start({ sync: { theme: 'light' } });
    stateManager.initialized = false;
    storage.sync.get.mockImplementationOnce((_keys, callback) => {
      chrome.runtime.lastError = { message: 'disk error' };
      callback();
      chrome.runtime.lastError = null;
    });

    await expect(stateManager.initialize()).rejects.toThrow('disk error');
    await stateManager.initialize();

    expect(stateManager.getState('theme')).toBe('light');
  });
});

describe('what the feed shows', () => {
  beforeEach(() =>
    start({
      local: {
        activities: [
          activity('1', 'pr', 'facebook/react', 'Add feature'),
          activity('2', 'issue', 'facebook/react', 'Bug report'),
          activity('3', 'release', 'vuejs/vue', 'v1.0.0'),
          activity('4', 'pr', 'vuejs/vue', 'Fix bug', 25 * HOUR),
        ],
        readItems: ['2'],
      },
    })
  );

  test.each([
    ['everything unread', {}, ['1', '3', '4']],
    ['one type', { currentFilter: 'pr' }, ['1', '4']],
    ['titles that match the search', { searchQuery: 'BUG' }, ['4']],
    ['repositories that match the search', { searchQuery: 'vue' }, ['3', '4']],
    ['a type and a search together', { currentFilter: 'pr', searchQuery: 'feature' }, ['1']],
    ['what was read, in the archive', { showArchive: true }, ['2']],
    ['only items that have not expired', { itemExpiryHours: 24 }, ['1', '3']],
    ['no muted repositories', { mutedRepos: ['facebook/react'] }, ['3', '4']],
  ])('%s', (_name, state, ids) => {
    stateManager.setState(state);

    expect(getShownIds()).toEqual(ids);
  });

  test('counts every type whichever filter is selected', () => {
    stateManager.setState({ currentFilter: 'pr' });

    expect(stateManager.getFilterCounts()).toEqual({ all: 3, pr: 2, issue: 0, release: 1 });
    expect(stateManager.getState('currentFilter')).toBe('pr');
  });
});

describe('changing what is shown', () => {
  beforeEach(() => start());

  test('never writes it back to storage', () => {
    stateManager.setState({ allActivities: [], readItems: [], theme: 'light', watchedRepos: [] });

    expect(storage.sync.set).not.toHaveBeenCalled();
    expect(storage.local.set).not.toHaveBeenCalled();
  });

  test('can build on the current state', () => {
    stateManager.setState({ searchQuery: 'a' });
    stateManager.setState(({ searchQuery }) => ({ searchQuery: `${searchQuery}b` }));

    expect(stateManager.getState('searchQuery')).toBe('ab');
  });

  test('tells who asked about it, and stops when they leave', () => {
    const onAny = vi.fn();
    const onSearch = vi.fn();
    const stop = stateManager.subscribe(onAny);
    stateManager.subscribe(onSearch, ['searchQuery']);

    stateManager.setState({ currentFilter: 'pr' });
    expect(onAny).toHaveBeenCalledTimes(1);
    expect(onSearch).not.toHaveBeenCalled();

    stop();
    stateManager.setState({ searchQuery: 'test' });
    expect(onAny).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  test('tells nobody when asked to be quiet', () => {
    const onAny = vi.fn();
    stateManager.subscribe(onAny);
    stateManager.setState({ searchQuery: 'silent' }, { notify: false });

    expect(onAny).not.toHaveBeenCalled();
  });

  test('still tells the others when one of them fails', () => {
    allowUnexpectedConsole('error');
    const onAny = vi.fn();
    stateManager.subscribe(() => {
      throw new Error('broken');
    });
    stateManager.subscribe(onAny);
    stateManager.setState({ searchQuery: 'test' });

    expect(onAny).toHaveBeenCalled();
  });
});

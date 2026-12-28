import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  activity,
  ago,
  getFeedText,
  getItem,
  getRepoButton,
  getRepos,
  getTitles,
  openFeed,
} from '../../support/feed.js';
import { createIssue, getRequestedPaths } from '../../support/fake-github.js';
import { byId, isHidden, openPopup, watch } from '../../support/pages.js';
import { settle } from '../../support/settle.js';

const getError = () => byId('errorMessage').textContent;
const failTo = (change) => () => {
  throw new Error(`${change} failed`);
};

const failToReadFeed = (keys) => {
  if (keys?.includes?.('activities')) throw new Error('Reading failed');
};

afterEach(() => {
  navigator.onLine = true;
});

describe('the feed', () => {
  test('says that it is loading until storage answers', async () => {
    const answer = Promise.withResolvers();
    const opening = openFeed({
      prepare: ({ sync }) => {
        const get = sync.get.getMockImplementation();
        sync.get.mockImplementation(async (...args) => {
          await answer.promise;
          return get(...args);
        });
      },
    });
    await vi.waitFor(() => expect(getFeedText()).toBe('Loading...'));
    expect(byId('repoCount').textContent).toBe('No repos');
    expect(document.querySelector('.filter-count').textContent).toBe('0');
    expect(byId('markAllReadBtn').disabled).toBe(true);

    answer.resolve();
    await opening;
    expect(getTitles()).toHaveLength(3);
  });

  test('groups activity by repository, the latest first', async () => {
    await openFeed({
      local: {
        activities: [
          activity('old', 'octo/one', { minutes: 300 }),
          activity('b1', 'octo/two', { minutes: 30 }),
          activity('new', 'octo/one', { minutes: 60 }),
        ],
      },
    });

    expect(getRepos()).toEqual(['octo/two', 'octo/one']);
    expect(getTitles()).toEqual(['Title b1', 'Title new', 'Title old']);
    expect([...document.querySelectorAll('.repo-unread-count')].map((count) => count.textContent)).toEqual([
      '1',
      '2',
    ]);
    expect(isHidden('activityList')).toBe(false);
    expect(document.querySelector('header').classList.contains('hidden')).toBe(false);
  });

  test('says what an item is, who made it and when', async () => {
    await openFeed({
      local: {
        activities: [
          activity('a1', 'octo/one', { type: 'pr', number: 12, minutes: 5 }),
          activity('a2', 'octo/one', { type: 'release', minutes: 180 }),
        ],
      },
    });

    expect(getItem('a1').querySelector('.activity-title').textContent).toBe('Pull Request: Title a1');
    expect(getItem('a1').querySelector('.activity-title').href).toBe('https://github.com/octo/one/issues/1');
    expect(getItem('a1').querySelector('.activity-node').title).toBe('Pull Request');
    expect(getItem('a1').querySelector('.activity-meta').textContent).toBe('#12 by octocat');
    expect(getItem('a1').querySelector('.activity-time').textContent).toBe('5m');
    expect(getItem('a1').querySelector('.activity-time').title).toBe('5m ago');
    expect(getItem('a2').querySelector('.activity-meta').textContent).toBe('Released by octocat');
  });

  test('gives a repository the color of its place in the watch list', async () => {
    await openFeed({ local: { activities: [activity('b1', 'octo/two')] } });

    expect(document.querySelector('.repo-group').classList.contains('repo-color-2')).toBe(true);
    expect(document.querySelector('.repo-tile').textContent).toBe('T');
    expect(document.querySelector('.repo-group-name').textContent).toBe('two');
    expect(document.querySelector('.repo-group-owner').textContent).toBe('octo');
  });

  test('shows what GitHub says as plain text', async () => {
    const html = '"><img src=x onerror=alert(1)>';
    await openFeed({
      local: { activities: [activity(html, `octo/${html}`, { title: html, author: html, type: html })] },
    });

    expect(getFeedText()).toContain(html);
    expect(byId('activityList').querySelector('img')).toBeNull();
    expect(document.querySelector('.activity-item').dataset.id).toBe(html);
    expect(getRepos()).toEqual([`octo/${html}`]);
  });

  test('shows the first 50 items', async () => {
    const activities = Array.from({ length: 51 }, (_, i) =>
      activity(`n${i}`, 'octo/one', { minutes: i + 1 })
    );
    await openFeed({ local: { activities } });

    expect(getTitles()).toHaveLength(50);
    expect(getTitles()).not.toContain('Title n50');
  });

  test('leaves out muted and snoozed repositories, until the snooze is over', async () => {
    const sync = { snoozedRepos: [{ repo: 'octo/two', expiresAt: Date.now() + 60000 }] };
    await openFeed({ sync });
    expect(getRepos()).toEqual(['octo/one']);

    await openFeed({ sync: { snoozedRepos: [{ repo: 'octo/two', expiresAt: Date.now() - 1000 }] } });
    expect(getRepos()).toEqual(['octo/one', 'octo/two']);

    await openFeed({ sync: { mutedRepos: ['octo/one'] } });
    expect(getRepos()).toEqual(['octo/two']);
  });

  test('leaves out items older than the limit in the settings', async () => {
    const activities = [
      activity('new', 'octo/one', { minutes: 59 }),
      activity('old', 'octo/one', { minutes: 61 }),
    ];
    await openFeed({ local: { activities }, sync: { itemExpiryHours: 1 } });

    expect(getTitles()).toEqual(['Title new']);
  });

  test('says how many repositories are watched', async () => {
    await openFeed();
    expect(byId('repoCount').textContent).toBe('2 repos');
    expect(byId('repoCount').title).toBe('Watching 2 repos');

    await openFeed({ local: { watchedRepos: [watch('octo/one')] } });
    expect(byId('repoCount').textContent).toBe('1 repo');
    expect(byId('repoCount').getAttribute('aria-label')).toBe('Watching 1 repo');

    await openFeed({ local: { watchedRepos: [] } });
    expect(byId('repoCount').textContent).toBe('No repos');
    expect(byId('repoCount').title).toBe('Not watching any repos');
  });

  test('says when GitHub was last checked', async () => {
    await openFeed();
    expect(byId('lastUpdated').textContent).toBe('Never updated');

    await openFeed({ local: { lastCheck: '2025-01-15T11:45:00.000Z' } });
    await vi.waitFor(() => expect(byId('lastUpdated').textContent).toMatch(/^Updated \d{1,2}:45 [AP]M$/));
  });

  test('warns when few GitHub requests are left', async () => {
    const reset = Date.now() + 5 * 60000 - 1000;
    await openFeed({ local: { rateLimit: { remaining: 1000, limit: 5000, reset } } });
    expect(byId('rateLimitInfo').textContent).toBe('1000 of 5000 GitHub requests left, resets in 5m');
    expect(isHidden('rateLimitInfo')).toBe(false);
    expect(byId('rateLimitInfo').classList.contains('warning')).toBe(true);

    await openFeed({ local: { rateLimit: { remaining: 10, limit: 60, reset: Date.now() - 1000 } } });
    expect(byId('rateLimitInfo').textContent).toBe('10 of 60 GitHub requests left');

    await openFeed({ local: { rateLimit: { remaining: 1001, limit: 5000, reset } } });
    expect(isHidden('rateLimitInfo')).toBe(true);
  });
});

describe('an empty feed', () => {
  const addButton = () => byId('optionsLink');

  test.each([
    ['all', 'No new activity'],
    ['pr', 'No new pull requests'],
    ['issue', 'No new issues'],
    ['release', 'No new releases'],
  ])('names the selected filter (%s)', async (type, message) => {
    await openFeed({ local: { activities: [] } });
    document.querySelector(`.filter-btn[data-type="${type}"]`).click();

    expect(document.querySelector('.empty-state p').textContent).toBe(message);
    expect(addButton()).not.toBeNull();
  });

  test('says when nothing is watched, and opens the page to add a repository once', async () => {
    await openFeed({ local: { watchedRepos: [], activities: [] } });
    expect(getFeedText()).toContain('No repositories yet');

    // Drawn a few more times, which must not add up to more tabs
    byId('archiveBtn').click();
    byId('archiveBtn').click();
    addButton().click();
    expect(chrome.tabs.create.mock.calls).toEqual([
      [{ url: 'chrome-extension://devwatch/options/options.html?showAdd=true#repositories' }],
    ]);
  });

  test('comes back to a feed that looks the same as before', async () => {
    await openFeed();
    byId('searchInput').value = 'zebra';
    byId('searchInput').dispatchEvent(new Event('input'));
    expect(getFeedText()).toBe('No matching activity');

    byId('searchInput').value = '';
    byId('searchInput').dispatchEvent(new Event('input'));
    expect(getTitles()).toEqual(['Title a1', 'Title a2', 'Title b1']);
  });
});

describe('opening an item', () => {
  test('works from its title and from the rest of its row', async () => {
    await openFeed();
    const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    getItem('a1').querySelector('.activity-title').dispatchEvent(click);
    getItem('b1').querySelector('.activity-meta').click();

    expect(click.defaultPrevented).toBe(true);
    expect(chrome.tabs.create.mock.calls).toEqual([
      [{ url: 'https://github.com/octo/one/issues/1' }],
      [{ url: 'https://github.com/octo/two/issues/1' }],
    ]);
  });

  test('says so instead of opening a link outside GitHub', async () => {
    allowUnexpectedConsole('error');
    allowUnexpectedConsole('warn');
    await openFeed({ local: { activities: [activity('a1', 'octo/one', { url: 'https://example.com/' })] } });
    expect(getItem('a1').querySelector('.activity-title').hasAttribute('href')).toBe(false);
    getItem('a1').querySelector('.activity-title').click();

    await vi.waitFor(() => expect(getError()).toContain('Failed to open link'));
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
});

describe('reading', () => {
  test('an item leaves the feed after its animation', async () => {
    const storage = await openFeed();
    getItem('a1').querySelector('.mark-read-btn').click();
    expect(getItem('a1').classList.contains('removing')).toBe(true);
    expect(getTitles()).toContain('Title a1');

    await vi.waitFor(() => expect(getTitles()).toEqual(['Title a2', 'Title b1']));
    expect(storage.local.read().readItems).toEqual(['a1']);
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  test('two items at the same time are both kept', async () => {
    const storage = await openFeed();
    getItem('a1').querySelector('.mark-read-btn').click();
    getItem('b1').querySelector('.mark-read-btn').click();

    await vi.waitFor(() => expect(getTitles()).toEqual(['Title a2']));
    expect(storage.local.read().readItems.sort()).toEqual(['a1', 'b1']);
  });

  test('a repository leaves the feed, and the others stay', async () => {
    const storage = await openFeed();
    getRepoButton('mark-read', 'octo/one').click();

    await vi.waitFor(() => expect(getRepos()).toEqual(['octo/two']));
    expect(storage.local.read().readItems.sort()).toEqual(['a1', 'a2']);
  });

  test('everything on screen, and nothing else', async () => {
    const storage = await openFeed();
    const { activities } = storage.local.read();
    await storage.local.set({ activities: [activity('new', 'octo/one'), ...activities] });
    byId('searchInput').value = 'octo/one';
    byId('searchInput').dispatchEvent(new Event('input'));
    byId('markAllReadBtn').click();

    await vi.waitFor(() => expect(getFeedText()).toBe('No matching activity'));
    expect(storage.local.read().readItems.sort()).toEqual(['a1', 'a2']);
  });

  test.each([
    ['an item', () => getItem('a1').querySelector('.mark-read-btn').click(), 'mark as read'],
    ['a repository', () => getRepoButton('mark-read', 'octo/one').click(), 'mark repo as read'],
    ['everything', () => byId('markAllReadBtn').click(), 'mark all as read'],
  ])('says so when saving %s fails, and keeps it in the feed', async (_what, read, action) => {
    allowUnexpectedConsole('error');
    const storage = await openFeed();
    storage.local.onSet = failTo('Saving');
    read();

    await vi.waitFor(() => expect(getError()).toContain(`Failed to ${action}`));
    await vi.waitFor(() => expect(document.querySelector('.removing')).toBeNull());
    expect(getTitles()).toEqual(['Title a1', 'Title a2', 'Title b1']);
  });
});

describe('the archive', () => {
  test('holds what was read, with a way back', async () => {
    await openFeed({ local: { readItems: ['a1'] } });
    expect(getTitles()).toEqual(['Title a2', 'Title b1']);

    byId('archiveBtn').click();
    expect(document.querySelectorAll('.archive-bar')).toHaveLength(1);
    expect(document.querySelector('.archive-bar h2').textContent).toBe('Archive');
    expect(getTitles()).toEqual(['Title a1']);
    expect(getItem('a1').querySelector('.mark-read-btn')).toBeNull();
    expect(getRepoButton('mark-read', 'octo/one')).toBeNull();
    expect(document.querySelector('.repo-unread-count')).toBeNull();

    byId('closeArchiveBtn').click();
    expect(document.querySelector('.archive-bar')).toBeNull();
    expect(getTitles()).toEqual(['Title a2', 'Title b1']);
  });

  test('can be empty', async () => {
    await openFeed();
    byId('archiveBtn').click();

    expect(getFeedText()).toContain('Archive is empty');
    expect(byId('clearArchiveBtn')).toBeNull();
    byId('closeArchiveBtn').click();
    expect(getTitles()).toHaveLength(3);
  });

  test('clearing it keeps unread items and what a check just added', async () => {
    const storage = await openFeed({ local: { readItems: ['a1'] } });
    const { activities } = storage.local.read();
    await storage.local.set({ activities: [activity('new', 'octo/one', { minutes: 1 }), ...activities] });
    byId('archiveBtn').click();
    byId('clearArchiveBtn').click();

    await vi.waitFor(() => expect(getFeedText()).toContain('Archive is empty'));
    expect(storage.local.read().readItems).toEqual([]);
    byId('closeArchiveBtn').click();
    expect(getTitles()).toEqual(['Title new', 'Title a2', 'Title b1']);
  });

  test('says so when clearing it fails', async () => {
    allowUnexpectedConsole('error');
    const storage = await openFeed({ local: { readItems: ['a1'] } });
    byId('archiveBtn').click();
    storage.local.onSet = failTo('Saving');
    byId('clearArchiveBtn').click();

    await vi.waitFor(() => expect(getError()).toContain('Failed to clear archive'));
    expect(getTitles()).toEqual(['Title a1']);
  });
});

describe('a repository', () => {
  const isCollapsed = (repo) =>
    document.querySelector(`.repo-activities[data-repo="${repo}"]`).classList.contains('collapsed');

  test('collapses and expands from its header', async () => {
    const storage = await openFeed();
    expect(getRepoButton('collapse', 'octo/one').getAttribute('aria-expanded')).toBe('true');
    document.querySelector('.repo-group-header[data-repo="octo/one"] .repo-group-status').click();

    await vi.waitFor(() => expect(storage.local.read().collapsedRepos).toEqual(['octo/one']));
    expect(isCollapsed('octo/one')).toBe(true);
    expect(isCollapsed('octo/two')).toBe(false);
    expect(getRepoButton('collapse', 'octo/one').getAttribute('aria-expanded')).toBe('false');

    getRepoButton('collapse', 'octo/one').click();
    await vi.waitFor(() => expect(storage.local.read().collapsedRepos).toEqual([]));
    expect(isCollapsed('octo/one')).toBe(false);
  });

  test('stays as it is after a click just next to its buttons', async () => {
    await openFeed();
    document.querySelector('.repo-group-actions').click();
    await settle();

    expect(isCollapsed('octo/one')).toBe(false);
  });

  test('stays collapsed when the popup opens again', async () => {
    await openFeed({ local: { collapsedRepos: ['octo/two'] } });

    expect(isCollapsed('octo/one')).toBe(false);
    expect(isCollapsed('octo/two')).toBe(true);
  });

  test('collapses with all others, then expands with them', async () => {
    const storage = await openFeed({ local: { collapsedRepos: ['octo/one', 'octo/hidden'] } });
    byId('collapseAllBtn').click();
    await vi.waitFor(() =>
      expect(storage.local.read().collapsedRepos.sort()).toEqual(['octo/hidden', 'octo/one', 'octo/two'])
    );
    expect([isCollapsed('octo/one'), isCollapsed('octo/two')]).toEqual([true, true]);

    byId('collapseAllBtn').click();
    await vi.waitFor(() => expect(storage.local.read().collapsedRepos).toEqual(['octo/hidden']));
    expect([isCollapsed('octo/one'), isCollapsed('octo/two')]).toEqual([false, false]);
  });

  test('moves to the top while it is pinned, next to pins made somewhere else', async () => {
    const storage = await openFeed();
    await storage.sync.set({ pinnedRepos: ['octo/elsewhere'] });
    expect(getRepoButton('pin', 'octo/two').title).toBe('Pin repository');
    getRepoButton('pin', 'octo/two').click();

    await vi.waitFor(() => expect(getRepos()).toEqual(['octo/two', 'octo/one']));
    expect(storage.sync.read().pinnedRepos).toEqual(['octo/elsewhere', 'octo/two']);
    expect(document.querySelectorAll('.repo-pinned-mark')).toHaveLength(1);
    expect(getRepoButton('pin', 'octo/two').getAttribute('aria-label')).toBe('Unpin octo/two repository');

    getRepoButton('pin', 'octo/two').click();
    await vi.waitFor(() => expect(getRepos()).toEqual(['octo/one', 'octo/two']));
    expect(storage.sync.read().pinnedRepos).toEqual(['octo/elsewhere']);
    expect(getTitles()).toHaveLength(3);
  });

  test('leaves the feed while it is snoozed, and its activity stays stored', async () => {
    const storage = await openFeed();
    getRepoButton('snooze', 'octo/one').click();
    expect(document.querySelector('.removing').textContent).toContain('Title a1');

    await vi.waitFor(() => expect(getRepos()).toEqual(['octo/two']));
    expect(storage.sync.read().snoozedRepos).toEqual([{ repo: 'octo/one', expiresAt: expect.any(Number) }]);
    expect(storage.local.read().activities).toHaveLength(3);
  });

  test('says so when it cannot be saved as collapsed', async () => {
    allowUnexpectedConsole('error');
    const storage = await openFeed();
    storage.local.onSet = failTo('Saving');
    getRepoButton('collapse', 'octo/one').click();

    await vi.waitFor(() => expect(getError()).toContain('Failed to save which repositories are collapsed'));
  });

  test.each([
    ['pinning', 'pin', 'toggle pin repository'],
    ['snoozing', 'snooze', 'snooze repository'],
  ])('says so when %s fails, and stays where it was', async (_what, button, action) => {
    allowUnexpectedConsole('error');
    const storage = await openFeed();
    storage.sync.onSet = failTo('Saving');
    getRepoButton(button, 'octo/two').click();

    await vi.waitFor(() => expect(getError()).toContain(`Failed to ${action}`));
    expect(getRepos()).toEqual(['octo/one', 'octo/two']);
    expect(document.querySelector('.repo-pinned-mark')).toBeNull();
    expect(document.querySelector('.removing')).toBeNull();
  });
});

describe('the keyboard focus', () => {
  const activities = ['a1', 'a2', 'a3'].map((id, i) => activity(id, 'octo/one', { minutes: 60 + i }));
  const getReadButton = (id) => getItem(id).querySelector('.mark-read-btn');
  const press = (button) => {
    button.focus();
    button.click();
  };

  test.each([
    ['the next one', 'a2', 'a3'],
    ['the one before when it was the last', 'a3', 'a2'],
  ])('goes to %s after reading an item', async (_what, read, next) => {
    await openFeed({ local: { activities } });
    press(getReadButton(read));

    await vi.waitFor(() => expect(getItem(read)).toBeNull());
    expect(document.activeElement).toBe(getReadButton(next));
  });

  test('goes to the next repository after snoozing one', async () => {
    await openFeed();
    press(getRepoButton('snooze', 'octo/one'));

    await vi.waitFor(() => expect(getRepos()).toEqual(['octo/two']));
    expect(document.activeElement).toBe(getRepoButton('snooze', 'octo/two'));
  });

  test('goes to what is left after clearing the archive', async () => {
    await openFeed({ local: { readItems: ['a1'] } });
    press(byId('archiveBtn'));
    await vi.waitFor(() => expect(byId('clearArchiveBtn')).not.toBeNull());
    press(byId('clearArchiveBtn'));

    await vi.waitFor(() => expect(getFeedText()).toContain('Archive is empty'));
    expect(document.activeElement).toBe(byId('closeArchiveBtn'));
  });

  test('stays where it is outside the feed', async () => {
    await openFeed();
    byId('refreshBtn').focus();
    getRepoButton('collapse', 'octo/one').click();

    expect(document.querySelector('.repo-activities.collapsed')).not.toBeNull();
    expect(document.activeElement).toBe(byId('refreshBtn'));
  });
});

describe('checking GitHub', () => {
  test('shows what is new and keeps the feed on screen', async () => {
    const issues = Promise.withResolvers();
    await openFeed({ github: [['octo/one/issues', () => issues.promise]] });
    byId('refreshBtn').click();

    expect(byId('refreshBtn').disabled).toBe(true);
    expect(byId('refreshBtn').classList.contains('spinning')).toBe(true);
    expect(getTitles()).toEqual(['Title a1', 'Title a2', 'Title b1']);

    issues.resolve({ body: [createIssue('octo/one', 7, ago(1))] });
    await vi.waitFor(() => expect(getTitles()).toContain('Item 7'), 3000);
    await vi.waitFor(() => expect(byId('refreshBtn').className).toContain('refresh-complete'));
    expect(byId('refreshBtn').disabled).toBe(false);
    expect(byId('refreshBtn').classList.contains('spinning')).toBe(false);
    expect(byId('lastUpdated').textContent).toMatch(/^Updated/);
    expect(getRequestedPaths()).toContain('octo/two/releases');
    await vi.waitFor(() => expect(byId('refreshBtn').className).not.toContain('refresh-complete'));
  });

  test('keeps the feed on screen when it cannot be read afterwards', async () => {
    allowUnexpectedConsole('error');
    const storage = await openFeed();
    storage.local.onGet = failToReadFeed;
    byId('refreshBtn').click();

    await vi.waitFor(() => expect(getError()).toContain('Failed to load activities'));
    expect(getTitles()).toHaveLength(3);
  });

  test('takes away the error of the last try', async () => {
    allowUnexpectedConsole('error');
    await openFeed();
    chrome.runtime.sendMessage.mockRejectedValueOnce(new Error('No service worker'));
    byId('refreshBtn').click();
    await vi.waitFor(() => expect(byId('refreshBtn').disabled).toBe(false));
    expect(getError()).not.toBe('');

    byId('refreshBtn').click();
    expect(getError()).toBe('');
  });

  test('says so when the check fails, and can be tried again', async () => {
    allowUnexpectedConsole('error');
    await openFeed();
    chrome.runtime.sendMessage.mockRejectedValueOnce(new Error('No service worker'));
    byId('refreshBtn').click();

    await vi.waitFor(() => expect(getError()).toContain('Failed to refresh activities'));
    await vi.waitFor(() => expect(byId('refreshBtn').disabled).toBe(false));
    expect(byId('refreshBtn').className).toBe('header-btn');
    expect(getTitles()).toHaveLength(3);
  });

  test('is not possible while offline', async () => {
    allowUnexpectedConsole('error');
    await openFeed();
    navigator.onLine = false;
    byId('refreshBtn').click();
    await settle();

    expect(getError()).toContain('Failed to refresh activities');
    expect(getError()).toContain('Cannot refresh while offline');
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(byId('refreshBtn').disabled).toBe(false);
  });
});

describe('when something is wrong', () => {
  test('shows the error of a check from the last minute', async () => {
    allowUnexpectedConsole('error');
    const lastError = { message: 'Repository not found', repo: 'octo/two', timestamp: Date.now() };
    await openFeed({ local: { lastError } });

    await vi.waitFor(() =>
      expect(getError()).toContain("The requested repository 'octo/two' could not be found")
    );
    expect(isHidden('errorMessage')).toBe(false);
    expect(getTitles()).toHaveLength(3);
  });

  test('says nothing about an older one', async () => {
    await openFeed({
      local: { lastError: { message: 'Repository not found', timestamp: Date.now() - 61000 } },
    });
    await settle();

    expect(getError()).toBe('');
    expect(isHidden('errorMessage')).toBe(true);
  });

  test('shows the saved feed while offline, without an old error on top', async () => {
    navigator.onLine = false;
    await openFeed({ local: { lastError: { message: 'Repository not found', timestamp: Date.now() } } });
    await settle();

    expect(getError()).toBe("You're offline. This is your saved activity.");
    expect(getTitles()).toHaveLength(3);
  });

  test('follows the connection while it is open', async () => {
    const storage = await openFeed();
    window.dispatchEvent(new Event('offline'));
    expect(getError()).toBe("You're offline. This is your saved activity.");
    expect(isHidden('errorMessage')).toBe(false);
    expect(byId('errorMessage').classList.contains('offline-message')).toBe(true);

    await storage.local.set({ activities: [activity('new', 'octo/one')] });
    window.dispatchEvent(new Event('online'));
    expect(isHidden('errorMessage')).toBe(true);
    expect(byId('errorMessage').classList.contains('offline-message')).toBe(false);
    expect(getTitles()).toHaveLength(3);
    await vi.waitFor(() => expect(getTitles()).toEqual(['Title new']));
  });

  test('says so when the feed cannot be read', async () => {
    allowUnexpectedConsole('error');
    await openFeed({
      prepare: (storage) => {
        storage.local.onGet = failToReadFeed;
      },
    });

    expect(getFeedText()).toBe('Unable to load activities');
    await vi.waitFor(() => expect(getError()).toContain('Failed to load activities'));
  });

  test('says so when the popup cannot start', async () => {
    allowUnexpectedConsole('error');
    await openPopup({
      prepare: (storage) => {
        storage.local.onGet = failTo('Reading');
      },
    });

    await vi.waitFor(() => expect(getError()).toContain('Failed to load extension data'));
  });
});

describe('after personal access tokens stopped working', () => {
  test('asks to reconnect, until it is dismissed', async () => {
    const storage = await openFeed({ local: { reconnectNotice: true } });
    expect(isHidden('reconnectNotice')).toBe(false);

    byId('dismissReconnectBtn').click();
    await vi.waitFor(() => expect(isHidden('reconnectNotice')).toBe(true));
    expect(storage.local.read().reconnectNotice).toBe(false);
  });

  test('opens the page where GitHub is connected', async () => {
    await openFeed({ local: { reconnectNotice: true } });
    byId('reconnectBtn').click();

    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://devwatch/options/options.html#setup',
    });
  });

  test('says nothing to everyone else', async () => {
    await openFeed();

    expect(isHidden('reconnectNotice')).toBe(true);
  });
});

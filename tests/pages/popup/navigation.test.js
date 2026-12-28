import { describe, expect, test, vi } from 'vitest';

import { getRepos, getTitles, openFeed } from '../../support/feed.js';
import { byId, isHidden, openPopup, openSetup, press } from '../../support/pages.js';
import { settle } from '../../support/settle.js';

const getFilter = (type) => document.querySelector(`.filter-btn[data-type="${type}"]`);
const search = (text) => {
  byId('searchInput').value = text;
  byId('searchInput').dispatchEvent(new Event('input'));
};

describe('filters', () => {
  const getSelected = () =>
    [...document.querySelectorAll('.filter-btn')]
      .filter((button) => button.getAttribute('aria-selected') === 'true')
      .map(({ dataset }) => dataset.type);

  test('show one type of activity', async () => {
    await openFeed();
    expect(getSelected()).toEqual(['all']);
    getFilter('pr').click();

    expect(getTitles()).toEqual(['Title a2']);
    expect(getSelected()).toEqual(['pr']);
    expect(document.querySelectorAll('.filter-btn.active')).toHaveLength(1);
    expect(getFilter('pr').tabIndex).toBe(0);
    expect(getFilter('all').tabIndex).toBe(-1);

    getFilter('all').click();
    expect(getTitles()).toHaveLength(3);
  });

  test('say how much each of them shows', async () => {
    await openFeed();
    const getCounts = () =>
      [...document.querySelectorAll('.filter-count')].map(({ textContent }) => textContent);
    expect(getCounts()).toEqual(['3', '1', '1', '1']);

    search('octo/two');
    expect(getCounts()).toEqual(['1', '0', '0', '1']);
  });

  test.each([
    ['ArrowRight', 'all', 'pr'],
    ['ArrowDown', 'pr', 'issue'],
    ['ArrowRight', 'release', 'all'],
    ['ArrowLeft', 'issue', 'pr'],
    ['ArrowUp', 'all', 'release'],
  ])('%s goes from %s to %s', async (key, from, to) => {
    await openFeed();
    getFilter(from).focus();
    const { defaultPrevented } = press(key);

    expect(document.activeElement).toBe(getFilter(to));
    expect(getSelected()).toEqual([to]);
    expect(defaultPrevented).toBe(true);
  });

  test('leave other keys alone', async () => {
    await openFeed();
    getFilter('all').focus();

    expect(press('Tab').defaultPrevented).toBe(false);
    expect(getSelected()).toEqual(['all']);
  });
});

describe('search', () => {
  test('narrows the feed until it is closed', async () => {
    await openFeed();
    expect(isHidden('searchBox')).toBe(true);
    byId('searchBtn').click();
    expect(isHidden('searchBox')).toBe(false);
    expect(byId('searchBtn').getAttribute('aria-expanded')).toBe('true');
    expect(byId('searchBtn').classList.contains('active')).toBe(true);
    expect(document.activeElement).toBe(byId('searchInput'));
    search('TITLE B1');
    expect(getTitles()).toEqual(['Title b1']);

    byId('searchBtn').click();
    expect(isHidden('searchBox')).toBe(true);
    expect(byId('searchBtn').getAttribute('aria-expanded')).toBe('false');
    expect(byId('searchBtn').classList.contains('active')).toBe(false);
    expect(byId('searchInput').value).toBe('');
    expect(getTitles()).toHaveLength(3);
  });
});

describe('keyboard shortcuts', () => {
  test.each([['r'], ['R']])('%s checks GitHub', async (key) => {
    await openFeed();
    expect(press(key).defaultPrevented).toBe(true);

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'checkNow' });
    await vi.waitFor(() => expect(byId('refreshBtn').disabled).toBe(false), 3000);
  });

  test.each([['s'], ['S']])('%s opens the search, and Escape closes it', async (key) => {
    await openFeed();
    expect(press(key).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(byId('searchInput'));

    expect(press('Escape').defaultPrevented).toBe(true);
    expect(isHidden('searchBox')).toBe(true);
  });

  test.each([['a'], ['A']])('%s switches to the archive and back', async (key) => {
    await openFeed({ local: { readItems: ['a1'] } });
    expect(press(key).defaultPrevented).toBe(true);
    expect(getTitles()).toEqual(['Title a1']);

    press(key);
    expect(getTitles()).toEqual(['Title a2', 'Title b1']);
  });

  test.each(
    ['r', 's', 'a'].flatMap((key) => [
      [key, 'ctrlKey'],
      [key, 'metaKey'],
    ])
  )('%s with %s belongs to the browser', async (key, modifier) => {
    await openFeed();
    expect(press(key, { [modifier]: true }).defaultPrevented).toBe(false);
    await settle();

    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(isHidden('searchBox')).toBe(true);
    expect(document.querySelector('.archive-bar')).toBeNull();
  });

  test('do nothing during setup', async () => {
    await openSetup(0);

    ['r', 's', 'a'].forEach((key) => expect(press(key).defaultPrevented).toBe(false));
    await settle();
    expect(isHidden('searchBox')).toBe(true);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });

  test('letters can be typed in the search', async () => {
    await openFeed();
    byId('searchBtn').click();

    ['r', 's', 'a'].forEach((key) => expect(press(key).defaultPrevented).toBe(false));
    await settle();
    expect(isHidden('searchBox')).toBe(false);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('.archive-bar')).toBeNull();
  });

  test('Escape closes the popup when there is nothing else to close', async () => {
    await openFeed();

    expect(press('Escape').defaultPrevented).toBe(false);
  });
});

describe('the menu', () => {
  const open = () => byId('menuBtn').click();
  const isOpen = () => !isHidden('moreMenu') && byId('menuBtn').getAttribute('aria-expanded') === 'true';
  const isClosed = () => isHidden('moreMenu') && byId('menuBtn').getAttribute('aria-expanded') === 'false';

  test('opens on its first entry, and closes from the same button', async () => {
    await openFeed();
    open();
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(byId('markAllReadBtn'));

    open();
    expect(isClosed()).toBe(true);
  });

  test('moves with the keys, past entries that cannot be used', async () => {
    await openFeed({ local: { readItems: ['a1', 'a2', 'b1'] } });
    open();
    expect(document.activeElement).toBe(byId('archiveBtn'));

    const expectMove = (key, id) => {
      expect(press(key).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(byId(id));
    };
    expectMove('ArrowDown', 'settingsLink');
    expectMove('ArrowUp', 'archiveBtn');
    expectMove('ArrowUp', 'helpBtn');
    expectMove('ArrowDown', 'archiveBtn');
    expectMove('End', 'helpBtn');
    expectMove('Home', 'archiveBtn');
  });

  test('Escape closes it before the search, and goes back to its button', async () => {
    await openFeed();
    byId('searchBtn').click();
    open();
    expect(press('Escape').defaultPrevented).toBe(true);

    expect(isClosed()).toBe(true);
    expect(isHidden('searchBox')).toBe(false);
    expect(document.activeElement).toBe(byId('menuBtn'));
  });

  test('Escape closes it when the focus is somewhere else', async () => {
    await openFeed();
    open();
    expect(press('Escape', {}, document.body).defaultPrevented).toBe(true);

    expect(isClosed()).toBe(true);
    expect(document.activeElement).toBe(byId('menuBtn'));
  });

  test.each([
    ['tabbing away', () => press('Tab')],
    ['clicking somewhere else', () => byId('activityList').click()],
    ['picking an entry', () => byId('helpBtn').click()],
  ])('closes after %s', async (_how, leave) => {
    await openFeed();
    open();
    leave();

    expect(isClosed()).toBe(true);
  });

  test('stays open for a click on its status lines', async () => {
    await openFeed();
    open();
    byId('repoCount').click();

    expect(isOpen()).toBe(true);
  });

  test('has only the entries that fit what is on screen', async () => {
    await openFeed({ local: { readItems: ['b1'], collapsedRepos: ['octo/one'] } });
    expect(byId('markAllReadBtn').disabled).toBe(false);
    expect(isHidden('collapseAllBtn')).toBe(true);
    expect(byId('archiveLabel').textContent).toBe('Archive');

    byId('archiveBtn').click();
    expect(byId('markAllReadBtn').disabled).toBe(true);
    expect(byId('archiveLabel').textContent).toBe('Back to feed');

    await openFeed({ local: { collapsedRepos: ['octo/one'] } });
    expect(isHidden('collapseAllBtn')).toBe(false);
    expect(byId('collapseAllBtn').textContent).toBe('Collapse all');
    byId('collapseAllBtn').click();
    await vi.waitFor(() => expect(byId('collapseAllBtn').textContent).toBe('Expand all'));
    expect(getRepos()).toHaveLength(2);
  });

  test('opens the settings and the help', async () => {
    await openFeed();
    byId('settingsLink').click();
    byId('helpBtn').click();

    expect(chrome.runtime.openOptionsPage).toHaveBeenCalledTimes(1);
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: 'https://github.com/jonmartin721/devwatch-github#readme',
    });
  });
});

describe('the theme', () => {
  const isDark = () => document.documentElement.classList.contains('dark-mode');

  test('is dark the first time, and saved', async () => {
    const storage = await openPopup();
    await vi.waitFor(() => expect(byId('darkModeBtn').textContent).toBe('Light mode'));

    expect(isDark()).toBe(true);
    expect(document.documentElement.dataset.colorTheme).toBe('polar');
    expect(storage.sync.read().theme).toBe('dark');
  });

  test('is the one from the settings', async () => {
    const storage = await openPopup({ sync: { theme: 'light', colorTheme: 'graphite' } });
    await vi.waitFor(() => expect(byId('darkModeBtn').textContent).toBe('Dark mode'));

    expect(isDark()).toBe(false);
    expect(document.documentElement.dataset.colorTheme).toBe('graphite');
    expect(storage.sync.read().theme).toBe('light');
  });

  test.each([
    ['dark', false, 'light'],
    ['light', false, 'dark'],
    ['system', true, 'light'],
    ['system', false, 'dark'],
  ])('switches from %s (system dark: %s) to %s', async (theme, systemIsDark, expected) => {
    const matchMedia = () => ({ matches: systemIsDark, addEventListener: () => {} });
    const storage = await openPopup({ sync: { theme }, matchMedia });
    byId('darkModeBtn').click();

    await vi.waitFor(() => expect(storage.sync.read().theme).toBe(expected));
    await vi.waitFor(() =>
      expect(byId('darkModeBtn').textContent).toBe(expected === 'dark' ? 'Light mode' : 'Dark mode')
    );
    expect(isDark()).toBe(expected === 'dark');
  });
});

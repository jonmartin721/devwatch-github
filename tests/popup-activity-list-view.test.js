import { jest, describe, test, beforeEach, expect } from '@jest/globals';

const mockShowError = jest.fn();
const mockSafelyOpenUrl = jest.fn();

let mockState;
let mockFilteredActivities;

jest.unstable_mockModule('../shared/state-manager.js', () => ({
  stateManager: { getFilteredActivities: jest.fn(() => mockFilteredActivities) },
  useState: jest.fn(() => mockState),
}));
jest.unstable_mockModule('../shared/error-handler.js', () => ({ showError: mockShowError }));
jest.unstable_mockModule('../shared/security.js', () => ({ safelyOpenUrl: mockSafelyOpenUrl }));

const { renderActivities } = await import('../popup/views/activity-list-view.js');
const { ActivityListRenderer } = await import('../popup/views/activity-list-renderer.js');

const ACTIVITIES = [
  {
    id: '1',
    repo: 'facebook/react',
    type: 'pr',
    number: 12,
    title: 'Add a hook',
    author: 'ada',
    createdAt: '2026-01-02T10:00:00Z',
    url: 'https://github.com/facebook/react/pull/12',
  },
  {
    id: '2',
    repo: 'facebook/react',
    type: 'issue',
    number: 9,
    title: 'Fix a leak',
    author: 'lin',
    createdAt: '2026-01-02T09:00:00Z',
    url: 'https://github.com/facebook/react/issues/9',
  },
  {
    id: '3',
    repo: 'vuejs/core',
    type: 'release',
    title: 'v3.6.0',
    author: 'bot',
    createdAt: '2026-01-02T08:00:00Z',
    url: 'https://github.com/vuejs/core/releases/tag/v3.6.0',
  },
];

let list;
let renderer;
let actions;

function render(view = {}) {
  renderActivities(
    renderer,
    {
      collapsedRepos: new Set(),
      pinnedRepos: [],
      watchedRepoNames: ['facebook/react', 'vuejs/core'],
      ...view,
    },
    actions
  );
}

function click(selector) {
  list
    .querySelector(selector)
    .dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

describe('Activity List View', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document.body.innerHTML = '<main id="activityList"></main>';
    list = document.getElementById('activityList');
    renderer = new ActivityListRenderer(list);
    mockState = { currentFilter: 'all', showArchive: false, searchQuery: '', readItems: [] };
    mockFilteredActivities = ACTIVITIES;
    mockSafelyOpenUrl.mockResolvedValue(true);
    actions = Object.fromEntries(
      [
        'markAsReadWithAnimation',
        'clearArchive',
        'toggleArchive',
        'toggleRepoCollapse',
        'togglePinRepo',
        'snoozeRepo',
        'markRepoAsRead',
      ].map((name) => [name, jest.fn()])
    );
    chrome.tabs.create = jest.fn();
    chrome.runtime.getURL = jest.fn((path) => `chrome-extension://test/${path}`);
  });

  describe('empty states', () => {
    beforeEach(() => {
      mockFilteredActivities = [];
    });

    test.each([
      ['all', 'No new activity'],
      ['pr', 'No new pull requests'],
      ['issue', 'No new issues'],
      ['release', 'No new releases'],
    ])('names the selected filter (%s)', (currentFilter, message) => {
      mockState.currentFilter = currentFilter;
      render();

      expect(list.querySelector('.empty-state').textContent).toContain(message);
    });

    test('points to adding repositories when none are watched', () => {
      render({ watchedRepoNames: [] });

      expect(list.textContent).toContain('No repositories yet');
      expect(list.querySelector('#optionsLink')).not.toBeNull();
    });

    test('shows a search message without the add button', () => {
      mockState.searchQuery = 'zebra';
      render();

      expect(list.textContent).toContain('No matching activity');
      expect(list.querySelector('#optionsLink')).toBeNull();
    });

    test('shows an empty archive with a way back', () => {
      mockState.showArchive = true;
      render();

      expect(list.textContent).toContain('Archive is empty');
      expect(list.querySelector('#clearArchiveBtn')).toBeNull();
      click('#closeArchiveBtn');
      expect(actions.toggleArchive).toHaveBeenCalledTimes(1);
    });

    test('opens one settings tab however often the feed rendered', () => {
      render();
      render();
      click('#optionsLink');

      expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.create).toHaveBeenCalledWith({
        url: 'chrome-extension://test/options/options.html?showAdd=true#repositories',
      });
    });

    test('renders the feed again after an empty state', () => {
      mockFilteredActivities = ACTIVITIES;
      render();
      mockFilteredActivities = [];
      render();
      mockFilteredActivities = ACTIVITIES;
      render();

      expect(list.querySelectorAll('.activity-item')).toHaveLength(3);
      expect(list.querySelector('.empty-state')).toBeNull();
    });

    test('shows the empty state without a renderer', () => {
      renderer = null;
      render();

      expect(list.textContent).toContain('No new activity');
    });
  });

  describe('feed', () => {
    test('groups activity by repository with its own color and count', () => {
      render();

      const groups = [...list.querySelectorAll('.repo-group')];
      expect(groups.map((group) => group.querySelector('.repo-group-name').textContent)).toEqual([
        'react',
        'core',
      ]);
      expect(groups[0].classList.contains('repo-color-1')).toBe(true);
      expect(groups[1].classList.contains('repo-color-2')).toBe(true);
      expect(groups[0].querySelector('.repo-unread-count').textContent.trim()).toBe('2');
    });

    test('opens an activity by click and by keyboard', () => {
      render();
      click('[data-id="1"] .activity-title');
      list
        .querySelector('[data-id="2"]')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

      expect(mockSafelyOpenUrl.mock.calls.map(([url]) => url)).toEqual([
        ACTIVITIES[0].url,
        ACTIVITIES[1].url,
      ]);
    });

    test('reports links that are not safe to open', async () => {
      mockSafelyOpenUrl.mockResolvedValue(false);
      render();
      click('[data-id="1"] .activity-title');
      await Promise.resolve();

      expect(mockShowError).toHaveBeenCalledWith(
        'errorMessage',
        expect.any(Error),
        null,
        { action: 'open link' },
        3000
      );
    });

    test('marks an item as read without opening it', () => {
      render();
      click('[data-id="2"] .mark-read-btn');

      expect(actions.markAsReadWithAnimation).toHaveBeenCalledWith('2', list.querySelector('[data-id="2"]'));
      expect(mockSafelyOpenUrl).not.toHaveBeenCalled();
    });

    test('runs repository actions without collapsing the repository', () => {
      render();
      click('.repo-pin-btn[data-repo="facebook/react"]');
      click('.repo-snooze-btn[data-repo="facebook/react"]');
      click('.repo-mark-read-btn[data-repo="facebook/react"]');

      expect(actions.togglePinRepo).toHaveBeenCalledWith('facebook/react');
      expect(actions.snoozeRepo).toHaveBeenCalledWith('facebook/react');
      expect(actions.markRepoAsRead).toHaveBeenCalledWith('facebook/react');
      expect(actions.toggleRepoCollapse).not.toHaveBeenCalled();
    });

    test('collapses a repository once per click after several renders', () => {
      render();
      render();
      click('.repo-group-header[data-repo="vuejs/core"] .repo-group-name');

      expect(actions.toggleRepoCollapse).toHaveBeenCalledTimes(1);
      expect(actions.toggleRepoCollapse).toHaveBeenCalledWith('vuejs/core');
    });
  });

  describe('archive', () => {
    beforeEach(() => {
      mockState.showArchive = true;
      mockState.readItems = ['1', '2', '3'];
    });

    test('shows one archive bar with back and clear', () => {
      render();
      render();
      click('#closeArchiveBtn');
      click('#clearArchiveBtn');

      expect(list.querySelectorAll('.archive-bar')).toHaveLength(1);
      expect(actions.toggleArchive).toHaveBeenCalledTimes(1);
      expect(actions.clearArchive).toHaveBeenCalledTimes(1);
    });

    test('removes the archive bar when the feed is back', () => {
      render();
      mockState.showArchive = false;
      mockState.readItems = [];
      render();

      expect(list.querySelector('.archive-bar')).toBeNull();
    });
  });
});

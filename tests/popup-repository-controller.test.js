import { jest, describe, test, beforeEach, afterEach, expect } from '@jest/globals';

import '../background.js';
import { stateManager, useState } from '../shared/state-manager.js';
import {
  clearArchive,
  handleCollapseAll,
  handleMarkAllRead,
  markAsRead,
  markAsReadWithAnimation,
  markRepoAsRead,
  snoozeRepo,
  snoozeRepoWithAnimation,
  togglePinRepo,
  toggleReadState,
  toggleRepoCollapse,
} from '../popup/controllers/repository-controller.js';
import { useFakeStorage } from './fake-storage.js';
import { waitFor } from './wait-for.js';

const onMessage = chrome.runtime.onMessage.addListener.mock.calls[0][0];
const activity = (id, repo = 'octo/one') => ({
  id,
  repo,
  type: 'issue',
  title: id,
  createdAt: new Date(Date.now() - 60000).toISOString(),
});

let storage;
let render;

// What the popup shows, and what is stored. They differ when something else
// changed storage after the popup opened.
async function openPopup({ local = {}, sync = {} } = {}) {
  storage = useFakeStorage({
    local: {
      activities: [activity('a1'), activity('a2'), activity('b1', 'octo/two')],
      readItems: [],
      ...local,
    },
    sync,
  });
  stateManager.initialized = false;
  await stateManager.initialize();
}

const getStored = (key) => storage.local.read()[key];
const getError = () => document.getElementById('errorMessage').textContent;

describe('popup feed actions', () => {
  beforeEach(async () => {
    document.body.innerHTML = '<div id="errorMessage"></div>';
    chrome.runtime.sendMessage.mockImplementation(
      (message) => new Promise((resolve) => onMessage(message, {}, resolve))
    );
    render = jest.fn();
    await openPopup();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('reading', () => {
    test('marks an item as read and unread, in storage and on screen', async () => {
      await toggleReadState('a1', render);
      expect(getStored('readItems')).toEqual(['a1']);
      expect(useState().readItems).toEqual(['a1']);

      await toggleReadState('a1', render);
      expect(getStored('readItems')).toEqual([]);
      expect(useState().readItems).toEqual([]);
      expect(render).toHaveBeenCalledTimes(2);
    });

    test('keeps both when two items are marked at the same time', async () => {
      await Promise.all([toggleReadState('a1', render), toggleReadState('b1', render)]);

      expect(getStored('readItems').sort()).toEqual(['a1', 'b1']);
      expect([...useState().readItems].sort()).toEqual(['a1', 'b1']);
    });

    test('does not save an item that is already read', async () => {
      await openPopup({ local: { readItems: ['a1'] } });
      await markAsRead('a1');

      expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    });

    test('marks everything on screen as read, and nothing else', async () => {
      await storage.local.set({ activities: [activity('new'), ...getStored('activities')] });
      stateManager.setState({ searchQuery: 'octo/one' });
      await handleMarkAllRead(render);
      stateManager.setState({ searchQuery: '' });

      expect(getStored('readItems').sort()).toEqual(['a1', 'a2']);
      expect(render).toHaveBeenCalled();
    });

    test('marks one repository as read', async () => {
      await markRepoAsRead('octo/one', render);

      expect(getStored('readItems').sort()).toEqual(['a1', 'a2']);
      expect(render).toHaveBeenCalled();
    });

    test('does nothing for a repository without unread items', async () => {
      await openPopup({ local: { readItems: ['b1'] } });
      await markRepoAsRead('octo/two', render);

      expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    });

    test('says so and changes nothing on screen when saving fails', async () => {
      allowUnexpectedConsole('error');
      storage.local.onSet = () => {
        throw new Error('disk error');
      };
      await toggleReadState('a1', render);

      expect(useState().readItems).toEqual([]);
      expect(render).not.toHaveBeenCalled();
      expect(getError()).not.toBe('');
    });

    test('marks as read after the animation', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
      const item = document.createElement('div');
      markAsReadWithAnimation('a1', item, render);
      expect(item.classList.contains('removing')).toBe(true);

      await jest.advanceTimersByTimeAsync(300);
      jest.useRealTimers();
      await waitFor(() => expect(render).toHaveBeenCalled());
      expect(getStored('readItems')).toEqual(['a1']);
    });
  });

  describe('archive', () => {
    test('clearing it keeps what a check added after the popup opened', async () => {
      await openPopup({ local: { readItems: ['a2'] } });
      await storage.local.set({ activities: [activity('new'), ...getStored('activities')] });
      await clearArchive(render);

      expect(getStored('activities').map(({ id }) => id)).toEqual(['new', 'a1', 'b1']);
      expect(useState().allActivities.map(({ id }) => id)).toEqual(['new', 'a1', 'b1']);
      expect(useState().readItems).toEqual([]);
      expect(render).toHaveBeenCalled();
    });

    test('says so when clearing fails', async () => {
      allowUnexpectedConsole('error');
      storage.local.onSet = () => {
        throw new Error('disk error');
      };
      await clearArchive(render);

      expect(useState().allActivities).toHaveLength(3);
      expect(getError()).not.toBe('');
    });
  });

  describe('repositories', () => {
    test('collapses and expands one', async () => {
      await toggleRepoCollapse('octo/one', useState().collapsedRepos, render);
      expect(useState().collapsedRepos).toEqual(new Set(['octo/one']));
      expect(getStored('collapsedRepos')).toEqual(['octo/one']);

      await toggleRepoCollapse('octo/one', useState().collapsedRepos, render);
      expect(useState().collapsedRepos).toEqual(new Set());
      expect(getStored('collapsedRepos')).toEqual([]);
      expect(render).toHaveBeenCalledTimes(2);
    });

    test('collapses all, then expands all', async () => {
      await openPopup({ local: { collapsedRepos: ['octo/one', 'octo/hidden'] } });
      await handleCollapseAll(useState().collapsedRepos, render);
      expect(getStored('collapsedRepos').sort()).toEqual(['octo/hidden', 'octo/one', 'octo/two']);

      await handleCollapseAll(useState().collapsedRepos, render);
      expect(getStored('collapsedRepos')).toEqual(['octo/hidden']);
      expect(useState().collapsedRepos).toEqual(new Set(['octo/hidden']));
    });

    test('pins and unpins one, keeping pins made somewhere else', async () => {
      await openPopup({ sync: { pinnedRepos: ['octo/one'] } });
      await storage.sync.set({ pinnedRepos: ['octo/one', 'octo/elsewhere'] });
      const setPinnedRepos = jest.fn();

      await togglePinRepo('octo/two', ['octo/one'], setPinnedRepos, render);
      expect(storage.sync.read().pinnedRepos).toEqual(['octo/one', 'octo/elsewhere', 'octo/two']);
      expect(setPinnedRepos).toHaveBeenCalledWith(['octo/one', 'octo/elsewhere', 'octo/two']);

      await togglePinRepo('octo/one', useState().pinnedRepos, setPinnedRepos, render);
      expect(storage.sync.read().pinnedRepos).toEqual(['octo/elsewhere', 'octo/two']);
      expect(useState().pinnedRepos).toEqual(['octo/elsewhere', 'octo/two']);
    });

    test('says so and keeps the old pins when saving fails', async () => {
      allowUnexpectedConsole('error');
      storage.sync.onSet = () => {
        throw new Error('disk error');
      };
      await togglePinRepo('octo/one', [], undefined, render);

      expect(useState().pinnedRepos).toEqual([]);
      expect(render).not.toHaveBeenCalled();
      expect(getError()).not.toBe('');
    });

    test('snoozing keeps the activity stored', async () => {
      const reload = jest.fn();
      await snoozeRepo('octo/one', reload);

      expect(storage.sync.read().snoozedRepos).toEqual([{ repo: 'octo/one', expiresAt: expect.any(Number) }]);
      expect(getStored('activities')).toHaveLength(3);
      expect(reload).toHaveBeenCalled();
    });

    test('snoozes after the animation', async () => {
      const header = document.createElement('div');
      const items = document.createElement('div');
      const reload = jest.fn();
      snoozeRepoWithAnimation('octo/one', header, items, reload);
      expect(header.classList.contains('removing')).toBe(true);
      expect(items.classList.contains('removing')).toBe(true);
      expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();

      await waitFor(() => expect(reload).toHaveBeenCalled());
      expect(storage.sync.read().snoozedRepos).toHaveLength(1);
    });
  });
});

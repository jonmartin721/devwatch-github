import { readFileSync } from 'node:fs';
import { describe, test, expect, beforeEach, vi } from 'vitest';

import '../../../background.js';
import { useFakeStorage } from '../../support/fake-storage.js';
import { createIssue, getRequestedPaths, mockGitHub } from '../../support/fake-github.js';

// The real page with the real service worker behind it
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const popupHtml = readFileSync(manifest.action.default_popup, 'utf8');
const onMessage = chrome.runtime.onMessage.addListener.mock.calls[0][0];
const onStorageChanged = chrome.storage.onChanged.addListener.mock.calls[0][0];
const byId = (id) => document.getElementById(id);
// One time for the whole file, so items made a moment apart keep their order
const now = Date.now();
const ago = (minutes) => new Date(now - minutes * 60000).toISOString();
const watch = (fullName) => ({ fullName, addedAt: ago(90000) });
const activity = (id, repo) => ({
  id,
  repo,
  type: 'issue',
  title: `Title ${id}`,
  author: 'octocat',
  createdAt: ago(60),
  url: `https://github.com/${repo}/issues/1`,
});

let storage;

async function openPopup({ local = {}, sync = {} } = {}) {
  storage = useFakeStorage({
    local: {
      onboarding_state: { currentStep: 4, completed: true, skippedSteps: [], data: {} },
      watchedRepos: [watch('octo/one'), watch('octo/two')],
      activities: [activity('a1', 'octo/one'), activity('b1', 'octo/two')],
      readItems: [],
      ...local,
    },
    sync,
  });
  storage.onChanged.addListener(onStorageChanged);
  document.documentElement.innerHTML = popupHtml.replace(/<!DOCTYPE html>/, '');
  vi.resetModules();
  const { initializePopup } = await import('../../../popup/popup.js');
  await initializePopup();
  await vi.waitFor(() => expect(document.querySelector('.activity-title')).not.toBeNull());
}

const getTitles = () =>
  [...document.querySelectorAll('.activity-title')].map(({ lastChild }) => lastChild.textContent);

describe('popup page', () => {
  beforeEach(() => {
    chrome.runtime.getURL = (path) => `chrome-extension://devwatch/${path}`;
    chrome.runtime.sendMessage.mockImplementation(
      (message) => new Promise((resolve) => onMessage(message, {}, resolve))
    );
    mockGitHub();
  });

  test('the refresh button checks GitHub and shows what is new', async () => {
    await openPopup();
    expect(getTitles()).toEqual(['Title a1', 'Title b1']);

    mockGitHub([['octo/one/issues', { body: [createIssue('octo/one', 7, ago(1))] }]]);
    byId('refreshBtn').click();

    await vi.waitFor(() => expect(getTitles()).toContain('Item 7'), 3000);
    expect(getRequestedPaths()).toContain('octo/two/releases');
  });

  test('searching narrows the feed until the search is closed', async () => {
    await openPopup();
    byId('searchBtn').click();
    expect(document.activeElement).toBe(byId('searchInput'));
    byId('searchInput').value = 'TITLE B1';
    byId('searchInput').dispatchEvent(new Event('input'));
    expect(getTitles()).toEqual(['Title b1']);

    byId('searchBtn').click();
    expect(byId('searchBox').classList.contains('hidden')).toBe(true);
    expect(byId('searchInput').value).toBe('');
    expect(getTitles()).toEqual(['Title a1', 'Title b1']);
  });

  test('the archive holds what was read, and the button goes back to the feed', async () => {
    await openPopup({ local: { readItems: ['a1'] } });
    expect(getTitles()).toEqual(['Title b1']);

    byId('archiveBtn').click();
    expect(getTitles()).toEqual(['Title a1']);
    byId('archiveBtn').click();
    expect(getTitles()).toEqual(['Title b1']);
  });

  test('clearing the archive from the menu keeps unread items', async () => {
    await openPopup({ local: { readItems: ['a1'] } });
    byId('archiveBtn').click();
    await vi.waitFor(() => expect(byId('clearArchiveBtn')).not.toBeNull());
    byId('clearArchiveBtn').click();

    await vi.waitFor(() => expect(storage.local.read().readItems).toEqual([]));
    expect(storage.local.read().activities.map(({ id }) => id)).toEqual(['b1']);
  });

  describe('after personal access tokens stopped working', () => {
    test('asks to reconnect, until it is dismissed', async () => {
      await openPopup({ local: { reconnectNotice: true } });
      expect(byId('reconnectNotice').classList.contains('hidden')).toBe(false);

      byId('dismissReconnectBtn').click();
      await vi.waitFor(() => expect(byId('reconnectNotice').classList.contains('hidden')).toBe(true));
      expect(storage.local.read().reconnectNotice).toBe(false);
    });

    test('opens the page where GitHub is connected', async () => {
      await openPopup({ local: { reconnectNotice: true } });
      byId('reconnectBtn').click();

      expect(chrome.tabs.create).toHaveBeenCalledWith({
        url: 'chrome-extension://devwatch/options/options.html#setup',
      });
      expect(readFileSync('options/options.html', 'utf8')).toContain('data-tab="setup"');
    });

    test('says nothing to everyone else', async () => {
      await openPopup();

      expect(byId('reconnectNotice').classList.contains('hidden')).toBe(true);
    });
  });
});

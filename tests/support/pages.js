import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

import '../../background.js';
import { setAuthSession } from '../../shared/storage-helpers.js';
import { mockGitHub } from './fake-github.js';
import { useFakeStorage } from './fake-storage.js';

const answerMessage = chrome.runtime.onMessage.addListener.mock.calls[0][0];
const tellServiceWorker = chrome.storage.onChanged.addListener.mock.calls[0][0];

export const byId = (id) => document.getElementById(id);
export const isHidden = (id) => byId(id).classList.contains('hidden');
export const watch = (fullName, extra = {}) => ({
  fullName,
  addedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});
export const getNames = (repos = []) => repos.map(({ fullName }) => fullName);
export const getToasts = () =>
  [...document.querySelectorAll('.toast-message')].map(({ textContent }) => textContent);

/** Changes a field like a person does */
export function change(id, value) {
  const input = byId(id);
  if (input.type === 'checkbox' || input.type === 'radio') {
    input.checked = value;
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Presses a key, and returns the event to check what the page did with it */
export function press(key, options = {}, target = document.activeElement) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event;
}

const listeners = [document, window].map((target) => [target, target.addEventListener.bind(target)]);
let openedPage = new AbortController();

// Every page of a test file shares one document. What the last page listens to
// has to go, and the new one has to start when it is ready.
function trackListeners() {
  openedPage.abort();
  openedPage = new AbortController();
  const { signal } = openedPage;
  const starters = [];

  listeners.forEach(([target, addEventListener]) => {
    target.addEventListener = (type, listener, options) => {
      if (type === 'DOMContentLoaded') {
        starters.push(listener);
        return;
      }
      const settings = typeof options === 'boolean' ? { capture: options } : options;
      addEventListener(type, listener, { ...settings, signal });
    };
  });
  return starters;
}

/**
 * Opens a real page of the extension, with real storage and the real service
 * worker behind it.
 * @param {string} path - The page, without what comes after it
 * @param {() => Promise<*>} runScript
 * @param {Object} [options]
 * @param {Object} [options.local] - What chrome.storage.local starts with
 * @param {Object} [options.sync] - What chrome.storage.sync starts with
 * @param {Object} [options.session] - Who is signed in to GitHub
 * @param {Array} [options.github] - What GitHub answers, see mockGitHub()
 * @param {string} [options.address] - What comes after the path
 * @param {Function} [options.matchMedia] - What the system prefers, light by default
 * @param {boolean} [options.keepsBrowserData] - Whether localStorage stays as it is
 * @param {Object} [options.storage] - The storage of an earlier page, to open another one on it
 * @param {Function} [options.prepare] - Gets the storage before the page opens
 * @returns {Promise<Object>} The storage, to check what was saved
 */
async function openPage(
  path,
  runScript,
  {
    local = {},
    sync = {},
    session,
    github,
    address = '',
    matchMedia = () => ({ matches: false, addEventListener: () => {} }),
    keepsBrowserData = false,
    storage: earlierStorage,
    prepare,
  } = {}
) {
  if (github || !earlierStorage) {
    mockGitHub(github);
  }
  if (!keepsBrowserData) {
    localStorage.clear();
  }
  window.matchMedia = matchMedia;
  navigator.clipboard = { writeText: vi.fn(async () => undefined) };
  global.confirm = vi.fn(() => true);
  chrome.runtime.sendMessage.mockImplementation(
    (message) => new Promise((resolve) => answerMessage(message, {}, resolve))
  );
  chrome.runtime.getURL = (file) => `chrome-extension://devwatch/${file}`;
  chrome.runtime.getManifest = () => ({ version: '1.3.0' });
  chrome.alarms.clear.mockImplementation((_name, callback) => callback());
  chrome.alarms.create.mockImplementation((_name, _options, callback) => callback());

  const storage = earlierStorage ?? useFakeStorage({ local, sync });
  if (session) {
    await setAuthSession(session);
    // Signing in clears what is known about GitHub
    await storage.local.set(local);
  }
  if (!earlierStorage) {
    storage.onChanged.addListener(tellServiceWorker);
  }
  await prepare?.(storage);

  document.documentElement.innerHTML = readFileSync(path, 'utf8').replace(/<!DOCTYPE html>/, '');
  history.replaceState(null, '', `/${path}${address}`);

  const starters = trackListeners();
  vi.resetModules();
  await runScript();
  await Promise.all(starters.map((start) => start()));
  return storage;
}

/** See openPage() for the options */
export function openSettings(options) {
  return openPage('options/options.html', () => import('../../options/options.js'), options);
}

/** Opens the popup with setup done. See openPage() for the options. */
export function openPopup({ local, ...options } = {}) {
  return openPage('popup/popup.html', () => import('../../popup/popup.js'), {
    ...options,
    local: { onboarding_state: { currentStep: 4, completed: true, skippedSteps: [], data: {} }, ...local },
  });
}

/** Opens the popup at one step of setup. See openPage() for the options. */
export function openSetup(currentStep, { data = {}, local, ...options } = {}) {
  return openPopup({
    ...options,
    local: { onboarding_state: { currentStep, completed: false, skippedSteps: [], data }, ...local },
  });
}

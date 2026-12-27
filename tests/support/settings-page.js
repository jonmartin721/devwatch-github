import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

import '../../background.js';
import { setAuthSession } from '../../shared/storage-helpers.js';
import { mockGitHub } from './fake-github.js';
import { useFakeStorage } from './fake-storage.js';

const html = readFileSync('options/options.html', 'utf8').replace(/<!DOCTYPE html>/, '');
const answerMessage = chrome.runtime.onMessage.addListener.mock.calls[0][0];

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

/**
 * Opens the real settings page, with real storage and the real service worker
 * behind it.
 * @param {Object} [options]
 * @param {Object} [options.local] - What chrome.storage.local starts with
 * @param {Object} [options.sync] - What chrome.storage.sync starts with
 * @param {Object} [options.session] - Who is signed in to GitHub
 * @param {Array} [options.github] - What GitHub answers, see mockGitHub()
 * @param {string} [options.address] - What comes after options.html
 * @param {Function} [options.matchMedia] - What the system prefers, light by default
 * @param {boolean} [options.keepsBrowserData] - Whether localStorage stays as it is
 * @param {Function} [options.prepare] - Gets the storage before the page opens
 * @returns {Promise<Object>} The storage, to check what was saved
 */
export async function openSettings({
  local = {},
  sync = {},
  session,
  github,
  address = '',
  matchMedia = () => ({ matches: false, addEventListener: () => {} }),
  keepsBrowserData = false,
  prepare,
} = {}) {
  mockGitHub(github);
  if (!keepsBrowserData) {
    localStorage.clear();
  }
  window.matchMedia = matchMedia;
  navigator.clipboard = { writeText: vi.fn(async () => undefined) };
  global.confirm = vi.fn(() => true);
  chrome.runtime.sendMessage.mockImplementation(
    (message) => new Promise((resolve) => answerMessage(message, {}, resolve))
  );
  chrome.runtime.getURL = (path) => `chrome-extension://devwatch/${path}`;
  chrome.runtime.getManifest = () => ({ version: '1.3.0' });
  chrome.alarms.clear.mockImplementation((_name, callback) => callback());
  chrome.alarms.create.mockImplementation((_name, _options, callback) => callback());

  const storage = useFakeStorage({ local, sync });
  if (session) {
    await setAuthSession(session);
    // Signing in clears what is known about GitHub
    await storage.local.set(local);
  }

  await prepare?.(storage);

  document.documentElement.innerHTML = html;
  history.replaceState(null, '', `/options/options.html${address}`);

  const starters = [];
  const addEventListener = vi.spyOn(document, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'DOMContentLoaded') starters.push(listener);
  });
  vi.resetModules();
  await import('../../options/options.js');
  addEventListener.mockRestore();
  await Promise.all(starters.map((start) => start()));
  return storage;
}

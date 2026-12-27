import { describe, test, expect, beforeEach, vi } from 'vitest';

import { applyColorTheme, applyTheme } from '../../shared/utils.js';
import { useFakeStorage } from '../support/fake-storage.js';

let systemScheme;

async function openPage(sync = {}) {
  useFakeStorage({ sync });
  vi.resetModules();
  await import('../../shared/theme-boot.js');
}

function setSystemDark(isDark) {
  systemScheme.matches = isDark;
  systemScheme.addEventListener.mock.calls.forEach(([, listener]) => listener());
}

const getLook = () => {
  const [root, body] = [document.documentElement, document.body].map((element) => ({
    dark: element.classList.contains('dark-mode'),
    color: element.dataset.colorTheme,
  }));
  expect(root).toEqual(body);
  expect(document.documentElement.style.colorScheme).toBe(root.dark ? 'dark' : 'light');
  return root;
};

beforeEach(() => {
  document.documentElement.innerHTML = '<body></body>';
  document.documentElement.removeAttribute('class');
  document.documentElement.removeAttribute('style');
  localStorage.clear();
  systemScheme = { matches: false, addEventListener: vi.fn() };
  window.matchMedia = () => systemScheme;
});

describe('the theme while a page opens', () => {
  test('is the last one used, then the saved one', async () => {
    localStorage.setItem(
      'devwatch:theme-preferences',
      JSON.stringify({ theme: 'light', colorTheme: 'obsidian' })
    );
    const storage = useFakeStorage();
    let answer;
    storage.sync.get.mockImplementation((_keys, callback) => {
      answer = callback;
    });
    vi.resetModules();
    await import('../../shared/theme-boot.js');
    expect(getLook()).toEqual({ dark: false, color: 'obsidian' });

    answer({ theme: 'dark', colorTheme: 'graphite' });
    await vi.waitFor(() => expect(getLook()).toEqual({ dark: true, color: 'graphite' }));
  });

  test('is dark and polar on a new install', async () => {
    await openPage();

    await vi.waitFor(() => expect(getLook()).toEqual({ dark: true, color: 'polar' }));
  });

  test('ignores the system once a theme is picked', async () => {
    systemScheme.matches = true;
    await openPage({ theme: 'system', colorTheme: 'polar' });
    applyTheme('dark');
    applyColorTheme('graphite');
    setSystemDark(false);

    expect(getLook()).toEqual({ dark: true, color: 'graphite' });
  });

  test('follows the system once the system theme is picked', async () => {
    systemScheme.matches = true;
    await openPage();
    applyTheme('system');
    expect(getLook().dark).toBe(true);

    setSystemDark(false);
    expect(getLook().dark).toBe(false);
  });
});

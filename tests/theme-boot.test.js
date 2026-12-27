import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { applyColorTheme, applyTheme } from '../shared/utils.js';

async function loadThemeBootModule() {
  jest.resetModules();
  return import(`../shared/theme-boot.js?test=${Date.now()}-${Math.random()}`);
}

describe('theme boot', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-color-theme');
    document.documentElement.style.colorScheme = '';
    document.body.className = '';
    document.body.removeAttribute('data-color-theme');
    localStorage.clear();

    window.matchMedia = jest.fn().mockReturnValue({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });

    global.chrome = {
      storage: {
        sync: {
          get: jest.fn((keys, callback) => {
            callback({
              theme: 'dark',
              colorTheme: 'graphite',
            });
          }),
        },
      },
    };
  });

  test('hydrates the document theme from cached preferences immediately', async () => {
    localStorage.setItem(
      'devwatch:theme-preferences',
      JSON.stringify({
        theme: 'dark',
        colorTheme: 'obsidian',
      })
    );

    await loadThemeBootModule();

    expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
    expect(document.body.classList.contains('dark-mode')).toBe(true);
    expect(document.documentElement.getAttribute('data-color-theme')).toBe('graphite');
    expect(document.body.getAttribute('data-color-theme')).toBe('graphite');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  test('falls back to dark + polar when nothing is cached or stored', async () => {
    chrome.storage.sync.get.mockImplementation((keys, callback) => {
      callback({});
    });

    await loadThemeBootModule();

    expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
    expect(document.body.classList.contains('dark-mode')).toBe(true);
    expect(document.documentElement.getAttribute('data-color-theme')).toBe('polar');
    expect(document.body.getAttribute('data-color-theme')).toBe('polar');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  test('keeps a theme picked after load when the system color scheme changes', async () => {
    const systemScheme = { matches: true, addEventListener: jest.fn() };
    window.matchMedia.mockReturnValue(systemScheme);
    chrome.storage.sync.get.mockImplementation((keys, callback) => {
      callback({ theme: 'system', colorTheme: 'polar' });
    });

    await loadThemeBootModule();
    applyTheme('dark');
    applyColorTheme('graphite');

    systemScheme.matches = false;
    const [, onSchemeChange] = systemScheme.addEventListener.mock.calls[0];
    onSchemeChange();

    expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
    expect(document.body.getAttribute('data-color-theme')).toBe('graphite');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  test('follows the system color scheme when the system theme is picked after load', async () => {
    const systemScheme = { matches: true, addEventListener: jest.fn() };
    window.matchMedia.mockReturnValue(systemScheme);

    await loadThemeBootModule();
    applyTheme('system');
    expect(document.body.classList.contains('dark-mode')).toBe(true);

    systemScheme.matches = false;
    const [, onSchemeChange] = systemScheme.addEventListener.mock.calls[0];
    onSchemeChange();

    expect(document.body.classList.contains('dark-mode')).toBe(false);
  });
});

import { jest, describe, test, beforeEach, expect } from '@jest/globals';

// Import after jest is available
const { toggleDarkMode, updateDarkModeLabel } = await import('../popup/controllers/theme-controller.js');

describe('Theme Controller', () => {
  beforeEach(() => {
    document.body.innerHTML = '<button id="darkModeBtn">Light mode</button>';

    global.chrome = {
      storage: {
        sync: {
          get: jest.fn((keys, callback) => {
            callback({ theme: 'light' });
            return Promise.resolve({ theme: 'light' });
          }),
          set: jest.fn((items, callback) => {
            if (callback) callback();
            return Promise.resolve();
          }),
        },
      },
    };
  });

  describe('toggleDarkMode', () => {
    test('toggles theme and updates storage', async () => {
      await toggleDarkMode();

      expect(chrome.storage.sync.set).toHaveBeenCalled();
    });

    test.each([
      [true, 'light'],
      [false, 'dark'],
    ])('leaves the system theme for the opposite look (system dark: %s)', async (systemIsDark, expected) => {
      window.matchMedia = jest.fn(() => ({ matches: systemIsDark }));
      chrome.storage.sync.get = jest.fn((keys, callback) => callback({ theme: 'system' }));

      await toggleDarkMode();

      expect(chrome.storage.sync.set).toHaveBeenCalledWith({ theme: expected }, expect.any(Function));
      expect(document.body.classList.contains('dark-mode')).toBe(expected === 'dark');
    });
  });

  describe('updateDarkModeLabel', () => {
    test.each([
      ['light', 'Dark mode'],
      ['dark', 'Light mode'],
    ])('names the look it switches to (%s)', async (theme, label) => {
      chrome.storage.sync.get = jest.fn((keys, callback) => callback({ theme }));

      await updateDarkModeLabel();

      expect(document.getElementById('darkModeBtn').textContent).toBe(label);
    });

    test('handles missing button gracefully', async () => {
      document.body.innerHTML = '';

      await expect(updateDarkModeLabel()).resolves.not.toThrow();
    });
  });
});

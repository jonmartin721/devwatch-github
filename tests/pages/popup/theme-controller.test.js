import { describe, test, expect, beforeEach } from 'vitest';

import { toggleDarkMode, updateDarkModeLabel } from '../../../popup/controllers/theme-controller.js';
import { useFakeStorage } from '../../support/fake-storage.js';

const getLabel = () => document.getElementById('darkModeBtn').textContent;

describe('the dark mode button', () => {
  beforeEach(() => {
    document.body.innerHTML = '<button id="darkModeBtn"></button>';
  });

  test.each([
    ['light', false, 'dark'],
    ['dark', false, 'light'],
    ['system', true, 'light'],
    ['system', false, 'dark'],
  ])('switches from %s (system dark: %s) to %s', async (theme, systemIsDark, expected) => {
    window.matchMedia = () => ({ matches: systemIsDark });
    const storage = useFakeStorage({ sync: { theme } });
    await updateDarkModeLabel();
    expect(getLabel()).toBe(expected === 'dark' ? 'Dark mode' : 'Light mode');

    await toggleDarkMode();
    expect(storage.sync.read().theme).toBe(expected);
    expect(document.body.classList.contains('dark-mode')).toBe(expected === 'dark');
    expect(getLabel()).toBe(expected === 'dark' ? 'Light mode' : 'Dark mode');
  });
});

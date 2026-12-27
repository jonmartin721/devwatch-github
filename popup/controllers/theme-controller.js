import { getSyncItem, setSyncItem } from '../../shared/storage-helpers.js';
import { applyTheme, DEFAULT_THEME, prefersDarkMode } from '../../shared/utils.js';

async function isDarkThemeActive() {
  const theme = await getSyncItem('theme', DEFAULT_THEME);
  return theme === 'dark' || (theme === 'system' && prefersDarkMode());
}

export async function toggleDarkMode() {
  const newTheme = (await isDarkThemeActive()) ? 'light' : 'dark';

  await setSyncItem('theme', newTheme);
  applyTheme(newTheme);
  await updateDarkModeLabel();
}

export async function updateDarkModeLabel() {
  const button = document.getElementById('darkModeBtn');
  if (!button) return;

  button.textContent = (await isDarkThemeActive()) ? 'Light mode' : 'Dark mode';
}

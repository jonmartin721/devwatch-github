import { getSyncItem, setSyncItem } from '../../shared/storage-helpers.js';
import { applyColorTheme, applyTheme, DEFAULT_THEME, prefersDarkMode } from '../../shared/utils.js';

const isDark = (theme) => theme === 'dark' || (theme === 'system' && prefersDarkMode());

function showTheme(theme) {
  applyTheme(theme);
  document.getElementById('darkModeBtn').textContent = isDark(theme) ? 'Light mode' : 'Dark mode';
}

async function toggleDarkMode() {
  const theme = isDark(await getSyncItem('theme', DEFAULT_THEME)) ? 'light' : 'dark';
  await setSyncItem('theme', theme);
  showTheme(theme);
}

export async function setupTheme() {
  document.getElementById('darkModeBtn').addEventListener('click', toggleDarkMode);

  const savedTheme = await getSyncItem('theme', null);
  showTheme(savedTheme ?? DEFAULT_THEME);
  applyColorTheme(await getSyncItem('colorTheme', 'polar'));

  if (savedTheme === null) {
    await setSyncItem('theme', DEFAULT_THEME);
  }
}

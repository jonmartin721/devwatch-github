import { getSyncItem } from '../../shared/storage-helpers.js';
import { DEFAULT_THEME, applyTheme } from '../../shared/utils.js';

export function setupThemeListener() {
  const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  darkModeQuery.addEventListener('change', async () => {
    const theme = await getSyncItem('theme', DEFAULT_THEME);
    if (theme === 'system') {
      applyTheme(theme);
    }
  });
}

import { getDefaultSettings } from '../shared/settings-schema.js';
import { getSettings } from '../shared/storage-helpers.js';
import { NotificationManager } from '../shared/ui/notification-manager.js';
import { setupBackup } from './controllers/backup-controller.js';
import { setupDataControls } from './controllers/data-controller.js';
import { setupImport } from './controllers/import-controller.js';
import { setupPreferences } from './controllers/preferences-controller.js';
import { setupSidebarStatus } from './controllers/sidebar-controller.js';
import { setupSignIn } from './controllers/sign-in-controller.js';
import { setupSnoozedRepos } from './controllers/snooze-controller.js';
import { setupTabs } from './controllers/tabs-controller.js';
import { setupWatchList } from './controllers/watch-list-controller.js';
import { showReleaseNotes } from './views/release-notes.js';

async function loadSettings() {
  try {
    return await getSettings();
  } catch (error) {
    console.error('Error loading settings:', error);
    return { watchedRepos: [], ...getDefaultSettings() };
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  NotificationManager.getInstance().init();
  setupTabs();

  const settings = await loadSettings();
  setupWatchList(settings);
  setupPreferences(settings);
  setupSnoozedRepos(settings);
  setupImport();
  setupBackup();
  setupDataControls();

  await Promise.all([setupSignIn(), setupSidebarStatus(), showReleaseNotes()]);
});

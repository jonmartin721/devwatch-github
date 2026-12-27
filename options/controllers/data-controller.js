import { getDefaultSettings } from '../../shared/settings-schema.js';
import {
  clearActivityData,
  clearAuthSession,
  updateLocalItems,
  withStorageLock,
} from '../../shared/storage-helpers.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { cancelSignIn } from './sign-in-controller.js';

const notifications = NotificationManager.getInstance();

/**
 * @param {string} buttonId
 * @param {Object} options
 * @param {string} [options.question] - Asked before anything is cleared
 * @param {() => Promise<*>} options.clear
 * @param {string} options.success
 * @param {string} options.failure
 */
function setupClearButton(buttonId, { question, clear, success, failure }) {
  document.getElementById(buttonId).addEventListener('click', async () => {
    if (question && !confirm(question)) {
      return;
    }

    try {
      await clear();
      chrome.runtime.sendMessage({ action: 'clearBadge' });
      notifications.success(success);
    } catch (error) {
      console.error(`${failure}:`, error);
      notifications.error(failure);
    }
  });
}

async function resetEverything() {
  await cancelSignIn();
  await withStorageLock(async () => {
    await clearAuthSession();
    await chrome.storage.sync.clear();
    await chrome.storage.local.clear();
  });

  chrome.runtime.sendMessage({ action: 'updateInterval', interval: getDefaultSettings().checkInterval });
  setTimeout(() => window.location.reload(), 1000);
}

export function setupDataControls() {
  setupClearButton('clearCacheBtn', {
    clear: () => updateLocalItems([], () => ({ activities: [], readItems: [] })),
    success: 'Cache cleared',
    failure: 'Failed to clear cache',
  });
  setupClearButton('clearAllDataBtn', {
    question:
      'This will clear all cached data and activity history, but preserve your settings and repositories.\n\nAre you sure you want to continue?',
    clear: clearActivityData,
    success: 'Data cleared',
    failure: 'Failed to clear data',
  });
  setupClearButton('resetSettingsBtn', {
    question:
      'This will reset ALL settings to defaults and clear your GitHub connection and repositories.\n\nThis action cannot be undone. Are you sure?',
    clear: resetEverything,
    success: 'Settings reset to defaults',
    failure: 'Failed to reset settings',
  });
}

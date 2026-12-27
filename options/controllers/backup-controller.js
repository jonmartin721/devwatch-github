import { getInput } from '../../shared/dom.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { getSettings, setWatchedRepos, updateSettings } from '../../shared/storage-helpers.js';
import { pickSyncSettings } from '../../shared/settings-schema.js';
import { getRepoFullName } from '../../shared/repo-service.js';
import { isValidRepoFormat } from '../../shared/repository-validator.js';

const notifications = NotificationManager.getInstance();

async function exportSettings() {
  try {
    const settings = await getSettings();

    const exportData = {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      settings: {
        watchedRepos: settings.watchedRepos,
        ...pickSyncSettings(settings),
      },
    };

    const jsonString = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `github-devwatch-settings-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    notifications.success('Settings exported successfully');
  } catch (error) {
    console.error('Export error:', error);
    notifications.error('Failed to export settings');
  }
}

/**
 * Read what a settings file has in it. Anything it leaves out stays as it is.
 * @param {Object} importData - Parsed settings file
 * @returns {{settings: Object, repos: Array|null, skippedCount: number}} repos is null when the file has no list
 * @throws {Error} If there is nothing to import
 */
function readImportData(importData) {
  const source = importData?.settings;
  const settings = source && typeof source === 'object' ? pickSyncSettings(source) : {};
  const importedRepos = Array.isArray(source?.watchedRepos) ? source.watchedRepos : null;

  if (!importedRepos && Object.keys(settings).length === 0) {
    throw new Error('This file has no DevWatch settings.');
  }

  const repos = importedRepos?.filter((repo) => isValidRepoFormat(getRepoFullName(repo))) ?? null;
  if (importedRepos?.length > 0 && repos.length === 0) {
    throw new Error('None of the repositories in this file have a valid name.');
  }

  return { settings, repos, skippedCount: (importedRepos?.length ?? 0) - (repos?.length ?? 0) };
}

function getImportQuestion(repos, currentRepos) {
  const reposChange = repos
    ? `Your ${currentRepos.length} watched repositories will be replaced with the ${repos.length} in this file.`
    : 'Your watched repositories stay the same, because this file has none.';

  return `Replace your settings with the ones in this file?\n\n${reposChange} Your GitHub connection stays the same.`;
}

async function saveImport({ settings, repos }, previousSettings) {
  await updateSettings(settings);

  if (!repos) {
    return;
  }

  try {
    await setWatchedRepos(repos);
  } catch (error) {
    await updateSettings(pickSyncSettings(previousSettings));
    throw error;
  }
}

async function importSettings(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const imported = readImportData(JSON.parse(await file.text()));
    const previousSettings = await getSettings();

    if (!confirm(getImportQuestion(imported.repos, previousSettings.watchedRepos))) {
      notifications.info('Import cancelled');
      return;
    }

    await saveImport(imported, previousSettings);
    const { settings, skippedCount } = imported;

    if (settings.checkInterval) {
      chrome.runtime.sendMessage({
        action: 'updateInterval',
        interval: settings.checkInterval,
      });
    }

    if (skippedCount > 0) {
      notifications.warning(
        `Settings imported. Skipped ${skippedCount} invalid repository ${skippedCount === 1 ? 'name' : 'names'}.`
      );
    } else {
      notifications.success('Settings imported successfully - reloading page...');
    }

    setTimeout(() => {
      window.location.reload();
    }, 1500);
  } catch (error) {
    console.error('Import error:', error);
    notifications.error('Failed to import settings: ' + error.message);
  } finally {
    event.target.value = '';
  }
}

export function setupBackup() {
  const fileInput = getInput('importFileInput');

  document.getElementById('exportBtn').addEventListener('click', exportSettings);
  document.getElementById('importBtn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', importSettings);
}

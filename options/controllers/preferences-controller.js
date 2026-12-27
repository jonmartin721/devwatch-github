import { findAll, getInput } from '../../shared/dom.js';
import { CATEGORY_SETTINGS, createCategorySettings } from '../../shared/settings-schema.js';
import { getSettings, getSyncItem, updateSettings, updateSyncItems } from '../../shared/storage-helpers.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { DEFAULT_THEME, applyColorTheme, applyTheme } from '../../shared/utils.js';

const THEME_NAMES = { light: 'Light Mode', dark: 'Dark Mode', system: 'System Theme' };
const CATEGORY_NAMES = { prs: 'Pull requests', issues: 'Issues', releases: 'Releases' };
const DEFAULT_EXPIRY_HOURS = 24;
const MAX_EXPIRY_HOURS = 168;

const notifications = NotificationManager.getInstance();

/**
 * @param {string} name - Of the radio buttons, and the setting they change
 * @param {string|number} savedValue
 * @param {(value: string) => string} apply - Uses the new value, and says what changed
 */
function setupRadioSetting(name, savedValue, apply) {
  const radios = /** @type {Array<HTMLInputElement>} */ (findAll(`input[name="${name}"]`));
  radios.forEach((radio) => {
    radio.checked = radio.value === String(savedValue);
    radio.addEventListener('change', async () => {
      await updateSettings({ [name]: radio.value });
      notifications.info(apply(radio.value));
    });
  });
}

function getLabel(name) {
  return document.querySelector(`input[name="${name}"]:checked + label`).textContent.trim();
}

/**
 * @param {string} name - Of the switch, and the setting it changes
 * @param {boolean} savedValue
 * @param {(isOn: boolean) => void} announce
 */
function setupSwitchSetting(name, savedValue, announce) {
  const input = getInput(name);
  input.checked = savedValue;
  input.addEventListener('change', async () => {
    await updateSettings({ [name]: input.checked });
    announce(input.checked);
  });
}

function setupExpirySetting(savedHours) {
  const toggle = getInput('itemExpiryEnabled');
  const input = getInput('itemExpiryHours');
  const save = async (hours) => {
    document.getElementById('itemExpiryInputRow').classList.toggle('d-none', hours === null);
    if (hours !== null) {
      input.value = String(hours);
    }
    await updateSettings({ itemExpiryHours: hours });
    notifications.info(
      hours === null
        ? 'Old activity stays in your feed'
        : `Activity older than ${hours} hours will be removed`
    );
  };

  toggle.checked = savedHours !== null;
  input.value = savedHours === null ? '' : String(savedHours);
  document.getElementById('itemExpiryInputRow').classList.toggle('d-none', savedHours === null);

  toggle.addEventListener('change', () =>
    save(toggle.checked ? Number.parseInt(input.value, 10) || DEFAULT_EXPIRY_HOURS : null)
  );
  input.addEventListener('change', () => {
    const hours = Number.parseInt(input.value, 10) || 1;
    return save(Math.min(Math.max(hours, 1), MAX_EXPIRY_HOURS));
  });
}

function showCategories({ filters, notifications: notified }) {
  CATEGORY_SETTINGS.forEach(({ key, optionsTrackId, optionsNotifyId }) => {
    getInput(optionsTrackId).checked = filters[key];
    getInput(optionsNotifyId).checked = notified[key];
    showWhetherNotifiable(optionsTrackId, optionsNotifyId);
  });
}

// Hidden activity can't notify
function showWhetherNotifiable(trackId, notifyId) {
  const isTracked = getInput(trackId).checked;
  const notify = getInput(notifyId);
  notify.disabled = !isTracked;
  notify.checked = notify.checked && isTracked;
  notify.closest('.notification-toggle').classList.toggle('disabled', !isTracked);
}

function setupCategories(settings) {
  showCategories(settings);

  CATEGORY_SETTINGS.forEach(({ key, optionsTrackId, optionsNotifyId }) => {
    const track = getInput(optionsTrackId);
    const notify = getInput(optionsNotifyId);
    // Changes one type. The others can have changed on another computer.
    const save = () => {
      showWhetherNotifiable(optionsTrackId, optionsNotifyId);
      return updateSyncItems(['filters', 'notifications'], (stored) =>
        createCategorySettings(
          { ...stored.filters, [key]: track.checked },
          { ...stored.notifications, [key]: notify.checked }
        )
      );
    };

    track.addEventListener('change', async () => {
      await save();
      notifications.info(
        `${CATEGORY_NAMES[key]} ${track.checked ? 'show in your feed' : 'hidden from your feed'}`
      );
    });
    notify.addEventListener('change', save);
  });

  chrome.storage.onChanged.addListener(async (changes) => {
    if (changes.filters || changes.notifications) {
      showCategories(await getSettings());
    }
  });
}

function setupSystemTheme() {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', async () => {
    if ((await getSyncItem('theme', DEFAULT_THEME)) === 'system') {
      applyTheme('system');
    }
  });
}

/**
 * Shows the saved preferences and saves each one when it changes
 * @param {Object} settings
 */
export function setupPreferences(settings) {
  applyTheme(settings.theme);
  applyColorTheme(settings.colorTheme);
  setupSystemTheme();

  setupRadioSetting('theme', settings.theme, (theme) => {
    applyTheme(theme);
    return `Theme changed to ${THEME_NAMES[theme]}`;
  });
  setupRadioSetting('colorTheme', settings.colorTheme, (colorTheme) => {
    applyColorTheme(colorTheme);
    return `Color theme changed to ${getLabel('colorTheme')}`;
  });
  setupRadioSetting('checkInterval', settings.checkInterval, (minutes) => {
    chrome.runtime.sendMessage({ action: 'updateInterval', interval: Number(minutes) });
    return `Check interval changed to ${minutes} minutes`;
  });
  setupRadioSetting(
    'snoozeHours',
    settings.snoozeHours,
    (hours) => `Default snooze duration changed to ${hours} hour${hours === '1' ? '' : 's'}`
  );

  setupSwitchSetting('markReadOnSnooze', settings.markReadOnSnooze, (isOn) =>
    notifications.info(isOn ? 'Snoozing marks activity as read' : 'Snoozing keeps activity unread')
  );
  setupSwitchSetting('allowUnlimitedRepos', settings.allowUnlimitedRepos, (isOn) =>
    isOn
      ? notifications.warning('You can watch more than 50 repositories')
      : notifications.info('Repository limit set to 50')
  );
  setupExpirySetting(settings.itemExpiryHours);
  setupCategories(settings);
}

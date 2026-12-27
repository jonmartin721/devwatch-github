/**
 * Shared settings schema and normalization helpers.
 */

export const CATEGORY_SETTINGS = Object.freeze([
  {
    key: 'prs',
    label: 'Pull Requests',
    optionsTrackId: 'filterPrs',
    optionsNotifyId: 'notifyPrs',
    onboardingTrackId: 'pullRequests',
    onboardingNotifyId: 'pullRequestsNotifications',
  },
  {
    key: 'issues',
    label: 'Issues',
    optionsTrackId: 'filterIssues',
    optionsNotifyId: 'notifyIssues',
    onboardingTrackId: 'issues',
    onboardingNotifyId: 'issuesNotifications',
  },
  {
    key: 'releases',
    label: 'Releases',
    optionsTrackId: 'filterReleases',
    optionsNotifyId: 'notifyReleases',
    onboardingTrackId: 'releases',
    onboardingNotifyId: 'releasesNotifications',
  },
]);

// The values the settings page offers
const ALLOWED_VALUES = Object.freeze({
  checkInterval: [5, 15, 30, 60],
  snoozeHours: [1, 2, 4, 8, 24],
  theme: ['light', 'dark', 'system'],
  colorTheme: ['polar', 'graphite', 'nightfall', 'obsidian', 'sand', 'terminal-ledger'],
});
const MAX_ITEM_EXPIRY_HOURS = 168;

function createDefaultFilters() {
  return {
    prs: true,
    issues: true,
    releases: true,
  };
}

function createDefaultNotifications() {
  return {
    prs: true,
    issues: true,
    releases: true,
  };
}

export const SETTINGS_SCHEMA = Object.freeze({
  mutedRepos: { defaultValue: [] },
  snoozedRepos: { defaultValue: [] },
  pinnedRepos: { defaultValue: [] },
  filters: { defaultValue: createDefaultFilters() },
  notifications: { defaultValue: createDefaultNotifications() },
  checkInterval: { defaultValue: 15 },
  snoozeHours: { defaultValue: 1 },
  theme: { defaultValue: 'dark' },
  colorTheme: { defaultValue: 'polar' },
  itemExpiryHours: { defaultValue: null },
  markReadOnSnooze: { defaultValue: false },
  allowUnlimitedRepos: { defaultValue: false },
});

export const SETTINGS_SYNC_KEYS = Object.freeze(Object.keys(SETTINGS_SCHEMA));

export function getDefaultSettings() {
  return {
    mutedRepos: [],
    snoozedRepos: [],
    pinnedRepos: [],
    filters: createDefaultFilters(),
    notifications: createDefaultNotifications(),
    checkInterval: 15,
    snoozeHours: 1,
    theme: 'dark',
    colorTheme: 'polar',
    itemExpiryHours: null,
    markReadOnSnooze: false,
    allowUnlimitedRepos: false,
  };
}

function normalizeCategoryValues(value, defaults) {
  const normalized = { ...defaults };

  if (!value || typeof value !== 'object') {
    return normalized;
  }

  CATEGORY_SETTINGS.forEach((category) => {
    if (value[category.key] !== undefined) {
      normalized[category.key] = value[category.key] !== false;
    }
  });

  return normalized;
}

function normalizeRepoNames(value) {
  return Array.isArray(value) ? value.filter((repo) => typeof repo === 'string') : [];
}

function normalizeSnoozedRepos(value) {
  return Array.isArray(value)
    ? value.filter((entry) => typeof entry?.repo === 'string' && Number.isFinite(entry.expiresAt))
    : [];
}

function normalizeChoice(key, value, defaultValue) {
  const choice = typeof defaultValue === 'number' ? Number(value) : value;
  return ALLOWED_VALUES[key].includes(choice) ? choice : defaultValue;
}

function normalizeItemExpiryHours(value) {
  const hours = Number(value);
  return hours >= 1 && hours <= MAX_ITEM_EXPIRY_HOURS ? hours : null;
}

export function normalizeSettings(rawSettings = {}) {
  const defaults = getDefaultSettings();

  return {
    mutedRepos: normalizeRepoNames(rawSettings.mutedRepos),
    snoozedRepos: normalizeSnoozedRepos(rawSettings.snoozedRepos),
    pinnedRepos: normalizeRepoNames(rawSettings.pinnedRepos),
    filters: normalizeCategoryValues(rawSettings.filters, defaults.filters),
    notifications: normalizeCategoryValues(rawSettings.notifications, defaults.notifications),
    checkInterval: normalizeChoice('checkInterval', rawSettings.checkInterval, defaults.checkInterval),
    snoozeHours: normalizeChoice('snoozeHours', rawSettings.snoozeHours, defaults.snoozeHours),
    theme: normalizeChoice('theme', rawSettings.theme, defaults.theme),
    colorTheme: normalizeChoice('colorTheme', rawSettings.colorTheme, defaults.colorTheme),
    itemExpiryHours: normalizeItemExpiryHours(rawSettings.itemExpiryHours),
    markReadOnSnooze: rawSettings.markReadOnSnooze === true,
    allowUnlimitedRepos: rawSettings.allowUnlimitedRepos === true,
  };
}

export function pickSyncSettings(rawSettings = {}) {
  const normalized = normalizeSettings(rawSettings);
  const syncSettings = {};

  SETTINGS_SYNC_KEYS.forEach((key) => {
    if (key in rawSettings) {
      syncSettings[key] = normalized[key];
    }
  });

  return syncSettings;
}

export function createCategorySettings(filters = {}, notifications = {}) {
  return {
    filters: normalizeCategoryValues(filters, createDefaultFilters()),
    notifications: normalizeCategoryValues(notifications, createDefaultNotifications()),
  };
}

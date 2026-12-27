import { describe, test, expect, vi } from 'vitest';

import { byId, change, getToasts, openSettings, watch } from '../../support/settings-page.js';

const everything = { prs: true, issues: true, releases: true };
const isChecked = (...ids) => ids.map((id) => byId(id).checked);
const isDarkMode = () => document.body.classList.contains('dark-mode');
const getColorTheme = () => document.body.dataset.colorTheme;
const waitForSync = (storage, saved) => vi.waitFor(() => expect(storage.sync.read()).toEqual(saved));

describe('preferences', () => {
  test('open with what is saved', async () => {
    await openSettings({
      sync: {
        theme: 'light',
        colorTheme: 'graphite',
        checkInterval: 60,
        snoozeHours: 8,
        markReadOnSnooze: true,
        allowUnlimitedRepos: true,
        itemExpiryHours: 48,
        filters: { ...everything, issues: false },
        notifications: { ...everything, issues: false, releases: false },
      },
    });

    expect(isChecked('theme-light', 'color-graphite', 'interval-60', 'snooze-8')).toEqual(
      Array(4).fill(true)
    );
    expect(isChecked('markReadOnSnooze', 'allowUnlimitedRepos', 'itemExpiryEnabled')).toEqual(
      Array(3).fill(true)
    );
    expect(byId('itemExpiryHours').value).toBe('48');
    expect(byId('itemExpiryInputRow').classList.contains('d-none')).toBe(false);
    expect(isChecked('filterPrs', 'filterIssues', 'filterReleases')).toEqual([true, false, true]);
    expect(isChecked('notifyPrs', 'notifyIssues', 'notifyReleases')).toEqual([true, false, false]);
    expect(isDarkMode()).toBe(false);
    expect(getColorTheme()).toBe('graphite');
  });

  test('open with the defaults the first time', async () => {
    await openSettings();

    expect(isChecked('theme-dark', 'color-polar', 'interval-15', 'snooze-1')).toEqual(Array(4).fill(true));
    expect(isChecked('markReadOnSnooze', 'allowUnlimitedRepos', 'itemExpiryEnabled')).toEqual(
      Array(3).fill(false)
    );
    expect(byId('itemExpiryInputRow').classList.contains('d-none')).toBe(true);
  });

  test.each([
    ['theme-light', 'theme', 'light', 'Theme changed to Light Mode'],
    ['theme-system', 'theme', 'system', 'Theme changed to System Theme'],
    ['color-sand', 'colorTheme', 'sand', 'Color theme changed to Sand'],
    ['color-terminal-ledger', 'colorTheme', 'terminal-ledger', 'Color theme changed to Terminal Ledger'],
    ['interval-30', 'checkInterval', 30, 'Check interval changed to 30 minutes'],
    ['snooze-1', 'snoozeHours', 1, 'Default snooze duration changed to 1 hour'],
    ['snooze-4', 'snoozeHours', 4, 'Default snooze duration changed to 4 hours'],
    ['markReadOnSnooze', 'markReadOnSnooze', true, 'Snoozing marks activity as read'],
    ['allowUnlimitedRepos', 'allowUnlimitedRepos', true, 'You can watch more than 50 repositories'],
    ['itemExpiryEnabled', 'itemExpiryHours', 24, 'Activity older than 24 hours will be removed'],
  ])('%s saves only that setting and says so', async (id, key, value, message) => {
    const storage = await openSettings({ sync: { mutedRepos: ['octo/muted'] } });
    change(id, true);

    await waitForSync(storage, { mutedRepos: ['octo/muted'], [key]: value });
    await vi.waitFor(() => expect(getToasts()).toEqual([message]));
  });

  test.each([
    ['markReadOnSnooze', { markReadOnSnooze: true }, false, 'Snoozing keeps activity unread'],
    ['allowUnlimitedRepos', { allowUnlimitedRepos: true }, false, 'Repository limit set to 50'],
    ['itemExpiryEnabled', { itemExpiryHours: 48 }, null, 'Old activity stays in your feed'],
  ])('%s can be turned off', async (id, sync, value, message) => {
    const storage = await openSettings({ sync });
    change(id, false);

    await waitForSync(storage, { [Object.keys(sync)[0]]: value });
    await vi.waitFor(() => expect(getToasts()).toEqual([message]));
  });

  test('a theme shows right away', async () => {
    await openSettings();
    expect(isDarkMode()).toBe(true);
    change('theme-light', true);
    await vi.waitFor(() => expect(isDarkMode()).toBe(false));

    change('color-sand', true);
    await vi.waitFor(() => expect(getColorTheme()).toBe('sand'));
  });

  test('the system theme follows the system', async () => {
    let isDark = false;
    let tellPage;
    const storage = await openSettings({
      sync: { theme: 'system' },
      matchMedia: () => ({
        get matches() {
          return isDark;
        },
        addEventListener: (_type, listener) => (tellPage = listener),
      }),
    });
    expect(isDarkMode()).toBe(false);

    isDark = true;
    await tellPage();
    expect(isDarkMode()).toBe(true);

    change('theme-light', true);
    await waitForSync(storage, { theme: 'light' });
    await vi.waitFor(() => expect(isDarkMode()).toBe(false));
    await tellPage();
    expect(isDarkMode()).toBe(false);
  });

  test('a new check interval is used right away', async () => {
    await openSettings();
    change('interval-30', true);

    await vi.waitFor(() =>
      expect(chrome.alarms.create).toHaveBeenCalledWith(
        'checkGitHub',
        { periodInMinutes: 30 },
        expect.any(Function)
      )
    );
  });

  test.each([
    ['999', 168],
    ['168', 168],
    ['169', 168],
    ['1', 1],
    ['0', 1],
    ['', 1],
  ])('%s hours of activity becomes %i', async (typed, hours) => {
    const storage = await openSettings({ sync: { itemExpiryHours: 24 } });
    change('itemExpiryHours', typed);

    await waitForSync(storage, { itemExpiryHours: hours });
    expect(byId('itemExpiryHours').value).toBe(String(hours));
    await vi.waitFor(() =>
      expect(getToasts()).toEqual([`Activity older than ${hours} hours will be removed`])
    );
  });

  test('turning old activity off and on again keeps the hours', async () => {
    const storage = await openSettings({ sync: { itemExpiryHours: 48 } });
    const isRowHidden = () => byId('itemExpiryInputRow').classList.contains('d-none');
    change('itemExpiryEnabled', false);
    await waitForSync(storage, { itemExpiryHours: null });
    expect(isRowHidden()).toBe(true);

    change('itemExpiryEnabled', true);
    await waitForSync(storage, { itemExpiryHours: 48 });
    expect(isRowHidden()).toBe(false);
  });
});

describe('types of activity', () => {
  const isOff = (id) => byId(id).disabled && byId(id).closest('.switch').classList.contains('disabled');

  test('hiding one stops its notifications, and showing it again leaves them off', async () => {
    const storage = await openSettings();
    change('filterIssues', false);

    await waitForSync(storage, {
      filters: { ...everything, issues: false },
      notifications: { ...everything, issues: false },
    });
    await vi.waitFor(() => expect(getToasts()).toEqual(['Issues hidden from your feed']));
    expect(byId('notifyIssues').checked).toBe(false);
    expect(isOff('notifyIssues')).toBe(true);
    expect(isOff('notifyPrs')).toBe(false);

    change('filterIssues', true);
    await waitForSync(storage, {
      filters: everything,
      notifications: { ...everything, issues: false },
    });
    await vi.waitFor(() => expect(getToasts()).toContain('Issues show in your feed'));
    expect(isOff('notifyIssues')).toBe(false);
  });

  test('notifications can be turned off alone', async () => {
    const storage = await openSettings();
    change('notifyReleases', false);

    await waitForSync(storage, { filters: everything, notifications: { ...everything, releases: false } });
    change('notifyReleases', true);
    await waitForSync(storage, { filters: everything, notifications: everything });
  });

  test('changing one keeps what another computer chose for the others', async () => {
    const storage = await openSettings({ sync: { filters: everything, notifications: everything } });
    await storage.sync.set({
      filters: { ...everything, releases: false },
      notifications: { ...everything, issues: false, releases: false },
    });
    change('filterPrs', false);

    await waitForSync(storage, {
      filters: { prs: false, issues: true, releases: false },
      notifications: { prs: false, issues: false, releases: false },
    });
  });

  test('follow choices made in setup while the page is open', async () => {
    const storage = await openSettings();
    await storage.sync.set({ filters: { ...everything, releases: false } });
    await vi.waitFor(() => expect(byId('filterReleases').checked).toBe(false));
    await vi.waitFor(() => expect(isOff('notifyReleases')).toBe(true));

    await storage.sync.set({ notifications: { ...everything, issues: false, releases: false } });
    await vi.waitFor(() => expect(byId('notifyIssues').checked).toBe(false));
    expect(byId('notifyPrs').checked).toBe(true);
  });
});

describe('snoozed repositories', () => {
  const minutes = 60 * 1000;
  const snooze = (repo, length) => ({ repo, expiresAt: Date.now() + length + minutes / 2 });
  const getSnoozes = () =>
    [...byId('snoozedReposList').querySelectorAll('.setting-row')].map((row) => [
      row.querySelector('h3').textContent,
      row.querySelector('p').textContent,
    ]);
  const isEmpty = () => byId('snoozedReposList').textContent === 'No snoozed repositories';

  test('are listed with the time they have left', async () => {
    await openSettings({
      sync: {
        snoozedRepos: [
          snooze('octo/<b>', 0),
          snooze('octo/minutes', 5 * minutes),
          snooze('octo/hours', 125 * minutes),
          snooze('octo/day', 24 * 60 * minutes),
          snooze('octo/days', 50 * 60 * minutes),
          { repo: 'octo/over', expiresAt: Date.now() - 1 },
        ],
      },
    });

    expect(getSnoozes()).toEqual([
      ['octo/<b>', 'Snoozed for less than 1m more'],
      ['octo/minutes', 'Snoozed for 5m more'],
      ['octo/hours', 'Snoozed for 2h 5m more'],
      ['octo/day', 'Snoozed for 24h 0m more'],
      ['octo/days', 'Snoozed for 2d 2h more'],
    ]);
  });

  test('end one at a time', async () => {
    const snoozedRepos = ['octo/one', 'octo/two', 'octo/three'].map((repo) => snooze(repo, 60 * minutes));
    const storage = await openSettings({ sync: { snoozedRepos } });
    byId('snoozedReposList').querySelector('[data-repo="octo/two"]').click();

    await waitForSync(storage, { snoozedRepos: [snoozedRepos[0], snoozedRepos[2]] });
    await vi.waitFor(() => expect(getToasts()).toEqual(['Unsnoozed octo/two']));
    expect(getSnoozes().map(([repo]) => repo)).toEqual(['octo/one', 'octo/three']);
  });

  test('stay when ending one cannot be saved', async () => {
    allowUnexpectedConsole('error');
    const storage = await openSettings({ sync: { snoozedRepos: [snooze('octo/one', 60 * minutes)] } });
    storage.sync.onSet = () => {
      throw new Error('quota');
    };
    byId('snoozedReposList').querySelector('.unsnooze-btn').click();

    await vi.waitFor(() => expect(getToasts()).toEqual(['Failed to unsnooze octo/one']));
    expect(getSnoozes()).toHaveLength(1);
  });

  test('follow changes made elsewhere', async () => {
    const storage = await openSettings();
    expect(isEmpty()).toBe(true);
    await storage.sync.set({ snoozedRepos: [snooze('octo/one', 60 * minutes)] });
    await vi.waitFor(() => expect(getSnoozes()).toHaveLength(1));

    await storage.sync.remove('snoozedRepos');
    await vi.waitFor(() => expect(isEmpty()).toBe(true));
  });

  test('leave the list when their time is up', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await openSettings({ sync: { snoozedRepos: [snooze('octo/one', 7 * minutes)] } });
    await vi.advanceTimersByTimeAsync(5 * minutes);
    expect(getSnoozes()).toEqual([['octo/one', 'Snoozed for 2m more']]);

    await vi.advanceTimersByTimeAsync(5 * minutes);
    expect(isEmpty()).toBe(true);
    vi.useRealTimers();
  });
});

test('a page that cannot read its settings still works', async () => {
  allowUnexpectedConsole('error');
  await openSettings({
    local: { watchedRepos: [watch('octo/one')] },
    prepare: (storage) => {
      storage.sync.onGet = () => {
        throw new Error('storage is broken');
      };
    },
  });

  expect(byId('repoList').textContent).toContain('No repositories yet');
  document.querySelector('[data-tab="preferences"]').click();
  expect(byId('panel-preferences').hidden).toBe(false);
});

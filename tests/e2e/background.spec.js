import { activity, expect, setupDone, test, watch } from './extension.js';
import { minutesAgo } from './github.js';

const getBadge = (worker) => worker.evaluate(() => chrome.action.getBadgeText({}));

test('the scheduled check finds activity, sets the badge and notifies', async ({
  worker,
  storage,
  github,
}) => {
  github.addItem('octo/one', 'pulls', 1);
  // A repository gets one notification, for its newest item
  github.addItem('octo/one', 'issues', 2, { created_at: minutesAgo(5) });
  github.addItem('octo/two', 'releases', 3);
  await storage.set({
    local: {
      ...setupDone,
      watchedRepos: [watch('octo/one'), watch('octo/two')],
      lastCheck: Date.now() - 600000,
    },
    sync: { notifications: { prs: true, issues: true, releases: true } },
  });
  await worker.evaluate(() => chrome.alarms.create('checkGitHub', { when: Date.now() }));

  await expect.poll(() => getBadge(worker)).toBe('3');
  await expect
    .poll(async () => Object.keys(await worker.evaluate(() => chrome.notifications.getAll())).sort())
    .toEqual(['https://github.com/octo/one/pulls/1', 'https://github.com/octo/two/releases/3']);
});

test('checks go on after Chrome stops the service worker', async ({ context, openPopup, github }) => {
  const page = await openPopup({
    local: { watchedRepos: [watch('octo/one')], activities: [activity('a', 'octo/one')] },
  });
  const devtools = await context.newCDPSession(page);
  const stopped = new Promise((resolve) => {
    devtools.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      if (versions.some(({ runningStatus }) => runningStatus === 'stopped')) resolve();
    });
  });
  await devtools.send('ServiceWorker.enable');
  await devtools.send('ServiceWorker.stopAllWorkers');
  await stopped;

  github.addItem('octo/one', 'issues', 8);
  await page.getByRole('button', { name: 'Check for new activity now' }).click();
  await expect(page.getByRole('link', { name: 'Item 8' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Title a' })).toBeVisible();
});

test('the check runs on the interval picked in settings', async ({ openSettings, worker }) => {
  const page = await openSettings('preferences');
  await page.locator('#interval-30').check();

  await expect
    .poll(() => worker.evaluate(async () => (await chrome.alarms.get('checkGitHub'))?.periodInMinutes))
    .toBe(30);
});

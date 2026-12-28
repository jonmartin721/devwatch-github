import { activity, expect, test, watch } from './extension.js';

const feed = () => ({
  watchedRepos: [watch('octo/one'), watch('octo/two')],
  activities: [
    activity('a', 'octo/one', { type: 'pr' }),
    activity('b', 'octo/one', { type: 'issue', minutes: 90 }),
    activity('c', 'octo/two', { type: 'release', minutes: 120 }),
  ],
});
const getItems = (page) => page.locator('.activity-item').getByRole('link');

test('opens an item on GitHub with the mouse and with the keyboard', async ({ openPopup, getTabs }) => {
  const page = await openPopup({ local: feed() });

  await page.getByRole('link', { name: 'Title a' }).click();
  await expect.poll(getTabs).toContain('https://github.com/octo/one/issues/1');

  await page.bringToFront();
  await page.getByRole('link', { name: 'Title c' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(getTabs).toContain('https://github.com/octo/two/issues/1');
});

test('reading an item moves it to the archive and lowers the badge', async ({ openPopup, worker }) => {
  const page = await openPopup({ local: feed() });
  const getBadge = () => worker.evaluate(() => chrome.action.getBadgeText({}));

  await page.getByText('Title a').hover();
  await page.getByRole('button', { name: 'Mark Title a as read' }).click();
  await expect(getItems(page)).toHaveCount(2);
  await expect.poll(getBadge).toBe('2');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Mark all as read' }).click();
  await expect(getItems(page)).toHaveCount(0);
  await expect.poll(getBadge).toBe('');

  await page.keyboard.press('a');
  await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible();
  await expect(getItems(page)).toHaveCount(3);
});

test('filters by type and searches', async ({ openPopup }) => {
  const page = await openPopup({ local: feed() });

  await page.getByRole('tab', { name: 'PRs' }).click();
  await expect(getItems(page)).toHaveText(['Pull Request: Title a']);
  await page.keyboard.press('ArrowRight');
  await expect(getItems(page)).toHaveText(['Issue: Title b']);
  await page.getByRole('tab', { name: 'All' }).click();

  await page.keyboard.press('s');
  await page.keyboard.type('two');
  await expect(getItems(page)).toHaveText(['Release: Title c']);
  await page.keyboard.press('Escape');
  await expect(getItems(page)).toHaveCount(3);
});

test('pins, collapses and snoozes a repository, and it stays that way', async ({ openPopup, storage }) => {
  const page = await openPopup({ local: feed() });
  const getRepos = () => page.locator('.repo-group-name');
  await expect(getRepos()).toHaveText(['one', 'two']);

  await page.getByText('Title c').hover();
  await page.locator('.repo-group-header[data-repo="octo/two"]').hover();
  await page.getByRole('button', { name: 'Pin octo/two repository' }).click();
  await expect(getRepos()).toHaveText(['two', 'one']);

  await page.locator('.repo-collapse-btn[data-repo="octo/one"]').click();
  await expect(page.getByText('Title a')).toBeHidden();
  await page.reload();
  await expect(getRepos()).toHaveText(['two', 'one']);
  await expect(page.getByText('Title a')).toBeHidden();

  await page.locator('.repo-group-header[data-repo="octo/two"]').hover();
  await page.getByRole('button', { name: 'Snooze octo/two repository' }).click();
  await expect(getRepos()).toHaveText(['one']);
  expect(await storage.get('sync', 'snoozedRepos')).toEqual([
    { repo: 'octo/two', expiresAt: expect.any(Number) },
  ]);
});

test('keeps the place of the keyboard when the feed changes', async ({ openPopup }) => {
  const page = await openPopup({ local: feed() });
  const getButton = (name) => page.getByRole('button', { name });

  await getButton('Pin octo/two repository').focus();
  await page.keyboard.press('Enter');
  await expect(getButton('Unpin octo/two repository')).toBeFocused();

  await page.locator('.repo-collapse-btn[data-repo="octo/two"]').focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Title c')).toBeHidden();
  await expect(page.locator('.repo-collapse-btn[data-repo="octo/two"]')).toBeFocused();

  // What was read is gone, so the next one gets the focus
  await getButton('Mark Title a as read').focus();
  await page.keyboard.press('Enter');
  await expect(getButton('Mark Title b as read')).toBeFocused();
});

test('does not scroll or show a focus ring when the feed changes after a click', async ({ openPopup }) => {
  const activities = Array.from({ length: 30 }, (_, i) => activity(`a${i}`, 'octo/one', { minutes: 60 + i }));
  const page = await openPopup({
    local: {
      watchedRepos: [watch('octo/one'), watch('octo/two')],
      activities: [...activities, activity('last', 'octo/two', { minutes: 120 })],
    },
  });
  const getScroll = () => page.locator('#activityList').evaluate((list) => list.scrollTop);

  await page.locator('.repo-group-header[data-repo="octo/two"]').hover();
  const scroll = await getScroll();
  expect(scroll).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pin octo/two repository' }).click();
  await expect(page.locator('.repo-group-name')).toHaveText(['two', 'one']);

  expect(await getScroll()).toBe(scroll);
  await expect(page.locator(':focus-visible')).toHaveCount(0);
});

test('says so when GitHub cannot be reached, and keeps the feed', async ({
  openPopup,
  github,
  consoleErrors,
}) => {
  consoleErrors.expect(/Error Handler|Error Details/);
  const page = await openPopup({ local: feed() });
  github.offline = true;
  await page.getByRole('button', { name: 'Check for new activity now' }).click();

  await expect(page.getByRole('alert')).toBeVisible();
  await expect(getItems(page)).toHaveCount(3);
});

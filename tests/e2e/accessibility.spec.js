import AxeBuilder from '@axe-core/playwright';

import { activity, expect, finishAnimations, test, watch } from './extension.js';

const COLOR_THEMES = ['polar', 'graphite', 'nightfall', 'obsidian', 'sand', 'terminal-ledger'];
const SECTIONS = ['repositories', 'filters', 'preferences', 'advanced', 'setup', 'help'];

const feed = {
  watchedRepos: [watch('octo/one'), watch('octo/two')],
  activities: [
    activity('a', 'octo/one', { type: 'pr' }),
    activity('b', 'octo/one', { type: 'release', minutes: 90 }),
    activity('c', 'octo/two', { minutes: 120 }),
  ],
  readItems: ['b'],
};

async function expectAccessible(page, where) {
  await finishAnimations(page);
  const { violations } = await new AxeBuilder({ page }).options({ preload: false }).analyze();

  expect(
    violations.map(({ id, nodes }) => ({ id, elements: nodes.map(({ target }) => target.join(' ')) })),
    where
  ).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  for (const colorTheme of COLOR_THEMES) {
    test(`the popup is accessible in ${colorTheme}, ${theme}`, async ({ openPopup }) => {
      const page = await openPopup({ local: feed, sync: { theme, colorTheme } });
      await expect(page.getByText('Title a')).toBeVisible();
      await expectAccessible(page, 'feed');

      await page.getByText('Title a').hover();
      await expectAccessible(page, 'pointing at an item');

      await page.getByRole('button', { name: 'More options' }).click();
      await expectAccessible(page, 'menu');

      await page.getByRole('menuitem', { name: 'Archive' }).click();
      await expect(page.getByText('Title b')).toBeVisible();
      await expectAccessible(page, 'archive');
    });

    test(`settings are accessible in ${colorTheme}, ${theme}`, async ({ openSettings }) => {
      const page = await openSettings('repositories', {
        local: feed,
        sync: { theme, colorTheme, mutedRepos: ['octo/two'], pinnedRepos: ['octo/one'] },
      });

      for (const section of SECTIONS) {
        await page.locator(`#tab-${section}`).click();
        await expectAccessible(page, section);
      }
    });
  }
}

test('setup is accessible', async ({ open }) => {
  const page = await open('/popup/popup.html');
  await expectAccessible(page, 'welcome');

  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByRole('button', { name: 'Connect GitHub' })).toBeVisible();
  await expectAccessible(page, 'GitHub');

  await page.getByRole('button', { name: 'Continue without GitHub' }).click();
  await expect(page.locator('.repos-step')).toBeVisible();
  await expectAccessible(page, 'repositories');

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('.categories-step')).toBeVisible();
  await expectAccessible(page, 'activity');
});

test('empty states are accessible', async ({ openPopup, openSettings }) => {
  const popup = await openPopup();
  await expectAccessible(popup, 'feed without repositories');
  await popup.keyboard.press('s');
  await expectAccessible(popup, 'search');

  await expectAccessible(await openSettings('repositories'), 'settings without repositories');
});

test('the import dialog is accessible', async ({ openSettings, github }) => {
  github.account.starred = ['octo/one', 'octo/two'];
  const page = await openSettings('repositories', {
    local: {
      githubAuthSession: { accessToken: 'gho_secret', authType: 'oauth_device', username: 'octocat' },
    },
  });

  await page.locator('#importStarredBtn').click();
  await expect(page.getByRole('dialog').getByText('two', { exact: true })).toBeVisible();
  await expectAccessible(page, 'import dialog');
});

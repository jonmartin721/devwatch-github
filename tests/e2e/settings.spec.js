import { readFile } from 'node:fs/promises';

import { activity, expect, finishAnimations, test, watch } from './extension.js';

const signedIn = {
  githubAuthSession: { accessToken: 'gho_secret', authType: 'oauth_device', username: 'octocat' },
};
const getRepoNames = async (storage) =>
  ((await storage.get('local', 'watchedRepos')) ?? []).map(({ fullName }) => fullName);

test('adds repositories by name and by npm package, and removes one', async ({
  openSettings,
  storage,
  github,
  consoleErrors,
}) => {
  consoleErrors.expect(/404/);
  github.packages.express = 'expressjs/express';
  github.missing.push('octo/gone');
  const page = await openSettings('repositories');
  const add = async (name) => {
    await page.getByLabel('Repository name, GitHub link or npm package').fill(name);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  };

  await add('octo/one');
  await expect(page.getByRole('button', { name: 'Remove octo/one' })).toBeVisible();
  await add('express');
  await expect(page.getByRole('button', { name: 'Remove expressjs/express' })).toBeVisible();
  await add('octo/gone');
  await expect(page.locator('#repoError')).toContainText('not found');
  expect(await getRepoNames(storage)).toEqual(['octo/one', 'expressjs/express']);

  await page.getByRole('button', { name: 'Remove octo/one' }).click();
  await expect(page.getByRole('button', { name: 'Remove octo/one' })).toHaveCount(0);
  expect(await getRepoNames(storage)).toEqual(['expressjs/express']);
});

test('is ready for a repository when the popup asks for one', async ({ open }) => {
  const page = await open('options/options.html?showAdd=true#repositories');

  await expect(page.getByLabel('Repository name, GitHub link or npm package')).toBeFocused();
});

test('imports starred repositories in a dialog that fits the window', async ({
  openSettings,
  storage,
  github,
}) => {
  github.account.starred = Array.from({ length: 60 }, (_, index) => `octo/repo-${index}`);
  const page = await openSettings('repositories', { local: signedIn });
  await page.locator('#importStarredBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Import Starred Repositories' });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(dialog.getByText('repo-59', { exact: true })).toBeAttached();

  const { height } = page.viewportSize();
  const box = await dialog.locator('.modal-content').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);

  await dialog.getByLabel('Search repositories to import').fill('repo-42');
  await dialog.getByText('repo-42', { exact: true }).click();
  await dialog.locator('#confirmImportBtn').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#importStarredBtn')).toBeFocused();
  expect(await getRepoNames(storage)).toEqual(['octo/repo-42']);
});

test('keeps the theme on every page after a reload', async ({ openSettings, open }) => {
  const page = await openSettings('preferences');
  await page.locator('#theme-light').check();
  await page.locator('#color-sand').check();
  await expect(page.locator('html')).toHaveAttribute('data-color-theme', 'sand');

  const popup = await open('/popup/popup.html');
  await expect(popup.locator('html')).toHaveAttribute('data-color-theme', 'sand');
  await expect(popup.locator('html')).not.toHaveClass(/dark-mode/);
});

test('exports settings and imports them again after a reset', async ({ openSettings, storage }) => {
  const page = await openSettings('advanced', {
    local: { ...signedIn, watchedRepos: [watch('octo/one')], activities: [activity('a', 'octo/one')] },
    sync: { theme: 'light', mutedRepos: ['octo/one'] },
  });
  page.on('dialog', (dialog) => dialog.accept());
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const file = await (await downloading).path();
  expect(await readFile(file, 'utf8')).not.toContain('gho_secret');

  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect.poll(() => getRepoNames(storage)).toEqual([]);
  expect(await storage.get('local', 'githubAuthSession')).toBeUndefined();
  await page.waitForEvent('load');

  await page.locator('#importFileInput').setInputFiles(file);
  await expect.poll(() => getRepoNames(storage)).toEqual(['octo/one']);
  expect(await storage.get('sync', 'theme')).toBe('light');
  expect(await storage.get('sync', 'mutedRepos')).toEqual(['octo/one']);
});

test('switches show whether they are on in high contrast mode', async ({ openSettings }) => {
  const page = await openSettings('filters', { sync: { filters: { prs: true, issues: false } } });
  await expect(page.locator('#filterIssues')).not.toBeChecked();
  await page.emulateMedia({ forcedColors: 'active' });
  await finishAnimations(page);
  const getLook = (id) =>
    page.locator(`#${id} + .switch-track`).evaluate((track) => {
      const { backgroundColor, borderStyle } = window.getComputedStyle(track);
      return { backgroundColor, borderStyle };
    });

  const [on, off] = [await getLook('filterPrs'), await getLook('filterIssues')];
  expect(on.borderStyle).toBe('solid');
  expect(off.borderStyle).toBe('solid');
  expect(on.backgroundColor).not.toBe(off.backgroundColor);
});

test('nothing that is hidden shows up', async ({ openSettings }) => {
  const page = await openSettings('repositories');

  for (const section of ['repositories', 'advanced', 'setup']) {
    await page.locator(`#tab-${section}`).click();
    await expect(page.locator('.hidden').filter({ visible: true })).toHaveCount(0);
  }
});

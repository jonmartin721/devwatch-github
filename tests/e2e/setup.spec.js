import { expect, test } from './extension.js';

test('a new user sets up without GitHub and gets to the feed', async ({ open, storage, github }) => {
  const page = await open('/popup/popup.html');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('button', { name: 'Continue without GitHub' }).click();

  await page.getByPlaceholder('owner/repo, link or npm package').fill('https://github.com/octo/one');
  await page.getByRole('button', { name: 'Add', exact: true }).last().click();
  await expect(page.getByText('Repository added')).toBeVisible();

  // The popup closes as soon as it loses focus, so setup has to pick up where it was
  await page.reload();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Choose your activity' })).toBeVisible();
  await page.locator('#releases').setChecked(false, { force: true });
  await page.getByRole('button', { name: 'Open feed' }).click();

  await expect(page.getByRole('button', { name: 'More options' })).toBeVisible();
  expect(await storage.get('local', 'watchedRepos')).toEqual([
    expect.objectContaining({ fullName: 'octo/one' }),
  ]);
  expect(await storage.get('sync', 'filters')).toEqual({ prs: true, issues: true, releases: false });

  // Only what happens after a repository was added counts as new
  github.addItem('octo/one', 'issues', 7, { created_at: new Date().toISOString() });
  await page.getByRole('button', { name: 'Check for new activity now' }).click();
  await expect(page.getByRole('link', { name: 'Item 7' })).toBeVisible();
});

test('signing in opens GitHub, finishes in the popup and never saves the token as text', async ({
  open,
  getTabs,
  worker,
  storage,
  github,
  consoleErrors,
}) => {
  // A session that was saved as text is encrypted when it's read, so look at every write
  await worker.evaluate(() => {
    globalThis.storageWrites = [];
    chrome.storage.onChanged.addListener((changes) => globalThis.storageWrites.push(JSON.stringify(changes)));
  });
  const page = await open('/popup/popup.html');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.locator('#tokenInput')).toHaveValue('ABCD-EFGH');
  await expect.poll(getTabs).toContain('https://github.com/login/device');

  github.signIn.push({ access_token: 'gho_secret', token_type: 'bearer', scope: 'read:user' });
  await expect(page.getByText('Connected as octocat').first()).toBeVisible();
  expect(await storage.get('local', 'githubAuthSession')).toBeTruthy();
  expect(await worker.evaluate(() => globalThis.storageWrites.join())).not.toContain('gho_secret');

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'From your GitHub account' })).toBeVisible();
  await expect
    .poll(() => github.requests.filter(({ path }) => path === 'api.github.com/user/repos'))
    .toEqual([expect.objectContaining({ authorization: 'Bearer gho_secret' })]);

  // This step is higher than the popup, and what it says is at the end
  consoleErrors.expect(/404/);
  github.missing.push('microsoft/vscode');
  await page.getByRole('button', { name: 'Add microsoft/vscode' }).click();
  await expect(page.getByText(/not found/i)).toBeInViewport({ ratio: 1 });
});

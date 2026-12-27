import { describe, test, expect, vi } from 'vitest';

import { getAuthSession } from '../../../shared/storage-helpers.js';
import { mockSignIn } from '../../support/fake-github.js';
import { byId, change, getToasts, isHidden, openSettings } from '../../support/settings-page.js';
import { settle } from '../../support/settle.js';

const publicSession = { accessToken: 'gho_old', username: 'octocat', scopes: ['read:user'] };
const privateSession = { ...publicSession, scopes: ['repo', 'read:user'] };
const approved = { access_token: 'gho_new', token_type: 'bearer', scope: 'read:user' };
const rejected = { message: 'GitHub sign-in expired', timestamp: 1, signInRejected: true };

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const getStatus = () => byId('tokenStatus').textContent;
const isStatusHidden = () =>
  document.querySelector('.github-connect-status-row').classList.contains('hidden');
const getHelp = () => byId('token-help').textContent;
const waitForStatus = (text) => vi.waitFor(() => expect(getStatus()).toBe(text));

/** Clicks Connect and waits until GitHub is asked. It answers when the test calls approve(). */
async function connect(answer = approved) {
  let approve;
  mockSignIn([
    new Promise((resolve) => {
      approve = () => resolve(answer);
    }),
  ]);
  byId('connectGitHubBtn').click();
  await vi.waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('access_token'), expect.anything())
  );
  return { approve };
}

describe('connecting GitHub in settings', () => {
  test('shows the code, opens GitHub and saves the approved sign-in', async () => {
    await openSettings();
    expect(isHidden('clearTokenBtn')).toBe(true);
    expect(isHidden('importMineBtn')).toBe(true);
    expect(isHidden('repoHelpText')).toBe(false);
    expect(isStatusHidden()).toBe(true);

    const { approve } = await connect();
    expect(isStatusHidden()).toBe(false);
    expect(byId('githubToken').value).toBe('ABCD-EFGH');
    expect(isHidden('deviceCodeSection')).toBe(false);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCD-EFGH');
    expect(getStatus()).toBe('Waiting for GitHub. Your code is copied.');
    expect(getHelp()).toBe('Approve access in the GitHub tab, then come back here.');
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://github.com/login/device' });
    expect(byId('connectGitHubBtn').disabled).toBe(true);
    expect(byId('includePrivateRepos').disabled).toBe(true);

    approve();
    await waitForStatus('Connected as octocat');
    await vi.waitFor(() => expect(byId('sidebarAuthAccount').textContent).toBe('@octocat'));
    expect((await getAuthSession()).accessToken).toBe('gho_new');
    expect(getToasts()).toContain('Connected to GitHub as octocat');
    expect(isHidden('deviceCodeSection')).toBe(true);
    expect(isHidden('clearTokenBtn')).toBe(false);
    expect(isHidden('importMineBtn')).toBe(false);
    expect(isHidden('repoHelpText')).toBe(true);
    expect(getHelp()).toContain('until you disconnect it');
    expect(byId('connectGitHubBtn').textContent).toBe('Reconnect GitHub');
    expect(byId('connectGitHubBtn').disabled).toBe(false);
    expect(byId('includePrivateRepos').disabled).toBe(false);
  });

  test('says what it is doing until GitHub hands out a code', async () => {
    await openSettings();
    mockSignIn([], { routes: [['/login/device/code', () => new Promise(() => {})]] });
    byId('connectGitHubBtn').click();

    await waitForStatus('Starting GitHub sign-in...');
    expect(byId('connectGitHubBtn').textContent).toBe('Waiting for GitHub...');
  });

  test('says to enter the code when it could not be copied', async () => {
    await openSettings();
    navigator.clipboard.writeText.mockRejectedValue(new Error('not allowed'));
    await connect();

    expect(getStatus()).toBe('Waiting for GitHub. Enter this code if GitHub asks for it.');
  });

  test.each([
    ['access_denied', 'GitHub sign-in was cancelled before access was granted.'],
    ['expired_token', 'The GitHub sign-in code expired. Start again to reconnect.'],
    ['device_flow_disabled', 'GitHub sign-in failed. Try again in a moment.'],
  ])('explains %s and lets you try again', async (error, message) => {
    await openSettings();
    change('includePrivateRepos', true);
    const { approve } = await connect({ error });
    approve();

    await waitForStatus(message);
    expect(getToasts()).toContain(message);
    expect(byId('tokenStatus').classList.contains('invalid')).toBe(true);
    expect(isHidden('deviceCodeSection')).toBe(true);
    expect(byId('connectGitHubBtn').textContent).toBe('Connect GitHub');
    expect(byId('connectGitHubBtn').disabled).toBe(false);
    expect(byId('includePrivateRepos').checked).toBe(true);
    expect(await getAuthSession()).toBeNull();
  });

  test('a failed reconnect keeps the sign-in that works', async () => {
    await openSettings({ session: publicSession });
    const { approve } = await connect({ error: 'access_denied' });
    approve();

    await waitForStatus('GitHub sign-in was cancelled before access was granted.');
    expect((await getAuthSession()).accessToken).toBe('gho_old');
    expect(byId('connectGitHubBtn').textContent).toBe('Reconnect GitHub');
    expect(isHidden('clearTokenBtn')).toBe(false);
    expect(isHidden('importMineBtn')).toBe(false);
  });
});

describe('disconnecting GitHub in settings', () => {
  test('asks first, then forgets the sign-in', async () => {
    const storage = await openSettings({ session: publicSession });
    confirm.mockReturnValueOnce(false);
    byId('clearTokenBtn').click();
    await wait(20);
    expect(getStatus()).toBe('Connected as octocat');

    byId('clearTokenBtn').click();
    await vi.waitFor(() => expect(byId('sidebarAuthAccount').textContent).toBe('Not connected'));
    expect(storage.local.read().githubAuthSession).toBeUndefined();
    expect(getToasts()).toContain('GitHub disconnected');
    expect(getStatus()).toBe('');
    expect(isHidden('clearTokenBtn')).toBe(true);
    expect(isHidden('importMineBtn')).toBe(true);
    expect(byId('connectGitHubBtn').textContent).toBe('Connect GitHub');
  });

  test('a sign-in approved after Disconnect stays out', async () => {
    const storage = await openSettings({ session: publicSession });
    const { approve } = await connect();
    byId('clearTokenBtn').click();
    approve();
    await vi.waitFor(() => expect(byId('sidebarAuthAccount').textContent).toBe('Not connected'));
    await wait(60);

    expect(storage.local.read().githubAuthSession).toBeUndefined();
    expect(getStatus()).toBe('');
    expect(byId('connectGitHubBtn').textContent).toBe('Connect GitHub');
    expect(byId('connectGitHubBtn').disabled).toBe(false);
    expect(getToasts()).toEqual(['GitHub disconnected']);
  });

  test('a sign-in approved right when Disconnect is clicked stays out', async () => {
    const storage = await openSettings({ session: publicSession });
    mockSignIn([approved], {
      user: () => {
        byId('clearTokenBtn').click();
        return { body: { login: 'octocat' } };
      },
    });
    byId('connectGitHubBtn').click();
    await vi.waitFor(() => expect(getToasts()).toEqual(['GitHub disconnected']));

    expect(storage.local.read().githubAuthSession).toBeUndefined();
  });

  test('stops a sign-in before it opens GitHub', async () => {
    await openSettings({ session: publicSession });
    let finishCopying;
    navigator.clipboard.writeText.mockReturnValue(
      new Promise((resolve) => {
        finishCopying = resolve;
      })
    );
    mockSignIn();
    byId('connectGitHubBtn').click();
    await vi.waitFor(() => expect(byId('githubToken').value).toBe('ABCD-EFGH'));
    byId('clearTokenBtn').click();
    finishCopying();

    await vi.waitFor(() => expect(getToasts()).toEqual(['GitHub disconnected']));
    expect(chrome.tabs.create).not.toHaveBeenCalled();
    expect(isHidden('deviceCodeSection')).toBe(true);
  });

  test('a sign-in approved after a reset stays out', async () => {
    const storage = await openSettings({ sync: { theme: 'light' } });
    const { approve } = await connect();
    byId('resetSettingsBtn').click();
    approve();
    await vi.waitFor(() => expect(getToasts()).toContain('Settings reset to defaults'));
    await wait(60);

    expect(storage.local.read()).toEqual({});
    expect(storage.sync.read()).toEqual({});
  });
});

describe('private repositories in settings', () => {
  test.each([
    ['no connection', undefined, false, ''],
    ['a public connection', publicSession, false, 'Public repositories only'],
    ['a private connection', privateSession, true, 'Private repositories included'],
  ])('the choice matches %s', async (_name, session, checked, meta) => {
    await openSettings({ session });

    expect(byId('includePrivateRepos').checked).toBe(checked);
    expect(byId('sidebarAuthMeta').textContent).toBe(meta);
  });

  test.each([
    [false, 'read:user'],
    [true, 'repo read:user'],
  ])('connecting with the choice set to %s asks for %s', async (includePrivate, scope) => {
    await openSettings();
    change('includePrivateRepos', includePrivate);
    const { approve } = await connect({ ...approved, scope });
    const [, { body }] = fetch.mock.calls.find(([url]) => url.includes('/device/code'));
    expect(new URLSearchParams(body).get('scope')).toBe(scope);

    approve();
    await waitForStatus('Connected as octocat');
    expect(byId('includePrivateRepos').checked).toBe(includePrivate);
  });

  test('changing the choice while connected asks to reconnect', async () => {
    await openSettings({ session: privateSession });
    change('includePrivateRepos', false);
    await vi.waitFor(() =>
      expect(getHelp()).toBe('Reconnect GitHub to change access to private repositories.')
    );

    change('includePrivateRepos', true);
    await vi.waitFor(() => expect(getHelp()).toContain('until you disconnect it'));
  });

  test('a check that fails for another reason keeps the choice', async () => {
    const storage = await openSettings({ session: privateSession });
    change('includePrivateRepos', false);
    await storage.local.set({ lastError: { message: 'offline' } });
    await settle();

    expect(byId('includePrivateRepos').checked).toBe(false);
  });

  test('says so when GitHub keeps access that was not asked for', async () => {
    await openSettings({ session: privateSession });
    change('includePrivateRepos', false);
    const { approve } = await connect({ ...approved, scope: 'repo,read:user' });
    approve();

    await vi.waitFor(() => expect(getHelp()).toContain('GitHub kept access to private repositories'));
    expect(byId('includePrivateRepos').checked).toBe(true);
  });
});

describe('a sign-in GitHub refuses', () => {
  test('is not shown as connected', async () => {
    await openSettings({ session: publicSession, local: { lastError: rejected } });

    expect(getStatus()).toBe('GitHub sign-in expired or was revoked. Reconnect GitHub.');
    expect(byId('tokenStatus').classList.contains('invalid')).toBe(true);
    expect(byId('connectGitHubBtn').textContent).toBe('Reconnect GitHub');
    expect(isHidden('clearTokenBtn')).toBe(false);
    expect(byId('sidebarAuthMeta').textContent).toBe('Reconnect GitHub in Setup');
    expect(getHelp()).toContain('your code is copied');

    change('includePrivateRepos', true);
    await vi.waitFor(() => expect(getHelp()).toContain('change access to private repositories'));
    change('includePrivateRepos', false);
    await vi.waitFor(() => expect(getHelp()).toContain('your code is copied'));
  });

  test('is noticed while the page is open, and so is one that works again', async () => {
    const storage = await openSettings({ session: publicSession });
    expect(getStatus()).toBe('Connected as octocat');

    await storage.local.set({ lastError: rejected });
    await vi.waitFor(() => expect(getStatus()).toContain('expired or was revoked'));
    await vi.waitFor(() => expect(byId('sidebarAuthMeta').textContent).toBe('Reconnect GitHub in Setup'));

    await storage.local.set({ lastError: null });
    await waitForStatus('Connected as octocat');
    await vi.waitFor(() => expect(byId('sidebarAuthMeta').textContent).toBe('Public repositories only'));
  });

  test('does not take the code away from a new sign-in that is waiting', async () => {
    const storage = await openSettings({ session: publicSession, local: { lastError: rejected } });
    const { approve } = await connect();
    await storage.local.set({ lastError: null });
    await wait(20);

    expect(byId('githubToken').value).toBe('ABCD-EFGH');
    expect(getStatus()).toContain('Waiting for GitHub');
    approve();
    await waitForStatus('Connected as octocat');
  });
});

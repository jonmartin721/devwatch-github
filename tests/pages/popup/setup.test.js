import { describe, test, expect, beforeEach, vi } from 'vitest';

import { clearAuthSession, getAuthSession, setAuthSession } from '../../../shared/storage-helpers.js';
import { createResponse } from '../../support/fake-github.js';
import { useFakeStorage } from '../../support/fake-storage.js';

const byId = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let storage;
let view;
let openFeed;
let tokenAnswers;

// Setup at one step, with what is already stored
async function openSetup(currentStep, { data = {}, sync = {}, local = {} } = {}) {
  storage = useFakeStorage({
    local: {
      githubOAuthClientId: 'Iv1.test-client-id',
      onboarding_state: { currentStep, completed: false, skippedSteps: [], data },
      ...local,
    },
    sync,
  });
  await reopenPopup();
}

async function reopenPopup() {
  document.body.innerHTML = '<header></header><div id="activityList"></div><div id="onboardingView"></div>';
  vi.resetModules();
  view = await import('../../../popup/views/onboarding-view.js');
  openFeed = vi.fn();
  await view.showOnboarding(openFeed);
}

function toggle(id, checked) {
  byId(id).checked = checked;
  byId(id).dispatchEvent(new Event('change', { bubbles: true }));
}

const getSetupState = () => storage.local.read().onboarding_state;
const getTokenRequests = () => fetch.mock.calls.filter(([url]) => url.includes('/oauth/access_token'));
const pendingSignIn = (overrides = {}) => ({
  userCode: 'ABCD-EFGH',
  validated: false,
  authType: 'oauth_device',
  includePrivate: false,
  pendingDeviceAuth: {
    deviceCode: 'device-1',
    userCode: 'ABCD-EFGH',
    verificationUri: 'https://github.com/login/device',
    interval: 0.01,
    expiresIn: 900,
    issuedAt: Date.now(),
    expiresAt: Date.now() + 900000,
    ...overrides,
  },
});

beforeEach(() => {
  navigator.clipboard = { writeText: vi.fn(async () => undefined) };
  chrome.tabs.create = vi.fn();
  tokenAnswers = [];
  global.fetch = vi.fn(async (url, options) => {
    options?.signal?.throwIfAborted();
    const answer = (body) => createResponse({ body });

    if (url.includes('/login/device/code')) {
      return answer({
        device_code: 'device-1',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 0.01,
      });
    }
    if (url.includes('/oauth/access_token')) {
      const next = tokenAnswers.shift() ?? { error: 'authorization_pending' };
      return answer(typeof next === 'function' ? await next(options.signal) : next);
    }
    if (url === 'https://api.github.com/user') {
      return answer({ login: 'octocat' });
    }
    return answer(url.includes('/search/') ? { items: [] } : []);
  });
});

async function setupSignedIn(currentStep, data, session = {}) {
  await openSetup(currentStep, {
    data,
    local: { githubAuthSession: { accessToken: 'gho_test', authType: 'oauth_device', ...session } },
  });
}

// The step is drawn again after the sign-in, so wait for that and not for the message before it
const waitForConnected = () =>
  vi.waitFor(() =>
    expect(document.querySelector('.token-connected-title').textContent).toBe('Connected as octocat')
  );
const approved = { access_token: 'gho_new', token_type: 'bearer', scope: 'read:user' };

describe('setup, moving around', () => {
  const isHidden = (selector) => document.querySelector(selector).classList.contains('hidden');

  test('takes the place of the feed until it is finished', async () => {
    await openSetup(4);
    expect(isHidden('#onboardingView')).toBe(false);
    expect(isHidden('#activityList')).toBe(true);
    expect(isHidden('header')).toBe(true);

    byId('finishBtn').click();
    await vi.waitFor(() => expect(openFeed).toHaveBeenCalled());
    expect(getSetupState().completed).toBe(true);
    expect(isHidden('#onboardingView')).toBe(true);
    expect(isHidden('#activityList')).toBe(false);
    expect(isHidden('header')).toBe(false);
  });

  test('goes back one step', async () => {
    await openSetup(2);
    byId('prevBtn').click();

    await vi.waitFor(() => expect(document.querySelector('.token-step')).not.toBeNull());
    expect(getSetupState().currentStep).toBe(1);
  });
});

describe('setup, activity step', () => {
  const saved = {
    filters: { prs: true, issues: false, releases: true },
    notifications: { prs: true, issues: false, releases: false },
  };
  const getSwitches = () =>
    Object.fromEntries(
      [...document.querySelectorAll('.toggle-checkbox')].map(({ id, checked }) => [id, checked])
    );

  test('starts with everything tracked and no notifications', async () => {
    await openSetup(3);

    expect(getSwitches()).toEqual({
      pullRequests: true,
      pullRequestsNotifications: false,
      issues: true,
      issuesNotifications: false,
      releases: true,
      releasesNotifications: false,
    });
  });

  test('starts with the choices that are already saved', async () => {
    await openSetup(3, { sync: saved });

    expect(getSwitches()).toEqual({
      pullRequests: true,
      pullRequestsNotifications: true,
      issues: false,
      issuesNotifications: false,
      releases: true,
      releasesNotifications: false,
    });
    expect(byId('issuesNotifications').disabled).toBe(true);
  });

  test.each([['finishBtn'], ['skipSetupBtn']])(
    '%s saves what is on screen, touched or not',
    async (button) => {
      await openSetup(3);
      byId(button).click();

      await vi.waitFor(() => expect(getSetupState().completed).toBe(true));
      expect(storage.sync.read()).toEqual({
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: false, issues: false, releases: false },
      });
    }
  );

  test.each([['finishBtn'], ['skipSetupBtn']])('%s keeps choices that were saved before', async (button) => {
    await openSetup(3, { sync: saved });
    byId(button).click();

    await vi.waitFor(() => expect(getSetupState().completed).toBe(true));
    expect(storage.sync.read()).toEqual(saved);
  });

  test('saves each switch right away, because the popup can close', async () => {
    await openSetup(3, { sync: saved });
    toggle('releasesNotifications', true);

    await vi.waitFor(() =>
      expect(storage.sync.read().notifications).toEqual({ prs: true, issues: false, releases: true })
    );
    expect(storage.sync.read().filters).toEqual(saved.filters);
  });

  test('turns notifications off with the type', async () => {
    await openSetup(3, { sync: saved });
    toggle('pullRequests', false);

    expect(byId('pullRequestsNotifications').disabled).toBe(true);
    expect(byId('pullRequestsNotifications').closest('.toggle-label').classList.contains('disabled')).toBe(
      true
    );
    await vi.waitFor(() =>
      expect(storage.sync.read()).toEqual({
        filters: { prs: false, issues: false, releases: true },
        notifications: { prs: false, issues: false, releases: false },
      })
    );
  });

  test('skipping setup before this step leaves saved choices alone', async () => {
    await openSetup(2, { sync: saved });
    byId('skipSetupBtn').click();

    await vi.waitFor(() => expect(getSetupState().completed).toBe(true));
    expect(storage.sync.read()).toEqual(saved);
  });
});

describe('setup, GitHub step', () => {
  test('signs in once GitHub approves', async () => {
    await openSetup(1);
    tokenAnswers = [{ error: 'authorization_pending' }, approved];
    byId('validateTokenBtn').click();

    await waitForConnected();
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://github.com/login/device' });
    expect((await getAuthSession()).accessToken).toBe('gho_new');
    expect(getSetupState().data.token).toEqual({
      validated: true,
      username: 'octocat',
      authType: 'oauth_device',
    });
  });

  test.each([
    [false, 'read:user'],
    [true, 'repo read:user'],
  ])('with private repositories set to %s asks for %s', async (includePrivate, scope) => {
    await openSetup(1);
    expect(byId('includePrivateRepos').checked).toBe(false);
    byId('includePrivateRepos').checked = includePrivate;
    tokenAnswers = [{ error: 'expired_token' }];
    byId('validateTokenBtn').click();
    expect(byId('includePrivateRepos').disabled).toBe(true);

    await vi.waitFor(() => expect(byId('tokenStatus').textContent).toContain('expired'));
    expect(new URLSearchParams(fetch.mock.calls[0][1].body).get('scope')).toBe(scope);
    expect(byId('includePrivateRepos').disabled).toBe(false);

    await reopenPopup();
    expect(byId('includePrivateRepos').checked).toBe(includePrivate);
  });

  test('says so when the person refuses', async () => {
    await openSetup(1);
    tokenAnswers = [{ error: 'access_denied' }];
    byId('validateTokenBtn').click();

    await vi.waitFor(() => expect(byId('tokenStatus').textContent).toBe('GitHub connection was cancelled'));
  });

  test('says so when GitHub cannot be reached', async () => {
    await openSetup(1);
    fetch.mockRejectedValue(new Error('network down'));
    byId('validateTokenBtn').click();

    await vi.waitFor(() => expect(byId('tokenStatus').textContent).toBe('GitHub connection failed'));
  });

  test('copies the code when its field is clicked', async () => {
    await openSetup(1, { data: { token: pendingSignIn() } });
    byId('tokenInput').dispatchEvent(new Event('focus'));

    await vi.waitFor(() =>
      expect(byId('tokenStatus').textContent).toContain('Code ABCD-EFGH copied to clipboard')
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCD-EFGH');
  });

  test.each([
    ['<img src=x onerror=alert(1)>', 'Connected as <img src=x onerror=alert(1)>'],
    [undefined, 'GitHub connected'],
  ])('shows the account name %s as plain text', async (username, text) => {
    await setupSignedIn(1, { token: { validated: true, username, authType: 'oauth_device' } });

    expect(byId('tokenStatus').textContent).toContain(text);
    expect(byId('onboardingView').querySelector('img')).toBeNull();
    expect(byId('validateTokenBtn')).toBeNull();
  });

  test('continues a sign-in when the popup opens again', async () => {
    await openSetup(1, { data: { token: pendingSignIn() } });
    expect(byId('tokenInput').value).toBe('ABCD-EFGH');
    tokenAnswers = [approved];

    await waitForConnected();
    expect(fetch.mock.calls.some(([url]) => url.includes('/device/code'))).toBe(false);
  });

  test('says so when the code expired while the popup was closed', async () => {
    await openSetup(1, { data: { token: pendingSignIn({ expiresAt: Date.now() - 1000 }) } });

    await vi.waitFor(() =>
      expect(byId('tokenStatus').textContent).toBe('GitHub connection expired. Start again.')
    );
    expect(byId('validateTokenBtn').disabled).toBe(false);
    expect(getSetupState().data.token.pendingDeviceAuth).toBeUndefined();
  });

  test('asks GitHub from one place at a time after moving between steps', async () => {
    const waiting = new Set();
    const answerNever = (signal) =>
      new Promise((_resolve, reject) => {
        waiting.add(signal);
        signal.addEventListener('abort', () => {
          waiting.delete(signal);
          reject(signal.reason);
        });
      });
    tokenAnswers = Array(10).fill(answerNever);
    await openSetup(1, { data: { token: pendingSignIn() } });
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(waiting.size).toBe(1));
      byId('prevBtn').click();
      await vi.waitFor(() => expect(getSetupState().currentStep).toBe(0));
      await vi.waitFor(() => expect(document.querySelector('.welcome-step')).not.toBeNull());
      byId('nextBtn').click();
      await vi.waitFor(() => expect(byId('tokenInput')).not.toBeNull());
    }

    await vi.waitFor(() => expect(getTokenRequests()).toHaveLength(4));
    expect(waiting.size).toBe(1);
  });

  test('leaving the step before a waiting sign-in continues stops it', async () => {
    await openSetup(0, { data: { token: pendingSignIn() } });
    byId('nextBtn').click();
    await vi.waitFor(() => expect(byId('prevBtn')).not.toBeNull());
    byId('prevBtn').click();
    await vi.waitFor(() => expect(document.querySelector('.welcome-step')).not.toBeNull());
    fetch.mockClear();
    await wait(60);

    expect(getTokenRequests()).toHaveLength(0);
  });

  test.each([
    ['while it waits', { error: 'authorization_pending' }],
    ['just as GitHub approves', approved],
  ])('continuing without GitHub %s drops the sign-in', async (_when, answer) => {
    await openSetup(1);
    let answerToken;
    tokenAnswers = [
      () =>
        new Promise((resolve) => {
          answerToken = () => resolve(answer);
        }),
    ];
    byId('validateTokenBtn').click();
    await vi.waitFor(() => expect(answerToken).toBeDefined());

    byId('skipTokenStepBtn').click();
    tokenAnswers = [approved];
    answerToken();
    await vi.waitFor(() => expect(getSetupState().currentStep).toBe(2));
    await wait(60);

    expect(await getAuthSession()).toBeNull();
    expect(getSetupState().data.token).toEqual({ validated: false, skipped: true });
    expect(document.querySelector('.repos-step')).not.toBeNull();
  });

  test('a sign-in from before a reset is not saved', async () => {
    await openSetup(1);
    let answerToken;
    tokenAnswers = [
      () =>
        new Promise((resolve) => {
          answerToken = () => resolve(approved);
        }),
    ];
    byId('validateTokenBtn').click();
    await vi.waitFor(() => expect(answerToken).toBeDefined());

    // Settings is another page, so it can only change what is stored
    await storage.local.remove('onboarding_state');
    answerToken();
    await wait(60);

    expect(await getAuthSession()).toBeNull();
  });

  test('does not say Connected after GitHub was disconnected in settings', async () => {
    const data = { token: { validated: true, username: 'octocat', authType: 'oauth_device' } };
    await openSetup(1, { data });
    expect(byId('tokenStatus').textContent).toBe('');
    expect(byId('nextBtn').disabled).toBe(true);

    await setAuthSession({ accessToken: 'gho_old', username: 'octocat' });
    await reopenPopup();
    expect(byId('tokenStatus').textContent).toContain('Connected as octocat');
    expect(byId('nextBtn').disabled).toBe(false);

    await clearAuthSession();
    await reopenPopup();
    expect(byId('validateTokenBtn')).not.toBeNull();
    byId('nextBtn').disabled = false;
    byId('nextBtn').click();
    await vi.waitFor(() => expect(byId('tokenStatus').textContent).toBe('Connect GitHub before continuing.'));
    expect(getSetupState().currentStep).toBe(1);
  });
});

describe('setup, repositories step', () => {
  const suggestion = (fullName) => {
    const [login, name] = fullName.split('/');
    return { owner: { login }, name, description: 'desc', language: 'JavaScript', stargazers_count: 100 };
  };
  const account = (fullName) => ({ full_name: fullName, updated_at: '2026-04-20T00:00:00Z' });
  const getSuggestions = () => byId('repoSuggestions').textContent;

  test('shows popular repositories to someone without GitHub', async () => {
    await openSetup(2);

    await vi.waitFor(() => expect(getSuggestions()).toContain('microsoft/vscode'));
    expect(byId('onboardingView').textContent).toContain('Public repositories work without GitHub');
  });

  test('shows three of them, without asking GitHub again', async () => {
    const popularRepos = ['octo/one', 'octo/two', 'octo/three', 'octo/four'].map(suggestion);
    await openSetup(2, { data: { popularRepos } });

    expect(document.querySelectorAll('.add-repo-btn')).toHaveLength(3);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('shows what GitHub says about a repository as plain text', async () => {
    const html = '<img src=x onerror=alert(1)>';
    const popularRepos = [{ owner: { login: `a">${html}` }, name: html, description: html, language: html }];
    await openSetup(2, { data: { popularRepos } });

    expect(byId('onboardingView').textContent).toContain(html);
    expect(byId('onboardingView').querySelector('img')).toBeNull();
    expect(document.querySelector('.add-repo-btn').dataset.repo).toBe(`a">${html}/${html}`);
  });

  test('starts with your own repositories once GitHub is connected', async () => {
    fetch.mockImplementation(async (url) =>
      createResponse({ body: [account(url.includes('/starred') ? 'octo/starred' : 'octo/mine')] })
    );
    await setupSignedIn(2, { popularRepos: [suggestion('octo/popular')] });

    await vi.waitFor(() => expect(getSuggestions()).toContain('octo/mine'));
    expect(document.querySelector('.repo-source-btn.active').dataset.source).toBe('mine');
    expect(byId('onboardingView').textContent).toContain('octo/popular');

    document.querySelector('[data-source="starred"]').click();
    await vi.waitFor(() => expect(getSuggestions()).toContain('octo/starred'));
    expect(getSuggestions()).not.toContain('octo/mine');
  });

  test.each([
    ['an answer', (mine) => mine.resolve(createResponse({ body: [account('octo/mine')] }))],
    ['an error', (mine) => mine.reject(new Error('Mine request failed'))],
  ])('ignores %s for a source that is no longer selected', async (_what, settle) => {
    const mine = Promise.withResolvers();
    fetch.mockImplementation(async (url) =>
      url.includes('/starred') ? createResponse({ body: [account('octo/starred')] }) : mine.promise
    );
    await setupSignedIn(2, { popularRepos: [suggestion('octo/popular')] });
    document.querySelector('[data-source="starred"]').click();
    await vi.waitFor(() => expect(getSuggestions()).toContain('octo/starred'));

    settle(mine);
    await wait(50);
    expect(getSuggestions()).toContain('octo/starred');
    expect(getSuggestions()).not.toMatch(/octo\/mine|Mine request failed/);
    expect(getSetupState().data.repoSource.selectedSource).toBe('starred');
  });

  test.each([
    [['repo', 'read:user'], 'No repositories found in your account yet.'],
    [['read:user'], 'No public repositories found.'],
  ])('says there is nothing to show for the scopes %j', async (scopes, message) => {
    await setupSignedIn(2, { popularRepos: [suggestion('octo/popular')] }, { scopes });

    await vi.waitFor(() => expect(getSuggestions()).toContain(message));
  });

  test('two repositories added at the same time are both kept', async () => {
    await openSetup(2, {
      data: {
        popularRepos: ['one', 'two'].map((name) => ({ owner: { login: 'octo' }, name, stargazers_count: 1 })),
      },
      local: { watchedRepos: [{ fullName: 'octo/before', addedAt: '2026-01-01T00:00:00.000Z' }] },
    });
    fetch.mockImplementation(async (url) => {
      const fullName = url.match(/repos\/(octo\/\w+)/)?.[1];
      const body = url.endsWith('/releases/latest')
        ? { tag_name: 'v1' }
        : { full_name: fullName, name: fullName?.split('/')[1], owner: { login: 'octo' } };
      return createResponse({ body });
    });

    const buttons = [...document.querySelectorAll('.add-repo-btn')];
    buttons.forEach((button) => button.click());

    await vi.waitFor(() => expect(buttons.map(({ textContent }) => textContent)).toEqual(['Added', 'Added']));
    expect(
      storage.local
        .read()
        .watchedRepos.map(({ fullName }) => fullName)
        .sort()
    ).toEqual(['octo/before', 'octo/one', 'octo/two']);
  });
});

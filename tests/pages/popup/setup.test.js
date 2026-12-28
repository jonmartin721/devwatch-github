import { describe, expect, test, vi } from 'vitest';

import { clearAuthSession, getAuthSession, setAuthSession } from '../../../shared/storage-helpers.js';
import { activity, getTitles } from '../../support/feed.js';
import { mockGitHub, mockSignIn } from '../../support/fake-github.js';
import { byId, change, getNames, isHidden, openPopup, openSetup, watch } from '../../support/pages.js';
import { settle } from '../../support/settle.js';

const getHeading = () => document.querySelector('#onboardingView h1')?.textContent;
const waitForStep = (heading) => vi.waitFor(() => expect(getHeading()).toBe(heading));
const getStep = (storage) => storage.local.read().onboarding_state;

const WELCOME = 'Set up DevWatch';
const GITHUB = 'Connect your GitHub account';
const REPOSITORIES = 'Add repositories';
const ACTIVITY = 'Choose your activity';

describe('moving through setup', () => {
  test('goes through its steps and ends with the feed', async () => {
    const storage = await openSetup(0, { local: { activities: [activity('a1', 'octo/one')] } });
    expect(getHeading()).toBe(WELCOME);
    expect(byId('nextBtn').textContent).toBe('Get started');
    expect(isHidden('onboardingView')).toBe(false);
    expect(isHidden('activityList')).toBe(true);
    expect(document.querySelector('header').classList.contains('hidden')).toBe(true);

    byId('nextBtn').click();
    await waitForStep(GITHUB);
    byId('skipTokenStepBtn').click();
    await waitForStep(REPOSITORIES);
    byId('nextBtn').click();
    await waitForStep(ACTIVITY);
    expect(byId('nextBtn')).toBeNull();
    byId('finishBtn').click();

    await vi.waitFor(() => expect(getTitles()).toEqual(['Title a1']));
    expect(getStep(storage).completed).toBe(true);
    expect(isHidden('onboardingView')).toBe(true);
    expect(isHidden('activityList')).toBe(false);
    expect(document.querySelector('header').classList.contains('hidden')).toBe(false);
  });

  test('says how far along it is', async () => {
    const getTrack = () =>
      [...document.querySelectorAll('.setup-track li')].map(({ className }) => className);
    await openSetup(0);
    expect(document.querySelector('.setup-track')).toBeNull();

    await openSetup(2);
    expect(document.querySelector('.setup-track').getAttribute('aria-label')).toBe('Step 2 of 3');
    expect(getTrack()).toEqual(['done', 'current', '']);
    expect(document.querySelector('[aria-current="step"]').textContent).toBe('Repositories');
  });

  test('goes back one step, and is there when the popup opens again', async () => {
    const storage = await openSetup(2);
    byId('prevBtn').click();
    await waitForStep(GITHUB);
    await openPopup({ storage });
    expect(getHeading()).toBe(GITHUB);

    byId('prevBtn').click();
    await waitForStep(WELCOME);
    expect(byId('prevBtn')).toBeNull();
  });

  test('can be skipped once it started, except where there is another way past', async () => {
    await openSetup(0);
    expect(byId('skipSetupBtn')).toBeNull();
    await openSetup(1);
    expect(byId('skipSetupBtn')).toBeNull();

    const storage = await openSetup(2);
    byId('skipSetupBtn').click();
    await vi.waitFor(() => expect(isHidden('onboardingView')).toBe(true));
    expect(getStep(storage).completed).toBe(true);
    expect(storage.sync.read().filters).toBeUndefined();
  });

  test('ends with its last step for someone who left on the one that is gone', async () => {
    await openSetup(4);

    expect(getHeading()).toBe(ACTIVITY);
    expect(byId('finishBtn')).not.toBeNull();
  });
});

describe('the GitHub step', () => {
  const approved = { access_token: 'gho_new', token_type: 'bearer', scope: 'read:user' };
  const session = { accessToken: 'gho_old', username: 'octocat' };
  const pendingSignIn = (code = {}) => ({
    userCode: 'ABCD-EFGH',
    validated: false,
    authType: 'oauth_device',
    includePrivate: true,
    pendingDeviceAuth: {
      deviceCode: 'device-1',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      interval: 0.01,
      expiresAt: Date.now() + 900000,
      ...code,
    },
  });
  const getStatus = () => byId('tokenStatus').textContent.trim();
  const waitForStatus = (text) => vi.waitFor(() => expect(getStatus()).toBe(text));
  const waitForConnected = () => vi.waitFor(() => expect(getStatus()).toContain('Connected as octocat'));
  const getTokenRequests = () => fetch.mock.calls.filter(([url]) => url.includes('/oauth/access_token'));

  // GitHub answers once `approve` is called
  async function connect(answer = approved) {
    const waiting = Promise.withResolvers();
    mockSignIn([waiting.promise]);
    byId('validateTokenBtn').click();
    await vi.waitFor(() => expect(getTokenRequests()).toHaveLength(1));
    return () => waiting.resolve(answer);
  }

  test('signs in once GitHub approves', async () => {
    const storage = await openSetup(1);
    expect(byId('nextBtn').disabled).toBe(true);
    const approve = await connect();
    expect(byId('tokenInput').value).toBe('ABCD-EFGH');
    expect(isHidden('tokenCopyHint')).toBe(false);
    expect(getStatus()).toBe('Code ABCD-EFGH copied to clipboard in case GitHub asks for it.');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCD-EFGH');
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://github.com/login/device' });
    expect(byId('validateTokenBtn').disabled).toBe(true);
    expect(byId('includePrivateRepos').disabled).toBe(true);

    approve();
    await waitForConnected();
    expect(byId('validateTokenBtn')).toBeNull();
    expect(byId('nextBtn').disabled).toBe(false);
    expect((await getAuthSession()).accessToken).toBe('gho_new');
    expect(getStep(storage).data.token).toEqual({});

    byId('nextBtn').click();
    await waitForStep(REPOSITORIES);
  });

  test.each([
    [false, 'read:user'],
    [true, 'repo read:user'],
  ])('with private repositories set to %s asks for %s', async (includePrivate, scope) => {
    const storage = await openSetup(1);
    expect(byId('includePrivateRepos').checked).toBe(false);
    byId('includePrivateRepos').checked = includePrivate;
    mockSignIn([{ error: 'expired_token' }]);
    byId('validateTokenBtn').click();

    await waitForStatus('GitHub connection expired. Start again.');
    expect(new URLSearchParams(fetch.mock.calls[0][1].body).get('scope')).toBe(scope);
    await openPopup({ storage });
    expect(byId('includePrivateRepos').checked).toBe(includePrivate);
  });

  test.each([
    ['the person refuses', { error: 'access_denied' }, 'GitHub connection was cancelled'],
    ['the code expires', { error: 'expired_token' }, 'GitHub connection expired. Start again.'],
    ['GitHub answers with something else', { error: 'server_error' }, 'GitHub connection failed'],
  ])('says so when %s, and can start again', async (_when, answer, message) => {
    await openSetup(1);
    mockSignIn([answer]);
    byId('validateTokenBtn').click();
    await waitForStatus(message);
    expect(byId('validateTokenBtn').disabled).toBe(false);
    expect(byId('includePrivateRepos').disabled).toBe(false);
    expect(byId('nextBtn').disabled).toBe(true);
    expect(await getAuthSession()).toBeNull();

    mockSignIn([approved]);
    byId('validateTokenBtn').click();
    await waitForConnected();
  });

  test('says so when GitHub cannot be reached', async () => {
    await openSetup(1);
    mockGitHub([['/login/device/code', new Error('network down')]]);
    byId('validateTokenBtn').click();

    await waitForStatus('GitHub connection failed');
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  test('shows the code when it cannot be copied', async () => {
    await openSetup(1);
    navigator.clipboard.writeText.mockRejectedValue(new Error('No focus'));
    await connect();

    expect(getStatus()).toBe('If GitHub asks for a code, enter ABCD-EFGH.');
    byId('tokenInput').click();
    await waitForStatus('Could not copy the code automatically. Select it manually.');
  });

  test('copies the code again when its field is clicked', async () => {
    await openSetup(1, { data: { token: pendingSignIn() }, prepare: () => mockSignIn() });
    byId('tokenInput').click();

    await waitForStatus('Code ABCD-EFGH copied to clipboard in case GitHub asks for it.');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCD-EFGH');
  });

  test('has nothing to copy before there is a code', async () => {
    await openSetup(1);
    expect(isHidden('tokenCopyHint')).toBe(true);
    byId('tokenInput').click();
    await settle();

    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
    expect(getStatus()).toBe('');
  });

  test('continues a sign-in when the popup opens again', async () => {
    const waiting = Promise.withResolvers();
    await openSetup(1, {
      data: { token: pendingSignIn() },
      prepare: () => mockSignIn([waiting.promise]),
    });
    expect(byId('tokenInput').value).toBe('ABCD-EFGH');
    expect(byId('includePrivateRepos').checked).toBe(true);
    await waitForStatus('Checking GitHub connection...');
    expect(byId('validateTokenBtn').disabled).toBe(true);

    waiting.resolve(approved);
    await waitForConnected();
    expect(fetch.mock.calls.some(([url]) => url.includes('/device/code'))).toBe(false);
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  test('says so when the code expired while the popup was closed', async () => {
    const storage = await openSetup(1, {
      data: { token: pendingSignIn({ expiresAt: Date.now() - 1000 }) },
      prepare: () => mockSignIn(),
    });

    await waitForStatus('GitHub connection expired. Start again.');
    expect(byId('validateTokenBtn').disabled).toBe(false);
    expect(byId('includePrivateRepos').checked).toBe(true);
    expect(getStep(storage).data.token.pendingDeviceAuth).toBeUndefined();
    expect(getTokenRequests()).toHaveLength(0);
  });

  test('asks GitHub from one place at a time after moving between steps', async () => {
    const waiting = new Set();
    await openSetup(1, {
      data: { token: pendingSignIn() },
      prepare: () => {
        fetch.mockImplementation(
          (_url, { signal }) =>
            new Promise((_resolve, reject) => {
              waiting.add(signal);
              signal.addEventListener('abort', () => {
                waiting.delete(signal);
                reject(signal.reason);
              });
            })
        );
      },
    });
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(waiting.size).toBe(1));
      byId('prevBtn').click();
      await waitForStep(WELCOME);
      expect(waiting.size).toBe(0);
      byId('nextBtn').click();
      await waitForStep(GITHUB);
    }

    await vi.waitFor(() => expect(getTokenRequests()).toHaveLength(4));
    expect(waiting.size).toBe(1);
  });

  test('leaving right after a waiting sign-in continues stops it', async () => {
    await openSetup(0, { data: { token: pendingSignIn() }, prepare: () => mockSignIn() });
    byId('nextBtn').click();
    await waitForStep(GITHUB);
    byId('prevBtn').click();
    await waitForStep(WELCOME);
    fetch.mockClear();
    await settle();

    expect(getTokenRequests()).toHaveLength(0);
  });

  test.each([
    ['while it waits', { error: 'authorization_pending' }],
    ['just as GitHub approves', approved],
  ])('continuing without GitHub %s drops the sign-in', async (_when, answer) => {
    const storage = await openSetup(1);
    const approve = await connect(answer);
    byId('skipTokenStepBtn').click();
    approve();
    await waitForStep(REPOSITORIES);
    await settle();

    expect(await getAuthSession()).toBeNull();
    expect(getStep(storage).data.token).toEqual({});
    expect(getHeading()).toBe(REPOSITORIES);
  });

  test('a sign-in from before a reset is not saved', async () => {
    const storage = await openSetup(1);
    const approve = await connect();
    // Settings is another page, so it can only change what is stored
    await storage.local.remove('onboarding_state');
    approve();
    await settle();

    expect(await getAuthSession()).toBeNull();
    expect(getStep(storage)).toBeUndefined();
  });

  test('does not say Connected after GitHub was disconnected in settings', async () => {
    const token = { validated: true, username: 'octocat', authType: 'oauth_device' };
    const storage = await openSetup(1, { data: { token } });
    expect(getStatus()).toBe('');
    expect(byId('nextBtn').disabled).toBe(true);

    await setAuthSession(session);
    await openPopup({ storage });
    expect(getStatus()).toContain('Connected as octocat');
    expect(byId('nextBtn').disabled).toBe(false);

    await clearAuthSession();
    await openPopup({ storage });
    expect(byId('validateTokenBtn')).not.toBeNull();
    expect(byId('nextBtn').disabled).toBe(true);
  });

  test.each([
    ['<img src=x onerror=alert(1)>', 'Connected as <img src=x onerror=alert(1)>'],
    [undefined, 'GitHub connected'],
  ])('shows the account name %s as plain text', async (username, text) => {
    await openSetup(1, { session: { ...session, username } });

    expect(getStatus()).toContain(text);
    expect(byId('onboardingView').querySelector('img')).toBeNull();
    expect(byId('skipTokenStepBtn')).toBeNull();
  });
});

describe('the repositories step', () => {
  const session = { accessToken: 'gho_test', username: 'octocat' };
  const popular = (fullName, extra = {}) => {
    const [login, name] = fullName.split('/');
    return {
      full_name: fullName,
      owner: { login },
      name,
      description: `About ${name}`,
      language: 'JavaScript',
      stargazers_count: 12345,
      ...extra,
    };
  };
  const search = (...repos) => ['/search/repositories', { body: { items: repos } }];
  const account = (fullName) => ({ full_name: fullName, updated_at: '2026-04-20T00:00:00Z' });
  const getSuggestions = (list) =>
    [...byId(list).querySelectorAll('.add-repo-btn')].map(({ dataset }) => dataset.repo);
  const getStatus = () => byId('repoStatus').textContent.trim();
  const getSource = () => document.querySelector('.repo-source-btn[aria-pressed="true"]').dataset.source;
  const add = (text) => {
    change('manualRepoInput', text);
    byId('addManualRepoBtn').click();
  };

  describe('without GitHub', () => {
    test('suggests three popular repositories', async () => {
      const repos = ['octo/one', 'octo/two', 'octo/three', 'octo/four'].map((name) => popular(name));
      await openSetup(2, { github: [search(...repos)] });

      await vi.waitFor(() =>
        expect(getSuggestions('popularRepoSuggestions')).toEqual(['octo/one', 'octo/two', 'octo/three'])
      );
      const text = document.querySelector('.repo-suggestion').textContent;
      ['octo/one', 'About one', 'JavaScript', '12,345'].forEach((part) => expect(text).toContain(part));
      expect(byId('onboardingView').textContent).toContain('Public repositories work without GitHub');
      expect(byId('repoSuggestions')).toBeNull();
    });

    test('is on screen before GitHub answers', async () => {
      const answer = Promise.withResolvers();
      await openSetup(2, { github: [['/search/repositories', () => answer.promise]] });
      expect(getHeading()).toBe(REPOSITORIES);
      expect(byId('popularRepoSuggestions').textContent.trim()).toBe('Loading repositories...');
      change('manualRepoInput', 'octo/typed');

      answer.resolve({ body: { items: [popular('octo/one')] } });
      await vi.waitFor(() => expect(getSuggestions('popularRepoSuggestions')).toContain('octo/one'));
      expect(byId('manualRepoInput').value).toBe('octo/typed');
    });

    test('leaves out what is watched already', async () => {
      await openSetup(2, {
        local: { watchedRepos: [watch('Octo/One')] },
        github: [search(popular('octo/one'), popular('octo/two'))],
      });

      await vi.waitFor(() => expect(getSuggestions('popularRepoSuggestions')).toHaveLength(3));
      expect(getSuggestions('popularRepoSuggestions')[0]).toBe('octo/two');
    });

    test('shows what GitHub says about a repository as plain text', async () => {
      const html = '"><img src=x onerror=alert(1)>';
      const repo = popular(`${html}/${html}`, { description: html, language: html });
      await openSetup(2, { github: [search({ ...repo, owner: { login: html }, name: html })] });

      await vi.waitFor(() => expect(byId('onboardingView').textContent).toContain(html));
      expect(byId('onboardingView').querySelector('img')).toBeNull();
    });
  });

  describe('with GitHub', () => {
    test('starts with your own repositories, and shows the others on request', async () => {
      const storage = await openSetup(2, {
        session,
        github: [
          search(popular('octo/popular')),
          ['/user/starred', { body: [account('octo/starred')] }],
          ['/user/repos', { body: ['mine', 'two', 'three', 'four'].map((name) => account(`octo/${name}`)) }],
        ],
        local: { watchedRepos: [watch('octo/two')] },
      });

      await vi.waitFor(() =>
        expect(getSuggestions('repoSuggestions')).toEqual(['octo/mine', 'octo/three', 'octo/four'])
      );
      expect(getSource()).toBe('mine');
      await vi.waitFor(() => expect(getSuggestions('popularRepoSuggestions')).toContain('octo/popular'));

      document.querySelector('[data-source="starred"]').click();
      await vi.waitFor(() => expect(getSuggestions('repoSuggestions')).toEqual(['octo/starred']));
      expect(getSource()).toBe('starred');
      expect(document.querySelectorAll('.repo-source-btn.active')).toHaveLength(1);

      await openPopup({ storage });
      expect(getSource()).toBe('starred');
      await vi.waitFor(() => expect(getSuggestions('repoSuggestions')).toEqual(['octo/starred']));
    });

    test('asks once for a source that is opened again', async () => {
      await openSetup(2, { session, github: [['/user/', { body: [account('octo/mine')] }]] });
      await vi.waitFor(() => expect(getSuggestions('repoSuggestions')).toEqual(['octo/mine']));
      document.querySelector('[data-source="starred"]').click();
      document.querySelector('[data-source="mine"]').click();
      await vi.waitFor(() => expect(getSuggestions('repoSuggestions')).toEqual(['octo/mine']));

      expect(fetch.mock.calls.filter(([url]) => url.includes('/user/repos'))).toHaveLength(1);
    });

    test.each([
      ['an answer', (mine) => mine.resolve({ body: [account('octo/mine')] })],
      ['an error', (mine) => mine.reject(new Error('Mine request failed'))],
    ])('ignores %s for a source that is no longer selected', async (_what, finish) => {
      const mine = Promise.withResolvers();
      await openSetup(2, {
        session,
        github: [
          ['/user/starred', { body: [account('octo/starred')] }],
          ['/user/repos', () => mine.promise],
        ],
      });
      expect(byId('repoSuggestions').textContent.trim()).toBe('Loading mine repositories...');
      document.querySelector('[data-source="starred"]').click();
      await vi.waitFor(() => expect(getSuggestions('repoSuggestions')).toEqual(['octo/starred']));

      finish(mine);
      await settle();
      expect(getSuggestions('repoSuggestions')).toEqual(['octo/starred']);
    });

    test('says so when they cannot be loaded, and tries again when asked', async () => {
      await openSetup(2, { session, github: [['/user/repos', { status: 403 }]] });
      await vi.waitFor(() =>
        expect(document.querySelector('#repoSuggestions .repo-error').textContent).toBe(
          'Rate limit exceeded or insufficient permissions'
        )
      );

      mockGitHub([['/user/repos', { body: [account('octo/mine')] }]]);
      document.querySelector('[data-source="mine"]').click();
      await vi.waitFor(() => expect(getSuggestions('repoSuggestions')).toEqual(['octo/mine']));
    });

    test.each([
      [['repo', 'read:user'], 'No repositories found in your account yet.'],
      [['read:user'], 'No public repositories found.'],
    ])('says there is nothing to show for the scopes %j', async (scopes, message) => {
      await openSetup(2, { session: { ...session, scopes } });

      await vi.waitFor(() => expect(byId('repoSuggestions').textContent.trim()).toBe(message));
    });
  });

  describe('adding', () => {
    test('a suggestion says so on its button', async () => {
      const storage = await openSetup(2, { github: [search(popular('octo/one'))] });
      await vi.waitFor(() => expect(getSuggestions('popularRepoSuggestions')).toContain('octo/one'));
      const button = document.querySelector('.add-repo-btn');
      button.click();
      expect(button.textContent).toBe('Adding');
      expect(button.disabled).toBe(true);

      await vi.waitFor(() => expect(button.textContent).toBe('Added'));
      expect(button.disabled).toBe(true);
      expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one']);
    });

    test('two at the same time keeps both', async () => {
      const storage = await openSetup(2, {
        local: { watchedRepos: [watch('octo/before')] },
        github: [search(popular('octo/one'), popular('octo/two'))],
      });
      await vi.waitFor(() => expect(getSuggestions('popularRepoSuggestions')).toContain('octo/two'));
      const buttons = [...document.querySelectorAll('.add-repo-btn')].slice(0, 2);
      buttons.forEach((button) => button.click());

      await vi.waitFor(() =>
        expect(buttons.map(({ textContent }) => textContent)).toEqual(['Added', 'Added'])
      );
      expect(getNames(storage.local.read().watchedRepos).sort()).toEqual([
        'octo/before',
        'octo/one',
        'octo/two',
      ]);
    });

    test('a suggestion that fails says why and can be tried again', async () => {
      await openSetup(2, {
        github: [['/repos/octo/one', { status: 404 }], search(popular('octo/one'))],
      });
      await vi.waitFor(() => expect(getSuggestions('popularRepoSuggestions')).toContain('octo/one'));
      const button = document.querySelector('.add-repo-btn');
      button.click();

      await vi.waitFor(() => expect(getStatus()).toContain('was not found publicly'));
      expect(button.textContent).toBe('Add');
      expect(button.disabled).toBe(false);
    });

    test('by name works with the button and with Enter', async () => {
      const storage = await openSetup(2);
      add(' octo/typed ');
      expect(getStatus()).toBe('Validating repository...');
      await vi.waitFor(() => expect(getStatus()).toBe('✓ Repository added'));
      expect(byId('manualRepoInput').value).toBe('');

      change('manualRepoInput', 'https://github.com/octo/linked');
      byId('manualRepoInput').dispatchEvent(new KeyboardEvent('keypress', { key: 'a' }));
      byId('manualRepoInput').dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter' }));
      await vi.waitFor(() => expect(getStatus()).toBe('✓ Repository added'));
      expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/typed', 'octo/linked']);
    });

    test('nothing does nothing', async () => {
      await openSetup(2);
      add('  ');
      await settle();

      expect(getStatus()).toBe('');
    });

    test('something that is watched already says so', async () => {
      const storage = await openSetup(2, { local: { watchedRepos: [watch('octo/one')] } });
      add('octo/one');

      await vi.waitFor(() => expect(getStatus()).toBe('✓ Repository added'));
      expect(getNames(storage.local.read().watchedRepos)).toEqual(['octo/one']);
    });

    test.each([
      ['it does not exist', 'octo/gone', [['/repos/octo/gone', { status: 404 }]], 'was not found publicly'],
      ['it is not a name', 'octo/one/two', [], 'Invalid format'],
    ])('says so when %s, and keeps what was typed', async (_when, text, github, message) => {
      await openSetup(2, { github });
      add(text);

      await vi.waitFor(() => expect(getStatus()).toContain(message));
      expect(byId('manualRepoInput').value).toBe(text);
    });

    test('says so when the watch list is full', async () => {
      const watchedRepos = Array.from({ length: 50 }, (_, i) => watch(`octo/repo-${i}`));
      const storage = await openSetup(2, { local: { watchedRepos } });
      add('octo/one-more');

      await vi.waitFor(() => expect(getStatus()).toContain('50'));
      expect(storage.local.read().watchedRepos).toHaveLength(50);
    });

    test('says so when it cannot be saved', async () => {
      allowUnexpectedConsole('error');
      const storage = await openSetup(2);
      storage.local.onSet = () => {
        throw new Error('disk error');
      };
      add('octo/one');

      await vi.waitFor(() => expect(getStatus()).toBe('Failed to add repository. Please try again.'));
    });
  });
});

describe('the activity step', () => {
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
    expect(byId('releasesNotifications').disabled).toBe(false);
  });

  test.each([['finishBtn'], ['skipSetupBtn']])(
    '%s saves what is on screen, touched or not',
    async (button) => {
      const storage = await openSetup(3);
      byId(button).click();

      await vi.waitFor(() =>
        expect(storage.sync.read()).toMatchObject({
          filters: { prs: true, issues: true, releases: true },
          notifications: { prs: false, issues: false, releases: false },
        })
      );
    }
  );

  test('keeps choices that were saved before', async () => {
    const storage = await openSetup(3, { sync: saved });
    byId('finishBtn').click();

    await vi.waitFor(() => expect(getStep(storage).completed).toBe(true));
    expect(storage.sync.read()).toMatchObject(saved);
  });

  test('saves each switch right away, because the popup can close', async () => {
    const storage = await openSetup(3, { sync: saved });
    change('releasesNotifications', true);

    await vi.waitFor(() =>
      expect(storage.sync.read().notifications).toEqual({ prs: true, issues: false, releases: true })
    );
    expect(storage.sync.read().filters).toEqual(saved.filters);
  });

  test('turns notifications off with the type, and lets them be chosen again', async () => {
    const storage = await openSetup(3, { sync: saved });
    const getLabel = () => byId('pullRequestsNotifications').closest('.toggle-label');
    change('pullRequests', false);

    expect(byId('pullRequestsNotifications').disabled).toBe(true);
    expect(getLabel().classList.contains('disabled')).toBe(true);
    await vi.waitFor(() =>
      expect(storage.sync.read()).toMatchObject({
        filters: { prs: false, issues: false, releases: true },
        notifications: { prs: false, issues: false, releases: false },
      })
    );

    change('pullRequests', true);
    expect(byId('pullRequestsNotifications').disabled).toBe(false);
    expect(byId('pullRequestsNotifications').checked).toBe(false);
    expect(getLabel().classList.contains('disabled')).toBe(false);
  });
});

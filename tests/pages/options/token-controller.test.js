import { describe, test, expect, beforeEach, vi } from 'vitest';

const mockCompleteGitHubDeviceAuth = vi.fn();
const mockClearAuthSession = vi.fn(() => Promise.resolve());
const mockGetAuthSession = vi.fn(() => Promise.resolve(null));
const mockSetAuthSession = vi.fn(() => Promise.resolve());

const { createSignInRunner, hasPrivateRepoAccess } = await import('../../../shared/auth.js');

vi.doMock('../../../shared/auth.js', () => ({
  completeGitHubDeviceAuth: mockCompleteGitHubDeviceAuth,
  createSignInRunner,
  hasPrivateRepoAccess,
}));

vi.doMock('../../../shared/storage-helpers.js', () => ({
  clearAuthSession: mockClearAuthSession,
  getAuthSession: mockGetAuthSession,
  setAuthSession: mockSetAuthSession,
}));

const { applyStoredConnection, clearToken, connectGitHub, updatePrivateReposHelp } =
  await import('../../../options/controllers/token-controller.js');

describe('Token Controller', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input type="checkbox" id="includePrivateRepos">
      <button id="connectGitHubBtn">Connect GitHub</button>
      <button id="clearTokenBtn" class="hidden">Disconnect</button>
      <div class="github-connect-status-row">
        <div id="tokenStatus" class="token-status"></div>
      </div>
      <div id="deviceCodeSection" class="hidden">
        <input id="githubToken" type="text" value="" />
      </div>
      <div id="token-help"></div>
      <div id="repoHelpText"></div>
      <div id="importReposSection"></div>
      <button id="togglePopularReposBtn"></button>
      <button id="importWatchedBtn" class="github-import-btn hidden"></button>
      <button id="importStarredBtn" class="github-import-btn hidden"></button>
      <button id="importParticipatingBtn" class="github-import-btn hidden"></button>
      <button id="importMineBtn" class="github-import-btn hidden"></button>
    `;

    vi.clearAllMocks();
    global.confirm = vi.fn(() => true);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(() => Promise.resolve()),
      },
    });
  });

  test('applyStoredConnection restores signed-out state', () => {
    applyStoredConnection(null);

    expect(document.getElementById('connectGitHubBtn').textContent).toBe('Connect GitHub');
    expect(document.getElementById('clearTokenBtn').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('repoHelpText').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('token-help').textContent).toContain('your code is copied');
    expect(document.querySelector('.github-connect-status-row').classList.contains('hidden')).toBe(true);
  });

  test('applyStoredConnection restores connected state', () => {
    applyStoredConnection({
      accessToken: 'oauth-token',
      username: 'octocat',
    });

    expect(document.getElementById('connectGitHubBtn').textContent).toBe('Reconnect GitHub');
    expect(document.getElementById('clearTokenBtn').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('tokenStatus').textContent).toContain('octocat');
    expect(document.getElementById('importMineBtn').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('repoHelpText').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('token-help').textContent).toContain('until you disconnect it');
    expect(document.querySelector('.github-connect-status-row').classList.contains('hidden')).toBe(false);
  });

  test('clearToken does nothing when cancelled', async () => {
    global.confirm.mockReturnValue(false);

    const result = await clearToken();

    expect(result).toBe(false);
    expect(mockClearAuthSession).not.toHaveBeenCalled();
  });

  test('clearToken clears auth state when confirmed', async () => {
    applyStoredConnection({
      accessToken: 'oauth-token',
      username: 'octocat',
    });

    const result = await clearToken();

    expect(result).toBe(true);
    expect(mockClearAuthSession).toHaveBeenCalled();
    expect(document.getElementById('clearTokenBtn').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('repoHelpText').classList.contains('hidden')).toBe(false);
  });

  test('connectGitHub stores auth session after a successful device flow', async () => {
    mockCompleteGitHubDeviceAuth.mockImplementation(async ({ onCode }) => {
      await onCode({ userCode: 'ABCD-EFGH' });
      return {
        user: { login: 'octocat' },
        authSession: {
          accessToken: 'oauth-token',
          username: 'octocat',
        },
      };
    });

    const result = await connectGitHub({});

    expect(result).toEqual({
      isValid: true,
      user: 'octocat',
      authSession: {
        accessToken: 'oauth-token',
        username: 'octocat',
      },
    });
    expect(mockSetAuthSession).toHaveBeenCalledWith({
      accessToken: 'oauth-token',
      username: 'octocat',
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCD-EFGH');
    expect(document.getElementById('connectGitHubBtn').textContent).toBe('Reconnect GitHub');
    expect(document.getElementById('tokenStatus').textContent).toContain('octocat');
    expect(document.getElementById('token-help').textContent).toContain('until you disconnect it');
    expect(document.getElementById('githubToken').value).toBe('');
    expect(document.querySelector('.github-connect-status-row').classList.contains('hidden')).toBe(false);
  });

  test('connectGitHub keeps the existing session enabled when reconnect fails', async () => {
    mockGetAuthSession.mockResolvedValueOnce({
      accessToken: 'existing-token',
      username: 'existing-user',
    });
    mockCompleteGitHubDeviceAuth.mockRejectedValueOnce(
      Object.assign(new Error('cancelled'), {
        code: 'access_denied',
      })
    );

    const result = await connectGitHub({});

    expect(result).toEqual({ isValid: false, reason: 'access_denied' });
    expect(document.getElementById('clearTokenBtn').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('tokenStatus').textContent).toContain('cancelled');
  });

  describe('private repositories', () => {
    const publicSession = { accessToken: 'public-token', username: 'octocat', scopes: ['read:user'] };
    const privateSession = {
      accessToken: 'private-token',
      username: 'octocat',
      scopes: ['repo', 'read:user'],
    };
    const checkbox = () => document.getElementById('includePrivateRepos');
    const helpText = () => document.getElementById('token-help').textContent;

    test.each([
      ['no connection', null, false],
      ['a public connection', publicSession, false],
      ['a private connection', privateSession, true],
    ])('the choice matches %s', (_name, session, checked) => {
      applyStoredConnection(session);

      expect(checkbox().checked).toBe(checked);
    });

    test.each([
      [false, publicSession],
      [true, privateSession],
    ])('connecting with the choice set to %s requests that access', async (includePrivate, authSession) => {
      applyStoredConnection(null);
      checkbox().checked = includePrivate;
      mockCompleteGitHubDeviceAuth.mockImplementationOnce(async () => {
        expect(checkbox().disabled).toBe(true);
        return { user: { login: 'octocat' }, authSession };
      });

      await connectGitHub({});

      expect(mockCompleteGitHubDeviceAuth).toHaveBeenCalledWith(expect.objectContaining({ includePrivate }));
      expect(checkbox().checked).toBe(includePrivate);
      expect(checkbox().disabled).toBe(false);
    });

    test('changing the choice while connected asks for a reconnect', async () => {
      mockGetAuthSession.mockResolvedValue(privateSession);
      applyStoredConnection(privateSession);

      checkbox().checked = false;
      await updatePrivateReposHelp();
      expect(helpText()).toBe('Reconnect GitHub to change access to private repositories.');

      checkbox().checked = true;
      await updatePrivateReposHelp();
      expect(helpText()).toContain('until you disconnect it');
      mockGetAuthSession.mockResolvedValue(null);
    });

    test('a failed sign-in keeps the choice for the next try', async () => {
      applyStoredConnection(null);
      checkbox().checked = true;
      mockCompleteGitHubDeviceAuth.mockRejectedValueOnce(
        Object.assign(new Error('expired'), {
          code: 'expired_token',
        })
      );

      await connectGitHub({});

      expect(checkbox().checked).toBe(true);
      expect(checkbox().disabled).toBe(false);
    });

    test('shows when GitHub kept private access after a reconnect without it', async () => {
      mockGetAuthSession.mockResolvedValueOnce(privateSession);
      applyStoredConnection(privateSession);
      checkbox().checked = false;
      mockCompleteGitHubDeviceAuth.mockResolvedValueOnce({
        user: { login: 'octocat' },
        authSession: privateSession,
      });

      await connectGitHub({});

      expect(checkbox().checked).toBe(true);
      expect(helpText()).toContain('GitHub kept access to private repositories');
    });
  });
});

import { describe, test, expect, beforeEach, vi } from 'vitest';

const mockCreateTab = vi.fn();
const mockLocalGet = vi.fn((keys, callback) => callback({ githubOAuthClientId: 'Iv1.test-client-id' }));
const mockSyncGet = vi.fn((keys, callback) => callback({}));

global.chrome = {
  storage: {
    local: {
      get: mockLocalGet,
    },
    sync: {
      get: mockSyncGet,
    },
  },
  tabs: {
    create: mockCreateTab,
  },
};

describe('running one sign-in at a time', () => {
  test('cancelling waits for a sign-in that is already being saved', async () => {
    const { createSignInRunner } = await import('../../shared/auth.js');
    const runner = createSignInRunner();
    const steps = [];
    let finishSaving;

    const signIn = runner.run(async () => {
      await new Promise((resolve) => {
        finishSaving = resolve;
      });
      steps.push('saved');
    });
    const cancel = runner.cancel().then(() => steps.push('cancelled'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(steps).toEqual([]);

    finishSaving();
    await Promise.all([signIn, cancel]);
    expect(steps).toEqual(['saved', 'cancelled']);
    expect(runner.isRunning()).toBe(false);
  });

  test('a new sign-in stops the one before it', async () => {
    const { createSignInRunner } = await import('../../shared/auth.js');
    const runner = createSignInRunner();
    const signals = [];
    const waitForStop = (signal) =>
      new Promise((resolve) => {
        signals.push(signal);
        signal.addEventListener('abort', resolve);
      });

    const first = runner.run(waitForStop);
    const second = runner.run(waitForStop);
    await first;
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    expect(runner.isRunning()).toBe(true);

    await runner.cancel();
    await second;
    expect(runner.isRunning()).toBe(false);
  });
});

describe('GitHub OAuth helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    mockLocalGet.mockImplementation((keys, callback) =>
      callback({ githubOAuthClientId: 'Iv1.test-client-id' })
    );
    mockSyncGet.mockImplementation((keys, callback) => callback({}));
  });

  test('requests a GitHub device code', async () => {
    const { requestGitHubDeviceCode } = await import('../../shared/auth.js');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      text: () =>
        Promise.resolve(
          JSON.stringify({
            device_code: 'device-code',
            user_code: 'ABCD-EFGH',
            verification_uri: 'https://github.com/login/device',
            verification_uri_complete: 'https://github.com/login/device?user_code=ABCD-EFGH',
            expires_in: 900,
            interval: 5,
          })
        ),
    });

    const result = await requestGitHubDeviceCode();

    expect(result).toEqual({
      deviceCode: 'device-code',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      verificationUriComplete: 'https://github.com/login/device?user_code=ABCD-EFGH',
      expiresIn: 900,
      interval: 5,
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://github.com/login/device/code',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Accept: 'application/json',
        }),
        body: expect.stringContaining('client_id=Iv1.test-client-id'),
      })
    );
  });

  test.each([
    ['leaves private repositories out by default', undefined, 'read:user'],
    ['asks for private repositories when they are included', { includePrivate: true }, 'repo read:user'],
  ])('%s', async (_name, options, scope) => {
    const { requestGitHubDeviceCode } = await import('../../shared/auth.js');
    global.fetch.mockResolvedValueOnce({ ok: true, text: () => Promise.resolve('{}') });

    await requestGitHubDeviceCode(options);

    const body = new URLSearchParams(global.fetch.mock.calls[0][1].body);
    expect(body.get('scope')).toBe(scope);
  });

  test.each([
    [null, false],
    [{ accessToken: 'token' }, false],
    [{ accessToken: 'token', scopes: [] }, false],
    [{ accessToken: 'token', scopes: ['read:user'] }, false],
    [{ accessToken: 'token', scopes: ['public_repo'] }, false],
    [{ accessToken: 'token', scopes: ['repo', 'read:user'] }, true],
  ])('reads private repository access from the granted scopes of %j', async (session, expected) => {
    const { hasPrivateRepoAccess } = await import('../../shared/auth.js');

    expect(hasPrivateRepoAccess(session)).toBe(expected);
  });

  test('uses the default client ID when no storage override exists', async () => {
    const { requestGitHubDeviceCode } = await import('../../shared/auth.js');
    mockLocalGet.mockImplementation((keys, callback) => callback({}));
    mockSyncGet.mockImplementation((keys, callback) => callback({}));

    global.fetch.mockResolvedValueOnce({
      ok: true,
      text: () =>
        Promise.resolve(
          JSON.stringify({
            device_code: 'device-code',
            user_code: 'ABCD-EFGH',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 5,
          })
        ),
    });

    await requestGitHubDeviceCode();

    expect(global.fetch).toHaveBeenCalledWith(
      'https://github.com/login/device/code',
      expect.objectContaining({
        body: expect.stringContaining('client_id=Ov23li7Mi1dWEgmZTOzB'),
      })
    );
  });

  test('opens the GitHub verification page in a new tab', async () => {
    const { openGitHubDevicePage } = await import('../../shared/auth.js');

    openGitHubDevicePage({
      verificationUri: 'https://github.com/login/device',
      verificationUriComplete: 'https://github.com/login/device?user_code=ABCD-EFGH',
    });

    expect(mockCreateTab).toHaveBeenCalledWith({
      url: 'https://github.com/login/device?user_code=ABCD-EFGH',
    });
  });

  test('rejects unexpected verification URLs', async () => {
    const { openGitHubDevicePage } = await import('../../shared/auth.js');

    expect(() =>
      openGitHubDevicePage({
        verificationUri: 'https://evil.example/login/device',
      })
    ).toThrow('unexpected verification URL');
    expect(mockCreateTab).not.toHaveBeenCalled();
  });

  test('polls until the user approves sign-in', async () => {
    const { pollForGitHubAccessToken } = await import('../../shared/auth.js');

    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              error: 'authorization_pending',
            })
          ),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              access_token: 'oauth-token',
              token_type: 'bearer',
              scope: 'repo read:user',
            })
          ),
      });

    const result = await pollForGitHubAccessToken({
      deviceCode: 'device-code',
      expiresIn: 900,
      interval: 0,
    });

    expect(result).toEqual({
      accessToken: 'oauth-token',
      tokenType: 'bearer',
      scopes: ['repo', 'read:user'],
      refreshToken: null,
      refreshTokenExpiresIn: null,
      expiresIn: null,
    });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  test('waits as long as GitHub asks when it checks too often', async () => {
    vi.useFakeTimers();
    try {
      const { pollForGitHubAccessToken } = await import('../../shared/auth.js');
      const answers = [
        { error: 'slow_down', interval: 25 },
        { error: 'slow_down' },
        { access_token: 'gho_test' },
      ];
      global.fetch.mockImplementation(async () => ({
        ok: true,
        text: async () => JSON.stringify(answers.shift()),
      }));
      const poll = pollForGitHubAccessToken({ deviceCode: 'device', expiresIn: 900, interval: 5 });

      await vi.advanceTimersByTimeAsync(24000);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(fetch).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(29000);
      expect(fetch).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1000);
      expect((await poll).accessToken).toBe('gho_test');
    } finally {
      vi.useRealTimers();
    }
  });

  test('fetches the authenticated GitHub user with bearer auth', async () => {
    const { fetchGitHubUser } = await import('../../shared/auth.js');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ login: 'octocat', id: 1 }),
    });

    const result = await fetchGitHubUser('oauth-token');

    expect(result).toEqual({ login: 'octocat', id: 1 });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.github.com/user',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer oauth-token',
        }),
      })
    );
  });
});

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

import {
  createSignInRunner,
  fetchGitHubUser,
  hasPrivateRepoAccess,
  openGitHubDevicePage,
  pollForGitHubAccessToken,
  requestGitHubDeviceCode,
} from '../../shared/auth.js';
import { createResponse } from '../support/fake-github.js';
import { useFakeStorage } from '../support/fake-storage.js';

describe('running one sign-in at a time', () => {
  test('cancelling waits for a sign-in that is already being saved', async () => {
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

const answers = (...bodies) => {
  const queue = [...bodies];
  fetch.mockImplementation(async () => createResponse({ body: queue.shift() }));
};
const getRequest = (index = 0) => {
  const [url, { body, headers }] = fetch.mock.calls[index];
  return { url, headers, params: Object.fromEntries(new URLSearchParams(body)) };
};

describe('asking GitHub for a code', () => {
  const answer = {
    device_code: 'device-code',
    user_code: 'ABCD-EFGH',
    verification_uri: 'https://github.com/login/device',
    verification_uri_complete: 'https://github.com/login/device?user_code=ABCD-EFGH',
    expires_in: 900,
    interval: 5,
  };

  test('returns the code to type in and where', async () => {
    answers(answer);

    expect(await requestGitHubDeviceCode()).toEqual({
      deviceCode: 'device-code',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      verificationUriComplete: 'https://github.com/login/device?user_code=ABCD-EFGH',
      expiresIn: 900,
      interval: 5,
    });
    expect(getRequest()).toMatchObject({
      url: 'https://github.com/login/device/code',
      headers: { Accept: 'application/json' },
    });
  });

  test.each([
    ['leaves private repositories out by default', undefined, 'read:user'],
    ['asks for private repositories when they are included', { includePrivate: true }, 'repo read:user'],
  ])('%s', async (_name, options, scope) => {
    answers(answer);
    await requestGitHubDeviceCode(options);

    expect(getRequest().params.scope).toBe(scope);
  });

  test.each([
    ['its own app', {}, 'Ov23li7Mi1dWEgmZTOzB'],
    ['another app when one is set', { githubOAuthClientId: 'Iv1.other' }, 'Iv1.other'],
  ])('signs in with %s', async (_name, local, clientId) => {
    useFakeStorage({ local });
    answers(answer);
    await requestGitHubDeviceCode();

    expect(getRequest().params.client_id).toBe(clientId);
  });
});

describe('opening the page to type the code in', () => {
  test('uses the address that has the code filled in', () => {
    openGitHubDevicePage({
      verificationUri: 'https://github.com/login/device',
      verificationUriComplete: 'https://github.com/login/device?user_code=ABCD-EFGH',
    });

    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: 'https://github.com/login/device?user_code=ABCD-EFGH',
    });
  });

  test('refuses an address outside GitHub', () => {
    const open = () => openGitHubDevicePage({ verificationUri: 'https://evil.example/login/device' });

    expect(open).toThrow('unexpected verification URL');
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
});

describe('waiting for approval', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('asks again until the person approves', async () => {
    answers(
      { error: 'authorization_pending' },
      { access_token: 'oauth-token', token_type: 'bearer', scope: 'repo read:user' }
    );
    const poll = pollForGitHubAccessToken({ deviceCode: 'device-code', expiresIn: 900, interval: 5 });
    await vi.advanceTimersByTimeAsync(10000);

    expect(await poll).toEqual({
      accessToken: 'oauth-token',
      tokenType: 'bearer',
      scopes: ['repo', 'read:user'],
      refreshToken: null,
      refreshTokenExpiresIn: null,
      expiresIn: null,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('waits as long as GitHub asks when it checks too often', async () => {
    answers({ error: 'slow_down', interval: 25 }, { error: 'slow_down' }, { access_token: 'gho_test' });
    const poll = pollForGitHubAccessToken({ deviceCode: 'device', expiresIn: 900, interval: 5 });

    await vi.advanceTimersByTimeAsync(24000);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await poll).accessToken).toBe('gho_test');
  });
});

describe('the signed-in account', () => {
  test('is asked for with the token', async () => {
    answers({ login: 'octocat', id: 1 });

    expect(await fetchGitHubUser('oauth-token')).toEqual({ login: 'octocat', id: 1 });
    expect(fetch).toHaveBeenCalledWith(
      'https://api.github.com/user',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer oauth-token' }),
      })
    );
  });

  test.each([
    [null, false],
    [{ accessToken: 'token' }, false],
    [{ accessToken: 'token', scopes: [] }, false],
    [{ accessToken: 'token', scopes: ['read:user'] }, false],
    [{ accessToken: 'token', scopes: ['public_repo'] }, false],
    [{ accessToken: 'token', scopes: ['repo', 'read:user'] }, true],
  ])('reads private repository access from the granted scopes of %j', (session, expected) => {
    expect(hasPrivateRepoAccess(session)).toBe(expected);
  });
});

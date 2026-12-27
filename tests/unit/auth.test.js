import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

import {
  createSignInRunner,
  hasPrivateRepoAccess,
  openGitHubDevicePage,
  requestGitHubDeviceCode,
  waitForGitHubApproval,
} from '../../shared/auth.js';
import { mockGitHub, mockSignIn } from '../support/fake-github.js';

const errorPage = { status: 502, text: '<html>Unicorn!</html>' };
const getRequest = (index = 0) => {
  const [url, { body, headers }] = fetch.mock.calls[index];
  return { url, headers, params: Object.fromEntries(new URLSearchParams(body)) };
};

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

describe('asking GitHub for a code', () => {
  test('returns the code to enter, where, and until when', async () => {
    mockSignIn();
    const askedAt = Date.now();
    const { expiresAt, ...code } = await requestGitHubDeviceCode();

    expect(code).toEqual({
      deviceCode: 'device-1',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://github.com/login/device',
      interval: 0.01,
    });
    expect(expiresAt - askedAt).toBeGreaterThanOrEqual(900000);
    expect(expiresAt - askedAt).toBeLessThan(910000);
    expect(getRequest()).toMatchObject({
      url: 'https://github.com/login/device/code',
      headers: { Accept: 'application/json' },
      params: { client_id: 'Ov23li7Mi1dWEgmZTOzB' },
    });
  });

  test.each([
    ['leaves private repositories out by default', undefined, 'read:user'],
    ['asks for private repositories when they are included', { includePrivate: true }, 'repo read:user'],
  ])('%s', async (_name, options, scope) => {
    mockSignIn();
    await requestGitHubDeviceCode(options);

    expect(getRequest().params.scope).toBe(scope);
  });

  test.each([
    ['a reason', { body: { error: 'device_flow_disabled' } }, 'device_flow_disabled'],
    ['an error page', errorPage, 'device_code_failed'],
  ])('fails when GitHub answers with %s', async (_name, answer, code) => {
    mockGitHub([['/login/device/code', answer]]);

    await expect(requestGitHubDeviceCode()).rejects.toMatchObject({ code });
  });
});

describe('opening the page to enter the code', () => {
  test('opens it in a new tab', () => {
    openGitHubDevicePage({ verificationUri: 'https://github.com/login/device' });

    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://github.com/login/device' });
  });

  test.each(['https://evil.example/login/device', undefined])('refuses %s', (verificationUri) => {
    expect(() => openGitHubDevicePage({ verificationUri })).toThrow('unexpected verification URL');
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
});

describe('waiting for approval', () => {
  const pending = { error: 'authorization_pending' };
  const approved = { access_token: 'gho_test', token_type: 'bearer', scope: 'repo,read:user' };

  // In an object, because awaiting it here would wait for the approval too
  const waitForApproval = async (answers, { signal, ...options } = {}) => {
    mockSignIn(answers, { code: { interval: 5 }, ...options });
    const code = await requestGitHubDeviceCode();
    fetch.mockClear();
    const session = waitForGitHubApproval(code, signal);
    session.catch(() => {});
    await seconds(0);
    return { session };
  };
  const seconds = (count) => vi.advanceTimersByTimeAsync(count * 1000);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('asks again until the person approves, then returns the session to save', async () => {
    const { session } = await waitForApproval([pending, approved]);
    expect(fetch).toHaveBeenCalledTimes(1);
    await seconds(4.9);
    expect(fetch).toHaveBeenCalledTimes(1);
    await seconds(0.1);

    expect(await session).toEqual({
      accessToken: 'gho_test',
      scopes: ['repo', 'read:user'],
      username: 'octocat',
    });
    expect(getRequest()).toMatchObject({
      url: 'https://github.com/login/oauth/access_token',
      headers: { Accept: 'application/json' },
      params: { device_code: 'device-1', grant_type: 'urn:ietf:params:oauth:grant-type:device_code' },
    });
    expect(getRequest(2)).toMatchObject({
      url: 'https://api.github.com/user',
      headers: { Authorization: 'Bearer gho_test' },
    });
  });

  test('reads an approval without any access', async () => {
    const { session } = await waitForApproval([{ ...approved, scope: '' }]);

    expect((await session).scopes).toEqual([]);
  });

  test('waits 5 seconds when GitHub does not say how long', async () => {
    await waitForApproval([pending], { code: { interval: undefined } });
    await seconds(4.9);
    expect(fetch).toHaveBeenCalledTimes(1);
    await seconds(0.1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('waits as long as GitHub asks when it checks too often', async () => {
    const slowDown = { error: 'slow_down' };
    const { session } = await waitForApproval([{ ...slowDown, interval: 25 }, slowDown, approved]);
    await seconds(24);
    expect(fetch).toHaveBeenCalledTimes(1);
    await seconds(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await seconds(29);
    expect(fetch).toHaveBeenCalledTimes(2);
    await seconds(1);
    expect((await session).accessToken).toBe('gho_test');
  });

  test.each([
    ['the person refuses', { body: { error: 'access_denied' } }, 'access_denied'],
    ['the code ran out', { body: { error: 'expired_token' } }, 'expired_token'],
    ['GitHub is down', errorPage, 'sign_in_failed'],
  ])('stops when %s', async (_name, answer, code) => {
    const { session } = await waitForApproval([], { answer });

    await expect(session).rejects.toMatchObject({ code });
    await seconds(60);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('stops by itself when the code runs out', async () => {
    const { session } = await waitForApproval([], { code: { interval: 5, expires_in: 12 } });
    await seconds(15);

    await expect(session).rejects.toMatchObject({ code: 'expired_token' });
    await seconds(60);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  test('stops as soon as it is cancelled', async () => {
    const controller = new AbortController();
    const { session } = await waitForApproval([pending, approved], { signal: controller.signal });
    controller.abort();

    await expect(session).rejects.toThrow('aborted');
    await seconds(60);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('stops when it is cancelled while GitHub answers', async () => {
    const controller = new AbortController();
    const { session } = await waitForApproval([], {
      signal: controller.signal,
      answer: () => {
        controller.abort();
        return { body: pending };
      },
    });

    await expect(session).rejects.toThrow('aborted');
    expect(vi.getTimerCount()).toBe(0);
  });

  test('fails when the account cannot be loaded', async () => {
    const { session } = await waitForApproval([approved], { user: { status: 503 } });

    await expect(session).rejects.toMatchObject({ code: 'user_fetch_failed' });
  });

  test.each([
    [null, false],
    [{ accessToken: 'token' }, false],
    [{ accessToken: 'token', scopes: ['read:user', 'public_repo'] }, false],
    [{ accessToken: 'token', scopes: ['repo', 'read:user'] }, true],
  ])('reads private repository access from the granted scopes of %j', (session, expected) => {
    expect(hasPrivateRepoAccess(session)).toBe(expected);
  });
});

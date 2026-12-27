import { API_CONFIG, OAUTH_CONFIG } from './config.js';
import { isValidGitHubAuthUrl } from './security.js';

function createSignInError(message, code) {
  const error = /** @type {DevWatchError} */ (new Error(message));
  error.code = code;
  return error;
}

async function askGitHub(url, params, signal) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ client_id: OAUTH_CONFIG.CLIENT_ID, ...params }).toString(),
    signal,
  });
  const text = await response.text();

  try {
    return JSON.parse(text);
  } catch (_error) {
    // GitHub answers with a web page when it's down
    return {};
  }
}

/** @returns {Promise<void>} */
function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);

    if (signal?.aborted) {
      stop();
    } else {
      signal?.addEventListener('abort', stop);
    }
  });
}

/**
 * Whether GitHub granted this session private repositories. People can change
 * the scopes while approving, so go by the grant and not by what was requested.
 */
export function hasPrivateRepoAccess(authSession) {
  return Boolean(authSession?.scopes?.includes(OAUTH_CONFIG.PRIVATE_REPO_SCOPE));
}

/**
 * Runs one sign-in at a time. Cancelling waits until the sign-in has stopped,
 * so an approval that comes in late can't connect an account afterwards.
 * @returns {{run: Function, isRunning: Function, cancel: Function}}
 */
export function createSignInRunner() {
  let controller = null;
  let finished = null;

  return {
    /**
     * @param {Function} signIn - Gets an AbortSignal, returns a promise
     * @returns {Promise<*>} What the sign-in returns
     */
    async run(signIn) {
      controller?.abort();
      controller = new AbortController();
      const current = signIn(controller.signal);
      finished = current;
      try {
        return await current;
      } finally {
        if (finished === current) {
          finished = null;
        }
      }
    },

    isRunning: () => finished !== null,

    async cancel() {
      controller?.abort();
      // Whoever started the sign-in handles its errors
      await finished?.catch(() => {});
    },
  };
}

/**
 * Asks for the code that connects this browser to an account
 * @param {Object} [options]
 * @param {boolean} [options.includePrivate] - Ask for private repositories too
 * @param {AbortSignal} [options.signal]
 */
export async function requestGitHubDeviceCode({ includePrivate = false, signal } = {}) {
  const scopes = includePrivate
    ? [OAUTH_CONFIG.PRIVATE_REPO_SCOPE, ...OAUTH_CONFIG.SCOPES]
    : OAUTH_CONFIG.SCOPES;
  const data = await askGitHub(OAUTH_CONFIG.DEVICE_CODE_URL, { scope: scopes.join(' ') }, signal);

  if (!data.device_code) {
    throw createSignInError('GitHub sign-in could not be started.', data.error || 'device_code_failed');
  }

  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    interval: data.interval ?? 5,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

/** Opens the page where the code is entered and access is approved */
export function openGitHubDevicePage({ verificationUri }) {
  if (!isValidGitHubAuthUrl(verificationUri)) {
    throw createSignInError(
      'GitHub sign-in returned an unexpected verification URL.',
      'invalid_verification_url'
    );
  }

  chrome.tabs.create({ url: verificationUri });
}

async function waitForAccessToken({ deviceCode, interval, expiresAt }, signal) {
  let seconds = interval;

  while (Date.now() < expiresAt) {
    const data = await askGitHub(
      OAUTH_CONFIG.ACCESS_TOKEN_URL,
      { device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' },
      signal
    );

    if (data.access_token) {
      return data;
    }

    if (data.error === 'slow_down') {
      seconds = Math.max(seconds + 5, data.interval ?? 0);
    } else if (data.error !== 'authorization_pending') {
      throw createSignInError('GitHub sign-in failed.', data.error || 'sign_in_failed');
    }
    await wait(seconds * 1000, signal);
  }

  throw createSignInError('The GitHub sign-in code expired.', 'expired_token');
}

async function getUsername(accessToken, signal) {
  const response = await fetch(`${API_CONFIG.GITHUB_API_BASE}/user`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github.v3+json',
    },
    signal,
  });

  if (!response.ok) {
    throw createSignInError('Could not load the GitHub account after sign-in.', 'user_fetch_failed');
  }

  return (await response.json()).login;
}

/**
 * Waits until the code is approved
 * @param {Object} code - What requestGitHubDeviceCode() returned
 * @param {AbortSignal} [signal]
 * @returns {Promise<{accessToken: string, scopes: string[], username: string}>} The session to save
 */
export async function waitForGitHubApproval(code, signal) {
  const { access_token: accessToken, scope = '' } = await waitForAccessToken(code, signal);

  return {
    accessToken,
    scopes: scope.split(/[, ]/).filter(Boolean),
    username: await getUsername(accessToken, signal),
  };
}

import { completeGitHubDeviceAuth, createSignInRunner, hasPrivateRepoAccess } from '../../shared/auth.js';
import { clearAuthSession, getAuthSession, setAuthSession } from '../../shared/storage-helpers.js';
import { OAUTH_CONFIG } from '../../shared/config.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { getButton, getInput } from '../../shared/dom.js';

const notifications = NotificationManager.getInstance();
const signInRunner = createSignInRunner();

/**
 * Stop waiting for GitHub to approve a sign-in
 * @returns {Promise<void>}
 */
export function cancelSignIn() {
  return signInRunner.cancel();
}

/**
 * @returns {boolean} Whether a sign-in is waiting for GitHub
 */
export function isSigningIn() {
  return signInRunner.isRunning();
}

function setRepoAccessState(isConnected) {
  const repoHelpText = document.getElementById('repoHelpText');
  const githubImportButtons = document.querySelectorAll('.github-import-btn');

  repoHelpText?.classList.toggle('hidden', isConnected);
  githubImportButtons.forEach((button) => {
    button.classList.toggle('hidden', !isConnected);
  });
}

function setDeviceCode(userCode = '') {
  const deviceCodeInput = getInput('githubToken');
  const deviceCodeSection = document.getElementById('deviceCodeSection');

  if (!deviceCodeInput || !deviceCodeSection) {
    return;
  }

  deviceCodeInput.value = userCode;
  deviceCodeSection.classList.toggle('hidden', !userCode);
}

function getPrivateReposCheckbox() {
  return getInput('includePrivateRepos');
}

// The default state holds what GitHub granted. A different checked state is a
// choice that takes effect on the next sign-in.
function setPrivateReposChoice(isGranted, isChecked = isGranted) {
  const checkbox = getPrivateReposCheckbox();

  if (!checkbox) {
    return;
  }

  checkbox.disabled = false;
  checkbox.defaultChecked = isGranted;
  checkbox.checked = isChecked;
}

function hasPendingPrivateReposChoice() {
  const checkbox = getPrivateReposCheckbox();
  return Boolean(checkbox) && checkbox.checked !== checkbox.defaultChecked;
}

function setHelpText(message = '') {
  const helpEl = document.getElementById('token-help');

  if (!helpEl) {
    return;
  }

  helpEl.textContent = message;
}

function setStatusRowVisible(isVisible) {
  const statusRow = document.querySelector('.github-connect-status-row');

  if (!statusRow) {
    return;
  }

  statusRow.classList.toggle('hidden', !isVisible);
}

function getHelpText({ isConnected = false, isRejected = false, isWaiting = false } = {}) {
  if (isWaiting) {
    return 'Approve access in the GitHub tab, then come back here.';
  }

  if (isConnected && hasPendingPrivateReposChoice()) {
    return 'Reconnect GitHub to change access to private repositories.';
  }

  if (isConnected && !isRejected) {
    return 'Your GitHub sign-in stays in this Chrome profile until you disconnect it.';
  }

  return 'GitHub opens in a new tab and your code is copied. Paste it if GitHub asks, then approve access.';
}

export async function updatePrivateReposHelp({ isRejected = false } = {}) {
  const authSession = await getAuthSession();
  setHelpText(getHelpText({ isConnected: Boolean(authSession?.accessToken), isRejected }));
}

function setStatus(message = '', statusClass = '') {
  const statusEl = document.getElementById('tokenStatus');

  if (!statusEl) {
    return;
  }

  statusEl.textContent = message;
  statusEl.className = `token-status${statusClass ? ` ${statusClass}` : ''}`;
}

export function applyStoredConnection(authSession, options = {}) {
  const connectBtn = getButton('connectGitHubBtn');
  const clearBtn = document.getElementById('clearTokenBtn');
  const isConnected = Boolean(authSession?.accessToken);
  const username = authSession?.username;
  const hasStatusMessage = Boolean(options.statusMessage);

  setRepoAccessState(isConnected);
  setPrivateReposChoice(hasPrivateRepoAccess(authSession), options.includePrivate);
  setDeviceCode(options.userCode || '');
  setHelpText(
    options.helpText ||
      getHelpText({
        isConnected,
        isRejected: options.isRejected,
        isWaiting: options.statusClass === 'checking',
      })
  );

  if (connectBtn) {
    connectBtn.disabled = false;
    connectBtn.textContent = isConnected ? 'Reconnect GitHub' : 'Connect GitHub';
  }

  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !isConnected);
  }

  if (options.statusMessage) {
    setStatus(options.statusMessage, options.statusClass);
    setStatusRowVisible(true);
    return;
  }

  if (isConnected && options.isRejected) {
    setStatus('GitHub sign-in expired or was revoked. Reconnect GitHub.', 'invalid');
    setStatusRowVisible(true);
  } else if (isConnected) {
    setStatus(username ? `Connected as ${username}` : 'GitHub is connected', 'valid');
    setStatusRowVisible(true);
  } else {
    setStatus('', '');
    setStatusRowVisible(hasStatusMessage);
  }
}

export async function clearToken() {
  if (!confirm('Disconnect GitHub from DevWatch?')) {
    return false;
  }

  await cancelSignIn();
  await clearAuthSession();

  applyStoredConnection(null);
  notifications.info('GitHub disconnected');
  return true;
}

function getErrorMessage(error) {
  switch (error?.code) {
    case 'client_id_missing':
      return 'GitHub OAuth client ID is not configured for this build yet.';
    case 'access_denied':
      return 'GitHub sign-in was cancelled before access was granted.';
    case 'expired_token':
      return 'The GitHub sign-in code expired. Start again to reconnect.';
    default:
      return 'GitHub sign-in failed. Try again in a moment.';
  }
}

export function connectGitHub() {
  return signInRunner.run(signIn);
}

async function signIn(signal) {
  const previousSession = await getAuthSession();
  const connectBtn = getButton('connectGitHubBtn');
  const privateReposCheckbox = getPrivateReposCheckbox();
  const includePrivate = Boolean(privateReposCheckbox?.checked);
  let nextButtonLabel = previousSession?.accessToken ? 'Reconnect GitHub' : 'Connect GitHub';

  if (connectBtn) {
    connectBtn.disabled = true;
    connectBtn.textContent = 'Waiting for GitHub...';
  }

  if (privateReposCheckbox) {
    privateReposCheckbox.disabled = true;
  }

  setRepoAccessState(Boolean(previousSession?.accessToken));
  setStatus('Starting GitHub sign-in...', 'checking');
  setStatusRowVisible(true);
  setHelpText(getHelpText());

  try {
    const result = await completeGitHubDeviceAuth({
      includePrivate,
      signal,
      onCode: async ({ userCode }) => {
        setDeviceCode(userCode || '');
        const copied = navigator.clipboard?.writeText
          ? await navigator.clipboard
              .writeText(userCode)
              .then(() => true)
              .catch(() => false)
          : false;
        if (signal.aborted) {
          return;
        }
        setStatus(
          copied
            ? 'Waiting for GitHub. Your code is copied.'
            : 'Waiting for GitHub. Enter this code if GitHub asks for it.',
          'checking'
        );
        setHelpText(getHelpText({ isWaiting: true }));
      },
    });

    signal.throwIfAborted();
    await setAuthSession(result.authSession);

    const keptPrivateAccess = !includePrivate && hasPrivateRepoAccess(result.authSession);
    applyStoredConnection(result.authSession, {
      helpText: keptPrivateAccess
        ? 'GitHub kept access to private repositories. Remove DevWatch at github.com/settings/applications, then connect again.'
        : '',
    });
    nextButtonLabel = 'Reconnect GitHub';
    notifications.success(`Connected to GitHub as ${result.user.login}`);
    return { isValid: true, user: result.user.login, authSession: result.authSession };
  } catch (error) {
    if (signal.aborted) {
      nextButtonLabel = 'Connect GitHub';
      return { isValid: false, reason: 'aborted' };
    }

    applyStoredConnection(previousSession, {
      includePrivate,
      statusMessage: getErrorMessage(error),
      statusClass: 'invalid',
    });

    if (previousSession?.accessToken) {
      notifications.warning(getErrorMessage(error));
    } else {
      notifications.error(getErrorMessage(error));
    }

    return { isValid: false, reason: error?.code || 'auth_failed' };
  } finally {
    if (connectBtn) {
      connectBtn.disabled = false;
      connectBtn.textContent = nextButtonLabel;
    }
  }
}

export function getDisconnectHelpUrl() {
  return OAUTH_CONFIG.AUTHORIZED_APPS_URL;
}

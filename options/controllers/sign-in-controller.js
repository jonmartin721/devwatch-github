import {
  createSignInRunner,
  hasPrivateRepoAccess,
  openGitHubDevicePage,
  requestGitHubDeviceCode,
  waitForGitHubApproval,
} from '../../shared/auth.js';
import {
  clearAuthSession,
  getAuthSession,
  getLocalItem,
  setAuthSession,
} from '../../shared/storage-helpers.js';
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
 * @returns {Promise<boolean>} Whether GitHub refused the saved sign-in at the last check
 */
export async function isSignInRejected() {
  const lastError = await getLocalItem('lastError', null);
  return lastError?.signInRejected === true;
}

function setRepoAccessState(isConnected) {
  document.getElementById('repoHelpText').classList.toggle('hidden', isConnected);
  document.querySelectorAll('.github-import-btn').forEach((button) => {
    button.classList.toggle('hidden', !isConnected);
  });
}

function setDeviceCode(userCode) {
  getInput('githubToken').value = userCode;
  document.getElementById('deviceCodeSection').classList.toggle('hidden', !userCode);
}

function hasPendingPrivateReposChoice() {
  const checkbox = getInput('includePrivateRepos');
  return checkbox.checked !== checkbox.defaultChecked;
}

function setHelpText(message) {
  document.getElementById('token-help').textContent = message;
}

function getHelpText({ isConnected, isRejected }) {
  if (isConnected && hasPendingPrivateReposChoice()) {
    return 'Reconnect GitHub to change access to private repositories.';
  }

  if (isConnected && !isRejected) {
    return 'Your GitHub sign-in stays in this Chrome profile until you disconnect it.';
  }

  return 'GitHub opens in a new tab and your code is copied. Paste it if GitHub asks, then approve access.';
}

function setStatus(message, statusClass = '') {
  const status = document.getElementById('tokenStatus');
  status.textContent = message;
  status.className = `token-status ${statusClass}`;
  document.querySelector('.github-connect-status-row').classList.toggle('hidden', !message);
}

function getConnectionStatus(authSession, isRejected) {
  if (!authSession) {
    return ['', ''];
  }

  return isRejected
    ? ['GitHub sign-in expired or was revoked. Reconnect GitHub.', 'invalid']
    : [`Connected as ${authSession.username}`, 'valid'];
}

/**
 * Shows who is connected, and offers what fits that
 * @param {Object|null} authSession
 * @param {Object} [options]
 * @param {boolean} [options.isRejected] - GitHub doesn't accept this sign-in anymore
 * @param {boolean} [options.includePrivate] - A choice to keep for the next sign-in
 * @param {string} [options.errorMessage] - Why the last sign-in failed
 * @param {string} [options.helpText]
 */
function applyStoredConnection(
  authSession,
  { isRejected = false, includePrivate, errorMessage, helpText } = {}
) {
  const isConnected = Boolean(authSession);
  const connectBtn = getButton('connectGitHubBtn');
  const privateRepos = getInput('includePrivateRepos');

  // The default state holds what GitHub granted. A different checked state is a
  // choice that takes effect on the next sign-in.
  privateRepos.defaultChecked = hasPrivateRepoAccess(authSession);
  privateRepos.checked = includePrivate ?? privateRepos.defaultChecked;
  privateRepos.disabled = false;

  connectBtn.disabled = false;
  connectBtn.textContent = isConnected ? 'Reconnect GitHub' : 'Connect GitHub';
  document.getElementById('clearTokenBtn').classList.toggle('hidden', !isConnected);

  setRepoAccessState(isConnected);
  setDeviceCode('');
  setHelpText(helpText ?? getHelpText({ isConnected, isRejected }));
  const [message, statusClass] = errorMessage
    ? [errorMessage, 'invalid']
    : getConnectionStatus(authSession, isRejected);
  setStatus(message, statusClass);
}

async function disconnectGitHub() {
  if (!confirm('Disconnect GitHub from DevWatch?')) {
    return;
  }

  await cancelSignIn();
  await clearAuthSession();

  applyStoredConnection(null);
  notifications.info('GitHub disconnected');
}

function getErrorMessage(error) {
  switch (error.code) {
    case 'access_denied':
      return 'GitHub sign-in was cancelled before access was granted.';
    case 'expired_token':
      return 'The GitHub sign-in code expired. Start again to reconnect.';
    default:
      return 'GitHub sign-in failed. Try again in a moment.';
  }
}

async function signIn(signal) {
  const previousSession = await getAuthSession();
  const connectBtn = getButton('connectGitHubBtn');
  const privateRepos = getInput('includePrivateRepos');
  const includePrivate = privateRepos.checked;

  connectBtn.disabled = true;
  connectBtn.textContent = 'Waiting for GitHub...';
  privateRepos.disabled = true;
  setStatus('Starting GitHub sign-in...', 'checking');

  try {
    const code = await requestGitHubDeviceCode({ includePrivate, signal });
    setDeviceCode(code.userCode);
    const isCopied = await navigator.clipboard.writeText(code.userCode).then(
      () => true,
      () => false
    );
    signal.throwIfAborted();
    setStatus(
      isCopied
        ? 'Waiting for GitHub. Your code is copied.'
        : 'Waiting for GitHub. Enter this code if GitHub asks for it.',
      'checking'
    );
    setHelpText('Approve access in the GitHub tab, then come back here.');

    openGitHubDevicePage(code);
    const authSession = await waitForGitHubApproval(code, signal);
    signal.throwIfAborted();
    await setAuthSession(authSession);

    const keptPrivateAccess = !includePrivate && hasPrivateRepoAccess(authSession);
    applyStoredConnection(authSession, {
      helpText: keptPrivateAccess
        ? 'GitHub kept access to private repositories. Remove DevWatch at github.com/settings/applications, then connect again.'
        : undefined,
    });
    notifications.success(`Connected to GitHub as ${authSession.username}`);
  } catch (error) {
    if (signal.aborted) {
      applyStoredConnection(previousSession);
      return;
    }

    const errorMessage = getErrorMessage(error);
    applyStoredConnection(previousSession, { includePrivate, errorMessage });
    notifications.error(errorMessage);
  }
}

async function showSavedConnection() {
  applyStoredConnection(await getAuthSession(), { isRejected: await isSignInRejected() });
}

/**
 * Shows who is connected to GitHub, and lets them connect or disconnect
 */
export function setupSignIn() {
  document.getElementById('connectGitHubBtn').addEventListener('click', () => signInRunner.run(signIn));
  document.getElementById('clearTokenBtn').addEventListener('click', disconnectGitHub);
  document.getElementById('includePrivateRepos').addEventListener('change', async () => {
    const isConnected = Boolean(await getAuthSession());
    setHelpText(getHelpText({ isConnected, isRejected: await isSignInRejected() }));
  });

  chrome.storage.onChanged.addListener((/** @type {Object<string, any>} */ { lastError }) => {
    const hasChanged = lastError?.oldValue?.signInRejected !== lastError?.newValue?.signInRejected;
    if (hasChanged && !signInRunner.isRunning()) {
      showSavedConnection();
    }
  });

  return showSavedConnection();
}

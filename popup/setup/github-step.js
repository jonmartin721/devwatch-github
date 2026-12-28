import {
  createSignInRunner,
  openGitHubDevicePage,
  requestGitHubDeviceCode,
  waitForGitHubApproval,
} from '../../shared/auth.js';
import { getButton, getInput } from '../../shared/dom.js';
import { getSetup, updateSetup } from '../../shared/onboarding.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { getAuthSession, setAuthSession } from '../../shared/storage-helpers.js';
import { showStatus } from './status.js';

const signInRunner = createSignInRunner();

// A sign-in that was still waiting when this step was drawn
let waitingCode = null;

const setStatus = (type, message) => showStatus('tokenStatus', type, message);

// The popup closes when GitHub opens, so a sign-in that waits has to be saved
async function getSavedSignIn() {
  const { data } = await getSetup();
  return data.token ?? {};
}

function saveSignIn(token) {
  return updateSetup(({ data }) => ({ data: { ...data, token } }));
}

function showCode(userCode) {
  getInput('tokenInput').value = userCode;
  document.getElementById('tokenCopyHint').classList.remove('hidden');
}

function setBusy(isBusy) {
  getButton('validateTokenBtn').disabled = isBusy;
  getInput('includePrivateRepos').disabled = isBusy;
}

async function copyCode(userCode) {
  try {
    await navigator.clipboard.writeText(userCode);
    return true;
  } catch (_error) {
    return false;
  }
}

async function copyShownCode() {
  const { value: userCode } = getInput('tokenInput');
  if (!userCode) {
    return;
  }

  if (await copyCode(userCode)) {
    setStatus('success', `Code ${userCode} copied to clipboard in case GitHub asks for it.`);
  } else {
    setStatus('error', 'Could not copy the code automatically. Select it manually.');
  }
}

async function startSignIn(signal) {
  const includePrivate = getInput('includePrivateRepos').checked;
  setStatus('loading', 'Starting GitHub connection...');

  const code = await requestGitHubDeviceCode({ includePrivate, signal });
  const { userCode } = code;
  showCode(userCode);
  const isCopied = await copyCode(userCode);
  signal.throwIfAborted();
  setStatus(
    'loading',
    isCopied
      ? `Code ${userCode} copied to clipboard in case GitHub asks for it.`
      : `If GitHub asks for a code, enter ${userCode}.`
  );

  await saveSignIn({ includePrivate, pendingDeviceAuth: code });
  openGitHubDevicePage(code);
  return code;
}

async function finishSignIn(code, signal) {
  const session = await waitForGitHubApproval(code, signal);

  // Settings can be reset while this waits, which takes the sign-in back too
  const { pendingDeviceAuth } = await getSavedSignIn();
  signal.throwIfAborted();
  if (pendingDeviceAuth?.deviceCode === code.deviceCode) {
    await setAuthSession(session);
    await saveSignIn({});
  }
}

async function showFailure(error) {
  if (error.code === 'access_denied' || error.code === 'expired_token') {
    // This code can't be used anymore
    const { includePrivate } = await getSavedSignIn();
    await saveSignIn({ includePrivate });
  }

  switch (error.code) {
    case 'access_denied':
      setStatus('error', 'GitHub connection was cancelled');
      break;
    case 'expired_token':
      setStatus('error', 'GitHub connection expired. Start again.');
      break;
    default:
      setStatus('error', 'GitHub connection failed');
  }
  setBusy(false);
}

/**
 * @param {(signal: AbortSignal) => Promise<Object>} getCode - Gets the code that GitHub approves
 * @returns {Promise<boolean>} Whether there is something new to show
 */
function signIn(getCode) {
  return signInRunner.run(async (signal) => {
    setBusy(true);
    try {
      await finishSignIn(await getCode(signal), signal);
      return true;
    } catch (error) {
      if (!signal.aborted) {
        await showFailure(error);
      }
      return false;
    }
  });
}

function renderConnected({ username }) {
  return `
    <div id="tokenStatus" class="token-status token-status-prominent">
      <div class="token-connected-card">
        <div class="token-connected-title">${username ? `Connected as ${escapeHtml(username)}` : 'GitHub connected'}</div>
        <p class="token-connected-copy">Continue to choose your repositories.</p>
      </div>
    </div>
  `;
}

function renderSignIn({ includePrivate, pendingDeviceAuth }) {
  return `
    <ol class="token-instructions">
      <li>Click <strong>Connect GitHub</strong>. GitHub opens in a new tab and your code is copied.</li>
      <li>Paste the code if GitHub asks for it, then approve access.</li>
      <li>Come back here once GitHub says you're done.</li>
    </ol>

    <div class="token-input-group">
      <div class="token-code-stack">
        <input
          type="text"
          id="tokenInput"
          placeholder="Code appears here"
          class="token-input"
          autocomplete="off"
          value="${escapeHtml(pendingDeviceAuth?.userCode ?? '')}"
          readonly
        >
      </div>
      <p id="tokenCopyHint" class="token-copy-hint ${pendingDeviceAuth ? '' : 'hidden'}">Click the code field to copy it again.</p>
      <div class="private-repos-choice">
        <label class="checkbox-label"><input type="checkbox" id="includePrivateRepos" aria-describedby="privateReposHint"${includePrivate ? ' checked' : ''}>Include private repositories</label>
        <p id="privateReposHint">Uses GitHub's <code>repo</code> permission, which also allows changes.</p>
      </div>
      <div class="token-action-row">
        <button id="validateTokenBtn" class="validate-btn">Connect GitHub</button>
      </div>
      <button id="skipTokenStepBtn" class="onboarding-btn link token-skip-link" type="button">Continue without GitHub</button>
    </div>

    <div id="tokenStatus" class="token-status" role="status"></div>
  `;
}

export const gitHubStep = {
  label: 'GitHub',
  nextLabel: 'Continue',
  // It has its own way past, "Continue without GitHub"
  canSkipSetup: false,

  canContinue: async () => Boolean(await getAuthSession()),

  async render() {
    const session = await getAuthSession();
    const savedSignIn = await getSavedSignIn();
    waitingCode = session ? null : savedSignIn.pendingDeviceAuth;

    return `
      <div class="onboarding-step token-step">
        <h1>Connect your GitHub account</h1>
        ${session ? renderConnected(session) : renderSignIn(savedSignIn)}
      </div>

      <p class="security-note">
        <svg class="info-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
        </svg>
        Your GitHub sign-in stays in this Chrome profile until you disconnect it.
      </p>
    `;
  },

  start({ refresh, goToNext }) {
    const input = getInput('tokenInput');
    if (!input) {
      return;
    }

    input.addEventListener('focus', () => input.select());
    input.addEventListener('click', copyShownCode);

    document.getElementById('skipTokenStepBtn').addEventListener('click', async () => {
      await signInRunner.cancel();
      await saveSignIn({});
      await goToNext();
    });

    const signInAndRefresh = async (getCode) => {
      if (await signIn(getCode)) {
        await refresh();
      }
    };
    getButton('validateTokenBtn').addEventListener('click', () => signInAndRefresh(startSignIn));

    if (waitingCode) {
      setStatus('loading', 'Checking GitHub connection...');
      signInAndRefresh(async () => waitingCode);
    }
  },

  stop: () => signInRunner.cancel(),
};

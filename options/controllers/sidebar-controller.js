import { hasPrivateRepoAccess } from '../../shared/auth.js';
import { getAuthSession, getLocalItem } from '../../shared/storage-helpers.js';
import { isSignInRejected } from './sign-in-controller.js';

let latestRefresh = 0;

function getAccess(authSession, isRejected) {
  if (!authSession) {
    return '';
  }
  if (isRejected) {
    return 'Reconnect GitHub in Setup';
  }
  return hasPrivateRepoAccess(authSession) ? 'Private repositories included' : 'Public repositories only';
}

function getResetTime(rateLimit) {
  const date = new Date(rateLimit?.reset ?? NaN);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const time = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
  return `Resets ${time}`;
}

async function refreshStatus() {
  // Reading the sign-in takes a while, and it can change in the meantime
  const refresh = ++latestRefresh;
  const [authSession, rateLimit, isRejected] = await Promise.all([
    getAuthSession(),
    getLocalItem('rateLimit', null),
    isSignInRejected(),
  ]);
  if (refresh !== latestRefresh) {
    return;
  }

  const setText = (id, text) => {
    document.getElementById(id).textContent = text;
  };
  setText('sidebarAuthAccount', authSession ? `@${authSession.username}` : 'Not connected');
  setText('sidebarAuthMeta', getAccess(authSession, isRejected));
  setText(
    'sidebarRateLimitValue',
    rateLimit ? `${rateLimit.remaining} of ${rateLimit.limit} requests left` : ''
  );
  setText('sidebarRateLimitMeta', getResetTime(rateLimit));
}

/**
 * Shows the GitHub account and how many requests it has left
 */
export function setupSidebarStatus() {
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.githubAuthSession || changes.rateLimit || changes.lastError) {
      refreshStatus();
    }
  });

  return refreshStatus();
}

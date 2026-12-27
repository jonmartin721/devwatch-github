import {
  checkRepos,
  createRequester,
  getCheckErrorMessage,
  hasReachedGitHub,
  isSignInRejected,
  mergeCheckpoints,
  planCheck,
} from './shared/activity-check.js';
import {
  getAccessToken,
  getExcludedRepos,
  getFilteringSettings,
  getLocalItems,
  getSettings,
  getSyncItem,
  getSyncItems,
  getWatchedRepos,
  setLocalItem,
  setLocalItems,
  showReconnectNotice,
  updateLocalItems,
  updateSyncItems,
  withStorageLock,
} from './shared/storage-helpers.js';
import { getRepoFullName } from './shared/repo-service.js';
import { OnboardingManager } from './shared/onboarding.js';
import { safelyOpenUrl } from './shared/security.js';
import { prepareActivitiesForStorage, countUnreadActivities } from './shared/feed-policy.js';
import {
  clearArchivedFeedData,
  getRepoUnreadActivityIds,
  markActivitiesAsRead,
  markActivityAsUnread,
  removeRepoFeedData,
  upsertSnoozedRepo,
} from './shared/feed-mutations.js';

const ALARM_NAME = 'checkGitHub';
const DEFAULT_INTERVAL = 15;
const MINUTE_MS = 60 * 1000;
const MAX_RATE_LIMIT_BACKOFF_MS = 60 * MINUTE_MS;
// Chrome stops the worker after 30 seconds without a call to an extension API,
// and waiting for GitHub doesn't count as one
const KEEP_ALIVE_MS = 20 * 1000;
// How many items to keep when the whole feed doesn't fit in storage
const REDUCED_FEED_SIZES = [50, 25];
const BADGE_STORAGE_KEYS = {
  local: ['activities', 'readItems'],
  sync: ['mutedRepos', 'snoozedRepos', 'itemExpiryHours'],
};
// What a check goes by. A change to these makes a running check outdated.
const CHECK_STORAGE_KEYS = {
  local: ['watchedRepos', 'githubAuthSession'],
  sync: ['filters', 'mutedRepos', 'snoozedRepos'],
};
let alarmSetupInProgress = false; // Lock to prevent concurrent setup
let activeCheck = null;

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason === 'update') {
      await cleanUpAfterUpdate().catch((error) =>
        console.error('[DevWatch] Cleanup after update failed:', error)
      );
    }
    await startChecking();
  });

  chrome.runtime.onStartup.addListener(startChecking);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (BADGE_STORAGE_KEYS[areaName]?.some((key) => key in changes)) {
      updateBadge();
    }

    if (activeCheck && CHECK_STORAGE_KEYS[areaName]?.some((key) => key in changes)) {
      activeCheck.isOutdated = true;
    }
  });
}

async function startChecking() {
  setupAlarm(await getSyncItem('checkInterval', DEFAULT_INTERVAL));
  await checkGitHubActivity();
}

/**
 * Clear what older versions left behind, and find out if someone needs to
 * connect GitHub again.
 */
async function cleanUpAfterUpdate() {
  const setupKey = OnboardingManager.STORAGE_KEY;
  let hadAccessToken = false;

  await updateLocalItems([setupKey], ({ [setupKey]: setup }) => {
    const signIn = setup?.data?.token;
    // Setup in 1.0.x took a personal access token, and kept a readable copy
    hadAccessToken = Boolean(signIn?.validated || signIn?.token) && !signIn.authType;
    return hadAccessToken ? { [setupKey]: { ...setup, data: { ...setup.data, token: {} } } } : {};
  });

  if (hadAccessToken && !(await getAccessToken())) {
    await showReconnectNotice();
  }

  // The popup kept a second copy of the feed for offline use before 1.3.1
  await chrome.storage.local.remove(['activities_cache', 'readItems_cache']);
}

function setupAlarm(intervalMinutes) {
  // Prevent concurrent alarm setup
  if (alarmSetupInProgress) {
    return;
  }

  alarmSetupInProgress = true;

  chrome.alarms.clear(ALARM_NAME, () => {
    chrome.alarms.create(
      ALARM_NAME,
      {
        periodInMinutes: intervalMinutes,
      },
      () => {
        alarmSetupInProgress = false;
      }
    );
  });
}

function isValidInterval(interval) {
  return Number.isFinite(interval) && interval > 0;
}

if (typeof chrome !== 'undefined' && chrome.alarms) {
  // Listen for alarm and check GitHub
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      checkGitHubActivity();
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.notifications) {
  // Handle notification clicks
  chrome.notifications.onClicked.addListener(async (notificationId) => {
    const url = notificationId.startsWith('http') ? notificationId : null;
    if (url) {
      // Validate URL before opening to prevent malicious URLs
      const opened = await safelyOpenUrl(url);
      if (opened) {
        chrome.notifications.clear(notificationId);
      } else {
        console.error('Failed to open notification URL - validation failed:', url);
      }
    }
  });
}

/**
 * Check GitHub for new activity. Asking again while a check is running waits
 * for that one, so nothing is fetched or announced twice.
 * @returns {Promise<void>}
 */
function checkGitHubActivity() {
  activeCheck ??= {
    isOutdated: false,
    finished: runCheck().finally(() => {
      activeCheck = null;
    }),
  };
  return activeCheck.finished;
}

/**
 * Check for someone who is waiting for it. When something changed since the
 * running check started, like a repository that was added, it takes a new one.
 * @returns {Promise<void>}
 */
async function checkNow() {
  const runningCheck = activeCheck;
  await checkGitHubActivity();

  if (runningCheck?.isOutdated) {
    await checkGitHubActivity();
  }
}

async function runCheck() {
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), KEEP_ALIVE_MS);

  try {
    await findNewActivity();
  } catch (error) {
    console.error('[DevWatch] Error checking GitHub:', error);
  } finally {
    clearInterval(keepAlive);
  }

  // Unread items can expire, or come back from a snooze, without a new one
  await updateBadge();
}

async function findNewActivity() {
  if (!navigator.onLine) {
    return;
  }

  const watchedRepos = await getWatchedRepos();
  if (watchedRepos.length === 0) {
    console.warn('[DevWatch] No repositories being watched. Please add repos in settings.');
    return;
  }

  const token = await getAccessToken();
  const local = await getLocalItems(['checkpoints', 'lastCheck', 'lastError', 'rateLimit', 'rateLimitPause']);
  const now = Date.now();

  if (isRateLimited(local, now)) {
    await setLocalItem('lastError', {
      message: getCheckErrorMessage(Object.assign(new Error(), { rateLimitExceeded: true }), token),
      signInRejected: local.lastError?.signInRejected === true,
      timestamp: now,
    });
    return;
  }

  const { filters } = await getSyncItems(['filters']);
  const { mutedRepos, snoozedRepos } = await getFilteringSettings();
  const activeSnoozedRepos = await cleanExpiredSnoozes(snoozedRepos);
  const excludedRepos = getExcludedRepos(mutedRepos, activeSnoozedRepos);

  const plans = planCheck({
    watchedRepos,
    checkpoints: local.checkpoints,
    lastCheck: local.lastCheck ?? (await moveSyncedLastCheck()),
    filters: filters || { prs: true, issues: true, releases: true },
    now,
  });

  const requester = createRequester(token);
  const results = await checkRepos(
    plans.filter(({ repo }) => !excludedRepos.has(repo)),
    requester.request
  );
  const newActivities = await saveCheck({
    plans,
    results,
    apiStatus: await getApiStatus(results, requester, token),
    startedAt: now,
  });

  if (newActivities.length > 0) {
    showNotifications(newActivities, await getSyncItem('notifications', {}));
  }
}

/**
 * Versions before 1.3.1 synced the time of the last check and when repositories
 * were unmuted. Left there, a new computer would start from that old time.
 */
async function moveSyncedLastCheck() {
  const { lastCheck = null } = await getSyncItems(['lastCheck']);
  if (lastCheck) {
    await setLocalItem('lastCheck', lastCheck);
    await chrome.storage.sync.remove(['lastCheck', 'unmutedRepos']);
  }
  return lastCheck;
}

function isRateLimited({ rateLimit, rateLimitPause }, now) {
  return now < (rateLimitPause?.until ?? 0) || (rateLimit?.remaining <= 0 && now < rateLimit.reset);
}

function getRateLimitPause(previousPause, rateLimitError) {
  if (!rateLimitError) {
    return null;
  }

  // GitHub asks for longer and longer waits when it doesn't say how long
  const failures = (previousPause?.failures ?? 0) + 1;
  const backoff = Math.min(MINUTE_MS * 2 ** (failures - 1), MAX_RATE_LIMIT_BACKOFF_MS);
  return { until: Date.now() + (rateLimitError.delay || backoff), failures };
}

/**
 * What to remember about GitHub itself: request limits and errors. They don't
 * say anything about a sign-in that was changed while the check was running.
 */
async function getApiStatus(results, requester, token) {
  if ((await getAccessToken()) !== token) {
    return {};
  }

  const rateLimit = requester.getRateLimit();
  const { rateLimitPause, lastError } = await getLocalItems(['rateLimitPause', 'lastError']);

  return {
    lastError: getLastError(results, token, lastError),
    rateLimitPause: getRateLimitPause(rateLimitPause, requester.getRateLimitError()),
    ...(rateLimit ? { rateLimit } : {}),
  };
}

function getLastError(results, token, previousError) {
  const errors = results.flatMap((result) => result.errors);
  if (errors.length === 0) {
    return null;
  }

  console.warn(
    '[DevWatch] Check incomplete:',
    errors.map(({ repo, message }) => `${repo}: ${message}`).join(', ')
  );

  // These affect every repository, so they matter more than one that failed
  const generalError = errors.find(
    (error) => error.rateLimitExceeded || error.isNetworkError || error.response?.status === 401
  );
  const error = generalError ?? errors[0];

  return {
    message: getCheckErrorMessage(error, token),
    ...(generalError ? {} : { repo: error.repo }),
    signInRejected: Boolean(token) && isSignInRejected(results, previousError?.signInRejected === true),
    timestamp: Date.now(),
  };
}

/**
 * Save the results of a check together with its checkpoints, so neither can be
 * saved without the other. People can remove, mute or snooze a repository while
 * a check runs, so this goes by what is saved now.
 * @returns {Promise<Array<Object>>} Activities that are new in the feed
 */
function saveCheck({ plans, results, apiStatus, startedAt }) {
  return withStorageLock(async () => {
    const stored = await getLocalItems(['activities', 'checkpoints', 'watchedRepos']);
    const { mutedRepos, snoozedRepos } = await getFilteringSettings();
    const excludedRepos = getExcludedRepos(mutedRepos, snoozedRepos);
    const watchedNames = (stored.watchedRepos || []).map(getRepoFullName);
    const resultsByRepo = new Map(results.map((result) => [result.repo, result]));

    // Without a result, a repository keeps the checkpoint it started with
    const current = plans
      .filter(({ repo }) => watchedNames.includes(repo))
      .map(
        ({ repo, types }) =>
          (!excludedRepos.has(repo) && resultsByRepo.get(repo)) || {
            repo,
            activities: [],
            checkpoints: types,
          }
      );

    if (current.length === 0) {
      return [];
    }

    const storedActivities = stored.activities || [];
    const storedIds = new Set(storedActivities.map(({ id }) => id));
    const newActivities = current
      .flatMap(({ activities }) => activities)
      .filter(({ id }) => !storedIds.has(id))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // A muted repository has no checkpoint, so it starts from the last check when
    // it's back. The one it had goes at the first check that finds it muted.
    const checkpointNames = watchedNames.filter(
      (repo) => !mutedRepos.includes(repo) || resultsByRepo.has(repo)
    );
    const items = {
      ...apiStatus,
      checkpoints: mergeCheckpoints(stored.checkpoints, current, checkpointNames),
    };

    if (hasReachedGitHub(results)) {
      items.lastCheck = new Date(startedAt).toISOString();
    }

    if (newActivities.length === 0) {
      await setLocalItems(items);
      return [];
    }

    const savedActivities = await saveWithActivities(
      items,
      prepareActivitiesForStorage(storedActivities, newActivities)
    );
    const savedIds = new Set(savedActivities.map(({ id }) => id));
    return newActivities.filter(({ id }) => savedIds.has(id));
  });
}

async function saveWithActivities(items, activities) {
  const sizes = [activities.length, ...REDUCED_FEED_SIZES.filter((size) => size < activities.length)];

  for (const size of sizes) {
    const activitiesToSave = activities.slice(0, size);
    try {
      await setLocalItems({ ...items, activities: activitiesToSave });
      return activitiesToSave;
    } catch (error) {
      if (!error.message.includes('quota') || size === sizes.at(-1)) {
        throw error;
      }
      console.warn(
        `[DevWatch] Storage is full, so only the newest ${sizes[sizes.indexOf(size) + 1]} items are kept`
      );
    }
  }
}

async function cleanExpiredSnoozes(snoozedRepos) {
  const isActive = ({ expiresAt }) => expiresAt > Date.now();
  const activeSnoozes = snoozedRepos.filter(isActive);

  // Update storage if any snoozes expired
  if (activeSnoozes.length !== snoozedRepos.length) {
    try {
      await updateSyncItems(['snoozedRepos'], (stored) => ({
        snoozedRepos: (stored.snoozedRepos || []).filter(isActive),
      }));
    } catch (error) {
      console.error('[DevWatch] Failed to clean expired snoozes:', error);
      // Continue with active snoozes even if storage write fails
    }
  }

  return activeSnoozes;
}

async function updateBadge() {
  try {
    const { readItems = [], activities = [] } = await getLocalItems(['readItems', 'activities']);
    const { itemExpiryHours } = await getSyncItems(['itemExpiryHours']);
    const { mutedRepos, snoozedRepos } = await getFilteringSettings();
    const unreadCount = countUnreadActivities(activities, {
      excludedRepos: getExcludedRepos(mutedRepos, snoozedRepos),
      itemExpiryHours,
      readItems,
    });

    chrome.action.setBadgeText({ text: unreadCount > 0 ? unreadCount.toString() : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#0366d6' });
  } catch (error) {
    console.error('[DevWatch] Could not update the badge:', error);
  }
}

function showNotifications(activities, notificationSettings = {}) {
  // Default to enabled if not specified
  const settings = {
    prs: notificationSettings.prs !== false,
    issues: notificationSettings.issues !== false,
    releases: notificationSettings.releases !== false,
  };

  // Filter activities based on notification preferences
  const filteredActivities = activities.filter((activity) => {
    if (activity.type === 'pr' && !settings.prs) return false;
    if (activity.type === 'issue' && !settings.issues) return false;
    if (activity.type === 'release' && !settings.releases) return false;
    return true;
  });

  // Return early if no activities to notify about
  if (filteredActivities.length === 0) {
    return;
  }

  const grouped = filteredActivities.reduce((acc, activity) => {
    if (!acc[activity.repo]) {
      acc[activity.repo] = [];
    }
    acc[activity.repo].push(activity);
    return acc;
  }, {});

  Object.entries(grouped).forEach(([repo, repoActivities]) => {
    const typeCount = {};
    repoActivities.forEach((a) => {
      typeCount[a.type] = (typeCount[a.type] || 0) + 1;
    });

    const message = Object.entries(typeCount)
      .map(([type, count]) => `${count} new ${type}${count > 1 ? 's' : ''}`)
      .join(', ');

    chrome.notifications.create(repoActivities[0].url, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: repo,
      message: message,
      priority: 1,
    });
  });
}

function updateReadItems(change) {
  return updateLocalItems(['activities', 'readItems'], ({ activities = [], readItems = [] }) => ({
    readItems: change(readItems, activities),
  }));
}

async function handleMarkAsRead(id) {
  if (!id) {
    throw new Error('Missing id parameter');
  }

  await updateReadItems((readItems) => markActivitiesAsRead(readItems, [id]));
}

async function handleMarkAsUnread(id) {
  if (!id) {
    throw new Error('Missing id parameter');
  }

  await updateReadItems((readItems) => markActivityAsUnread(readItems, id));
}

async function handleMarkActivitiesAsRead(ids = []) {
  await updateReadItems((readItems) => markActivitiesAsRead(readItems, ids));
}

async function handleMarkRepoAsRead(repo) {
  if (!repo) {
    throw new Error('Missing repo parameter');
  }

  await updateReadItems((readItems, activities) =>
    markActivitiesAsRead(readItems, getRepoUnreadActivityIds(activities, readItems, repo))
  );
}

async function handleClearArchive() {
  await updateLocalItems(['activities', 'readItems'], clearArchivedFeedData);
}

async function handleSnoozeRepo(repo) {
  if (!repo) {
    throw new Error('Missing repo parameter');
  }

  const { snoozeHours, markReadOnSnooze } = await getSettings();
  const expiresAt = Date.now() + snoozeHours * 60 * MINUTE_MS;

  await updateSyncItems(['snoozedRepos'], ({ snoozedRepos }) => ({
    snoozedRepos: upsertSnoozedRepo(snoozedRepos, repo, expiresAt),
  }));

  if (markReadOnSnooze) {
    await handleMarkRepoAsRead(repo);
  }
}

async function handleRemoveRepoData(repo) {
  if (!repo) {
    throw new Error('Missing repo parameter');
  }

  await updateLocalItems(['activities', 'readItems'], (feed) => removeRepoFeedData(feed, repo));
}

async function runRuntimeAction(request) {
  switch (request.action) {
    case 'checkNow':
      await checkNow();
      return { success: true };
    case 'markAsRead':
      await handleMarkAsRead(request.id);
      return { success: true };
    case 'markAsUnread':
      await handleMarkAsUnread(request.id);
      return { success: true };
    case 'markActivitiesAsRead':
      await handleMarkActivitiesAsRead(request.ids || []);
      return { success: true };
    case 'markRepoAsRead':
      await handleMarkRepoAsRead(request.repo);
      return { success: true };
    case 'clearArchive':
      await handleClearArchive();
      return { success: true };
    case 'snoozeRepo':
      await handleSnoozeRepo(request.repo);
      return { success: true };
    case 'removeRepoData':
      await handleRemoveRepoData(request.repo);
      return { success: true };
    default:
      return null;
  }
}

function handleRuntimeMessage(request, sender, sendResponse) {
  // Validate request object
  if (!request || typeof request.action !== 'string') {
    sendResponse({ success: false, error: 'Invalid request' });
    return false;
  }

  if (request.action === 'clearBadge') {
    try {
      chrome.action.setBadgeText({ text: '' });
      sendResponse({ success: true });
    } catch (error) {
      console.error('[DevWatch] Error in clearBadge handler:', error);
      sendResponse({ success: false, error: error.message });
    }
    return true; // Keep consistent async pattern
  }

  if (request.action === 'updateInterval') {
    const interval = Number(request.interval);
    if (!isValidInterval(interval)) {
      sendResponse({ success: false, error: 'Invalid interval parameter' });
      return false;
    }

    try {
      setupAlarm(interval);
      sendResponse({ success: true });
    } catch (error) {
      console.error('[DevWatch] Error in updateInterval handler:', error);
      sendResponse({ success: false, error: error.message });
    }
    return true;
  }

  runRuntimeAction(request)
    .then((result) => {
      if (result) {
        sendResponse(result);
      } else {
        sendResponse({ success: false, error: 'Unknown action' });
      }
    })
    .catch((error) => {
      console.error(`[DevWatch] Error in ${request.action} handler:`, error);
      sendResponse({ success: false, error: error.message });
    });
  return true;
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  // Allow manual check from popup
  chrome.runtime.onMessage.addListener(handleRuntimeMessage);
}

// Exported for tests
export {
  setupAlarm,
  isValidInterval,
  handleRuntimeMessage,
  checkGitHubActivity,
  cleanUpAfterUpdate,
  updateBadge,
  showNotifications,
  cleanExpiredSnoozes,
  runRuntimeAction,
};

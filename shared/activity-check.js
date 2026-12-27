/**
 * Finds new activity on GitHub without losing or repeating any.
 *
 * Each repository keeps a checkpoint per type of activity: the time to look
 * from, and the items after that time that were already found. A checkpoint
 * only moves when its request worked and the results were saved, so whatever a
 * failed check missed is found by the next one. Checkpoints stay on this
 * device, because so do the watch list and the feed.
 */

import { API_CONFIG } from './config.js';
import {
  createHeaders,
  getRateLimitDelay,
  handleApiResponse,
  isPublicOnlyToken,
  mapActivity,
} from './github-api.js';

const FIRST_CHECK_LOOKBACK_MS = 24 * 60 * 60 * 1000;
// Looks back a little past the last check, because GitHub's lists can lag
const OVERLAP_MS = 2 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20 * 1000;
const MAX_PAGES = 10;
const MAX_PARALLEL_REPOS = 6;
// Failed connections in a row that end a check
const MAX_NETWORK_FAILURES = 3;

const ACTIVITY_SOURCES = {
  prs: {
    type: 'pr',
    dateField: 'created_at',
    getPath: () => 'pulls?state=open&sort=created&direction=desc&per_page=30',
  },
  issues: {
    type: 'issue',
    dateField: 'created_at',
    // "since" goes by the last update, which is never before the creation
    getPath: (from) =>
      `issues?state=open&sort=created&direction=desc&per_page=100&since=${toGitHubTime(from)}`,
    // GitHub lists pull requests as issues too
    isWanted: (item) => !item.pull_request,
  },
  releases: {
    type: 'release',
    dateField: 'published_at',
    getPath: () => 'releases?per_page=30',
  },
};

function toGitHubTime(time) {
  return new Date(time).toISOString().replace(/\.\d+Z$/, 'Z');
}

function toTime(value) {
  const time = new Date(value ?? NaN).getTime();
  return Number.isFinite(time) ? time : null;
}

function getRepoKey(repoName) {
  return repoName.toLowerCase();
}

/**
 * Decide where to look for new activity in every watched repository.
 * @param {Object} options
 * @param {Array<Object>} options.watchedRepos - Watched repository records
 * @param {Object} options.checkpoints - Saved checkpoints by repository
 * @param {string|null} options.lastCheck - Where to start without a checkpoint
 * @param {Object} options.filters - Which types to look for
 * @param {number} options.now - Current time
 * @returns {Array<{repo: string, types: Object}>} Repositories waiting longest first
 */
export function planCheck({ watchedRepos, checkpoints = {}, lastCheck, filters, now }) {
  const defaultFrom = toTime(lastCheck) ?? now - FIRST_CHECK_LOOKBACK_MS;

  const plans = watchedRepos.map(({ fullName, addedAt }) => {
    // These times come from this computer's clock, which can have been ahead
    const firstFrom = Math.min(Math.max(defaultFrom, toTime(addedAt) ?? 0), now);
    const types = {};

    Object.keys(ACTIVITY_SOURCES)
      .filter((key) => filters[key])
      .forEach((key) => {
        types[key] = checkpoints[getRepoKey(fullName)]?.[key] ?? {
          from: new Date(firstFrom).toISOString(),
          seen: [],
        };
      });

    return { repo: fullName, types };
  });

  const getOldest = ({ types }) => Math.min(...Object.values(types).map(({ from }) => toTime(from)));
  return plans.sort((a, b) => getOldest(a) - getOldest(b));
}

/**
 * Create the request function for one check. Once GitHub limits us or can't be
 * reached at all, every later request in the check fails without being sent.
 * @param {string|null} token - GitHub access token
 * @returns {{request: Function, getRateLimit: Function, getRateLimitError: Function}}
 */
export function createRequester(token) {
  const headers = token ? createHeaders(token) : { Accept: 'application/vnd.github.v3+json' };
  let rateLimit = null;
  let stopError = null;
  let networkFailures = 0;

  function trackRateLimit(response) {
    const remaining = parseInt(response.headers.get('X-RateLimit-Remaining'), 10);
    const limit = parseInt(response.headers.get('X-RateLimit-Limit'), 10);
    const reset = parseInt(response.headers.get('X-RateLimit-Reset'), 10) * 1000;

    if (!Number.isFinite(remaining) || !Number.isFinite(limit)) {
      return;
    }

    // Parallel answers can arrive out of order, so keep the lowest count
    if (!rateLimit || reset > rateLimit.reset || remaining < rateLimit.remaining) {
      rateLimit = { remaining, limit, reset };
    }
  }

  async function request(path) {
    if (stopError) {
      throw stopError;
    }

    let response;
    try {
      response = await fetch(`${API_CONFIG.GITHUB_API_BASE}/${path}`, {
        headers,
        // GitHub's answers can be reused for a minute, even after signing in
        cache: 'no-cache',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const networkError = Object.assign(new Error(`Network error: ${error.message}`), {
        isNetworkError: true,
      });
      networkFailures += 1;
      if (networkFailures >= MAX_NETWORK_FAILURES) {
        stopError = networkError;
      }
      throw networkError;
    }

    networkFailures = 0;
    trackRateLimit(response);

    const delay = await getRateLimitDelay(response);
    if (delay !== null) {
      stopError = Object.assign(new Error('GitHub rate limit exceeded'), { rateLimitExceeded: true, delay });
      throw stopError;
    }

    handleApiResponse(response);
    return response;
  }

  return {
    request,
    getRateLimit: () => rateLimit,
    getRateLimitError: () => (stopError?.rateLimitExceeded ? stopError : null),
  };
}

async function fetchNewItems(repo, key, { from, seen }, request) {
  const source = ACTIVITY_SOURCES[key];
  const fromTime = toTime(from);
  const isNew = (item) => toTime(item?.[source.dateField]) > fromTime;
  const path = `repos/${repo}/${source.getPath(fromTime)}`;
  const items = new Map();
  let checkedAt = Date.now();

  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await request(page === 1 ? path : `${path}&page=${page}`);

    if (page === 1) {
      // GitHub's own clock, so a wrong clock here can't open a gap
      checkedAt = toTime(response.headers.get('Date')) ?? checkedAt;
    }

    const results = await response.json();
    if (!Array.isArray(results)) {
      throw new Error(`Unexpected answer from GitHub for ${repo}`);
    }

    results
      .filter(isNew)
      .filter((item) => source.isWanted?.(item) ?? true)
      .map((item) => mapActivity(item, source.type, repo))
      .forEach((activity) => items.set(activity.id, activity));

    // Newest come first, so an old one at the end means there are no more
    const hasNextPage = /rel="next"/.test(response.headers.get('Link') ?? '');
    if (!hasNextPage || !isNew(results.at(-1))) {
      break;
    }
  }

  const activities = [...items.values()];
  // Never later than GitHub's time, or everything until then would be skipped
  const nextFrom = Math.min(Math.max(checkedAt - OVERLAP_MS, fromTime), checkedAt);

  return {
    activities: activities.filter(({ id }) => !seen.includes(id)),
    checkpoint: {
      from: new Date(nextFrom).toISOString(),
      seen: activities.filter(({ createdAt }) => toTime(createdAt) > nextFrom).map(({ id }) => id),
    },
  };
}

/**
 * Look for new activity in one repository. A type that fails keeps the
 * checkpoint it had, and doesn't hold back the other types.
 * @param {{repo: string, types: Object}} plan - From planCheck
 * @param {Function} request - From createRequester
 * @returns {Promise<{repo: string, activities: Array, checkpoints: Object, errors: Array<Error>, succeeded: boolean}>}
 */
export async function checkRepo({ repo, types }, request) {
  const result = { repo, activities: [], checkpoints: { ...types }, errors: [], succeeded: false };

  for (const key of Object.keys(types)) {
    try {
      const { activities, checkpoint } = await fetchNewItems(repo, key, types[key], request);
      result.activities.push(...activities);
      result.checkpoints[key] = checkpoint;
      result.succeeded = true;
    } catch (error) {
      result.errors.push(Object.assign(error, { repo: error.repo || repo }));
    }
  }

  return result;
}

/**
 * Check repositories a few at a time. GitHub limits how many requests can run
 * at once.
 * @param {Array<Object>} plans - From planCheck
 * @param {Function} request - From createRequester
 * @returns {Promise<Array<Object>>} One checkRepo result per plan
 */
export async function checkRepos(plans, request) {
  const queue = [...plans];
  const results = [];

  async function work() {
    while (queue.length > 0) {
      results.push(await checkRepo(queue.shift(), request));
    }
  }

  await Promise.all(Array.from({ length: MAX_PARALLEL_REPOS }, work));
  return results;
}

/**
 * Tell if a check got through to GitHub. Trouble with one repository, like one
 * that was deleted, doesn't count against it.
 * @param {Array<Object>} results - From checkRepos
 * @returns {boolean} False when nothing could be checked
 */
export function hasReachedGitHub(results) {
  const isRepoError = ({ response }) =>
    response?.status >= 400 && response.status < 500 && response.status !== 401;
  return (
    results.some(({ succeeded }) => succeeded) || results.every(({ errors }) => errors.every(isRepoError))
  );
}

/**
 * Tell if GitHub refuses the sign-in. A check without any answer can't tell,
 * so then it stays what it was.
 * @param {Array<Object>} results - From checkRepos
 * @param {boolean} wasRejected - What the check before this one found
 * @returns {boolean}
 */
export function isSignInRejected(results, wasRejected) {
  const statuses = results
    .flatMap(({ errors }) => errors.map(({ response }) => response?.status))
    .filter(Boolean);
  const hasAnswer = statuses.length > 0 || results.some(({ succeeded }) => succeeded);
  return hasAnswer ? statuses.includes(401) : wasRejected;
}

/**
 * Update the saved checkpoints with the results of a check. Every other
 * repository loses its checkpoint.
 * @param {Object} checkpoints - Saved checkpoints by repository
 * @param {Array<Object>} results - Results to save, from checkRepo
 * @param {Array<string>} repoNames - Repositories that keep a checkpoint
 * @returns {Object} The checkpoints to save
 */
export function mergeCheckpoints(checkpoints = {}, results, repoNames) {
  const merged = { ...checkpoints };
  results.forEach(({ repo, checkpoints: repoCheckpoints }) => {
    merged[getRepoKey(repo)] = repoCheckpoints;
  });

  const keys = new Set(repoNames.map(getRepoKey));
  return Object.fromEntries(Object.entries(merged).filter(([key]) => keys.has(key)));
}

/**
 * Explain why a check couldn't get everything.
 * @param {DevWatchError} error - From checkRepo
 * @param {string|null} token - GitHub access token the check used
 * @returns {string} Message for the popup
 */
export function getCheckErrorMessage(error, token) {
  const status = error.response?.status;

  if (error.isNetworkError) {
    return 'Network connection error. Please check your internet connection.';
  }

  if (status === 401) {
    return 'GitHub sign-in expired or was revoked. Reconnect GitHub in settings.';
  }

  if (error.rateLimitExceeded || status === 403) {
    if (!token) {
      return 'Anonymous GitHub access hit the rate limit or this repo requires GitHub sign-in.';
    }

    return error.rateLimitExceeded
      ? 'GitHub rate limit exceeded.'
      : "You don't have permission to see this repository. Its organization may restrict outside apps.";
  }

  if (status === 404) {
    if (!token) {
      return 'Repository not found publicly. If it is private, connect GitHub with private repositories included.';
    }

    return isPublicOnlyToken(error.response)
      ? 'Repository not found. If it is private, reconnect GitHub with private repositories included.'
      : 'Repository not found or access denied.';
  }

  return 'Unable to fetch repository activity';
}

import { filterVisibleActivities } from '../shared/feed-policy.js';
import { getExcludedRepos } from '../shared/storage-helpers.js';

/**
 * What the popup is showing. This is a copy that can be older than what is
 * saved, so it is never written back. Changes are saved through storage-helpers
 * or the service worker.
 */
let state = {
  /** @type {'loading' | 'ready' | 'failed'} */
  status: 'loading',

  currentFilter: 'all',
  searchQuery: '',
  showArchive: false,

  activities: [],
  readItems: [],
  watchedRepoNames: [],
  mutedRepos: [],
  snoozedRepos: [],
  pinnedRepos: [],
  collapsedRepos: [],
  itemExpiryHours: null,

  lastCheck: null,
  rateLimit: null,
};

const listeners = [];

export function getState() {
  return state;
}

/** @param {Partial<typeof state>} changes */
export function setState(changes) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

export function onStateChange(listener) {
  listeners.push(listener);
}

/**
 * What the feed shows with the current filter, search and archive
 * @param {Partial<typeof state>} [changes] - To see what it would show instead
 * @returns {Array<Object>}
 */
export function getVisibleActivities(changes) {
  const { activities, mutedRepos, snoozedRepos, ...view } = { ...state, ...changes };

  return filterVisibleActivities(activities, {
    ...view,
    excludedRepos: getExcludedRepos(mutedRepos, snoozedRepos),
  });
}

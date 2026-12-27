/**
 * Shared feed presentation helpers used by popup rendering.
 */

import { formatDate } from './utils.js';

export function getActivityTypeLabel(type) {
  const labels = {
    pr: 'Pull Request',
    issue: 'Issue',
    release: 'Release',
    PullRequestEvent: 'Pull Request',
    IssuesEvent: 'Issue',
    ReleaseEvent: 'Release',
    PushEvent: 'Push',
    IssueCommentEvent: 'Comment',
  };

  return labels[type] || type;
}

export function formatRelativeTime(timestamp) {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) {
    return 'just now';
  }

  if (diffMins < 60) {
    return `${diffMins}m ago`;
  }

  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }

  return formatDate(timestamp);
}

export function formatCompactTime(timestamp) {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const diffMins = Math.floor((Date.now() - date.getTime()) / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) {
    return 'now';
  }

  if (diffMins < 60) {
    return `${diffMins}m`;
  }

  if (diffHours < 24) {
    return `${diffHours}h`;
  }

  if (diffDays < 7) {
    return `${diffDays}d`;
  }

  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Describe who opened an activity, with its number when GitHub gave one
 * @param {Object} activity - Activity data
 * @returns {string} For example "#482 by mira-k" or "Released by mira-k"
 */
export function getActivityByline(activity) {
  if (activity.type === 'release' || activity.type === 'ReleaseEvent') {
    return activity.author ? `Released by ${activity.author}` : 'Released';
  }

  const author = activity.author ? `by ${activity.author}` : '';
  return [activity.number ? `#${activity.number}` : '', author].filter(Boolean).join(' ');
}

const getTime = (activity) => new Date(activity?.createdAt || 0).getTime();

/**
 * Group activity by repository, pinned ones first, then the latest activity.
 * @param {Array<Object>} [activities]
 * @param {Array<string>} [pinnedRepos]
 * @returns {Array<[string, Array<Object>]>} Each repository with its activity, latest first
 */
export function getSortedRepoGroups(activities = [], pinnedRepos = []) {
  const grouped = new Map();

  activities.forEach((activity) => {
    if (!grouped.has(activity.repo)) {
      grouped.set(activity.repo, []);
    }

    grouped.get(activity.repo).push(activity);
  });

  return [...grouped.entries()]
    .map(
      ([repo, repoActivities]) =>
        /** @type {[string, Array<Object>]} */ ([
          repo,
          [...repoActivities].sort((a, b) => getTime(b) - getTime(a)),
        ])
    )
    .sort(([repoA, activitiesA], [repoB, activitiesB]) => {
      const repoAIsPinned = pinnedRepos.includes(repoA);
      const repoBIsPinned = pinnedRepos.includes(repoB);

      if (repoAIsPinned && !repoBIsPinned) {
        return -1;
      }

      if (!repoAIsPinned && repoBIsPinned) {
        return 1;
      }

      return getTime(activitiesB[0]) - getTime(activitiesA[0]);
    });
}

export function groupByRepo(activities = [], pinnedRepos = []) {
  return Object.fromEntries(getSortedRepoGroups(activities, pinnedRepos));
}

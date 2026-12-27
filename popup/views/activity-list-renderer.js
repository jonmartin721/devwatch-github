import { SNOOZE_ICON, CHECK_ICON, createSvg, getActivityTypeIcon, getPinIcon } from '../../shared/icons.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { isValidGitHubUrl } from '../../shared/security.js';
import { getRepoColorClass, getRepoDisplayParts } from '../../shared/repo-colors.js';
import {
  formatCompactTime,
  formatRelativeTime,
  getActivityByline,
  getActivityTypeLabel,
  getSortedRepoGroups,
} from '../../shared/feed-presentation.js';

const MAX_VISIBLE_ACTIVITIES = 50;

/**
 * Draws the feed, and skips the work when nothing changed
 */
export class ActivityListRenderer {
  constructor(container) {
    this.container = container;
    this.lastRenderedData = null;
    this.itemCache = new Map();
  }

  /**
   * Render activities list with efficient updates
   * @param {Array<Object>} activities - Activities to render
   * @param {Object} options - Rendering options
   * @returns {boolean} True if HTML was updated, false if skipped
   */
  render(activities, options = {}) {
    const { collapsedRepos = new Set(), pinnedRepos = [], readItems = [], watchedRepoNames = [] } = options;

    // Limit activities to prevent performance issues
    const limitedActivities = activities.slice(0, MAX_VISIBLE_ACTIVITIES);

    // Check if we need to re-render
    const renderKey = this.generateRenderKey(limitedActivities, options);
    if (this.lastRenderedData === renderKey) {
      return false; // No changes needed, event listeners should NOT be re-attached
    }

    this.lastRenderedData = renderKey;

    // Evict stale cache entries before rendering
    this.cleanupCache();

    // Render synchronously to ensure DOM is ready for event listeners
    this.container.innerHTML = this.generateGroupedHTML(
      limitedActivities,
      collapsedRepos,
      pinnedRepos,
      readItems,
      watchedRepoNames
    );
    return true; // HTML was updated, event listeners should be re-attached
  }

  /**
   * Generate a unique key for the current render state
   * @param {Array} activities - Activities being rendered
   * @param {Object} options - Render options
   * @returns {string} Render key
   */
  generateRenderKey(activities, options) {
    const activityIds = activities.map((a) => a.id).join(',');

    // Include repository structure in the key to detect when repos are added/removed
    const repos = [...new Set(activities.map((a) => a.repo))].sort().join(',');

    // Handle Set objects in options (like collapsedRepos)
    const processedOptions = {};
    Object.keys(options).forEach((k) => {
      if (options[k] instanceof Set) {
        processedOptions[k] = [...options[k]].sort().join(',');
      } else if (Array.isArray(options[k])) {
        processedOptions[k] = [...options[k]].sort().join(',');
      } else {
        processedOptions[k] = options[k];
      }
    });

    const optionKeys = Object.keys(processedOptions)
      .sort()
      .map((k) => `${k}:${processedOptions[k]}`)
      .join(',');
    return `${activityIds}|repos:${repos}|${optionKeys}`;
  }

  /**
   * Generate grouped HTML by repository
   * @param {Array} activities - Activities to group
   * @param {Set} collapsedRepos - Set of collapsed repository names
   * @param {Array} pinnedRepos - Array of pinned repository names
   * @param {Array} readItems - Array of read activity IDs
   * @param {Array} watchedRepoNames - Watched repository names, used to pick colors
   * @returns {string} Generated HTML
   */
  generateGroupedHTML(
    activities,
    collapsedRepos = new Set(),
    pinnedRepos = [],
    readItems = [],
    watchedRepoNames = []
  ) {
    const grouped = getSortedRepoGroups(activities, pinnedRepos);
    let html = '';

    for (const [repo, repoActivities] of grouped) {
      const repoUnreadCount = repoActivities.filter((a) => !readItems.includes(a.id)).length;
      const isCollapsed = collapsedRepos.has(repo);
      const isPinned = pinnedRepos.includes(repo);
      const safeRepo = escapeHtml(repo);
      const { owner, name, initial } = getRepoDisplayParts(repo);

      html += `
        <section class="repo-group ${getRepoColorClass(repo, watchedRepoNames)}">
          <div class="repo-group-header" data-repo="${safeRepo}">
            <button class="repo-collapse-btn" data-repo="${safeRepo}" title="${safeRepo}" aria-expanded="${!isCollapsed}">
              <span class="repo-tile" aria-hidden="true">${escapeHtml(initial)}</span>
              <span class="repo-group-title">
                <span class="repo-group-name">${escapeHtml(name)}</span>
                <span class="repo-group-owner">${escapeHtml(owner)}</span>
              </span>
            </button>
            <div class="repo-group-status">
              ${isPinned ? `<span class="repo-pinned-mark" title="Pinned">${getPinIcon(true)}</span>` : ''}
              ${repoUnreadCount > 0 ? `<span class="repo-unread-count">${repoUnreadCount}</span>` : ''}
            </div>
            <div class="repo-group-actions">
              <button class="repo-pin-btn ${isPinned ? 'pinned' : ''}" data-repo="${safeRepo}" title="${isPinned ? 'Unpin repository' : 'Pin repository'}" aria-label="${isPinned ? 'Unpin' : 'Pin'} ${safeRepo} repository">
                ${getPinIcon(isPinned)}
              </button>
              <button class="repo-snooze-btn" data-repo="${safeRepo}" title="Snooze this repository" aria-label="Snooze ${safeRepo} repository">
                ${createSvg(SNOOZE_ICON)}
              </button>
              ${
                repoUnreadCount > 0
                  ? `
              <button class="repo-mark-read-btn" data-repo="${safeRepo}" title="Mark all as read" aria-label="Mark all ${safeRepo} activities as read">
                ${createSvg(CHECK_ICON)}
              </button>`
                  : ''
              }
            </div>
          </div>
          <div class="repo-activities ${isCollapsed ? 'collapsed' : ''}" data-repo="${safeRepo}">
            ${repoActivities
              .map((activity) => {
                const isRead = readItems.includes(activity.id);
                return this.generateSingleActivityHTML(activity, isRead);
              })
              .join('')}
          </div>
        </section>
      `;
    }

    return html;
  }

  /**
   * Generate HTML for a single activity
   * @param {Object} activity - Activity data
   * @param {boolean} isRead - Whether activity is read
   * @returns {string} Activity HTML
   */
  generateSingleActivityHTML(activity, isRead = false) {
    const cached = this.itemCache.get(`${activity.id}-${isRead}`);
    if (cached && cached.timestamp > Date.now() - 60000) {
      // Cache for 1 minute
      return cached.html;
    }

    // Sanitize all user-generated content
    const sanitizedTitle = escapeHtml(activity.title);
    const sanitizedTypeLabel = escapeHtml(getActivityTypeLabel(activity.type));
    const sanitizedUrl = escapeHtml(activity.url);
    const sanitizedId = escapeHtml(activity.id);
    const relativeTime = escapeHtml(formatRelativeTime(activity.createdAt));
    const href = isValidGitHubUrl(activity.url) ? ` href="${sanitizedUrl}"` : '';

    const html = `
      <div class="activity-item ${isRead ? 'read' : 'unread'}" data-id="${sanitizedId}" data-url="${sanitizedUrl}">
        <span class="activity-node" title="${sanitizedTypeLabel}">${createSvg(getActivityTypeIcon(activity.type), 13, 13)}</span>
        <div class="activity-content">
          <a class="activity-title"${href}><span class="visually-hidden">${sanitizedTypeLabel}: </span>${sanitizedTitle}</a>
          <div class="activity-meta">${escapeHtml(getActivityByline(activity))}</div>
        </div>
        <span class="activity-time" title="${relativeTime}">${escapeHtml(formatCompactTime(activity.createdAt))}</span>
        ${
          !isRead
            ? `<button class="action-btn mark-read-btn" data-action="mark-read" title="Mark as read" aria-label="Mark ${sanitizedTitle} as read">
          ${createSvg(CHECK_ICON)}
        </button>`
            : ''
        }
      </div>
    `;

    this.itemCache.set(`${activity.id}-${isRead}`, {
      html,
      timestamp: Date.now(),
    });

    return html;
  }

  /**
   * Clean up old cache entries
   */
  cleanupCache() {
    const now = Date.now();
    for (const [id, cached] of this.itemCache) {
      if (now - cached.timestamp > 300000) {
        // 5 minutes
        this.itemCache.delete(id);
      }
    }
  }
}

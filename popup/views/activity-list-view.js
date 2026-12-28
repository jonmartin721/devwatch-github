import { showError } from '../../shared/error-handler.js';
import {
  formatCompactTime,
  formatRelativeTime,
  getActivityByline,
  getActivityTypeLabel,
  getSortedRepoGroups,
} from '../../shared/feed-presentation.js';
import {
  ARROW_LEFT_ICON,
  CHECK_ICON,
  createSvg,
  getActivityTypeIcon,
  getPinIcon,
  SNOOZE_ICON,
} from '../../shared/icons.js';
import { getRepoColorClass, getRepoDisplayParts } from '../../shared/repo-colors.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { isValidGitHubUrl, safelyOpenUrl } from '../../shared/security.js';
import { redraw } from '../../shared/ui/redraw.js';
import { toggleArchive } from '../controllers/filter-controller.js';
import {
  clearArchive,
  markAsRead,
  markRepoAsRead,
  snoozeRepo,
  togglePinRepo,
  toggleRepoCollapse,
} from '../controllers/repository-controller.js';
import { getState, getVisibleActivities, onStateChange } from '../state.js';

const MAX_VISIBLE_ACTIVITIES = 50;

const EMPTY_FEED_MESSAGES = {
  all: 'No new activity',
  pr: 'No new pull requests',
  issue: 'No new issues',
  release: 'No new releases',
};

function renderArchiveBar(isEmpty) {
  return `
    <div class="archive-bar">
      <button id="closeArchiveBtn" class="header-btn" title="Back to feed" aria-label="Back to feed">${createSvg(ARROW_LEFT_ICON)}</button>
      <h2>Archive</h2>
      ${isEmpty ? '' : '<button id="clearArchiveBtn" class="text-btn">Clear archive</button>'}
    </div>
  `;
}

function renderEmptyMessage() {
  const { currentFilter, searchQuery, showArchive, watchedRepoNames } = getState();
  const addRepositories = '<button id="optionsLink" class="text-btn">Add repositories</button>';

  if (searchQuery) {
    return '<p>No matching activity</p>';
  }

  if (showArchive) {
    return '<p>Archive is empty</p><small>Items you mark as read show up here.</small>';
  }

  if (watchedRepoNames.length === 0) {
    return `<p>No repositories yet</p>${addRepositories}`;
  }

  return `<p>${EMPTY_FEED_MESSAGES[currentFilter]}</p>${addRepositories}`;
}

function renderActivity(activity) {
  const isRead = getState().showArchive;
  const title = escapeHtml(activity.title);
  const typeLabel = escapeHtml(getActivityTypeLabel(activity.type));
  const url = escapeHtml(activity.url);

  return `
    <div class="activity-item ${isRead ? 'read' : 'unread'}" data-id="${escapeHtml(activity.id)}" data-url="${url}">
      <span class="activity-node" title="${typeLabel}">${createSvg(getActivityTypeIcon(activity.type), 13, 13)}</span>
      <div class="activity-content">
        <a class="activity-title"${isValidGitHubUrl(activity.url) ? ` href="${url}"` : ''}><span class="visually-hidden">${typeLabel}: </span>${title}</a>
        <div class="activity-meta">${escapeHtml(getActivityByline(activity))}</div>
      </div>
      <span class="activity-time" title="${escapeHtml(formatRelativeTime(activity.createdAt))}">${escapeHtml(formatCompactTime(activity.createdAt))}</span>
      ${
        isRead
          ? ''
          : `
      <button class="action-btn mark-read-btn" title="Mark as read" aria-label="Mark ${title} as read">
        ${createSvg(CHECK_ICON)}
      </button>`
      }
    </div>
  `;
}

function renderRepo([repo, activities]) {
  const { collapsedRepos, pinnedRepos, showArchive, watchedRepoNames } = getState();
  const isCollapsed = collapsedRepos.includes(repo);
  const isPinned = pinnedRepos.includes(repo);
  const safeRepo = escapeHtml(repo);
  const { owner, name, initial } = getRepoDisplayParts(repo);

  return `
    <section class="repo-group ${getRepoColorClass(repo, watchedRepoNames)}" data-repo="${safeRepo}">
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
          ${showArchive ? '' : `<span class="repo-unread-count">${activities.length}</span>`}
        </div>
        <div class="repo-group-actions">
          <button class="repo-pin-btn ${isPinned ? 'pinned' : ''}" data-repo="${safeRepo}" title="${isPinned ? 'Unpin repository' : 'Pin repository'}" aria-label="${isPinned ? 'Unpin' : 'Pin'} ${safeRepo} repository">
            ${getPinIcon(isPinned)}
          </button>
          <button class="repo-snooze-btn" data-repo="${safeRepo}" title="Snooze this repository" aria-label="Snooze ${safeRepo} repository">
            ${createSvg(SNOOZE_ICON)}
          </button>
          ${
            showArchive
              ? ''
              : `
          <button class="repo-mark-read-btn" data-repo="${safeRepo}" title="Mark all as read" aria-label="Mark all ${safeRepo} activities as read">
            ${createSvg(CHECK_ICON)}
          </button>`
          }
        </div>
      </div>
      <div class="repo-activities ${isCollapsed ? 'collapsed' : ''}" data-repo="${safeRepo}">
        ${activities.map(renderActivity).join('')}
      </div>
    </section>
  `;
}

function getFeedHtml() {
  const { pinnedRepos, showArchive, status } = getState();

  if (status === 'loading') {
    return '<div class="loading" role="status" aria-live="polite">Loading...</div>';
  }

  if (status === 'failed') {
    return '<div class="empty-state"><p>Unable to load activities</p></div>';
  }

  const activities = getVisibleActivities().slice(0, MAX_VISIBLE_ACTIVITIES);
  const isEmpty = activities.length === 0;
  return [
    showArchive ? renderArchiveBar(isEmpty) : '',
    isEmpty ? `<div class="empty-state">${renderEmptyMessage()}</div>` : '',
    ...getSortedRepoGroups(activities, pinnedRepos).map(renderRepo),
  ].join('');
}

async function openActivity(url) {
  // safelyOpenUrl rejects javascript: and data: URLs
  if (!(await safelyOpenUrl(url))) {
    showError('errorMessage', new Error('Invalid URL detected'), null, { action: 'open link' }, 3000);
  }
}

const BUTTON_ACTIONS = {
  '#closeArchiveBtn': toggleArchive,
  '#clearArchiveBtn': clearArchive,
  '#optionsLink': () =>
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html?showAdd=true#repositories') }),
  '.repo-pin-btn': (button) => togglePinRepo(button.dataset.repo),
  '.repo-snooze-btn': (button) => snoozeRepo(button.closest('.repo-group')),
  '.repo-mark-read-btn': (button) => markRepoAsRead(button.dataset.repo),
  '.mark-read-btn': (button) => markAsRead(button.closest('.activity-item')),
};

const CONTROLS = [...Object.keys(BUTTON_ACTIONS), '.repo-collapse-btn', '.activity-title'];

let shownHtml = '';

function renderFeed() {
  const html = getFeedHtml();
  // Scrolling stays where it is when nothing changed
  if (html !== shownHtml) {
    redraw(document.getElementById('activityList'), html, CONTROLS);
    shownHtml = html;
  }
}

function handleClick(event) {
  const button = event.target.closest(Object.keys(BUTTON_ACTIONS).join());
  if (button) {
    const [, runAction] = Object.entries(BUTTON_ACTIONS).find(([selector]) => button.matches(selector));
    runAction(button);
    return;
  }

  const item = event.target.closest('.activity-item');
  if (item) {
    event.preventDefault();
    openActivity(item.dataset.url);
    return;
  }

  // Anywhere on the header collapses the repository, except just next to its buttons
  const header = event.target.closest('.repo-group-header');
  if (header && !event.target.closest('.repo-group-actions')) {
    toggleRepoCollapse(header.dataset.repo);
  }
}

export function setupFeed() {
  document.getElementById('activityList').addEventListener('click', handleClick);
  onStateChange(renderFeed);
}

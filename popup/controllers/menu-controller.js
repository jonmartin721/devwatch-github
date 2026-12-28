import { findAll, getButton } from '../../shared/dom.js';
import { getState, onStateChange } from '../state.js';
import { toggleArchive } from './filter-controller.js';
import { getVisibleRepos, markAllAsRead, toggleAllCollapsed } from './repository-controller.js';

const LOW_REQUESTS = 1000;

const getMenu = () => document.getElementById('moreMenu');
const isMenuOpen = () => !getMenu().classList.contains('hidden');

function getMenuItems() {
  const items = /** @type {HTMLButtonElement[]} */ (findAll('[role="menuitem"]', getMenu()));
  return items.filter((item) => !item.disabled && !item.classList.contains('hidden'));
}

function openMenu() {
  getMenu().classList.remove('hidden');
  getButton('menuBtn').setAttribute('aria-expanded', 'true');
  getMenuItems()[0].focus();
}

/**
 * Closes the menu
 * @param {Object} [options]
 * @param {boolean} [options.returnFocus] - Move focus back to the menu button
 * @returns {boolean} Whether it was open
 */
export function closeMenu({ returnFocus = false } = {}) {
  if (!isMenuOpen()) return false;

  const button = getButton('menuBtn');
  getMenu().classList.add('hidden');
  button.setAttribute('aria-expanded', 'false');
  if (returnFocus) button.focus();
  return true;
}

function moveFocus(event) {
  const items = getMenuItems();
  const position = items.findIndex((item) => item === document.activeElement);
  const target = {
    ArrowDown: items[(position + 1) % items.length],
    ArrowUp: items[(position - 1 + items.length) % items.length],
    Home: items[0],
    End: items.at(-1),
  }[event.key];

  if (target) {
    event.preventDefault();
    target.focus();
  } else if (event.key === 'Tab') {
    closeMenu();
  }
}

function getRequestsLeft(rateLimit) {
  if (!rateLimit || rateLimit.remaining > LOW_REQUESTS) return '';

  const { remaining, limit, reset } = rateLimit;
  const minutes = Math.ceil((new Date(reset ?? 0).getTime() - Date.now()) / 60000);
  return `${remaining} of ${limit} GitHub requests left${minutes > 0 ? `, resets in ${minutes}m` : ''}`;
}

function updateStatusLines() {
  const { lastCheck, rateLimit, watchedRepoNames } = getState();
  const time = new Date(lastCheck).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  document.getElementById('lastUpdated').textContent = lastCheck ? `Updated ${time}` : 'Never updated';

  const count = watchedRepoNames.length;
  const repos = count === 1 ? 'repo' : 'repos';
  const repoCount = document.getElementById('repoCount');
  const label = count === 0 ? 'Not watching any repos' : `Watching ${count} ${repos}`;
  repoCount.textContent = count === 0 ? 'No repos' : `${count} ${repos}`;
  repoCount.title = label;
  repoCount.setAttribute('aria-label', label);

  const requestsLeft = getRequestsLeft(rateLimit);
  const rateLimitInfo = document.getElementById('rateLimitInfo');
  rateLimitInfo.textContent = requestsLeft;
  rateLimitInfo.classList.toggle('hidden', !requestsLeft);
  rateLimitInfo.classList.toggle('warning', Boolean(requestsLeft));
}

function updateMenuItems() {
  const { showArchive } = getState();
  const { repos, areCollapsed } = getVisibleRepos();
  const collapseButton = getButton('collapseAllBtn');

  // Everything in the archive is read already
  getButton('markAllReadBtn').disabled = showArchive || repos.length === 0;
  collapseButton.classList.toggle('hidden', repos.length < 2);
  collapseButton.textContent = areCollapsed ? 'Expand all' : 'Collapse all';
  document.getElementById('archiveLabel').textContent = showArchive ? 'Back to feed' : 'Archive';
}

export function setupMenu() {
  const menu = getMenu();
  const button = getButton('menuBtn');

  button.addEventListener('click', () => {
    if (!closeMenu()) openMenu();
  });
  menu.addEventListener('keydown', moveFocus);
  menu.addEventListener('click', (event) => {
    if (/** @type {HTMLElement} */ (event.target).closest('[role="menuitem"]')) {
      closeMenu({ returnFocus: true });
    }
  });
  document.addEventListener('click', (event) => {
    const target = /** @type {Node} */ (event.target);
    if (!menu.contains(target) && !button.contains(target)) {
      closeMenu();
    }
  });

  getButton('markAllReadBtn').addEventListener('click', markAllAsRead);
  getButton('collapseAllBtn').addEventListener('click', toggleAllCollapsed);
  getButton('archiveBtn').addEventListener('click', toggleArchive);
  getButton('settingsLink').addEventListener('click', () => chrome.runtime.openOptionsPage());
  getButton('helpBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://github.com/jonmartin721/devwatch-github#readme' });
  });

  onStateChange(updateStatusLines);
  onStateChange(updateMenuItems);
}

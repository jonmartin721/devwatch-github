import { TRASH_ICON, createSvg, getMuteIcon, getPinIcon } from '../../shared/icons.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { safelyOpenUrl } from '../../shared/security.js';
import { redraw } from '../../shared/ui/redraw.js';
import { renderRepoSummary } from './repository-summary.js';
import { findAll, getButton } from '../../shared/dom.js';

function renderRepo(repo, { isMuted, isPinned, watchedRepoNames }) {
  const fullName = escapeHtml(repo.fullName);
  const pinLabel = isPinned ? 'Unpin' : 'Pin to top';
  const muteLabel = isMuted ? 'Unmute' : 'Mute and hide from feed';

  return `
    <li class="repo-item ${isMuted ? 'muted' : ''} ${isPinned ? 'pinned' : ''}">
      ${renderRepoSummary(repo, { watchedRepoNames, linkName: true })}
      <div class="repo-actions">
        <button type="button" class="icon-button pin-btn ${isPinned ? 'pinned' : ''}" data-repo="${fullName}" title="${pinLabel}" aria-label="${pinLabel}: ${fullName}">
          ${getPinIcon(isPinned)}
        </button>
        <button type="button" class="icon-button mute-btn ${isMuted ? 'muted' : ''}" data-repo="${fullName}" title="${muteLabel}" aria-label="${muteLabel}: ${fullName}">
          ${getMuteIcon(isMuted)}
        </button>
        <button type="button" class="icon-button remove-btn" data-repo="${fullName}" title="Remove" aria-label="Remove ${fullName}">
          ${createSvg(TRASH_ICON, 18, 18)}
        </button>
      </div>
    </li>
  `;
}

function getEmptyMessage(watchedRepos) {
  if (watchedRepos.length > 0) {
    return '<li class="empty-message">No matching repositories</li>';
  }

  return `
    <li class="empty-repos">
      <h3>No repositories yet</h3>
      <p>Add one by name above, or start from the popular list.</p>
    </li>
  `;
}

function renderPages(page, pageCount) {
  document.getElementById('paginationControls').classList.toggle('hidden', pageCount === 1);
  document.getElementById('pageInfo').textContent = `Page ${page} of ${pageCount}`;
  getButton('prevPage').disabled = page === 1;
  getButton('nextPage').disabled = page === pageCount;
}

/**
 * Shows one page of the watch list
 * @param {Object} list
 * @param {Array} list.repos - The repositories on this page
 * @param {Array} list.watchedRepos - All of them
 * @param {string[]} list.mutedRepos
 * @param {string[]} list.pinnedRepos
 * @param {number} list.page
 * @param {number} list.pageCount
 * @param {Object<string, (fullName: string) => void>} actions
 */
export function renderRepoList(
  { repos, watchedRepos, mutedRepos, pinnedRepos, page, pageCount },
  { onTogglePin, onToggleMute, onRemove }
) {
  const list = document.getElementById('repoList');
  const watchedRepoNames = watchedRepos.map(({ fullName }) => fullName);

  document.getElementById('repoCountBadge').textContent = String(watchedRepos.length);
  document.getElementById('hidePinnedToggleBtn2').hidden = watchedRepos.length === 0;
  renderPages(page, pageCount);
  const html =
    repos
      .map((repo) =>
        renderRepo(repo, {
          isMuted: mutedRepos.includes(repo.fullName),
          isPinned: pinnedRepos.includes(repo.fullName),
          watchedRepoNames,
        })
      )
      .join('') || getEmptyMessage(watchedRepos);

  const actions = {
    '.pin-btn': onTogglePin,
    '.mute-btn': onToggleMute,
    '.remove-btn': onRemove,
    '.link-btn': (fullName) => safelyOpenUrl(`https://github.com/${fullName}`),
  };
  redraw(list, html, Object.keys(actions));
  Object.entries(actions).forEach(([selector, action]) => {
    findAll(selector, list).forEach((button) => {
      button.addEventListener('click', () => action(button.dataset.repo));
    });
  });
}

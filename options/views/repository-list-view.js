import { TRASH_ICON, createSvg, getMuteIcon, getPinIcon } from '../../shared/icons.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { safelyOpenUrl } from '../../shared/security.js';
import { renderRepoSummary } from './repository-summary.js';
import { findAll, getButton } from '../../shared/dom.js';

export function renderRepoList(state, onToggleMute, onTogglePin, onRemove) {
  const list = document.getElementById('repoList');
  const paginationControls = document.getElementById('paginationControls');

  if (state.watchedRepos.length === 0) {
    const hidePinnedToggleBtn = document.getElementById('hidePinnedToggleBtn2');
    if (hidePinnedToggleBtn) hidePinnedToggleBtn.hidden = true;
    updateRepoCountBadge(0);

    list.innerHTML = `
      <li class="empty-repos">
        <h3>No repositories yet</h3>
        <p>Add one by name above, or start from the popular list.</p>
      </li>
    `;
    paginationControls.classList.add('hidden');
    return;
  }

  const hidePinnedToggleBtn = document.getElementById('hidePinnedToggleBtn2');
  if (hidePinnedToggleBtn) hidePinnedToggleBtn.hidden = false;
  updateRepoCountBadge(state.watchedRepos.length);

  const filteredRepos = getFilteredRepos(state);

  if (filteredRepos.length === 0) {
    list.innerHTML = '<li class="empty-message">No matching repositories</li>';
    paginationControls.classList.add('hidden');
    return;
  }

  const sortedRepos = [...filteredRepos].sort((a, b) => {
    const aFullName = a.fullName;
    const bFullName = b.fullName;
    const aIsPinned = state.pinnedRepos.includes(aFullName);
    const bIsPinned = state.pinnedRepos.includes(bFullName);

    if (aIsPinned && !bIsPinned) return -1;
    if (!aIsPinned && bIsPinned) return 1;
    return 0;
  });

  const totalPages = Math.ceil(sortedRepos.length / state.reposPerPage);
  const startIndex = (state.currentPage - 1) * state.reposPerPage;
  const endIndex = startIndex + state.reposPerPage;
  const reposToDisplay = sortedRepos.slice(startIndex, endIndex);

  if (filteredRepos.length > state.reposPerPage) {
    paginationControls.classList.remove('hidden');
    getButton('prevPage').disabled = state.currentPage === 1;
    getButton('nextPage').disabled = state.currentPage === totalPages;
    document.getElementById('pageInfo').textContent = `Page ${state.currentPage} of ${totalPages}`;
  } else {
    paginationControls.classList.add('hidden');
  }

  const watchedRepoNames = state.watchedRepos.map((repo) => repo.fullName);

  list.innerHTML = reposToDisplay
    .map((repo) => {
      const fullName = repo.fullName || 'Unknown';
      const isMuted = state.mutedRepos.includes(fullName);
      const isPinned = state.pinnedRepos.includes(fullName);
      const repoAttribute = `data-repo="${escapeHtml(fullName)}"`;
      const pinLabel = isPinned ? 'Unpin' : 'Pin to top';
      const muteLabel = isMuted ? 'Unmute' : 'Mute and hide from feed';

      return `
      <li class="repo-item ${isMuted ? 'muted' : ''} ${isPinned ? 'pinned' : ''}">
        ${renderRepoSummary({ ...repo, fullName }, { watchedRepoNames, linkName: true })}
        <div class="repo-actions">
          <button type="button" class="icon-button pin-btn ${isPinned ? 'pinned' : ''}" ${repoAttribute} title="${pinLabel}" aria-label="${pinLabel}: ${escapeHtml(fullName)}">
            ${getPinIcon(isPinned)}
          </button>
          <button type="button" class="icon-button mute-btn ${isMuted ? 'muted' : ''}" ${repoAttribute} title="${muteLabel}" aria-label="${muteLabel}: ${escapeHtml(fullName)}">
            ${getMuteIcon(isMuted)}
          </button>
          <button type="button" class="icon-button remove-btn" ${repoAttribute} title="Remove" aria-label="Remove ${escapeHtml(fullName)}">
            ${createSvg(TRASH_ICON, 18, 18)}
          </button>
        </div>
      </li>
    `;
    })
    .join('');

  findAll('.pin-btn', list).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const repo = btn.dataset.repo;
      const isPinned = state.pinnedRepos.includes(repo);
      if (onTogglePin) onTogglePin(repo, !isPinned);
    });
  });

  findAll('.mute-btn', list).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const repo = btn.dataset.repo;
      const isMuted = state.mutedRepos.includes(repo);
      if (onToggleMute) onToggleMute(repo, !isMuted);
    });
  });

  findAll('.remove-btn', list).forEach((btn) => {
    btn.addEventListener('click', () => {
      if (onRemove) onRemove(btn.dataset.repo);
    });
  });

  findAll('.link-btn', list).forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const repo = btn.dataset.repo;
      await safelyOpenUrl(`https://github.com/${repo}`);
    });
  });
}

function getFilteredRepos(state) {
  let repos = state.watchedRepos;

  if (state.searchQuery) {
    const query = state.searchQuery.toLowerCase();
    repos = repos.filter((repo) => {
      return (
        repo.fullName.toLowerCase().includes(query) ||
        (repo.description && repo.description.toLowerCase().includes(query)) ||
        (repo.language && repo.language.toLowerCase().includes(query))
      );
    });
  }

  if (state.hidePinnedRepos) {
    repos = repos.filter((repo) => {
      return !state.pinnedRepos.includes(repo.fullName);
    });
  }

  return repos;
}

function updateRepoCountBadge(count) {
  const badge = document.getElementById('repoCountBadge');
  if (badge) {
    badge.textContent = count;
  }
}

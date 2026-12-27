import { hasPrivateRepoAccess } from '../../shared/auth.js';
import { STORAGE_CONFIG } from '../../shared/config.js';
import { addWatchedRepos, getAuthSession } from '../../shared/storage-helpers.js';
import { fetchGitHubRepoSource, getGitHubRepoSourceConfig } from '../../shared/github-repo-sources.js';
import { buildWatchedRepoRecord, getRepoFullName } from '../../shared/repo-service.js';
import { escapeHtml, unescapeHtml } from '../../shared/sanitize.js';
import { CHECK_ICON, createSvg } from '../../shared/icons.js';
import { renderRepoSummary } from '../views/repository-summary.js';
import { findAll, getButton, getInput } from '../../shared/dom.js';

// Import modal state
let importModalState = {
  type: null,
  repos: [],
  filteredRepos: [],
  emptyState: '',
  previousFocusElement: null,
};

// Focus trap utilities
function getFocusableElements(container) {
  const selector =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll(selector));
}

function handleModalFocusTrap(e) {
  // Allow closing modal with Escape key
  if (e.key === 'Escape') {
    e.preventDefault();
    closeImportModal();
    return;
  }

  if (e.key !== 'Tab') return;

  const modal = document.getElementById('importModal');
  const focusableElements = getFocusableElements(modal);

  if (focusableElements.length === 0) return;

  const firstElement = focusableElements[0];
  const lastElement = focusableElements[focusableElements.length - 1];

  if (e.shiftKey) {
    if (document.activeElement === firstElement) {
      e.preventDefault();
      lastElement.focus();
    }
  } else {
    if (document.activeElement === lastElement) {
      e.preventDefault();
      firstElement.focus();
    }
  }
}

function setupModalFocusTrap(modal) {
  modal.addEventListener('keydown', handleModalFocusTrap);
}

export async function openImportModal(type, watchedRepos) {
  const authSession = await getAuthSession();
  if (!authSession?.accessToken) {
    return;
  }

  importModalState.type = type;
  const modal = document.getElementById('importModal');
  const title = document.getElementById('importModalTitle');
  const sourceConfig = getGitHubRepoSourceConfig(type, {
    includesPrivate: hasPrivateRepoAccess(authSession),
  });

  title.textContent = sourceConfig.modalTitle;
  importModalState.emptyState = sourceConfig.emptyState;
  importModalState.previousFocusElement = document.activeElement;

  modal.classList.add('show');
  document.getElementById('importLoadingState').classList.remove('hidden');
  const reposList = document.getElementById('importReposList');
  reposList.classList.add('hidden');
  document.getElementById('importErrorState').classList.add('hidden');

  setupModalFocusTrap(modal);

  setTimeout(() => {
    const closeBtn = document.getElementById('closeImportModal');
    if (closeBtn) closeBtn.focus();
  }, 100);

  try {
    const repos = await fetchGitHubRepoSource(type, authSession.accessToken);

    const alreadyAdded = new Set(
      (watchedRepos || []).map((repo) => getRepoFullName(repo).toLowerCase()).filter(Boolean)
    );

    importModalState.repos = repos.map((repo) => ({
      ...repo,
      isAdded: alreadyAdded.has(repo.fullName.toLowerCase()),
    }));

    importModalState.filteredRepos = [...importModalState.repos];

    document.getElementById('importLoadingState').classList.add('hidden');
    const reposList = document.getElementById('importReposList');
    reposList.classList.remove('hidden');
    renderImportReposList();
  } catch (error) {
    document.getElementById('importLoadingState').classList.add('hidden');
    document.getElementById('importErrorState').classList.remove('hidden');
    document.getElementById('importErrorMessage').textContent =
      error.message || 'Failed to fetch repositories';
  }
}

export function closeImportModal() {
  const modal = document.getElementById('importModal');
  modal.classList.remove('show');
  getInput('importRepoSearch').value = '';
  const selectAllCheckbox = getInput('selectAllImport');
  if (selectAllCheckbox) {
    selectAllCheckbox.checked = false;
  }
  document.getElementById('selectedCount').textContent = '0';
  getButton('confirmImportBtn').disabled = true;

  modal.removeEventListener('keydown', handleModalFocusTrap);

  if (importModalState.previousFocusElement) {
    importModalState.previousFocusElement.focus();
  }

  importModalState = { type: null, repos: [], filteredRepos: [], emptyState: '', previousFocusElement: null };
}

function renderImportReposList() {
  const container = document.getElementById('importReposContainer');
  const countEl = document.getElementById('importRepoCount');

  countEl.textContent = String(importModalState.filteredRepos.length);

  if (importModalState.filteredRepos.length === 0) {
    const message =
      importModalState.repos.length === 0 ? importModalState.emptyState : 'No repositories found.';
    container.innerHTML = `<li class="empty-message">${escapeHtml(message)}</li>`;
    return;
  }

  const sortedRepos = [...importModalState.filteredRepos].sort((a, b) => {
    if (a.isAdded && !b.isAdded) return 1;
    if (!a.isAdded && b.isAdded) return -1;
    return 0;
  });

  container.innerHTML = sortedRepos
    .map(
      (repo) => `
    <li class="repo-item import-variant ${repo.isAdded ? 'already-added' : ''}" ${repo.isAdded ? '' : 'tabindex="0"'} data-repo="${escapeHtml(JSON.stringify(repo))}">
      ${renderRepoSummary(repo)}
      ${
        repo.isAdded
          ? '<span class="already-added-badge">Already added</span>'
          : `<span class="import-check" aria-hidden="true">${createSvg(CHECK_ICON, 14, 14)}</span>`
      }
    </li>
  `
    )
    .join('');

  findAll('.repo-item.import-variant:not(.already-added)', container).forEach((card) => {
    const toggleSelection = () => {
      card.classList.toggle('selected');
      updateSelectedCount();
    };

    card.addEventListener('click', toggleSelection);

    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleSelection();
      }
    });
  });

  updateSelectedCount();
}

export function filterImportRepos() {
  const query = getInput('importRepoSearch').value.toLowerCase();

  if (!query) {
    importModalState.filteredRepos = [...importModalState.repos];
  } else {
    importModalState.filteredRepos = importModalState.repos.filter((repo) => {
      return (
        repo.fullName.toLowerCase().includes(query) ||
        repo.description.toLowerCase().includes(query) ||
        repo.language.toLowerCase().includes(query)
      );
    });
  }

  renderImportReposList();
}

export function updateSelectedCount() {
  const selectedCards = findAll('.repo-item.import-variant.selected:not(.already-added)');
  const count = selectedCards.length;
  document.getElementById('selectedCount').textContent = String(count);
  getButton('confirmImportBtn').disabled = count === 0;
}

/**
 * Add the selected repositories to the watch list.
 * @param {Function} onReposAdded - Gets the updated watch list
 * @throws {Error} If they don't fit on the list, or can't be saved
 */
export async function importSelectedRepos(onReposAdded) {
  const selectedCards = findAll('.repo-item.import-variant.selected:not(.already-added)');
  const reposToImport = selectedCards.map((card) => {
    const escapedData = card.dataset.repo;
    const unescapedData = unescapeHtml(escapedData);
    return JSON.parse(unescapedData);
  });

  if (reposToImport.length === 0) {
    return;
  }

  let watchedRepos;
  try {
    ({ watchedRepos } = await addWatchedRepos(reposToImport.map((repo) => buildWatchedRepoRecord(repo))));
  } catch (error) {
    if (error.code !== 'repo_limit') {
      throw error;
    }
    throw new Error(
      `Import would exceed the ${STORAGE_CONFIG.MAX_WATCHED_REPOS} repository limit. Select ${error.openSlots} or fewer repositories, or enable "Unlimited Repositories" in Advanced settings.`,
      { cause: error }
    );
  }

  onReposAdded?.(watchedRepos);
  closeImportModal();
}

import { hasPrivateRepoAccess } from '../../shared/auth.js';
import { STORAGE_CONFIG } from '../../shared/config.js';
import { findAll, getButton, getInput } from '../../shared/dom.js';
import { fetchGitHubRepoSource, getGitHubRepoSourceConfig } from '../../shared/github-repo-sources.js';
import { CHECK_ICON, createSvg } from '../../shared/icons.js';
import { buildWatchedRepoRecord } from '../../shared/repo-service.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { addWatchedRepos, getAuthSession, getWatchedRepos } from '../../shared/storage-helpers.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { renderRepoSummary } from '../views/repository-summary.js';

const IMPORT_BUTTONS = {
  importMineBtn: 'mine',
  importWatchedBtn: 'watched',
  importStarredBtn: 'starred',
  importParticipatingBtn: 'participating',
};
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]';

const notifications = NotificationManager.getInstance();

/** @type {{repos: Array, emptyMessage: string, openedFrom: HTMLElement|null}} */
const state = { repos: [], emptyMessage: '', openedFrom: null };

const getSelectableCards = () => findAll('#importReposContainer .repo-item:not(.already-added)');
const getSelectedCards = () => getSelectableCards().filter((card) => card.classList.contains('selected'));

/** @param {'Loading'|'Error'|'List'} view */
function showView(view) {
  document.getElementById('importLoadingState').classList.toggle('hidden', view !== 'Loading');
  document.getElementById('importErrorState').classList.toggle('hidden', view !== 'Error');
  document.getElementById('importReposList').classList.toggle('hidden', view !== 'List');
}

async function openImport(source) {
  const authSession = await getAuthSession();
  if (!authSession) {
    return;
  }

  const { modalTitle, emptyState } = getGitHubRepoSourceConfig(source, {
    includesPrivate: hasPrivateRepoAccess(authSession),
  });
  state.emptyMessage = emptyState;
  state.openedFrom = /** @type {HTMLElement} */ (document.activeElement);
  document.getElementById('importModalTitle').textContent = modalTitle;
  showView('Loading');
  document.getElementById('importModal').classList.add('show');
  document.getElementById('closeImportModal').focus();

  try {
    const [repos, watchedRepos] = await Promise.all([
      fetchGitHubRepoSource(source, authSession.accessToken),
      getWatchedRepos(),
    ]);
    const watchedNames = new Set(watchedRepos.map(({ fullName }) => fullName.toLowerCase()));
    state.repos = repos.map((repo) => ({ ...repo, isAdded: watchedNames.has(repo.fullName.toLowerCase()) }));
    renderRepos();
    showView('List');
  } catch (error) {
    document.getElementById('importErrorMessage').textContent =
      error.message || 'Failed to fetch repositories';
    showView('Error');
  }
}

function closeImport() {
  document.getElementById('importModal').classList.remove('show');
  state.repos = [];
  getInput('importRepoSearch').value = '';
  getInput('selectAllImport').checked = false;
  renderRepos();
  state.openedFrom?.focus();
}

function renderRepo(repo) {
  return `
    <li class="repo-item import-variant ${repo.isAdded ? 'already-added' : ''}" ${repo.isAdded ? '' : 'tabindex="0"'} data-repo="${escapeHtml(repo.fullName)}">
      ${renderRepoSummary(repo)}
      ${
        repo.isAdded
          ? '<span class="already-added-badge">Already added</span>'
          : `<span class="import-check" aria-hidden="true">${createSvg(CHECK_ICON, 14, 14)}</span>`
      }
    </li>
  `;
}

function renderRepos() {
  const query = getInput('importRepoSearch').value.toLowerCase();
  const found = state.repos.filter(({ fullName, description, language }) =>
    [fullName, description, language].some((text) => text.toLowerCase().includes(query))
  );
  const emptyMessage = state.repos.length === 0 ? state.emptyMessage : 'No repositories found.';

  document.getElementById('importRepoCount').textContent = String(found.length);
  document.getElementById('importSearchClear').classList.toggle('hidden', !query);
  document.getElementById('importReposContainer').innerHTML =
    [...found.filter(({ isAdded }) => !isAdded), ...found.filter(({ isAdded }) => isAdded)]
      .map(renderRepo)
      .join('') || `<li class="empty-message">${escapeHtml(emptyMessage)}</li>`;

  getSelectableCards().forEach((card) => {
    const toggle = () => {
      card.classList.toggle('selected');
      showSelectedCount();
    };
    card.addEventListener('click', toggle);
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    });
  });
  showSelectedCount();
}

function showSelectedCount() {
  const { length } = getSelectedCards();
  document.getElementById('selectedCount').textContent = String(length);
  getButton('confirmImportBtn').disabled = length === 0;
}

async function importSelected() {
  getButton('confirmImportBtn').disabled = true;
  const names = getSelectedCards().map((card) => card.dataset.repo);
  const repos = state.repos.filter(({ fullName }) => names.includes(fullName));

  try {
    await addWatchedRepos(repos.map((repo) => buildWatchedRepoRecord(repo)));
    closeImport();
    notifications.success('Repositories imported successfully');
  } catch (error) {
    notifications.error(
      error.code === 'repo_limit'
        ? `Import would exceed the ${STORAGE_CONFIG.MAX_WATCHED_REPOS} repository limit. Select ${error.openSlots} or fewer repositories, or enable "Unlimited Repositories" in Advanced settings.`
        : error.message
    );
    showSelectedCount();
  }
}

// Keeps Tab inside the window while it is open
function handleKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeImport();
    return;
  }
  if (event.key !== 'Tab') {
    return;
  }

  const elements = findAll(FOCUSABLE, document.getElementById('importModal'));
  const [from, to] = event.shiftKey ? [elements[0], elements.at(-1)] : [elements.at(-1), elements[0]];
  if (document.activeElement === from) {
    event.preventDefault();
    to.focus();
  }
}

/**
 * Lets someone pick repositories from their GitHub account
 */
export function setupImport() {
  const modal = document.getElementById('importModal');
  const search = getInput('importRepoSearch');
  const selectAll = getInput('selectAllImport');

  Object.entries(IMPORT_BUTTONS).forEach(([id, source]) => {
    document.getElementById(id).addEventListener('click', () => openImport(source));
  });

  modal.addEventListener('keydown', handleKeydown);
  modal.addEventListener('click', ({ target }) => {
    if (target === modal) {
      closeImport();
    }
  });
  document.getElementById('closeImportModal').addEventListener('click', closeImport);
  document.getElementById('cancelImportBtn').addEventListener('click', closeImport);
  document.getElementById('confirmImportBtn').addEventListener('click', importSelected);

  search.addEventListener('input', renderRepos);
  document.getElementById('importSearchClear').addEventListener('click', () => {
    search.value = '';
    renderRepos();
    search.focus();
  });
  selectAll.addEventListener('change', () => {
    getSelectableCards().forEach((card) => card.classList.toggle('selected', selectAll.checked));
    showSelectedCount();
  });
}

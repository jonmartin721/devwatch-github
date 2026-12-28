import { getInput } from '../../shared/dom.js';
import { setListedRepos } from '../../shared/feed-mutations.js';
import { normalizeWatchedRepos, resolveWatchedRepoInput } from '../../shared/repo-service.js';
import {
  addWatchedRepos,
  getAccessToken,
  removeWatchedRepo,
  updateSyncItems,
} from '../../shared/storage-helpers.js';
import { NotificationManager } from '../../shared/ui/notification-manager.js';
import { renderRepoList } from '../views/repository-list-view.js';
import { setupPopularRepos, updatePopularRepos } from './popular-repos-controller.js';

const REPOS_PER_PAGE = 10;
const LIST_CHANGES = {
  mutedRepos: {
    add: ['mute', (repo) => `Muted ${repo}. It won't show in your feed.`],
    remove: ['unmute', (repo) => `Unmuted ${repo}`],
  },
  pinnedRepos: {
    add: ['pin', (repo) => `Pinned ${repo} to the top`],
    remove: ['unpin', (repo) => `Unpinned ${repo}`],
  },
};

const notifications = NotificationManager.getInstance();
const state = {
  watchedRepos: [],
  mutedRepos: [],
  pinnedRepos: [],
  page: 1,
  searchQuery: '',
  hidesPinned: false,
};

function matchesSearch({ fullName, description, language }) {
  return [fullName, description, language].some((text) => text?.toLowerCase().includes(state.searchQuery));
}

function getFoundRepos() {
  const isPinned = ({ fullName }) => state.pinnedRepos.includes(fullName);
  const repos = state.watchedRepos.filter(matchesSearch);
  const others = repos.filter((repo) => !isPinned(repo));

  return state.hidesPinned ? others : [...repos.filter(isPinned), ...others];
}

function showList() {
  const repos = getFoundRepos();
  const pageCount = Math.max(1, Math.ceil(repos.length / REPOS_PER_PAGE));
  state.page = Math.min(state.page, pageCount);

  renderRepoList(
    {
      repos: repos.slice((state.page - 1) * REPOS_PER_PAGE, state.page * REPOS_PER_PAGE),
      watchedRepos: state.watchedRepos,
      mutedRepos: state.mutedRepos,
      pinnedRepos: state.pinnedRepos,
      page: state.page,
      pageCount,
    },
    {
      onTogglePin: (repo) => toggleListed('pinnedRepos', repo),
      onToggleMute: (repo) => toggleListed('mutedRepos', repo),
      onRemove: removeRepo,
    }
  );
  updatePopularRepos(state.watchedRepos);
}

function showPage(page) {
  state.page = page;
  showList();
}

async function toggleListed(key, repo) {
  const isAdding = !state[key].includes(repo);
  const [verb, getMessage] = LIST_CHANGES[key][isAdding ? 'add' : 'remove'];

  try {
    await updateSyncItems([key], (stored) => ({
      [key]: setListedRepos(stored[key], [repo], isAdding),
    }));
    notifications.info(getMessage(repo));
  } catch (error) {
    console.error(`[DevWatch] Failed to ${verb} ${repo}:`, error);
    notifications.error(`Failed to ${verb} ${repo}`);
  }
}

async function removeRepo(repo) {
  try {
    await removeWatchedRepo(repo);
  } catch (error) {
    console.error(`[DevWatch] Failed to remove ${repo}:`, error);
    notifications.error(`Failed to remove ${repo}`);
    return;
  }

  notifications.success(`Removed ${repo}`);

  try {
    await chrome.runtime.sendMessage({ action: 'removeRepoData', repo });
  } catch (error) {
    // The repository is gone either way, so this isn't worth a message
    console.error(`[DevWatch] Failed to remove the activity of ${repo}:`, error);
  }
}

function setInputStatus(status) {
  document.getElementById('repoValidationStatus').className = `repo-validation-status ${status}`;
}

function showAddError(message) {
  const input = getInput('repoInput');
  input.classList.add('error');
  setTimeout(() => input.classList.remove('error'), 500);

  setInputStatus('error');
  document.getElementById('repoError').textContent = message;
  notifications.error(message);
}

/**
 * @param {string} text - A name, a GitHub link or an npm package
 * @returns {Promise<string|null>} The name of the repository, or null after
 *   saying why it wasn't added
 */
async function addRepo(text) {
  try {
    const resolution = await resolveWatchedRepoInput(text, {
      githubToken: await getAccessToken(),
      existingRepos: state.watchedRepos,
    });
    if (!resolution.valid) {
      showAddError(resolution.error);
      return null;
    }

    const { fullName } = resolution.record;
    const { watchedRepos, added } = await addWatchedRepos([resolution.record]);
    state.watchedRepos = watchedRepos;
    showPage(Math.ceil(watchedRepos.length / REPOS_PER_PAGE));

    // Another page can have added it during the lookup
    if (added.length > 0) {
      notifications.success(`Added ${fullName}`);
    } else {
      notifications.info(`${fullName} is already on your list`);
    }
    return fullName;
  } catch (error) {
    if (error.code === 'repo_limit') {
      showAddError(error.message);
    } else {
      console.error('Error adding repository:', error);
      showAddError('Failed to add repository. Please try again.');
    }
    return null;
  }
}

async function addTypedRepo() {
  const input = getInput('repoInput');
  const text = input.value.trim();
  input.classList.remove('error');
  document.getElementById('repoError').textContent = '';
  if (!text) {
    return;
  }

  setInputStatus('checking');
  const fullName = await addRepo(text);
  if (!fullName) {
    return;
  }

  setInputStatus('success');
  // The next name can already be in the box, so only change what was added
  if (input.value.trim() === text) {
    input.value = fullName;
    setTimeout(() => {
      if (input.value === fullName) {
        input.value = '';
        setInputStatus('');
      }
    }, 800);
  }
}

function setupSearch() {
  const input = getInput('repoSearch');
  const clearButton = document.getElementById('repoSearchClear');
  const search = () => {
    state.searchQuery = input.value.toLowerCase();
    clearButton.classList.toggle('hidden', !input.value);
    showPage(1);
  };

  input.addEventListener('input', search);
  clearButton.addEventListener('click', () => {
    input.value = '';
    search();
    input.focus();
  });
}

/**
 * Shows the watched repositories. Every change is drawn when storage announces
 * it, so the ones from the popup, the service worker and other computers are too.
 * @param {Object} settings
 */
export function setupWatchList({ watchedRepos, mutedRepos, pinnedRepos }) {
  Object.assign(state, { watchedRepos, mutedRepos, pinnedRepos });
  setupPopularRepos(addRepo);
  setupSearch();
  showList();

  const input = getInput('repoInput');
  document.getElementById('addRepoBtn').addEventListener('click', addTypedRepo);
  input.addEventListener('keypress', (event) => {
    if (event.key === 'Enter') {
      addTypedRepo();
    }
  });
  if (new URLSearchParams(window.location.search).get('showAdd') === 'true') {
    input.focus();
  }

  const hidePinnedButton = document.getElementById('hidePinnedToggleBtn2');
  hidePinnedButton.addEventListener('click', () => {
    state.hidesPinned = hidePinnedButton.classList.toggle('active');
    showPage(1);
  });
  document.getElementById('prevPage').addEventListener('click', () => showPage(state.page - 1));
  document.getElementById('nextPage').addEventListener('click', () => showPage(state.page + 1));

  chrome.storage.onChanged.addListener((/** @type {Object<string, any>} */ changes) => {
    const changedLists = ['mutedRepos', 'pinnedRepos'].filter((key) => changes[key]);
    changedLists.forEach((key) => {
      state[key] = changes[key].newValue || [];
    });
    if (changes.watchedRepos) {
      state.watchedRepos = normalizeWatchedRepos(changes.watchedRepos.newValue);
    }
    if (changedLists.length > 0 || changes.watchedRepos) {
      showList();
    }
  });
}

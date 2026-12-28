import { hasPrivateRepoAccess } from '../../shared/auth.js';
import { findAll, getInput } from '../../shared/dom.js';
import { fetchGitHubRepoSource, getGitHubRepoSourceConfig } from '../../shared/github-repo-sources.js';
import { createSvg, STAR_ICON } from '../../shared/icons.js';
import { getSetup, updateSetup } from '../../shared/onboarding.js';
import { getPopularRepos } from '../../shared/popular-repos.js';
import { getRepoDisplayParts, REPO_COLOR_COUNT } from '../../shared/repo-colors.js';
import { isWatchedRepoDuplicate, resolveWatchedRepoInput } from '../../shared/repo-service.js';
import { escapeHtml } from '../../shared/sanitize.js';
import {
  addWatchedRepos,
  getAccessToken,
  getAuthSession,
  getWatchedRepos,
} from '../../shared/storage-helpers.js';
import { showStatus } from './status.js';

const SOURCES = ['mine', 'watched', 'starred', 'participating'];
const SUGGESTION_COUNT = 3;
// Enough to have some left when a few are watched already
const SOURCE_LIMITS = { perPage: 12, maxPages: 1, maxRepos: 12 };

const setStatus = (type, message) => showStatus('repoStatus', type, message);

// What GitHub answered while the popup is open, by source
const sourceRequests = new Map();

function loadSource(source) {
  if (!sourceRequests.has(source)) {
    const request = getAccessToken().then((token) => fetchGitHubRepoSource(source, token, SOURCE_LIMITS));
    sourceRequests.set(source, request);
    // Asks again the next time it is opened
    request.catch(() => sourceRequests.delete(source));
  }
  return sourceRequests.get(source);
}

/**
 * Adds a repository to the watch list
 * @param {string} text - A name, a GitHub link or an npm package
 * @returns {Promise<string|null>} Why it can't be watched, or null when it is
 */
async function addRepo(text) {
  try {
    const { valid, reason, error, record } = await resolveWatchedRepoInput(text, {
      githubToken: await getAccessToken(),
      existingRepos: await getWatchedRepos(),
    });
    if (valid) {
      await addWatchedRepos([record]);
    }
    return valid || reason === 'duplicate' ? null : error;
  } catch (error) {
    if (error.code === 'repo_limit') {
      return error.message;
    }
    console.error('Error adding repository:', error);
    return 'Failed to add repository. Please try again.';
  }
}

async function addSuggestion(button) {
  button.disabled = true;
  button.classList.add('loading');
  button.textContent = 'Adding';

  const problem = await addRepo(button.dataset.repo);
  button.classList.remove('loading');
  button.classList.toggle('added', !problem);
  button.disabled = !problem;
  button.textContent = problem ? 'Add' : 'Added';
  if (problem) {
    setStatus('error', problem);
  }
}

async function addTypedRepo() {
  const input = getInput('manualRepoInput');
  const text = input.value.trim();
  if (!text) {
    return;
  }

  setStatus('loading', 'Validating repository...');
  const problem = await addRepo(text);
  if (problem) {
    setStatus('error', problem);
  } else {
    input.value = '';
    setStatus('success', '✓ Repository added');
  }
}

function renderMessage(message, extraClass = '') {
  return `<div class="repo-loading ${extraClass}">${escapeHtml(message)}</div>`;
}

function renderSuggestion({ fullName, description, language, stars }, index) {
  const { owner, name, initial } = getRepoDisplayParts(fullName);
  const safeName = escapeHtml(fullName);

  return `
    <div class="repo-suggestion repo-color-${(index % REPO_COLOR_COUNT) + 1}">
      <span class="repo-tile" aria-hidden="true">${escapeHtml(initial)}</span>
      <div class="repo-info">
        <div class="repo-name">
          <span class="repo-owner">${escapeHtml(owner)}</span>/<span class="repo-name-text">${escapeHtml(name)}</span>
        </div>
        <div class="repo-desc">${escapeHtml(description)}</div>
        <div class="repo-meta">
          <span class="repo-language">${escapeHtml(language)}</span>
          <span class="repo-stars">${createSvg(STAR_ICON, 12, 12)}${stars.toLocaleString()}</span>
        </div>
      </div>
      <button class="add-repo-btn" data-repo="${safeName}" aria-label="Add ${safeName}">Add</button>
    </div>
  `;
}

async function renderSuggestions(repos, emptyMessage) {
  const watchedRepos = await getWatchedRepos();
  const suggestions = repos.filter(({ fullName }) => !isWatchedRepoDuplicate(watchedRepos, fullName));

  return suggestions.length === 0
    ? renderMessage(emptyMessage)
    : suggestions.slice(0, SUGGESTION_COUNT).map(renderSuggestion).join('');
}

async function showPopularRepos() {
  const list = document.getElementById('popularRepoSuggestions');
  list.innerHTML = await renderSuggestions(
    await getPopularRepos(),
    'No popular repositories available right now.'
  );
}

async function showSource(source) {
  const list = document.getElementById('repoSuggestions');
  const { label } = getGitHubRepoSourceConfig(source);

  list.dataset.source = source;
  list.innerHTML = renderMessage(`Loading ${label.toLowerCase()} repositories...`);
  findAll('.repo-source-btn').forEach((button) => {
    const isSelected = button.dataset.source === source;
    button.classList.toggle('active', isSelected);
    button.setAttribute('aria-pressed', String(isSelected));
  });

  let html;
  try {
    const includesPrivate = hasPrivateRepoAccess(await getAuthSession());
    const { emptyState } = getGitHubRepoSourceConfig(source, { includesPrivate });
    html = await renderSuggestions(await loadSource(source), emptyState);
  } catch (error) {
    html = renderMessage(error.message, 'repo-error');
  }

  // Another one can have been selected since
  if (list.dataset.source === source) {
    list.innerHTML = html;
  }
}

async function selectSource(source) {
  await Promise.all([
    showSource(source),
    updateSetup(({ data }) => ({ data: { ...data, repoSource: { selectedSource: source } } })),
  ]);
}

function renderAccountRepos() {
  return `
    <div class="popular-repos">
      <h2>From your GitHub account</h2>
      <div class="repo-source-tabs">
        ${SOURCES.map(
          (source) =>
            `<button type="button" class="repo-source-btn" data-source="${source}">${getGitHubRepoSourceConfig(source).label}</button>`
        ).join('')}
      </div>
      <div class="repo-suggestions" id="repoSuggestions"></div>
    </div>
  `;
}

export const repositoriesStep = {
  label: 'Repositories',
  nextLabel: 'Next',

  async render() {
    const isConnected = Boolean(await getAuthSession());

    return `
      <div class="onboarding-step repos-step">
        <h1>Add repositories</h1>
        ${
          isConnected
            ? renderAccountRepos()
            : '<p class="step-subtitle">Public repositories work without GitHub. Connect it later in settings to add private ones.</p>'
        }

        <div class="popular-repos">
          <h2>Popular repositories</h2>
          <div class="repo-suggestions" id="popularRepoSuggestions">${renderMessage('Loading repositories...')}</div>
        </div>

        <div class="manual-repo">
          <h2>Add by name</h2>
          <div class="manual-input-group">
            <input
              type="text"
              id="manualRepoInput"
              placeholder="owner/repo, link or npm package"
              class="repo-input"
            >
            <button id="addManualRepoBtn" class="add-btn">Add</button>
          </div>
        </div>

        <div id="repoStatus" class="repo-status" role="status"></div>
      </div>
    `;
  },

  async start() {
    document.querySelector('.repos-step').addEventListener('click', ({ target }) => {
      const button = /** @type {HTMLElement} */ (target).closest('button');
      if (button?.matches('.add-repo-btn')) {
        addSuggestion(button);
      } else if (button?.matches('.repo-source-btn')) {
        selectSource(button.dataset.source);
      }
    });

    document.getElementById('addManualRepoBtn').addEventListener('click', addTypedRepo);
    getInput('manualRepoInput').addEventListener('keypress', (event) => {
      if (event.key === 'Enter') {
        addTypedRepo();
      }
    });

    const isConnected = document.getElementById('repoSuggestions') !== null;
    const { data } = await getSetup();
    await Promise.all([
      showPopularRepos(),
      isConnected && showSource(data.repoSource?.selectedSource ?? SOURCES[0]),
    ]);
  },
};

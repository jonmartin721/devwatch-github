import { getButton } from '../../shared/dom.js';
import { getPopularRepos } from '../../shared/popular-repos.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { renderRepoSummary } from '../views/repository-summary.js';

const SUGGESTION_COUNT = 3;

let popularRepos = [];
let watchedNames = new Set();

function setMessage(message) {
  const status = document.getElementById('popularReposState');
  status.textContent = message;
  status.classList.toggle('hidden', !message);
  document.getElementById('popularReposList').classList.toggle('hidden', Boolean(message));
}

function renderPopularRepo(repo) {
  const name = escapeHtml(repo.fullName);

  return `
    <div class="repo-item">
      ${renderRepoSummary(repo)}
      <button type="button" class="button popular-repo-add-btn" data-popular-repo="${name}" aria-label="Add ${name}">Add</button>
    </div>
  `;
}

function showPopularRepos() {
  const repos = popularRepos
    .filter(({ fullName }) => !watchedNames.has(fullName.toLowerCase()))
    .slice(0, SUGGESTION_COUNT);

  setMessage(repos.length === 0 ? 'You already watch all of these.' : '');
  document.getElementById('popularReposList').innerHTML = repos.map(renderPopularRepo).join('');
}

/**
 * Leaves out what is on the watch list
 * @param {Array} watchedRepos
 */
export function updatePopularRepos(watchedRepos) {
  watchedNames = new Set(watchedRepos.map(({ fullName }) => fullName.toLowerCase()));
  if (popularRepos.length > 0) {
    showPopularRepos();
  }
}

/**
 * @param {(fullName: string) => Promise<string|null>} addRepo - Answers null when it wasn't added
 */
export function setupPopularRepos(addRepo) {
  const toggle = getButton('togglePopularReposBtn');
  toggle.addEventListener('click', async () => {
    const isOpen = document.getElementById('popularReposPanel').classList.toggle('show');
    toggle.classList.toggle('active', isOpen);
    toggle.setAttribute('aria-expanded', String(isOpen));

    if (popularRepos.length === 0) {
      popularRepos = await getPopularRepos();
      showPopularRepos();
    }
  });

  document.getElementById('popularReposList').addEventListener('click', async ({ target }) => {
    const button = /** @type {HTMLElement} */ (target).closest('button');
    if (button) {
      button.disabled = true;
      button.disabled = Boolean(await addRepo(button.dataset.popularRepo));
    }
  });
}

import { getButton } from '../../shared/dom.js';
import { OnboardingManager } from '../../shared/onboarding.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { renderRepoSummary } from '../views/repository-summary.js';

const onboardingManager = new OnboardingManager();

let popularRepos = [];
let watchedNames = new Set();

const getFullName = (repo) => `${repo.owner.login}/${repo.name}`;

function setMessage(message) {
  const status = document.getElementById('popularReposState');
  status.textContent = message;
  status.classList.toggle('hidden', !message);
  document.getElementById('popularReposList').classList.toggle('hidden', Boolean(message));
}

function renderPopularRepo(repo) {
  const fullName = getFullName(repo);

  return `
    <div class="repo-item">
      ${renderRepoSummary({
        fullName,
        description: repo.description,
        language: repo.language,
        stars: repo.stargazers_count,
      })}
      <button type="button" class="button popular-repo-add-btn" data-popular-repo="${escapeHtml(fullName)}" aria-label="Add ${escapeHtml(fullName)}">Add</button>
    </div>
  `;
}

function showPopularRepos() {
  const repos = popularRepos.filter((repo) => !watchedNames.has(getFullName(repo).toLowerCase()));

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
      popularRepos = await onboardingManager.getPopularRepos();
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

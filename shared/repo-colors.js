/**
 * Repository color assignment, shared by the feed and the settings page.
 * The colors live in themes.css as .repo-color-1 through .repo-color-8.
 */

export const REPO_COLOR_COUNT = 8;

function hashRepoName(repo) {
  let hash = 0;
  for (const character of repo) {
    hash = (hash * 31 + character.codePointAt(0)) >>> 0;
  }
  return hash;
}

/**
 * Get the color class for a repository.
 * Colors follow the watched list order, so the first eight never repeat.
 * @param {string} repo - Repository full name
 * @param {string[]} watchedRepoNames - Watched repository names in list order
 * @returns {string} CSS class name
 */
export function getRepoColorClass(repo, watchedRepoNames = []) {
  const name = String(repo ?? '').toLowerCase();
  const position = watchedRepoNames.findIndex((watched) => watched.toLowerCase() === name);
  const index = position === -1 ? hashRepoName(name) : position;

  return `repo-color-${(index % REPO_COLOR_COUNT) + 1}`;
}

/**
 * Split a full repository name for display
 * @param {string} repo - Repository full name
 * @returns {{owner: string, name: string, initial: string}}
 */
export function getRepoDisplayParts(repo) {
  const fullName = String(repo ?? '');
  const slashIndex = fullName.indexOf('/');
  const owner = slashIndex > 0 ? fullName.slice(0, slashIndex) : '';
  const name = fullName.slice(slashIndex + 1) || fullName;
  const initial = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();

  return { owner, name, initial };
}

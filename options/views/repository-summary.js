import { STAR_ICON, createSvg } from '../../shared/icons.js';
import { getRepoColorClass, getRepoDisplayParts } from '../../shared/repo-colors.js';
import { escapeHtml } from '../../shared/sanitize.js';
import { formatDateVerbose } from '../../shared/utils.js';

function formatStarCount(stars) {
  if (!Number.isFinite(stars)) {
    return '0';
  }

  if (stars >= 1000000) {
    return `${(stars / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  }

  if (stars >= 1000) {
    return `${(stars / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }

  return String(stars);
}

/**
 * The colored tile, name, description and details shown for a repository in every settings list.
 */
export function renderRepoSummary(repo, { watchedRepoNames = [], linkName = false } = {}) {
  const { fullName, description, language, stars, updatedAt, latestRelease } = repo;
  const { owner, name, initial } = getRepoDisplayParts(fullName);
  const nameHtml = `${owner ? `${escapeHtml(owner)}/` : ''}<strong>${escapeHtml(name)}</strong>`;
  const details = [
    language && language !== 'Unknown' ? escapeHtml(language) : '',
    `${createSvg(STAR_ICON, 14, 14)}${formatStarCount(stars)}`,
    latestRelease?.version ? `Latest: ${escapeHtml(latestRelease.version)}` : '',
    updatedAt ? `Updated ${formatDateVerbose(updatedAt)}` : '',
  ].filter(Boolean);

  return `
    <span class="repo-tile ${getRepoColorClass(fullName, watchedRepoNames)}" aria-hidden="true">${escapeHtml(initial)}</span>
    <div class="repo-content">
      <div class="repo-name">${
        linkName
          ? `<button type="button" class="link-btn" data-repo="${escapeHtml(fullName)}" title="Open on GitHub">${nameHtml}</button>`
          : nameHtml
      }</div>
      <div class="repo-description">${escapeHtml(description || '')}</div>
      <div class="repo-meta">${details.map((detail) => `<span class="meta-item">${detail}</span>`).join('')}</div>
    </div>
  `;
}

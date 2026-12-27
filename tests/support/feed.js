import { vi } from 'vitest';

import { openPopup, watch } from './pages.js';

// One time for the whole file, so items made a moment apart keep their order
const now = Date.now();
export const ago = (minutes) => new Date(now - minutes * 60000).toISOString();

export const activity = (id, repo, { minutes = 60, ...extra } = {}) => ({
  id,
  repo,
  type: 'issue',
  title: `Title ${id}`,
  author: 'octocat',
  createdAt: ago(minutes),
  url: `https://github.com/${repo}/issues/1`,
  ...extra,
});

export const getTitles = () =>
  [...document.querySelectorAll('.activity-title')].map(({ lastChild }) => lastChild.textContent);
export const getRepos = () =>
  [...document.querySelectorAll('.repo-group-header')].map(({ dataset }) => dataset.repo);
export const getItem = (id) => document.querySelector(`.activity-item[data-id="${id}"]`);
export const getRepoButton = (name, repo) => document.querySelector(`.repo-${name}-btn[data-repo="${repo}"]`);
export const getFeedText = () => document.getElementById('activityList').textContent.trim();

/** Opens the popup with activity from two repositories. See openPage() for the options. */
export async function openFeed({ local, ...options } = {}) {
  const storage = await openPopup({
    ...options,
    local: {
      watchedRepos: [watch('octo/one'), watch('octo/two')],
      activities: [
        activity('a1', 'octo/one'),
        activity('a2', 'octo/one', { type: 'pr', minutes: 90 }),
        activity('b1', 'octo/two', { type: 'release', minutes: 120 }),
      ],
      ...local,
    },
  });
  await vi.waitFor(() => {
    if (/^(Loading\.\.\.)?$/.test(getFeedText())) {
      throw new Error('The feed is still loading');
    }
  });
  return storage;
}

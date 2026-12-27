import { describe, expect, test } from '@jest/globals';
import { REPO_COLOR_COUNT, getRepoColorClass, getRepoDisplayParts } from '../shared/repo-colors.js';

describe('getRepoColorClass', () => {
  const watched = Array.from({ length: REPO_COLOR_COUNT + 1 }, (_, index) => `owner/repo-${index}`);

  test('gives the first watched repositories different colors, then starts over', () => {
    const colors = watched.map((repo) => getRepoColorClass(repo, watched));

    expect(new Set(colors.slice(0, REPO_COLOR_COUNT)).size).toBe(REPO_COLOR_COUNT);
    expect(colors[REPO_COLOR_COUNT]).toBe(colors[0]);
  });

  test('ignores letter case', () => {
    expect(getRepoColorClass('Owner/Repo-1', watched)).toBe(getRepoColorClass('owner/repo-1', watched));
  });

  test('keeps one color for a repository that is not watched', () => {
    const color = getRepoColorClass('other/thing', watched);

    expect(color).toMatch(/^repo-color-[1-8]$/);
    expect(getRepoColorClass('other/thing')).toBe(color);
  });
});

describe('getRepoDisplayParts', () => {
  test.each([
    ['facebook/react', { owner: 'facebook', name: 'react', initial: 'R' }],
    ['owner/.github', { owner: 'owner', name: '.github', initial: 'G' }],
    ['react', { owner: '', name: 'react', initial: 'R' }],
    ['owner/---', { owner: 'owner', name: '---', initial: '?' }],
    [undefined, { owner: '', name: '', initial: '?' }],
  ])('splits %s', (repo, expected) => {
    expect(getRepoDisplayParts(repo)).toEqual(expected);
  });
});

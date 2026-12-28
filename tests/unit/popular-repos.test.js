import { describe, expect, test } from 'vitest';

import { getPopularRepos } from '../../shared/popular-repos.js';
import { mockGitHub } from '../support/fake-github.js';
import { useFakeStorage } from '../support/fake-storage.js';

const repo = (fullName, extra = {}) => ({
  full_name: fullName,
  description: 'A tool',
  language: 'JavaScript',
  stargazers_count: 1000,
  ...extra,
});
const search = (...items) => mockGitHub([['/search/repositories', { body: { items } }]]);
const getNames = (repos) => repos.map(({ fullName }) => fullName);

describe('popular repositories', () => {
  test('start with what GitHub finds', async () => {
    search(repo('octo/one', { stargazers_count: 20000 }), repo('octo/two', { description: null }));
    const repos = await getPopularRepos();

    expect(repos[0]).toMatchObject({
      fullName: 'octo/one',
      description: 'A tool',
      language: 'JavaScript',
      stars: 20000,
    });
    expect(repos[1]).toMatchObject({ fullName: 'octo/two', description: 'No description provided' });
  });

  test('go on with known ones, each of them once', async () => {
    search(repo('facebook/react'));
    const names = getNames(await getPopularRepos());

    expect(names.slice(0, 3)).toEqual(['facebook/react', 'microsoft/vscode', 'vercel/next.js']);
    expect(new Set(names).size).toBe(names.length);
  });

  test.each([
    ['a list', repo('vinta/awesome-python')],
    ['a list of lists', repo('sindresorhus/awesome')],
    ['a list by its owner', repo('awesome-lists/python')],
    ['a roadmap', repo('octo/developer-roadmap')],
    ['interview questions', repo('octo/javascript', { description: 'Interview questions' })],
    ['a book', repo('octo/you-know', { description: 'A book series' })],
    ['books', repo('octo/shelf', { description: 'Free books' })],
    ['a primer', repo('octo/system-primer')],
    ['a curriculum', repo('octo/curriculum')],
    ['a collection', repo('octo/apis', { description: 'A collection of free APIs' })],
    ['resources', repo('octo/resources')],
    ['a study guide', repo('octo/system-design-101')],
    ['a study guide in words', repo('octo/guide', { description: 'Learn system design' })],
    ['a study guide in one word', repo('octo/systemdesign')],
    ['free courses', repo('octo/free-programming-courses')],
    ['free courses in words', repo('octo/courses', { description: 'Free programming courses' })],
    ['free courses in one word', repo('octo/freeprogramming')],
    ['tutorials', repo('octo/build-your-own-x')],
    ['tutorials in words', repo('octo/tutorials', { description: 'Build your own database' })],
    ['tutorials in one word', repo('octo/buildyourown')],
    ['only text', repo('octo/text', { language: 'Markdown' })],
    ['nothing with code', repo('octo/nothing', { language: null })],
  ])('leave out %s', async (_what, item) => {
    search(item, repo('octo/awesomeness'), repo('octo/bookkeeping'));

    expect(getNames(await getPopularRepos()).slice(0, 2)).toEqual(['octo/awesomeness', 'octo/bookkeeping']);
  });

  test.each([
    ['GitHub cannot be reached', new Error('offline')],
    ['GitHub refuses', { status: 403, body: { message: 'rate limit' } }],
    ['GitHub answers with a web page', { status: 502, text: '<html>' }],
  ])('are the known ones when %s', async (_when, answer) => {
    mockGitHub([['/search/', answer]]);

    expect(getNames(await getPopularRepos()).slice(0, 2)).toEqual(['microsoft/vscode', 'facebook/react']);
  });

  test('were changed in the last year', async () => {
    await getPopularRepos();
    const query = new URL(fetch.mock.calls[0][0]).searchParams.get('q');
    const [, date] = query.match(/pushed:>(\S+)/);
    const days = (Date.now() - new Date(date).getTime()) / 86400000;

    expect(query).toContain('stars:>15000 archived:false fork:false is:public');
    expect(days).toBeGreaterThan(364);
    expect(days).toBeLessThan(368);
  });

  test('are asked for with the GitHub sign-in when there is one', async () => {
    await getPopularRepos();
    useFakeStorage({ local: { githubAuthSession: { accessToken: 'gho_test' } } });
    await getPopularRepos();

    expect(fetch.mock.calls.map(([, { headers }]) => headers.Authorization)).toEqual([
      undefined,
      'Bearer gho_test',
    ]);
  });
});

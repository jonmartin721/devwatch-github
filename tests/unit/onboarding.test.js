import { describe, test, expect, beforeEach } from 'vitest';

import { OnboardingManager } from '../../shared/onboarding.js';
import { mockGitHub } from '../support/fake-github.js';
import { useFakeStorage } from '../support/fake-storage.js';

const repo = (fullName, description = '') => {
  const [login, name] = fullName.split('/');
  return { owner: { login }, name, description, language: 'JavaScript', stargazers_count: 1000 };
};
const getNames = (repos) => repos.map(({ owner, name }) => `${owner.login}/${name}`);
const getAuthorization = () => fetch.mock.calls[0][1].headers.Authorization;

describe('repositories to suggest', () => {
  beforeEach(() => {
    mockGitHub([
      [
        '/search/',
        {
          body: {
            items: [
              repo('vinta/awesome-python', 'A list of Python frameworks'),
              repo('someone/system-design-101'),
              repo('supabase/supabase', 'The open source Firebase alternative'),
            ],
          },
        },
      ],
    ]);
  });

  test('leave out lists and study guides, and are filled up to three', async () => {
    const names = getNames(await new OnboardingManager().getPopularRepos());

    expect(names).toHaveLength(3);
    expect(names).toEqual(expect.arrayContaining(['supabase/supabase', 'microsoft/vscode']));
    expect(names).not.toContain('vinta/awesome-python');
    expect(names).not.toContain('someone/system-design-101');
  });

  test('are asked for with the GitHub sign-in when there is one', async () => {
    useFakeStorage({ local: { githubAuthSession: { accessToken: 'gho_test' } } });
    await new OnboardingManager().getPopularRepos();

    expect(getAuthorization()).toBe('Bearer gho_test');
  });

  test('are asked for without one when nobody signed in', async () => {
    await new OnboardingManager().getPopularRepos();

    expect(getAuthorization()).toBeUndefined();
  });
});

/**
 * Answers fetch like the GitHub API does.
 */

export function createResponse({ status = 200, body = [], text = JSON.stringify(body), headers = {} } = {}) {
  const lowerCaseHeaders = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), String(value)])
  );
  const response = {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: { get: (name) => lowerCaseHeaders[name.toLowerCase()] ?? null },
    json: async () => JSON.parse(text),
    text: async () => text,
    clone: () => response,
  };
  return response;
}

/**
 * @param {Array<[string, Object|Function|Error]>} routes - Part of a URL, and
 *   what it answers. The first match wins. Anything else is found: a repository
 *   by its name, or an empty list.
 */
export function mockGitHub(routes = []) {
  fetch.mockImplementation(async (url, { signal } = {}) => {
    signal?.throwIfAborted();
    const answer = routes.find(([part]) => url.includes(part))?.[1] ?? findRepository(url);
    const result = typeof answer === 'function' ? await answer(url) : answer;
    if (result instanceof Error) {
      throw result;
    }
    return createResponse(result);
  });
}

function findRepository(url) {
  const [, owner, name] = new URL(url).pathname.match(/^\/repos\/([^/]+)\/([^/]+)$/) ?? [];
  return name ? { body: { full_name: `${owner}/${name}`, name, owner: { login: owner } } } : {};
}

/**
 * Lets someone sign in. Every time the page asks if the code was approved, it
 * gets the next of `answers`, and "not yet" when there are none left.
 * @param {Object[]} [answers]
 * @param {Object} [options]
 * @param {Object} [options.code] - Changes to the code GitHub hands out
 * @param {Object|Function} [options.answer] - A whole response instead of `answers`
 * @param {Object} [options.user] - The response with the account
 * @param {Array} [options.routes] - What else GitHub answers
 */
export function mockSignIn(answers = [], { code, answer, user, routes = [] } = {}) {
  const nextAnswer = async () => ({ body: (await answers.shift()) ?? { error: 'authorization_pending' } });

  mockGitHub([
    ...routes,
    [
      '/login/device/code',
      {
        body: {
          device_code: 'device-1',
          user_code: 'ABCD-EFGH',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 0.01,
          ...code,
        },
      },
    ],
    ['/login/oauth/access_token', answer ?? nextAnswer],
    ['api.github.com/user', user ?? { body: { login: 'octocat' } }],
  ]);
}

/** Paths of the requests so far, without the query */
export function getRequestedPaths() {
  return fetch.mock.calls.map(([url]) => new URL(url).pathname.replace(/^\/repos\//, ''));
}

function createItem(number, createdAt) {
  return {
    id: number,
    number,
    title: `Item ${number}`,
    user: { login: 'octocat', avatar_url: '' },
    created_at: createdAt,
  };
}

export const createIssue = (repo, number, createdAt, extra = {}) => ({
  ...createItem(number, createdAt),
  html_url: `https://github.com/${repo}/issues/${number}`,
  ...extra,
});

export const createPullRequest = (repo, number, createdAt, extra = {}) => ({
  ...createItem(number, createdAt),
  html_url: `https://github.com/${repo}/pull/${number}`,
  ...extra,
});

export const createRelease = (repo, id, publishedAt, extra = {}) => ({
  id,
  tag_name: `v${id}`,
  name: `v${id}`,
  author: { login: 'octocat', avatar_url: '' },
  html_url: `https://github.com/${repo}/releases/tag/v${id}`,
  created_at: publishedAt,
  published_at: publishedAt,
  ...extra,
});

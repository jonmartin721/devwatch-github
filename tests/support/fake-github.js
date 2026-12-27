/**
 * Answers fetch like the GitHub API does.
 */

export function createResponse({ status = 200, body = [], headers = {} } = {}) {
  const lowerCaseHeaders = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), String(value)])
  );
  const response = {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: { get: (name) => lowerCaseHeaders[name.toLowerCase()] ?? null },
    json: async () => JSON.parse(JSON.stringify(body)),
    text: async () => JSON.stringify(body),
    clone: () => response,
  };
  return response;
}

/**
 * @param {Array<[string, Object|Function|Error]>} routes - Part of a URL, and
 *   what it answers. The first match wins, anything else is an empty list.
 */
export function mockGitHub(routes = []) {
  fetch.mockImplementation(async (url) => {
    const answer = routes.find(([part]) => url.includes(part))?.[1] ?? {};
    const result = typeof answer === 'function' ? await answer(url) : answer;
    if (result instanceof Error) {
      throw result;
    }
    return createResponse(result);
  });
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

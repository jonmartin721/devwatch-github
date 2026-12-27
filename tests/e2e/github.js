export const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();

const DEVWATCH = 'jonmartin721/devwatch-github';

/**
 * Answers what the extension asks GitHub and npm. Tests change what it knows:
 * `items` by repository and kind, `account` with the repositories of who signed in,
 * `packages` by npm name, and `signIn` with the answers while it waits for approval.
 */
export function createFakeGitHub() {
  const github = {
    items: { [DEVWATCH]: { releases: [{ tag_name: 'v1.0.0', body: '### Fixed\n\n- A thing' }] } },
    account: {},
    packages: {},
    missing: [],
    signIn: [],
    offline: false,
    requests: [],

    addItem(repo, kind, number, extra = {}) {
      const item = {
        id: number,
        number,
        title: `Item ${number}`,
        name: `v${number}`,
        tag_name: `v${number}`,
        user: { login: 'octocat', avatar_url: '' },
        author: { login: 'octocat', avatar_url: '' },
        created_at: minutesAgo(1),
        published_at: minutesAgo(1),
        html_url: `https://github.com/${repo}/${kind}/${number}`,
        ...extra,
      };
      github.items[repo] ??= {};
      github.items[repo][kind] = [item, ...(github.items[repo][kind] ?? [])];
    },

    async answer(route) {
      const request = route.request();
      const url = new URL(request.url());
      github.requests.push({ path: url.host + url.pathname, authorization: request.headers().authorization });
      if (github.offline) return route.abort('internetdisconnected');

      const [status, body] = findAnswer(github, url);
      return route.fulfill({
        status,
        contentType: url.host === 'fonts.googleapis.com' ? 'text/css' : 'application/json',
        headers: {
          'x-ratelimit-remaining': '4000',
          'x-ratelimit-limit': '5000',
          'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    },
  };
  return github;
}

function findAnswer(github, { host, pathname }) {
  if (host === 'fonts.googleapis.com') return [200, ''];

  if (host === 'registry.npmjs.org') {
    const repo = github.packages[decodeURIComponent(pathname.slice(1).replace(/\/latest$/, ''))];
    return repo
      ? [200, { repository: { type: 'git', url: `git+https://github.com/${repo}.git` } }]
      : [404, {}];
  }

  if (host === 'github.com') {
    if (pathname === '/login/device/code') {
      return [
        200,
        {
          device_code: 'device-1',
          user_code: 'ABCD-EFGH',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 0.1,
        },
      ];
    }
    if (pathname === '/login/oauth/access_token') {
      return [200, github.signIn.shift() ?? { error: 'authorization_pending' }];
    }
    return [200, ''];
  }

  if (pathname === '/user') return [200, { login: 'octocat', id: 1, avatar_url: '' }];
  if (pathname.startsWith('/user/')) {
    const names = github.account[pathname.split('/')[2]] ?? [];
    return [200, names.map(createRepository)];
  }
  if (pathname.startsWith('/search/')) return [200, { items: [] }];

  const [, repo, kind] = pathname.match(/^\/repos\/([^/]+\/[^/]+)(?:\/(.+))?$/) ?? [];
  if (!repo) return [200, []];
  if (github.missing.includes(repo)) return [404, { message: 'Not Found' }];
  if (kind === 'releases/latest') {
    const latest = github.items[repo]?.releases?.[0];
    return latest ? [200, latest] : [404, { message: 'Not Found' }];
  }
  if (kind) return [200, github.items[repo]?.[kind] ?? []];
  return [200, createRepository(repo)];
}

function createRepository(fullName) {
  const [login, name] = fullName.split('/');
  return {
    full_name: fullName,
    name,
    owner: { login },
    description: `About ${fullName}`,
    language: 'JavaScript',
    stargazers_count: 1234,
    forks_count: 5,
    updated_at: minutesAgo(60),
    private: false,
    html_url: `https://github.com/${fullName}`,
  };
}

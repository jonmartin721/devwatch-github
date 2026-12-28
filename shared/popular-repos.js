import { createHeaders } from './github-api.js';
import { normalizeGitHubRepo } from './github-repo-sources.js';
import { getAccessToken } from './storage-helpers.js';

const REQUEST_TIMEOUT_MS = 10000;

// For when GitHub can't be reached, or doesn't find enough
const KNOWN_REPOS = [
  {
    fullName: 'microsoft/vscode',
    description: 'Visual Studio Code - lightweight but powerful source code editor',
    language: 'TypeScript',
    stars: 150000,
  },
  {
    fullName: 'facebook/react',
    description: 'A declarative, efficient, and flexible JavaScript library for building user interfaces',
    language: 'JavaScript',
    stars: 220000,
  },
  {
    fullName: 'vercel/next.js',
    description: 'The React framework for the web',
    language: 'TypeScript',
    stars: 130000,
  },
  {
    fullName: 'microsoft/TypeScript',
    description: 'TypeScript is a superset of JavaScript that compiles to clean JavaScript output',
    language: 'TypeScript',
    stars: 100000,
  },
  {
    fullName: 'home-assistant/core',
    description: 'Open source home automation that puts local control and privacy first',
    language: 'Python',
    stars: 80000,
  },
  {
    fullName: 'supabase/supabase',
    description: 'The open source Firebase alternative',
    language: 'TypeScript',
    stars: 90000,
  },
];

// Lists and study guides have many stars, but nothing to watch
const NOT_A_PROJECT = [
  /(^|\/)awesome([-/]|$)/i,
  /roadmap/i,
  /interview/i,
  /\bbook(s)?\b/i,
  /primer/i,
  /curriculum/i,
  /collection/i,
  /resources/i,
  /system[\s-]?design/i,
  /free[-\s]?programming/i,
  /build[-\s]?your[-\s]?own/i,
];

function isProject({ full_name: fullName, description, language }) {
  return (
    Boolean(language) &&
    language !== 'Markdown' &&
    !NOT_A_PROJECT.some((pattern) => pattern.test(`${fullName} ${description ?? ''}`))
  );
}

async function findPopularRepos() {
  const token = await getAccessToken();
  const lastYear = new Date();
  lastYear.setFullYear(lastYear.getFullYear() - 1);

  const url = new URL('https://api.github.com/search/repositories');
  url.search = new URLSearchParams({
    q: `stars:>15000 archived:false fork:false is:public pushed:>${lastYear.toISOString().slice(0, 10)}`,
    sort: 'stars',
    order: 'desc',
    per_page: '24',
  }).toString();

  const response = await fetch(url.href, {
    headers: token ? createHeaders(token) : { Accept: 'application/vnd.github.v3+json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const { items = [] } = await response.json();
  return items.filter(isProject).map(normalizeGitHubRepo);
}

/**
 * Popular repositories to suggest, the best ones first
 * @returns {Promise<Array<{fullName: string, description: string, language: string, stars: number}>>}
 */
export async function getPopularRepos() {
  const found = await findPopularRepos().catch(() => []);
  const names = new Set(found.map(({ fullName }) => fullName));

  return [...found, ...KNOWN_REPOS.filter(({ fullName }) => !names.has(fullName))];
}

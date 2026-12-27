import { describe, test, expect, vi } from 'vitest';

import {
  byId,
  change,
  getNames,
  getToasts,
  isHidden,
  openSettings,
  watch,
} from '../../support/settings-page.js';
import { settle } from '../../support/settle.js';

const session = { accessToken: 'gho_test', username: 'octocat', scopes: ['read:user'] };
const createRepo = (fullName, extra = {}) => ({
  full_name: fullName,
  description: `About ${fullName}`,
  language: 'Go',
  stargazers_count: 5,
  updated_at: new Date().toISOString(),
  ...extra,
});
const answerWith = (...repos) => [['/user/starred', { body: repos }]];

const isOpen = () => byId('importModal').classList.contains('show');
const getCards = () => [...byId('importReposContainer').querySelectorAll('.repo-item')];
const getCardNames = () => getCards().map((card) => card.querySelector('.repo-name').textContent);
const getCard = (fullName) => getCards()[getCardNames().indexOf(fullName)];
const getSelected = () => [byId('selectedCount').textContent, byId('confirmImportBtn').disabled];
const press = (key, options = {}, target = document.activeElement) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event;
};

async function openImport({ button = 'importStarredBtn', ...options } = {}) {
  const storage = await openSettings({ session, ...options });
  byId(button).focus();
  byId(button).click();
  await vi.waitFor(() => expect(isOpen()).toBe(true));
  await vi.waitFor(() => expect(isHidden('importLoadingState')).toBe(true));
  return storage;
}

describe('importing repositories', () => {
  test.each([
    ['importMineBtn', 'Import My Repositories', '/user/repos?type=all&sort=updated&per_page=100&page=1'],
    ['importWatchedBtn', 'Import Watched Repositories', '/user/subscriptions?per_page=100&page=1'],
    ['importStarredBtn', 'Import Starred Repositories', '/user/starred?per_page=100&page=1'],
    [
      'importParticipatingBtn',
      'Import Participating Repositories',
      '/user/repos?affiliation=collaborator%2Corganization_member&sort=pushed&per_page=100&page=1',
    ],
  ])('%s asks GitHub for those', async (button, title, path) => {
    await openImport({ button });

    expect(byId('importModalTitle').textContent).toBe(title);
    const [url, { headers }] = fetch.mock.calls.at(-1);
    expect(url).toBe(`https://api.github.com${path}`);
    expect(headers.Authorization).toBe('Bearer gho_test');
    expect(byId('importReposContainer').textContent.trim()).toBe('No public repositories found.');
  });

  test('says which list is empty when private repositories are included', async () => {
    await openImport({ session: { ...session, scopes: ['repo', 'read:user'] } });

    expect(byId('importReposContainer').textContent.trim()).toBe('No starred repositories found.');
  });

  test('shows that it is loading, then every page of the list', async () => {
    let answerFirst;
    const next = { headers: { Link: '<https://api.github.com/user/starred?page=2>; rel="next"' } };
    await openSettings({
      session,
      github: [
        ['&page=1', () => new Promise((resolve) => (answerFirst = resolve))],
        ['&page=2', { body: [createRepo('octo/two')] }],
      ],
    });
    byId('importStarredBtn').click();
    await vi.waitFor(() => expect(answerFirst).toBeDefined());
    expect(isHidden('importLoadingState')).toBe(false);
    expect(isHidden('importReposList')).toBe(true);

    answerFirst({ body: [createRepo('octo/one')], ...next });
    await vi.waitFor(() => expect(getCardNames()).toEqual(['octo/one', 'octo/two']));
    expect(isHidden('importReposList')).toBe(false);
    expect(byId('importRepoCount').textContent).toBe('2');
  });

  test('describes them, with what GitHub sent as text', async () => {
    await openImport({
      github: answerWith(
        createRepo('octo/one', { description: '<b>"Bold"</b>', stargazers_count: 1200 }),
        createRepo('octo/two', { description: null, language: null, stargazers_count: 0 })
      ),
    });
    const describeCard = (card) => [
      card.querySelector('.repo-description').textContent,
      [...card.querySelectorAll('.meta-item')].map(({ textContent }) => textContent.trim()),
    ];

    expect(getCards().map(describeCard)).toEqual([
      ['<b>"Bold"</b>', ['Go', '1.2k', 'Updated today']],
      ['No description provided', ['0', 'Updated today']],
    ]);
  });

  test('adds the selected ones to what is on the list by then', async () => {
    const storage = await openImport({
      local: { watchedRepos: [watch('octo/old')] },
      github: answerWith(createRepo('octo/one', { description: `"It's" <b>` }), createRepo('octo/two')),
    });
    await storage.local.set({ watchedRepos: [watch('octo/old'), watch('octo/elsewhere')] });
    getCard('octo/one').click();
    byId('confirmImportBtn').click();
    expect(byId('confirmImportBtn').disabled).toBe(true);

    await vi.waitFor(() => expect(getToasts()).toEqual(['Repositories imported successfully']));
    const { watchedRepos } = storage.local.read();
    expect(getNames(watchedRepos)).toEqual(['octo/old', 'octo/elsewhere', 'octo/one']);
    expect(watchedRepos[2]).toMatchObject({ description: `"It's" <b>`, language: 'Go', stars: 5 });
    expect(isOpen()).toBe(false);
    expect(byId('repoList').textContent).toContain('octo/one');
  });

  test('puts the ones on the list last, and they cannot be selected', async () => {
    await openImport({
      local: { watchedRepos: [watch('Octo/One')] },
      github: answerWith(createRepo('octo/one'), createRepo('octo/two'), createRepo('octo/three')),
    });

    expect(getCardNames()).toEqual(['octo/two', 'octo/three', 'octo/one']);
    const card = getCard('octo/one');
    expect(card.textContent).toContain('Already added');
    expect(card.hasAttribute('tabindex')).toBe(false);
    card.click();
    expect(getSelected()).toEqual(['0', true]);
    change('selectAllImport', true);
    expect(getSelected()).toEqual(['2', false]);
    change('selectAllImport', false);
    expect(getSelected()).toEqual(['0', true]);
  });

  test('works with the keyboard', async () => {
    await openImport({ github: answerWith(createRepo('octo/one'), createRepo('octo/two')) });
    await vi.waitFor(() => expect(document.activeElement).toBe(byId('closeImportModal')));
    getCard('octo/one').focus();
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(getSelected()).toEqual(['1', false]);
    expect(press(' ').defaultPrevented).toBe(true);
    expect(getSelected()).toEqual(['0', true]);
    expect(press('a').defaultPrevented).toBe(false);
    expect(getSelected()).toEqual(['0', true]);

    // Tab stays inside the window. The import button is off, so Cancel is last.
    byId('cancelImportBtn').focus();
    expect(press('ArrowDown').defaultPrevented).toBe(false);
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(byId('closeImportModal'));
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(byId('cancelImportBtn'));
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);

    expect(press('Escape').defaultPrevented).toBe(true);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(byId('importStarredBtn'));
  });

  test.each([
    ['name', 'OCTO/T', ['octo/tool']],
    ['description', 'terminal', ['octo/tool']],
    ['language', 'rust', ['octo/tool']],
    ['nothing', 'zebra', []],
  ])('searches by %s', async (_name, query, found) => {
    const tool = createRepo('octo/tool', { description: 'For the Terminal', language: 'Rust' });
    await openImport({ github: answerWith(createRepo('octo/one'), tool) });
    expect(isHidden('importSearchClear')).toBe(true);
    change('importRepoSearch', query);

    expect(getCardNames()).toEqual(found);
    expect(byId('importRepoCount').textContent).toBe(String(found.length));
    expect(byId('importReposContainer').textContent.includes('No repositories found.')).toBe(!found.length);
    expect(isHidden('importSearchClear')).toBe(false);

    byId('importSearchClear').click();
    expect(getCardNames()).toEqual(['octo/one', 'octo/tool']);
    expect(isHidden('importSearchClear')).toBe(true);
    expect(document.activeElement).toBe(byId('importRepoSearch'));
  });

  test.each([
    ['the close button', () => byId('closeImportModal').click()],
    ['Cancel', () => byId('cancelImportBtn').click()],
    ['a click next to it', () => byId('importModal').click()],
  ])('starts over after %s', async (_name, close) => {
    const storage = await openImport({ github: answerWith(createRepo('octo/one')) });
    byId('importModal').querySelector('.modal-content').click();
    expect(isOpen()).toBe(true);
    change('importRepoSearch', 'one');
    change('selectAllImport', true);
    close();

    expect(isOpen()).toBe(false);
    expect(byId('importRepoSearch').value).toBe('');
    expect(byId('selectAllImport').checked).toBe(false);
    expect(getSelected()).toEqual(['0', true]);
    expect(storage.local.read().watchedRepos ?? []).toEqual([]);
  });

  test.each([
    [401, 'GitHub sign-in expired or was revoked'],
    [403, 'Rate limit exceeded or insufficient permissions'],
    [500, 'GitHub API error: 500'],
  ])('explains a %i answer', async (status, message) => {
    await openImport({ github: [['/user/starred', { status }]] });

    expect(byId('importErrorMessage').textContent).toBe(message);
    expect(isHidden('importErrorState')).toBe(false);
    expect(isHidden('importReposList')).toBe(true);
  });

  test('works again after an error', async () => {
    let answer = new Error('');
    await openImport({ github: [['/user/starred', () => answer]] });
    expect(byId('importErrorMessage').textContent).toBe('Failed to fetch repositories');
    byId('closeImportModal').click();

    let finish;
    answer = new Promise((resolve) => (finish = resolve));
    byId('importStarredBtn').click();
    await vi.waitFor(() => expect(isOpen()).toBe(true));
    expect(isHidden('importLoadingState')).toBe(false);
    expect(isHidden('importErrorState')).toBe(true);
    finish({ body: [createRepo('octo/one')] });
    await vi.waitFor(() => expect(getCardNames()).toEqual(['octo/one']));
    expect(isHidden('importLoadingState')).toBe(true);
  });

  test('stays closed when GitHub was disconnected on another page', async () => {
    const storage = await openSettings({ session });
    await storage.local.remove('githubAuthSession');
    fetch.mockClear();
    byId('importStarredBtn').click();
    await settle();

    expect(isOpen()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('adds none when they do not all fit', async () => {
    const full = Array.from({ length: 49 }, (_, index) => watch(`octo/repo${index}`));
    const storage = await openImport({
      local: { watchedRepos: full },
      github: answerWith(createRepo('octo/one'), createRepo('octo/two')),
    });
    change('selectAllImport', true);
    byId('confirmImportBtn').click();

    await vi.waitFor(() => expect(getToasts().join()).toContain('Select 1 or fewer repositories'));
    expect(storage.local.read().watchedRepos).toHaveLength(49);
    expect(isOpen()).toBe(true);
    expect(getSelected()).toEqual(['2', false]);
  });

  test('stays open when they cannot be saved', async () => {
    const storage = await openImport({ github: answerWith(createRepo('octo/one')) });
    storage.local.onSet = () => {
      throw new Error('disk error');
    };
    change('selectAllImport', true);
    byId('confirmImportBtn').click();

    await vi.waitFor(() => expect(getToasts()).toEqual(['Storage write failed: disk error']));
    expect(isOpen()).toBe(true);
    expect(getSelected()).toEqual(['1', false]);
  });
});

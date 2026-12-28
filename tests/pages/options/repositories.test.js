import { describe, test, expect, vi } from 'vitest';

import { getPopularRepos } from '../../../shared/popular-repos.js';
import { mockGitHub } from '../../support/fake-github.js';
import { byId, change, getNames, getToasts, isHidden, openSettings, watch } from '../../support/pages.js';
import { settle } from '../../support/settle.js';

const manyRepos = (count) => Array.from({ length: count }, (_, index) => watch(`octo/repo${index + 1}`));
const getRows = () => [...byId('repoList').querySelectorAll('.repo-item')];
const getListed = () => getRows().map((row) => row.querySelector('.link-btn').dataset.repo);
const getRow = (fullName) => getRows()[getListed().indexOf(fullName)];
const getWatched = (storage) => getNames(storage.local.read().watchedRepos);
const waitForMessage = (message) => vi.waitFor(() => expect(getToasts()).toContain(message));

async function add(text) {
  byId('repoInput').value = text;
  byId('addRepoBtn').click();
}

describe('adding a repository', () => {
  test('takes a link, saves it and empties the field for the next one', async () => {
    const storage = await openSettings();
    await add('https://github.com/octo/one');

    expect(byId('repoValidationStatus').className).toContain('checking');
    await waitForMessage('Added octo/one');
    expect(byId('repoValidationStatus').className).toContain('success');
    expect(getWatched(storage)).toEqual(['octo/one']);
    expect(storage.local.read().watchedRepos[0].addedAt).toEqual(expect.any(String));
    expect(getListed()).toEqual(['octo/one']);
    await vi.waitFor(() => expect(byId('repoInput').value).toBe(''));
    expect(byId('repoValidationStatus').className).not.toMatch(/checking|success|error/);
  });

  test('leaves the next name alone when it is typed right after adding one', async () => {
    await openSettings();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await add('octo/one');
    await waitForMessage('Added octo/one');

    byId('repoInput').value = 'octo/two';
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    expect(byId('repoInput').value).toBe('octo/two');
  });

  test('leaves the next name alone when it is typed during the lookup', async () => {
    await openSettings();
    await add('octo/one');
    byId('repoInput').value = 'octo/two';

    await waitForMessage('Added octo/one');
    expect(byId('repoInput').value).toBe('octo/two');
    expect(byId('repoValidationStatus').className).not.toContain('checking');
  });

  test('works with Enter, and does nothing without a name', async () => {
    const storage = await openSettings();
    const press = (key) => byId('repoInput').dispatchEvent(new KeyboardEvent('keypress', { key }));
    const isChecking = () => byId('repoValidationStatus').classList.contains('checking');
    byId('repoInput').value = '  ';
    press('Enter');
    expect(isChecking()).toBe(false);
    byId('repoInput').value = 'octo/one';
    press('a');
    expect(isChecking()).toBe(false);

    press('Enter');
    await vi.waitFor(() => expect(getWatched(storage)).toEqual(['octo/one']));
  });

  test('shows the page of the list it is on', async () => {
    await openSettings({ local: { watchedRepos: manyRepos(10) } });
    await add('octo/new');

    await waitForMessage('Added octo/new');
    expect(getListed()).toEqual(['octo/new']);
    expect(byId('pageInfo').textContent).toBe('Page 2 of 2');
  });

  test('explains what is wrong until the next try', async () => {
    const storage = await openSettings({
      local: { watchedRepos: [watch('octo/one')] },
      github: [['/repos/octo/gone', { status: 404 }]],
    });
    await add('octo/gone');
    await vi.waitFor(() => expect(byId('repoError').textContent).toContain('not found'));
    expect(getToasts()).toContain(byId('repoError').textContent);
    expect(byId('repoInput').value).toBe('octo/gone');
    expect(byId('repoInput').classList.contains('error')).toBe(true);
    expect(byId('repoValidationStatus').className).toContain('error');
    await vi.waitFor(() => expect(byId('repoInput').classList.contains('error')).toBe(false));

    await add('octo/one');
    expect(byId('repoError').textContent).toBe('');
    await vi.waitFor(() => expect(byId('repoError').textContent).toContain('already'));
    expect(getWatched(storage)).toEqual(['octo/one']);
  });

  test('keeps a repository that another page added after this one opened', async () => {
    const storage = await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    await storage.local.set({ watchedRepos: [watch('octo/one'), watch('octo/elsewhere')] });
    await vi.waitFor(() => expect(getListed()).toEqual(['octo/one', 'octo/elsewhere']));
    await add('octo/two');

    await waitForMessage('Added octo/two');
    expect(getWatched(storage)).toEqual(['octo/one', 'octo/elsewhere', 'octo/two']);
  });

  test('says so when another page adds the same one during the lookup', async () => {
    const storage = await openSettings();
    mockGitHub([
      [
        '/repos/octo/one',
        async () => {
          await storage.local.set({ watchedRepos: [watch('octo/one')] });
          return { body: { full_name: 'octo/one', name: 'one', owner: { login: 'octo' } } };
        },
      ],
    ]);
    await add('octo/one');

    await waitForMessage('octo/one is already on your list');
    expect(getWatched(storage)).toEqual(['octo/one']);
  });

  test('says so when the list is full', async () => {
    const storage = await openSettings({ local: { watchedRepos: manyRepos(50) } });
    await add('octo/new');

    await vi.waitFor(() => expect(byId('repoError').textContent).toContain('Maximum of 50 repositories'));
    expect(getWatched(storage)).toHaveLength(50);
  });

  test('says so when it cannot be saved', async () => {
    allowUnexpectedConsole('error');
    const storage = await openSettings();
    storage.local.onSet = () => {
      throw new Error('disk error');
    };
    await add('octo/one');

    await vi.waitFor(() =>
      expect(byId('repoError').textContent).toBe('Failed to add repository. Please try again.')
    );
  });

  test('is ready to type when the popup asked to add one', async () => {
    await openSettings({ address: '#repositories' });
    expect(document.activeElement).toBe(document.body);

    await openSettings({ address: '?showAdd=true#repositories' });

    await vi.waitFor(() => expect(document.activeElement).toBe(byId('repoInput')));
  });
});

describe('removing a repository', () => {
  test('takes its activity with it, and nothing else', async () => {
    const storage = await openSettings({
      local: {
        watchedRepos: [watch('octo/one'), watch('octo/two')],
        activities: [
          { id: 'a', repo: 'octo/one', type: 'pr' },
          { id: 'b', repo: 'octo/two', type: 'pr' },
        ],
        readItems: ['a', 'b'],
      },
    });
    getRow('octo/one').querySelector('.remove-btn').click();

    await waitForMessage('Removed octo/one');
    expect(getListed()).toEqual(['octo/two']);
    expect(getWatched(storage)).toEqual(['octo/two']);
    await vi.waitFor(() =>
      expect(storage.local.read()).toMatchObject({ activities: [{ id: 'b' }], readItems: ['b'] })
    );
  });

  test('goes back a page when the last one is empty', async () => {
    await openSettings({ local: { watchedRepos: manyRepos(11) } });
    byId('nextPage').click();
    getRow('octo/repo11').querySelector('.remove-btn').click();

    await vi.waitFor(() => expect(getListed()).toHaveLength(10));
    expect(isHidden('paginationControls')).toBe(true);
  });

  test('keeps showing one that could not be removed', async () => {
    allowUnexpectedConsole('error');
    const storage = await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    storage.local.onSet = () => {
      throw new Error('disk error');
    };
    getRow('octo/one').querySelector('.remove-btn').click();

    await waitForMessage('Failed to remove octo/one');
    expect(getListed()).toEqual(['octo/one']);
  });

  test('works when its activity cannot be cleaned up', async () => {
    allowUnexpectedConsole('error');
    const storage = await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    chrome.runtime.sendMessage.mockRejectedValue(new Error('no service worker'));
    getRow('octo/one').querySelector('.remove-btn').click();

    await waitForMessage('Removed octo/one');
    expect(getWatched(storage)).toEqual([]);
  });
});

describe('the list', () => {
  const details = {
    description: 'A <b>tool</b>',
    language: 'Rust & C',
    stars: 12345,
    latestRelease: { version: 'v1 <i>' },
    updatedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
  };

  test('says how to start when it is empty', async () => {
    await openSettings();

    expect(byId('repoList').textContent).toContain('No repositories yet');
    expect(byId('repoCountBadge').textContent).toBe('0');
    expect(byId('hidePinnedToggleBtn2').hidden).toBe(true);
    expect(isHidden('paginationControls')).toBe(true);
  });

  test('describes a repository, with what GitHub sent as text', async () => {
    await openSettings({ local: { watchedRepos: [watch('octo/one', details), watch('octo/two')] } });
    const [one, two] = getRows();

    expect(one.querySelector('.repo-description').textContent).toBe('A <b>tool</b>');
    const facts = [...one.querySelectorAll('.meta-item')].map(({ textContent }) => textContent.trim());
    expect(facts).toEqual(['Rust & C', '12.3k', 'Latest: v1 <i>', 'Updated 3 days ago']);
    expect(two.querySelector('.repo-description').textContent).toBe('No description provided');
    expect(two.querySelector('.repo-meta').textContent.trim()).toBe('0');
    expect(byId('repoCountBadge').textContent).toBe('2');
    expect(byId('hidePinnedToggleBtn2').hidden).toBe(false);
  });

  test.each([
    [999, '999'],
    [1000, '1k'],
    [1500, '1.5k'],
    [2000000, '2M'],
  ])('shows %i stars as %s', async (stars, text) => {
    await openSettings({ local: { watchedRepos: [watch('octo/one', { stars })] } });

    expect(getRows()[0].querySelector('.repo-meta').textContent.trim()).toBe(text);
  });

  test('opens a repository on GitHub', async () => {
    await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    getRow('octo/one').querySelector('.link-btn').click();

    await vi.waitFor(() =>
      expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://github.com/octo/one' })
    );
  });

  test('has pages of 10', async () => {
    await openSettings({ local: { watchedRepos: manyRepos(21) } });
    const getPage = () => [
      byId('pageInfo').textContent,
      getListed().length,
      byId('prevPage').disabled,
      byId('nextPage').disabled,
    ];

    expect(isHidden('paginationControls')).toBe(false);
    expect(getPage()).toEqual(['Page 1 of 3', 10, true, false]);
    byId('nextPage').click();
    expect(getPage()).toEqual(['Page 2 of 3', 10, false, false]);
    expect(getListed()[0]).toBe('octo/repo11');
    byId('nextPage').click();
    expect(getPage()).toEqual(['Page 3 of 3', 1, false, true]);
    byId('prevPage').click();
    expect(getPage()).toEqual(['Page 2 of 3', 10, false, false]);
  });

  test.each([
    ['name', 'OCTO/REPO12', ['octo/repo12']],
    ['description', 'terminal', ['octo/tool']],
    ['language', 'rust', ['octo/tool']],
    ['nothing', 'zebra', []],
  ])('searches by %s', async (_name, query, found) => {
    const tool = watch('octo/tool', { description: 'For the Terminal', language: 'Rust' });
    await openSettings({ local: { watchedRepos: [...manyRepos(12), tool] } });
    byId('nextPage').click();
    expect(isHidden('repoSearchClear')).toBe(true);
    change('repoSearch', query);

    expect(getListed()).toEqual(found);
    expect(byId('repoList').textContent.includes('No matching repositories')).toBe(found.length === 0);
    expect(isHidden('paginationControls')).toBe(true);
    expect(isHidden('repoSearchClear')).toBe(false);

    byId('repoSearchClear').click();
    expect(byId('repoSearch').value).toBe('');
    expect(isHidden('repoSearchClear')).toBe(true);
    expect(document.activeElement).toBe(byId('repoSearch'));
    expect(byId('pageInfo').textContent).toBe('Page 1 of 2');
  });

  test.each([
    [
      'stays on the button after pinning',
      'pin-btn',
      'octo/repo3',
      ['octo/repo3', 'octo/repo1', 'octo/repo2'],
    ],
    [
      'goes to the next repository after removing one',
      'remove-btn',
      'octo/repo3',
      ['octo/repo1', 'octo/repo3'],
    ],
  ])('the keyboard focus %s', async (_what, kind, focused, listed) => {
    await openSettings({ local: { watchedRepos: manyRepos(3) } });
    const button = getRow(kind === 'pin-btn' ? 'octo/repo3' : 'octo/repo2').querySelector(`.${kind}`);
    button.focus();
    button.click();

    await vi.waitFor(() => expect(getListed()).toEqual(listed));
    expect(document.activeElement).toBe(getRow(focused).querySelector(`.${kind}`));
  });

  test('can leave out pinned repositories', async () => {
    await openSettings({
      local: { watchedRepos: manyRepos(12) },
      sync: { pinnedRepos: ['octo/repo12'] },
    });
    expect(getListed()[0]).toBe('octo/repo12');

    byId('nextPage').click();
    byId('hidePinnedToggleBtn2').click();
    expect(byId('hidePinnedToggleBtn2').classList.contains('active')).toBe(true);
    expect(byId('pageInfo').textContent).toBe('Page 1 of 2');
    expect(getListed()[0]).toBe('octo/repo1');
    byId('nextPage').click();
    expect(getListed()).toEqual(['octo/repo11']);
    byId('hidePinnedToggleBtn2').click();
    expect(getListed()[0]).toBe('octo/repo12');
  });

  test('follows changes made elsewhere', async () => {
    const storage = await openSettings({ local: { watchedRepos: manyRepos(2) } });
    await storage.local.set({ watchedRepos: manyRepos(3) });
    await vi.waitFor(() => expect(getListed()).toHaveLength(3));

    await storage.sync.set({ pinnedRepos: ['octo/repo3'] });
    await vi.waitFor(() => expect(getListed()[0]).toBe('octo/repo3'));
    await storage.sync.set({ mutedRepos: ['octo/repo1'] });
    await vi.waitFor(() => expect(getRow('octo/repo1').classList.contains('muted')).toBe(true));
    expect(getListed()[0]).toBe('octo/repo3');
    await storage.sync.remove(['mutedRepos', 'pinnedRepos']);
    await vi.waitFor(() => expect(getListed()[0]).toBe('octo/repo1'));
    expect(getRow('octo/repo1').classList.contains('muted')).toBe(false);
  });
});

describe('muting and pinning', () => {
  test.each([
    ['mute-btn', 'mutedRepos', 'Mute and hide from feed', "Muted octo/two. It won't show in your feed."],
    ['pin-btn', 'pinnedRepos', 'Pin to top', 'Pinned octo/two to the top'],
  ])('%s turns on and off, and keeps what another page saved', async (button, key, label, message) => {
    const storage = await openSettings({ local: { watchedRepos: manyRepos(1).concat(watch('octo/two')) } });
    await storage.sync.set({ [key]: ['octo/elsewhere'] });
    const getButton = () => getRow('octo/two').querySelector(`.${button}`);
    expect(getButton().getAttribute('aria-label')).toBe(`${label}: octo/two`);

    getButton().click();
    await waitForMessage(message);
    expect(storage.sync.read()[key]).toEqual(['octo/elsewhere', 'octo/two']);
    expect(getButton().title).toMatch(/^Un/);

    getButton().click();
    await vi.waitFor(() => expect(getToasts().join()).toMatch(/Un(muted|pinned) octo\/two/));
    expect(storage.sync.read()[key]).toEqual(['octo/elsewhere']);
    expect(getButton().title).toBe(label);
  });

  test.each([
    ['mute-btn', 'mute'],
    ['pin-btn', 'pin'],
  ])('%s says so when it cannot be saved', async (button, verb) => {
    allowUnexpectedConsole('error');
    const storage = await openSettings({ local: { watchedRepos: [watch('octo/one')] } });
    storage.sync.onSet = () => {
      throw new Error('quota');
    };
    const { title } = getRow('octo/one').querySelector(`.${button}`);
    getRow('octo/one').querySelector(`.${button}`).click();

    await waitForMessage(`Failed to ${verb} octo/one`);
    expect(getRow('octo/one').querySelector(`.${button}`).title).toBe(title);
  });
});

describe('popular repositories', () => {
  const popular = (...names) => [
    '/search/repositories',
    {
      body: {
        items: names.map((name) => ({
          name,
          full_name: `octo/${name}`,
          owner: { login: 'octo' },
          description: `About ${name}`,
          stargazers_count: 5000,
          language: 'Go',
          updated_at: '2026-01-01T00:00:00Z',
        })),
      },
    },
  ];
  const getAddButtons = () => [...byId('popularReposList').querySelectorAll('.popular-repo-add-btn')];
  const getSuggested = () => getAddButtons().map(({ dataset }) => dataset.popularRepo);
  const isOpen = () => byId('popularReposPanel').classList.contains('show');

  test('load when they are opened, without the ones on the list', async () => {
    await openSettings({
      local: { watchedRepos: [watch('Octo/Two')] },
      github: [popular('one', 'two', 'three', 'four', 'five')],
    });
    const getSearches = () => fetch.mock.calls.filter(([url]) => url.includes('/search/'));
    expect(isOpen()).toBe(false);
    expect(getSearches()).toHaveLength(0);

    byId('togglePopularReposBtn').click();
    expect(isOpen()).toBe(true);
    expect(byId('togglePopularReposBtn').getAttribute('aria-expanded')).toBe('true');
    expect(byId('popularReposState').textContent).toBe('Loading popular repositories...');
    await vi.waitFor(() => expect(getSuggested()).toEqual(['octo/one', 'octo/three', 'octo/four']));
    expect(byId('popularReposList').textContent).toContain('About one');
    expect(isHidden('popularReposState')).toBe(true);
    expect(isHidden('popularReposList')).toBe(false);

    const searches = getSearches().length;
    byId('togglePopularReposBtn').click();
    expect(isOpen()).toBe(false);
    byId('togglePopularReposBtn').click();
    await settle();
    expect(getSearches()).toHaveLength(searches);
  });

  test('are added with one click, and make room for another', async () => {
    const storage = await openSettings({ github: [popular('one', 'two', 'three', 'four')] });
    byId('togglePopularReposBtn').click();
    await vi.waitFor(() => expect(getAddButtons()).toHaveLength(3));
    const [button] = getAddButtons();
    button.click();
    expect(button.disabled).toBe(true);

    await waitForMessage('Added octo/one');
    expect(getWatched(storage)).toEqual(['octo/one']);
    expect(getSuggested()).toEqual(['octo/two', 'octo/three', 'octo/four']);
  });

  test('can be tried again when one could not be added', async () => {
    await openSettings({
      github: [['/repos/octo/one', { status: 404 }], popular('one', 'two', 'three')],
    });
    byId('togglePopularReposBtn').click();
    await vi.waitFor(() => expect(getAddButtons()).toHaveLength(3));
    getAddButtons()[0].click();

    await vi.waitFor(() => expect(byId('repoError').textContent).toContain('not found'));
    expect(getAddButtons()[0].disabled).toBe(false);
  });

  test('says so when you watch all of them', async () => {
    const github = [popular('one')];
    mockGitHub(github);
    const watchedRepos = (await getPopularRepos()).map(({ fullName }) => watch(fullName));
    await openSettings({ local: { watchedRepos }, github });
    byId('togglePopularReposBtn').click();

    await vi.waitFor(() =>
      expect(byId('popularReposState').textContent).toBe('You already watch all of these.')
    );
    expect(isHidden('popularReposState')).toBe(false);
    expect(isHidden('popularReposList')).toBe(true);
  });
});

import { describe, test, expect, vi } from 'vitest';

import { byId, openSettings } from '../../support/settings-page.js';
import { settle } from '../../support/settle.js';

const getTab = (name) => byId(`tab-${name}`);
const getOpenPanels = () =>
  [...document.querySelectorAll('.tab-panel')].filter(({ hidden }) => !hidden).map(({ id }) => id);
const press = (key, target = document.activeElement) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

function expectOpen(name) {
  expect(getOpenPanels()).toEqual([`panel-${name}`]);
  const selected = [...document.querySelectorAll('[role="tab"][aria-selected="true"]')];
  expect(selected).toEqual([getTab(name)]);
  expect(selected[0].classList.contains('active')).toBe(true);
  const reachable = [...document.querySelectorAll('[role="tab"]')].filter(({ tabIndex }) => tabIndex === 0);
  expect(reachable).toEqual([getTab(name)]);
  expect(window.location.hash).toBe(`#${name}`);
}

describe('settings tabs', () => {
  test('start on repositories', async () => {
    await openSettings();

    expectOpen('repositories');
    expect(document.activeElement).toBe(document.body);
  });

  test('open the one in the address, and repositories when there is no such tab', async () => {
    await openSettings({ address: '#preferences' });
    expectOpen('preferences');

    await openSettings({ address: '#nothing' });
    expectOpen('repositories');
  });

  test('remember the last one', async () => {
    await openSettings();
    getTab('help').click();
    expectOpen('help');

    await openSettings({ keepsBrowserData: true });
    expectOpen('help');
  });

  test('work with the keyboard', async () => {
    await openSettings();
    getTab('repositories').focus();
    const steps = [
      ['ArrowDown', 'filters'],
      ['ArrowRight', 'preferences'],
      ['ArrowUp', 'filters'],
      ['ArrowLeft', 'repositories'],
      ['ArrowUp', 'help'],
      ['ArrowDown', 'repositories'],
      ['End', 'help'],
      ['Home', 'repositories'],
    ];
    steps.forEach(([key, name]) => {
      expect(press(key).defaultPrevented).toBe(true);
      expectOpen(name);
      expect(document.activeElement).toBe(getTab(name));
    });

    expect(press('a').defaultPrevented).toBe(false);
    expectOpen('repositories');
  });

  test('open from the links in the page', async () => {
    await openSettings();
    document.querySelector('.setup-inline-link').click();
    expectOpen('setup');
    expect(document.activeElement).toBe(getTab('setup'));

    document.querySelector('.setup-step[data-tab="filters"]').click();
    expectOpen('filters');
  });
});

describe('GitHub status', () => {
  const getStatus = () =>
    ['sidebarAuthAccount', 'sidebarAuthMeta', 'sidebarRateLimitValue', 'sidebarRateLimitMeta'].map(
      (id) => byId(id).textContent
    );
  const session = { accessToken: 'gho_test', username: 'octocat', scopes: ['read:user'] };
  const reset = new Date(2026, 0, 5, 14, 30).getTime();

  test('says who is connected and how many requests are left', async () => {
    await openSettings({ session, local: { rateLimit: { remaining: 4990, limit: 5000, reset } } });

    expect(getStatus()).toEqual([
      '@octocat',
      'Public repositories only',
      '4990 of 5000 requests left',
      'Resets Jan 5, 2:30 PM',
    ]);
  });

  test('says when private repositories are included', async () => {
    await openSettings({ session: { ...session, scopes: ['repo', 'read:user'] } });

    expect(getStatus()).toEqual(['@octocat', 'Private repositories included', '', '']);
  });

  test('is empty when nobody is connected', async () => {
    await openSettings({ local: { rateLimit: { remaining: 0, limit: 60, reset: 'soon' } } });

    expect(getStatus()).toEqual(['Not connected', '', '0 of 60 requests left', '']);
  });

  test('follows the checks while the page is open', async () => {
    const storage = await openSettings({ session });
    await storage.local.set({ rateLimit: { remaining: 12, limit: 5000 } });
    await vi.waitFor(() => expect(getStatus()[2]).toBe('12 of 5000 requests left'));

    await storage.local.set({ lastError: { message: 'Bad credentials', signInRejected: true } });
    await vi.waitFor(() => expect(getStatus()[1]).toBe('Reconnect GitHub in Setup'));

    await storage.local.remove(['rateLimit', 'lastError']);
    await vi.waitFor(() => expect(getStatus()).toEqual(['@octocat', 'Public repositories only', '', '']));
  });

  test('keeps the newest status when an older read finishes last', async () => {
    const storage = await openSettings();
    const read = storage.local.get.getMockImplementation();
    let finishFirst;
    storage.local.get.mockImplementation((keys, callback) => {
      if (finishFirst || !keys.includes('rateLimit')) {
        return read(keys, callback);
      }
      finishFirst = () => callback({ rateLimit: { remaining: 2, limit: 60 } });
    });
    await storage.local.set({ rateLimit: { remaining: 2, limit: 60 } });
    await storage.local.set({ rateLimit: { remaining: 1, limit: 60 } });
    await vi.waitFor(() => expect(getStatus()[2]).toBe('1 of 60 requests left'));

    finishFirst();
    await settle();
    expect(getStatus()[2]).toBe('1 of 60 requests left');
  });
});

describe('release notes', () => {
  const release = (extra) => [['/releases/latest', { body: { tag_name: 'v1.3.0', ...extra } }]];
  const getNotes = () => byId('changelogContent');
  const getVersion = () => byId('versionInfo').textContent;
  const waitForNotes = () =>
    vi.waitFor(() => expect(getNotes().querySelector('.changelog-footer')).not.toBeNull());

  test('show what the latest release has, by section', async () => {
    await openSettings({
      github: release({
        html_url: 'https://github.com/jonmartin721/devwatch-github/releases/tag/v1.3.0',
        body: [
          '# Changelog',
          '## v1.3.0',
          '## 1.3.0 - 2026-01-01',
          'Before the first section',
          '## [1.3.0]',
          '## Highlights ✨🎉',
          '  A **bold** move with `code`',
          '#not a heading',
          'C# 14 is fine',
          '###  Changelog page ',
          '- One [link](https://example.com/a?b=1&c=2)',
          '*  Two - and a half',
          '10. Ten',
          '### Empty',
        ].join('\r\n'),
      }),
    });
    await waitForNotes();

    expect([...getNotes().querySelectorAll('h3')].map(({ textContent }) => textContent)).toEqual([
      'Highlights',
      'Changelog page',
    ]);
    expect([...getNotes().querySelectorAll('li')].map(({ textContent }) => textContent)).toEqual([
      'One link',
      'Two - and a half',
      'Ten',
    ]);
    expect([...getNotes().querySelectorAll('p')].map(({ textContent }) => textContent.trim())).toEqual([
      'Before the first section',
      'A bold move with code',
      '#not a heading',
      'C# 14 is fine',
      'View on GitHub',
    ]);
    expect(getNotes().querySelector('strong').textContent).toBe('bold');
    expect(getNotes().querySelector('code').textContent).toBe('code');
    expect(getNotes().querySelector('li a').href).toBe('https://example.com/a?b=1&c=2');
    expect(getNotes().querySelector('.changelog-footer a').href).toBe(
      'https://github.com/jonmartin721/devwatch-github/releases/tag/v1.3.0'
    );
    expect(getVersion()).toBe('v1.3.0 installed');
  });

  test('need no heading', async () => {
    await openSettings({ github: release({ body: 'Small fixes\n\n- One' }) });
    await waitForNotes();

    expect(getNotes().querySelector('h3')).toBeNull();
    expect(getNotes().querySelector('p').textContent).toBe('Small fixes');
    expect(getNotes().querySelectorAll('ul')).toHaveLength(1);
    expect(getNotes().querySelector('li').textContent).toBe('One');
  });

  test('show what GitHub sent as text, and only link to GitHub', async () => {
    await openSettings({
      github: release({
        html_url: 'https://evil.example/',
        body: '<img src=x onerror=alert(1)> [bad](javascript:alert(1))',
      }),
    });
    await waitForNotes();

    expect(getNotes().querySelector('img')).toBeNull();
    expect(getNotes().textContent).toContain('<img src=x onerror=alert(1)> [bad](javascript:alert(1))');
    expect([...getNotes().querySelectorAll('a')].map(({ href }) => href)).toEqual([
      'https://github.com/jonmartin721/devwatch-github/releases',
    ]);
  });

  test('say so when there are none', async () => {
    await openSettings({ github: release({ tag_name: 'v1.4.0', body: null }) });
    await waitForNotes();

    expect(getNotes().textContent).toContain("Couldn't load release notes.");
    expect(getVersion()).toBe('v1.3.0 installed, v1.4.0 available');
  });

  const changelog =
    '# Changelog\n\n## [1.4.0]\n\n- Later\n\n## [1.3.0] - 2026-01-01\n\n### Added\n\n- Now\n\n## [1.2.0]\n\n- Before\n';

  test.each([
    ['answers with an error', { status: 500 }],
    ['cannot be reached', new Error('offline')],
  ])('come from the installed changelog when GitHub %s', async (_name, answer) => {
    allowUnexpectedConsole('error');
    await openSettings({
      github: [
        ['/releases/latest', answer],
        ['CHANGELOG.md', { text: changelog }],
      ],
    });
    await waitForNotes();

    expect(getVersion()).toBe('v1.3.0 installed');
    expect([...getNotes().querySelectorAll('li')].map(({ textContent }) => textContent)).toEqual(['Now']);
    expect(getNotes().querySelector('h3').textContent).toBe('Added');
  });

  test('say so when nothing can be loaded', async () => {
    allowUnexpectedConsole('error');
    await openSettings({
      github: [
        ['/releases/latest', new Error('offline')],
        ['CHANGELOG.md', new Error('missing')],
      ],
    });
    await waitForNotes();

    expect(getNotes().textContent).toContain("Couldn't load release notes.");
  });
});

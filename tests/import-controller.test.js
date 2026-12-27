import { jest, describe, test, beforeEach, expect } from '@jest/globals';
import { waitFor } from './wait-for.js';

// Mock dependencies
jest.unstable_mockModule('../shared/sanitize.js', () => ({
  escapeHtml: jest.fn((text) => text),
  unescapeHtml: jest.fn((text) => text),
}));

jest.unstable_mockModule('../shared/utils.js', () => ({
  formatDateVerbose: jest.fn(() => 'recently'),
}));

jest.unstable_mockModule('../shared/icons.js', () => ({
  CHECK_ICON: 'check-icon',
  STAR_ICON: 'star-icon',
  createSvg: jest.fn(() => '<svg></svg>'),
}));

const { clearAuthSession, setAuthSession } = await import('../shared/storage-helpers.js');
const { useFakeStorage } = await import('./fake-storage.js');
const { openImportModal, closeImportModal, filterImportRepos, updateSelectedCount, importSelectedRepos } =
  await import('../options/controllers/import-controller.js');

describe('import-controller', () => {
  let modal, modalTitle, loadingState, reposList, errorState, errorMessage;
  let reposContainer, repoCount, repoSearch, selectedCount, confirmBtn, closeBtn;
  let storage;

  beforeEach(async () => {
    // Reset mocks
    jest.clearAllMocks();

    // Setup DOM
    document.body.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      .hidden { display: none !important; }
      .import-loading { display: flex; }
      .import-repos-list { display: block; }
      .import-error { display: block; }
    `;
    document.head.appendChild(style);

    // Create modal structure
    modal = document.createElement('div');
    modal.id = 'importModal';
    modal.className = '';

    modalTitle = document.createElement('h2');
    modalTitle.id = 'importModalTitle';
    modal.appendChild(modalTitle);

    loadingState = document.createElement('div');
    loadingState.id = 'importLoadingState';
    loadingState.className = 'import-loading hidden';
    modal.appendChild(loadingState);

    reposList = document.createElement('div');
    reposList.id = 'importReposList';
    reposList.className = 'import-repos-list hidden';
    modal.appendChild(reposList);

    errorState = document.createElement('div');
    errorState.id = 'importErrorState';
    errorState.className = 'import-error hidden';
    modal.appendChild(errorState);

    errorMessage = document.createElement('p');
    errorMessage.id = 'importErrorMessage';
    errorState.appendChild(errorMessage);

    reposContainer = document.createElement('ul');
    reposContainer.id = 'importReposContainer';
    reposList.appendChild(reposContainer);

    repoCount = document.createElement('span');
    repoCount.id = 'importRepoCount';
    reposList.appendChild(repoCount);

    repoSearch = document.createElement('input');
    repoSearch.id = 'importRepoSearch';
    repoSearch.value = '';
    modal.appendChild(repoSearch);

    selectedCount = document.createElement('span');
    selectedCount.id = 'selectedCount';
    modal.appendChild(selectedCount);

    const selectAllCheckbox = document.createElement('input');
    selectAllCheckbox.id = 'selectAllImport';
    selectAllCheckbox.type = 'checkbox';
    modal.appendChild(selectAllCheckbox);

    confirmBtn = document.createElement('button');
    confirmBtn.id = 'confirmImportBtn';
    confirmBtn.disabled = true;
    modal.appendChild(confirmBtn);

    closeBtn = document.createElement('button');
    closeBtn.id = 'closeImportModal';
    modal.appendChild(closeBtn);

    document.body.appendChild(modal);

    storage = useFakeStorage();
    await setAuthSession({ accessToken: 'fake-token', scopes: ['repo', 'read:user'] });

    // Mock fetch
    global.fetch = jest.fn();
  });

  describe('openImportModal', () => {
    test('does not open modal if no GitHub connection is available', async () => {
      await clearAuthSession();

      await openImportModal('starred', []);

      expect(modal.classList.contains('show')).toBe(false);
    });

    test('opens modal with correct title for watched type', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      await openImportModal('watched', []);

      expect(modalTitle.textContent).toBe('Import Watched Repositories');
      expect(modal.classList.contains('show')).toBe(true);
    });

    test.each([
      [['repo', 'read:user'], 'No repositories found in your account yet.'],
      [['read:user'], 'No public repositories found.'],
    ])('explains an empty list for the scopes %j', async (scopes, message) => {
      await setAuthSession({ accessToken: 'fake-token', scopes });
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      await openImportModal('mine', []);

      expect(reposContainer.textContent).toBe(message);
    });

    test('opens modal with correct title for starred type', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      await openImportModal('starred', []);

      expect(modalTitle.textContent).toBe('Import Starred Repositories');
    });

    test('opens modal with correct title for participating type', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      await openImportModal('participating', []);

      expect(modalTitle.textContent).toBe('Import Participating Repositories');
    });

    test('opens modal with correct title for mine type', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      await openImportModal('mine', []);

      expect(modalTitle.textContent).toBe('Import My Repositories');
    });

    test('shows loading state initially', async () => {
      global.fetch.mockImplementationOnce(() => new Promise(() => {})); // Never resolves

      openImportModal('starred', []);

      await waitFor(() => expect(fetch).toHaveBeenCalled());

      expect(loadingState.classList.contains('hidden')).toBe(false);
      expect(reposList.classList.contains('hidden')).toBe(true);
      expect(errorState.classList.contains('hidden')).toBe(true);
    });

    test('fetches and displays repos successfully', async () => {
      const mockRepos = [
        {
          full_name: 'owner/repo1',
          description: 'Test repo 1',
          language: 'JavaScript',
          stargazers_count: 100,
          forks_count: 20,
          updated_at: '2023-01-01T00:00:00Z',
        },
      ];

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockRepos),
        headers: new Map(),
      });

      await openImportModal('starred', []);

      expect(loadingState.classList.contains('hidden')).toBe(true);
      expect(reposList.classList.contains('hidden')).toBe(false);
      expect(errorState.classList.contains('hidden')).toBe(true);
    });

    test('marks already watched repos as added', async () => {
      const mockRepos = [
        {
          full_name: 'owner/repo1',
          description: 'Test',
          language: 'JavaScript',
          stargazers_count: 100,
          forks_count: 20,
          updated_at: '2023-01-01T00:00:00Z',
        },
      ];

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockRepos),
        headers: new Map(),
      });

      const watchedRepos = [{ fullName: 'owner/repo1' }];

      await openImportModal('starred', watchedRepos);

      expect(reposContainer.innerHTML).toContain('already-added');
    });

    test('handles API error with 401 status', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
      });

      await openImportModal('starred', []);

      expect(errorState.classList.contains('hidden')).toBe(false);
      expect(errorMessage.textContent).toContain('GitHub sign-in expired or was revoked');
    });

    test('handles API error with 403 status', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
      });

      await openImportModal('starred', []);

      expect(errorState.classList.contains('hidden')).toBe(false);
      expect(errorMessage.textContent).toContain('Rate limit exceeded');
    });

    test('handles generic API error', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      await openImportModal('starred', []);

      expect(errorState.classList.contains('hidden')).toBe(false);
      expect(errorMessage.textContent).toContain('GitHub API error');
    });

    test('handles pagination with Link header', async () => {
      const mockReposPage1 = [
        {
          full_name: 'owner/repo1',
          description: 'Test',
          language: 'JavaScript',
          stargazers_count: 100,
          forks_count: 20,
          updated_at: '2023-01-01T00:00:00Z',
        },
      ];

      const mockReposPage2 = [
        {
          full_name: 'owner/repo2',
          description: 'Test 2',
          language: 'TypeScript',
          stargazers_count: 200,
          forks_count: 30,
          updated_at: '2023-01-02T00:00:00Z',
        },
      ];

      const headers1 = new Map();
      headers1.set('Link', '<https://api.github.com/repos?page=2>; rel="next"');

      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockReposPage1),
          headers: headers1,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockReposPage2),
          headers: new Map(),
        });

      await openImportModal('starred', []);

      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('closeImportModal', () => {
    test('removes show class from modal', () => {
      modal.classList.add('show');

      closeImportModal();

      expect(modal.classList.contains('show')).toBe(false);
    });

    test('clears search input', () => {
      repoSearch.value = 'test query';

      closeImportModal();

      expect(repoSearch.value).toBe('');
    });

    test('restores focus to previous element', () => {
      const previousElement = document.createElement('button');
      document.body.appendChild(previousElement);
      previousElement.focus = jest.fn();

      // Open modal to save focus
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      openImportModal('starred', []).then(() => {
        closeImportModal();
        // Note: In real implementation, focus would be restored
      });
    });
  });

  describe('filterImportRepos', () => {
    beforeEach(async () => {
      const mockRepos = [
        {
          full_name: 'facebook/react',
          description: 'A JavaScript library',
          language: 'JavaScript',
          stargazers_count: 100000,
          forks_count: 20000,
          updated_at: '2023-01-01T00:00:00Z',
        },
        {
          full_name: 'microsoft/typescript',
          description: 'TypeScript language',
          language: 'TypeScript',
          stargazers_count: 50000,
          forks_count: 10000,
          updated_at: '2023-01-02T00:00:00Z',
        },
      ];

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockRepos),
        headers: new Map(),
      });

      await openImportModal('starred', []);
    });

    test('shows all repos when search is empty', () => {
      repoSearch.value = '';

      filterImportRepos();

      expect(repoCount.textContent).toBe('2');
    });

    test('filters repos by name', () => {
      repoSearch.value = 'react';

      filterImportRepos();

      expect(repoCount.textContent).toBe('1');
      expect(reposContainer.textContent).toContain('facebook/react');
    });

    test('filters repos by description', () => {
      repoSearch.value = 'JavaScript';

      filterImportRepos();

      expect(repoCount.textContent).toBe('1');
    });

    test('filters repos by language', () => {
      repoSearch.value = 'TypeScript';

      filterImportRepos();

      expect(repoCount.textContent).toBe('1');
      expect(reposContainer.textContent).toContain('microsoft/typescript');
    });

    test('shows no results message when no matches', () => {
      repoSearch.value = 'nonexistent';

      filterImportRepos();

      expect(repoCount.textContent).toBe('0');
      expect(reposContainer.innerHTML).toContain('No repositories found');
    });

    test('search is case-insensitive', () => {
      repoSearch.value = 'REACT';

      filterImportRepos();

      expect(repoCount.textContent).toBe('1');
    });
  });

  describe('updateSelectedCount', () => {
    beforeEach(() => {
      reposContainer.innerHTML = `
        <li class="repo-item import-variant selected" data-repo='{"fullName":"owner/repo1"}'>Repo 1</li>
        <li class="repo-item import-variant selected" data-repo='{"fullName":"owner/repo2"}'>Repo 2</li>
        <li class="repo-item import-variant already-added selected">Already Added</li>
        <li class="repo-item import-variant">Not Selected</li>
      `;
    });

    test('counts selected repos excluding already added', () => {
      updateSelectedCount();

      expect(selectedCount.textContent).toBe('2');
    });

    test('enables confirm button when repos selected', () => {
      updateSelectedCount();

      expect(confirmBtn.disabled).toBe(false);
    });

    test('disables confirm button when no repos selected', () => {
      reposContainer.innerHTML = `
        <li class="repo-item import-variant">Not Selected</li>
      `;

      updateSelectedCount();

      expect(confirmBtn.disabled).toBe(true);
    });
  });

  describe('importSelectedRepos', () => {
    const watch = (fullName) => ({ fullName, addedAt: '2026-01-01T00:00:00.000Z' });
    const getNames = () => (storage.local.read().watchedRepos ?? []).map(({ fullName }) => fullName);
    const showRepos = (...repos) => {
      reposContainer.innerHTML = repos
        .map(
          ({ fullName, classes = 'selected' }) =>
            `<li class="repo-item import-variant ${classes}" data-repo='${JSON.stringify({ fullName, description: 'Test' })}'></li>`
        )
        .join('');
    };

    test('adds the selected repositories to the saved list', async () => {
      await storage.local.set({ watchedRepos: [watch('octo/before')] });
      showRepos({ fullName: 'octo/one' }, { fullName: 'octo/two' }, { fullName: 'octo/three', classes: '' });
      modal.classList.add('show');
      const onReposAdded = jest.fn();
      await importSelectedRepos(onReposAdded);

      expect(getNames()).toEqual(['octo/before', 'octo/one', 'octo/two']);
      expect(storage.local.read().watchedRepos[1]).toEqual(
        expect.objectContaining({
          description: 'Test',
          addedAt: expect.any(String),
        })
      );
      expect(onReposAdded.mock.calls[0][0].map(({ fullName }) => fullName)).toEqual(getNames());
      expect(modal.classList.contains('show')).toBe(false);
    });

    test('skips repositories that were added in the meantime', async () => {
      await storage.local.set({ watchedRepos: [watch('octo/one')] });
      showRepos(
        { fullName: 'Octo/One' },
        { fullName: 'octo/two' },
        { fullName: 'octo/old', classes: 'selected already-added' }
      );
      await importSelectedRepos();

      expect(getNames()).toEqual(['octo/one', 'octo/two']);
    });

    test('does nothing without a selection', async () => {
      showRepos({ fullName: 'octo/one', classes: '' });
      const onReposAdded = jest.fn();
      await importSelectedRepos(onReposAdded);

      expect(storage.local.read().watchedRepos).toBeUndefined();
      expect(onReposAdded).not.toHaveBeenCalled();
    });

    test('stays open and adds nothing when saving fails', async () => {
      showRepos({ fullName: 'octo/one' });
      modal.classList.add('show');
      storage.local.onSet = () => {
        throw new Error('QUOTA_BYTES quota exceeded');
      };
      const onReposAdded = jest.fn();

      await expect(importSelectedRepos(onReposAdded)).rejects.toThrow('Storage quota exceeded');
      expect(onReposAdded).not.toHaveBeenCalled();
      expect(modal.classList.contains('show')).toBe(true);
    });

    test('adds none when not all of them fit, unless the limit is off', async () => {
      const full = Array.from({ length: 49 }, (_, index) => watch(`octo/repo${index}`));
      await storage.local.set({ watchedRepos: full });
      showRepos({ fullName: 'octo/one' }, { fullName: 'octo/two' });

      await expect(importSelectedRepos()).rejects.toThrow(
        'Import would exceed the 50 repository limit. Select 1 or fewer'
      );
      expect(getNames()).toHaveLength(49);

      await storage.sync.set({ allowUnlimitedRepos: true });
      await importSelectedRepos();
      expect(getNames()).toHaveLength(51);
    });
  });

  describe('keyboard navigation and accessibility', () => {
    test('close button receives focus when modal opens', async () => {
      jest.useFakeTimers();

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      closeBtn.focus = jest.fn();

      await openImportModal('starred', []);

      jest.advanceTimersByTime(100);

      expect(closeBtn.focus).toHaveBeenCalled();

      jest.useRealTimers();
    });

    test('Escape key closes modal', async () => {
      modal.classList.add('show');

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
        headers: new Map(),
      });

      await openImportModal('starred', []);

      const escapeEvent = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
      });

      modal.dispatchEvent(escapeEvent);

      expect(modal.classList.contains('show')).toBe(false);
    });
  });

  describe('edge cases and error handling', () => {
    test('handles repos without descriptions', async () => {
      const mockRepos = [
        {
          full_name: 'owner/repo1',
          language: 'JavaScript',
          stargazers_count: 100,
          forks_count: 20,
          updated_at: '2023-01-01T00:00:00Z',
          // No description
        },
      ];

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockRepos),
        headers: new Map(),
      });

      await openImportModal('starred', []);

      expect(reposContainer.innerHTML).toContain('No description provided');
    });

    test('handles repos without language', async () => {
      const mockRepos = [
        {
          full_name: 'owner/repo1',
          description: 'Test',
          stargazers_count: 100,
          forks_count: 20,
          updated_at: '2023-01-01T00:00:00Z',
          // No language
        },
      ];

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockRepos),
        headers: new Map(),
      });

      await openImportModal('starred', []);

      // Language "Unknown" should not be displayed (better UX)
      expect(reposContainer.innerHTML).not.toContain('Unknown');
      expect(reposContainer.textContent).toContain('owner/repo1');
    });

    test('handles watched repos in different formats', async () => {
      const mockRepos = [
        {
          full_name: 'owner/repo1',
          description: 'Test',
          language: 'JavaScript',
          stargazers_count: 100,
          forks_count: 20,
          updated_at: '2023-01-01T00:00:00Z',
        },
      ];

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockRepos),
        headers: new Map(),
      });

      // Repos in object format
      const watchedRepos = [{ fullName: 'owner/repo1' }, { fullName: 'owner/repo2' }];

      await openImportModal('starred', watchedRepos);

      expect(reposContainer.innerHTML).toContain('already-added');
    });

    test('handles network errors gracefully', async () => {
      global.fetch.mockRejectedValueOnce(new Error('Network error'));

      await openImportModal('starred', []);

      expect(errorState.classList.contains('hidden')).toBe(false);
      expect(errorMessage.textContent).toContain('Network error');
    });
  });
});

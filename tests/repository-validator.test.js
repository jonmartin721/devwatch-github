import { jest, describe, test, beforeEach, expect } from '@jest/globals';

// Mock fetch
global.fetch = jest.fn();

// Import functions to test
import { isValidRepoFormat, validateRepository } from '../shared/repository-validator.js';

describe('repository-validator', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('isValidRepoFormat', () => {
    test('accepts valid repository format', () => {
      expect(isValidRepoFormat('facebook/react')).toBe(true);
      expect(isValidRepoFormat('microsoft/vscode')).toBe(true);
      expect(isValidRepoFormat('nodejs/node')).toBe(true);
      expect(isValidRepoFormat('user123/repo-name')).toBe(true);
    });

    test('rejects invalid formats', () => {
      expect(isValidRepoFormat('facebook')).toBe(false);
      expect(isValidRepoFormat('facebook/')).toBe(false);
      expect(isValidRepoFormat('/react')).toBe(false);
      expect(isValidRepoFormat('facebook/react/extra')).toBe(false);
      expect(isValidRepoFormat('')).toBe(false);
    });

    test('rejects names that would change the API address', () => {
      expect(isValidRepoFormat('../user')).toBe(false);
      expect(isValidRepoFormat('./repo')).toBe(false);
      expect(isValidRepoFormat('owner/..')).toBe(false);
      expect(isValidRepoFormat('owner/.')).toBe(false);
      expect(isValidRepoFormat('owner/.github')).toBe(true);
      expect(isValidRepoFormat('owner/..repo')).toBe(true);
    });

    test('rejects formats with invalid characters', () => {
      expect(isValidRepoFormat('face book/react')).toBe(false);
      expect(isValidRepoFormat('facebook/re act')).toBe(false);
      expect(isValidRepoFormat('facebook/re@ct')).toBe(false);
    });
  });

  describe('validateRepository', () => {
    test('validates successful repository', async () => {
      const mockRepoData = {
        full_name: 'facebook/react',
        name: 'react',
        description: 'A JavaScript library for building user interfaces',
        language: 'JavaScript',
        stargazers_count: 200000,
        forks_count: 40000,
        updated_at: '2025-01-15T10:00:00Z',
        private: false,
        archived: false,
      };

      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => mockRepoData,
        headers: new Map(),
      });

      const result = await validateRepository('facebook/react', 'test-token');

      expect(result.valid).toBe(true);
      expect(result.metadata).toEqual({
        fullName: 'facebook/react',
        name: 'react',
        description: 'A JavaScript library for building user interfaces',
        language: 'JavaScript',
        stars: 200000,
        forks: 40000,
        updatedAt: '2025-01-15T10:00:00Z',
        private: false,
        archived: false,
      });
    });

    test('returns error for invalid format', async () => {
      const result = await validateRepository('invalid-repo');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('Invalid repository format');
      expect(fetch).not.toHaveBeenCalled();
    });

    test('handles 404 not found', async () => {
      fetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      });

      const result = await validateRepository('nonexistent/repo');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('not found or access denied');
    });

    test.each([
      ['read:user', 'reconnect GitHub with private repositories included'],
      ['repo, read:user', 'not found or access denied'],
    ])('explains a 404 for a token with the scopes %s', async (scopes, message) => {
      fetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        headers: new Map([['X-OAuth-Scopes', scopes]]),
      });

      const result = await validateRepository('owner/private-repo', 'token');

      expect(result.valid).toBe(false);
      expect(result.error).toContain(message);
    });

    test('handles 403 rate limit exceeded', async () => {
      fetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        headers: {
          get: (header) => (header === 'X-RateLimit-Remaining' ? '0' : null),
        },
      });

      const result = await validateRepository('test/repo');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('rate limit exceeded');
    });

    test('handles 403 access denied (not rate limit)', async () => {
      fetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        headers: {
          get: () => null,
        },
      });

      const result = await validateRepository('test/repo');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('Access denied');
    });

    test('handles 401 authentication error', async () => {
      fetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      });

      const result = await validateRepository('test/repo');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('GitHub sign-in expired or was revoked');
    });

    test('handles unknown API errors', async () => {
      fetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      const result = await validateRepository('test/repo');

      expect(result.valid).toBe(false);
      expect(result.error).toContain('GitHub API error (500)');
    });

    test('handles network errors', async () => {
      fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const result = await validateRepository('test/repo');

      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });

    test('handles repository with no description', async () => {
      const mockRepoData = {
        full_name: 'test/repo',
        name: 'repo',
        description: null,
        language: null,
        stargazers_count: 0,
        forks_count: 0,
        updated_at: '2025-01-15T10:00:00Z',
        private: false,
        archived: false,
      };

      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => mockRepoData,
      });

      const result = await validateRepository('test/repo');

      expect(result.valid).toBe(true);
      expect(result.metadata.description).toBe('No description provided');
      expect(result.metadata.language).toBe('Unknown');
      expect(result.metadata.forks).toBe(0);
    });

    test('uses custom headers when token provided', async () => {
      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          full_name: 'test/repo',
          name: 'repo',
          stargazers_count: 0,
          private: false,
          archived: false,
        }),
      });

      await validateRepository('test/repo', 'my-token');

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/repos/test/repo'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: expect.stringContaining('my-token'),
          }),
        })
      );
    });

    test('uses unauthenticated headers when no token is provided', async () => {
      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          full_name: 'test/repo',
          name: 'repo',
          stargazers_count: 0,
          private: false,
          archived: false,
        }),
      });

      await validateRepository('test/repo');

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/repos/test/repo'),
        expect.objectContaining({
          headers: {
            Accept: 'application/vnd.github.v3+json',
          },
        })
      );
    });
  });
});

/**
 * Error handling tests
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { classifyError, getUserFriendlyError, showError, clearError } from '../../shared/error-handler.js';

// Mock DOM
document.body.innerHTML = `
  <div id="errorMessage" class="hidden"></div>
  <div id="statusMessage" class="hidden"></div>
`;

describe('Error Handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearError('errorMessage');
    clearError('statusMessage');
  });

  describe('classifyError', () => {
    test('classifies authentication errors', () => {
      expect(classifyError(new Error('Invalid token'))).toBe('auth');
      expect(classifyError('unauthorized', { status: 401 })).toBe('auth');
    });

    test('classifies rate limit errors', () => {
      expect(classifyError(new Error('rate limit exceeded'))).toBe('rate_limit');
      expect(
        classifyError(
          new Error('Anonymous GitHub access hit the rate limit or this repo requires GitHub sign-in.')
        )
      ).toBe('rate_limit');
      expect(classifyError('API rate limit', { status: 429 })).toBe('rate_limit');
    });

    test('classifies network errors', () => {
      expect(classifyError(new Error('fetch failed'))).toBe('network');
      expect(classifyError(new Error('network error'))).toBe('network');
    });

    test('classifies not found errors', () => {
      expect(classifyError(new Error('not found'))).toBe('not_found');
      expect(classifyError('Repository not found', { status: 404 })).toBe('not_found');
    });

    test('classifies permission errors', () => {
      expect(classifyError(new Error('permission denied'))).toBe('permission');
      expect(classifyError('Access denied', { status: 403 })).toBe('permission');
    });

    test('classifies validation errors', () => {
      expect(classifyError(new Error('validation failed'))).toBe('validation');
      expect(classifyError('Invalid input', { status: 422 })).toBe('validation');
    });

    test('classifies storage errors', () => {
      expect(classifyError(new Error('storage quota exceeded'))).toBe('storage');
      expect(classifyError(new Error('quota exceeded'))).toBe('storage');
    });

    test('classifies unknown errors', () => {
      expect(classifyError(new Error('random error'))).toBe('unknown');
      expect(classifyError('some weird error')).toBe('unknown');
    });
  });

  describe('getUserFriendlyError', () => {
    test('returns user-friendly authentication error', () => {
      const error = getUserFriendlyError(new Error('Invalid token'));

      expect(error.type).toBe('auth');
      expect(error.title).toBe('GitHub Sign-In Needed');
      expect(error.message).toContain('expired or was revoked');
    });

    test('returns user-friendly network error', () => {
      const error = getUserFriendlyError(new Error('fetch failed'));

      expect(error.type).toBe('network');
      expect(error.title).toBe('Network Error');
      expect(error.message).toContain('internet connection');
    });

    test('includes repository context when provided', () => {
      const error = getUserFriendlyError(new Error('not found'), null, { repo: 'facebook/react' });

      expect(error.message).toContain("repository 'facebook/react'");
    });

    test('includes action context when provided', () => {
      const error = getUserFriendlyError(new Error('rate limit exceeded'), null, {
        action: 'refresh activities',
      });

      expect(error.message).toContain('Failed to refresh activities');
    });

    test('includes rate limit reset time when available', () => {
      const futureTime = Math.floor(Date.now() / 1000) + 300; // 5 minutes from now
      const mockResponse = {
        headers: {
          get: vi.fn((header) => {
            if (header === 'X-RateLimit-Reset') return futureTime.toString();
            return null;
          }),
        },
      };

      const error = getUserFriendlyError(new Error('rate limit exceeded'), mockResponse);

      expect(error.message).toContain('approximately 5 minutes');
    });

    test('preserves technical error details', () => {
      const originalError = new Error('Technical details here');
      const error = getUserFriendlyError(originalError);

      expect(error.technical).toBe('Technical details here');
    });
  });

  describe('showError', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test('displays error message in element', () => {
      allowUnexpectedConsole('error');
      const error = new Error('Test error');
      showError('errorMessage', error);

      const element = document.getElementById('errorMessage');
      expect(element.classList.contains('hidden')).toBe(false);
      expect(element.innerHTML).toContain('Unexpected Error');
      expect(element.innerHTML).toContain('Something went wrong');
      // ARIA attributes are on the inner error-toast div, not the container
      expect(element.innerHTML).toContain('role="alert"');
      expect(element.innerHTML).toContain('aria-live="assertive"');
    });

    test('auto-hides after duration', () => {
      allowUnexpectedConsole('error');
      const error = new Error('Test error');
      showError('errorMessage', error, null, {}, 1000);

      const element = document.getElementById('errorMessage');
      expect(element.classList.contains('hidden')).toBe(false);

      vi.advanceTimersByTime(1000);
      expect(element.classList.contains('hidden')).toBe(true);
    });

    test('does not auto-hide if duration is 0', () => {
      allowUnexpectedConsole('error');
      const error = new Error('Test error');
      showError('errorMessage', error, null, {}, 0);

      const element = document.getElementById('errorMessage');
      expect(element.classList.contains('hidden')).toBe(false);

      vi.advanceTimersByTime(10000);
      expect(element.classList.contains('hidden')).toBe(false);
    });

    test('includes dismiss button', () => {
      allowUnexpectedConsole('error');
      const error = new Error('Invalid token');
      showError('errorMessage', error);

      const element = document.getElementById('errorMessage');
      expect(element.innerHTML).toContain('Dismiss');
      expect(element.innerHTML).toContain('error-dismiss');
      expect(element.innerHTML).toContain('error-actions');
    });

    test('logs technical details', () => {
      allowUnexpectedConsole('error');
      const error = new Error('Technical details');
      showError('errorMessage', error);

      expect(console.error).toHaveBeenCalledWith('[Error Details]', 'Technical details');
    });

    test('handles missing element', () => {
      expect(() => {
        showError('nonexistent', new Error('test'));
      }).not.toThrow();
    });
  });

  describe('clearError', () => {
    test('clears error message', () => {
      allowUnexpectedConsole('error');
      // First show an error
      showError('errorMessage', new Error('test'));
      let element = document.getElementById('errorMessage');
      expect(element.classList.contains('hidden')).toBe(false);

      // Then clear it
      clearError('errorMessage');
      element = document.getElementById('errorMessage');
      expect(element.classList.contains('hidden')).toBe(true);
      expect(element.innerHTML).toBe('');
      expect(element.hasAttribute('role')).toBe(false);
      expect(element.hasAttribute('aria-live')).toBe(false);
    });

    test('handles missing element', () => {
      expect(() => {
        clearError('nonexistent');
      }).not.toThrow();
    });
  });
});

export {};

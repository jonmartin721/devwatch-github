/**
 * Offline handling tests
 */

import { describe, test, expect, beforeEach, vi } from 'vitest';
import { isOffline, showOfflineStatus, setupOfflineListeners } from '../../shared/offline-manager.js';

// Mock DOM
document.body.innerHTML = `
  <div id="offlineStatus" class="hidden"></div>
  <div id="activityList">
    <div class="empty-state">
      <p>No recent activity</p>
    </div>
  </div>
`;

// Mock navigator
Object.defineProperty(navigator, 'onLine', {
  writable: true,
  value: true,
});

describe('Offline Manager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigator.onLine = true;
  });

  describe('isOffline', () => {
    test('returns true when navigator.onLine is false', () => {
      navigator.onLine = false;
      expect(isOffline()).toBe(true);
    });

    test('returns false when navigator.onLine is true', () => {
      navigator.onLine = true;
      expect(isOffline()).toBe(false);
    });
  });

  describe('showOfflineStatus', () => {
    test('shows offline status when offline', () => {
      navigator.onLine = false;
      showOfflineStatus('offlineStatus', true);

      const element = document.getElementById('offlineStatus');
      expect(element.classList.contains('hidden')).toBe(false);
      expect(element.innerHTML).toContain("You're offline");
      expect(element.classList.contains('offline-message')).toBe(true);
    });

    test('hides offline status when online', () => {
      navigator.onLine = true;
      showOfflineStatus('offlineStatus', false);

      const element = document.getElementById('offlineStatus');
      expect(element.classList.contains('hidden')).toBe(true);
      expect(element.classList.contains('offline-message')).toBe(false);
    });

    test('handles missing element', () => {
      expect(() => {
        showOfflineStatus('nonexistent', true);
      }).not.toThrow();
    });
  });

  describe('setupOfflineListeners', () => {
    test('setups event listeners for online/offline events', () => {
      const mockOnlineCallback = vi.fn();
      const mockOfflineCallback = vi.fn();

      setupOfflineListeners(mockOnlineCallback, mockOfflineCallback);

      // Simulate going offline
      const offlineEvent = new Event('offline');
      window.dispatchEvent(offlineEvent);
      expect(mockOfflineCallback).toHaveBeenCalled();

      // Simulate coming online
      const onlineEvent = new Event('online');
      window.dispatchEvent(onlineEvent);
      expect(mockOnlineCallback).toHaveBeenCalled();
    });

    test('works without callbacks', () => {
      expect(() => {
        setupOfflineListeners();
      }).not.toThrow();

      const offlineEvent = new Event('offline');
      window.dispatchEvent(offlineEvent);

      const onlineEvent = new Event('online');
      window.dispatchEvent(onlineEvent);
    });
  });
});

export {};

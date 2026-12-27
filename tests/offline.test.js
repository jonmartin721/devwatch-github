/**
 * Offline handling tests
 */

import { jest } from '@jest/globals';
import {
  isOffline,
  showOfflineStatus,
  setupOfflineListeners
} from '../shared/offline-manager.js';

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
  value: true
});

describe('Offline Manager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    navigator.onLine = true;
  });

  describe('isOffline', () => {
    it('should return true when navigator.onLine is false', () => {
      navigator.onLine = false;
      expect(isOffline()).toBe(true);
    });

    it('should return false when navigator.onLine is true', () => {
      navigator.onLine = true;
      expect(isOffline()).toBe(false);
    });
  });

  describe('showOfflineStatus', () => {
    it('should show offline status when offline', () => {
      navigator.onLine = false;
      showOfflineStatus('offlineStatus', true);

      const element = document.getElementById('offlineStatus');
      expect(element.classList.contains('hidden')).toBe(false);
      expect(element.innerHTML).toContain("You're offline");
      expect(element.classList.contains('offline-message')).toBe(true);
    });

    it('should hide offline status when online', () => {
      navigator.onLine = true;
      showOfflineStatus('offlineStatus', false);

      const element = document.getElementById('offlineStatus');
      expect(element.classList.contains('hidden')).toBe(true);
      expect(element.classList.contains('offline-message')).toBe(false);
    });

    it('should handle missing element gracefully', () => {
      expect(() => {
        showOfflineStatus('nonexistent', true);
      }).not.toThrow();
    });
  });

  describe('setupOfflineListeners', () => {
    it('should setup event listeners for online/offline events', () => {
      const mockOnlineCallback = jest.fn();
      const mockOfflineCallback = jest.fn();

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

    it('should work without callbacks', () => {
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

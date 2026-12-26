import { jest, describe, test, beforeEach, expect } from '@jest/globals';

// Mock NotificationManager
const mockNotifications = {
  success: jest.fn(),
  error: jest.fn(),
  info: jest.fn(),
  warning: jest.fn()
};

jest.unstable_mockModule('../shared/ui/notification-manager.js', () => ({
  NotificationManager: {
    getInstance: jest.fn(() => mockNotifications)
  }
}));

jest.unstable_mockModule('../shared/storage-helpers.js', () => ({
  getSettings: jest.fn(() => Promise.resolve({
    watchedRepos: [],
    mutedRepos: [],
    pinnedRepos: [],
    filters: { prs: true, issues: true, releases: true },
    notifications: { prs: true, issues: true, releases: true },
    theme: 'system',
    colorTheme: 'polar',
    checkInterval: 15,
    snoozeHours: 1,
    snoozedRepos: [],
    itemExpiryHours: null,
    markReadOnSnooze: false,
    allowUnlimitedRepos: false
  })),
  setWatchedRepos: jest.fn(() => Promise.resolve()),
  updateSettings: jest.fn(() => Promise.resolve())
}));

const { getSettings, setWatchedRepos, updateSettings } = await import('../shared/storage-helpers.js');
const { exportSettings, handleImportFile } = await import('../options/controllers/export-import-controller.js');

describe('export-import-controller', () => {
  beforeEach(() => {
    // Clear mocks individually instead of using jest.clearAllMocks()
    mockNotifications.success.mockClear();
    mockNotifications.error.mockClear();
    mockNotifications.info.mockClear();
    mockNotifications.warning.mockClear();
    getSettings.mockClear();
    setWatchedRepos.mockClear();
    updateSettings.mockClear();

    // Mock chrome.storage
    global.chrome = {
      storage: {
        sync: {
          get: jest.fn(),
          set: jest.fn(() => Promise.resolve())
        }
      },
      runtime: {
        sendMessage: jest.fn()
      }
    };

    // Mock URL.createObjectURL and revokeObjectURL
    global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = jest.fn();

    // Mock Blob
    global.Blob = jest.fn((content, options) => ({
      content,
      type: options.type
    }));

    // Reset document.body
    document.body.innerHTML = '';
  });
  describe('exportSettings', () => {
    test('exports all settings with default values', async () => {
      getSettings.mockResolvedValueOnce({
        watchedRepos: [],
        mutedRepos: [],
        pinnedRepos: [],
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: true, issues: true, releases: true },
        theme: 'system',
        colorTheme: 'polar',
        checkInterval: 15,
        snoozeHours: 1,
        snoozedRepos: [],
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false
      });

      await exportSettings();

      // Check that a blob was created
      expect(global.Blob).toHaveBeenCalled();
      expect(URL.createObjectURL).toHaveBeenCalled();
      expect(mockNotifications.success).toHaveBeenCalledWith('Settings exported successfully');
    });

    test('creates blob with correct content structure', async () => {
      const mockData = {
        watchedRepos: ['owner/repo1', 'owner/repo2'],
        mutedRepos: ['owner/muted'],
        pinnedRepos: ['owner/pinned'],
        filters: { prs: true, issues: false, releases: true },
        notifications: { prs: false, issues: true, releases: true },
        theme: 'dark',
        colorTheme: 'graphite',
        checkInterval: 30,
        snoozeHours: 2,
        snoozedRepos: ['owner/snoozed'],
        itemExpiryHours: 24,
        markReadOnSnooze: true,
        allowUnlimitedRepos: true
      };

      getSettings.mockResolvedValueOnce(mockData);

      await exportSettings();

      const blobCall = global.Blob.mock.calls[0];
      const jsonString = blobCall[0][0];
      const exportData = JSON.parse(jsonString);

      expect(exportData.version).toBe('1.0.0');
      expect(exportData.exportedAt).toBeDefined();
      expect(exportData.settings.watchedRepos).toEqual(['owner/repo1', 'owner/repo2']);
      expect(exportData.settings.theme).toBe('dark');
      expect(exportData.settings.checkInterval).toBe(30);
    });

    test('uses default values for missing settings', async () => {
      getSettings.mockResolvedValueOnce({
        watchedRepos: ['owner/repo1'],
        mutedRepos: [],
        pinnedRepos: [],
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: true, issues: true, releases: true },
        theme: 'system',
        colorTheme: 'polar',
        checkInterval: 15,
        snoozeHours: 1,
        snoozedRepos: [],
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false
      });

      await exportSettings();

      const blobCall = global.Blob.mock.calls[0];
      const jsonString = blobCall[0][0];
      const exportData = JSON.parse(jsonString);

      expect(exportData.settings.watchedRepos).toEqual(['owner/repo1']);
      expect(exportData.settings.mutedRepos).toEqual([]);
      expect(exportData.settings.filters).toEqual({ prs: true, issues: true, releases: true });
      expect(exportData.settings.theme).toBe('system');
      expect(exportData.settings.checkInterval).toBe(15);
      expect(exportData.settings.snoozeHours).toBe(1);
    });

    test('creates download link with current date', async () => {
      getSettings.mockResolvedValueOnce({
        watchedRepos: [],
        mutedRepos: [],
        pinnedRepos: [],
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: true, issues: true, releases: true },
        theme: 'system',
        colorTheme: 'polar',
        checkInterval: 15,
        snoozeHours: 1,
        snoozedRepos: [],
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false
      });

      const originalCreateElement = document.createElement.bind(document);
      let capturedLink;

      jest.spyOn(document, 'createElement').mockImplementation((tag) => {
        const element = originalCreateElement(tag);
        if (tag === 'a') {
          capturedLink = element;
        }
        return element;
      });

      const dateSpy = jest.spyOn(Date.prototype, 'toISOString')
        .mockReturnValue('2023-12-25T10:30:00.000Z');

      await exportSettings();

      expect(capturedLink.download).toContain('2023-12-25');

      dateSpy.mockRestore();
      document.createElement.mockRestore();
    });

    test('triggers download and cleans up', async () => {
      getSettings.mockResolvedValueOnce({
        watchedRepos: [],
        mutedRepos: [],
        pinnedRepos: [],
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: true, issues: true, releases: true },
        theme: 'system',
        colorTheme: 'polar',
        checkInterval: 15,
        snoozeHours: 1,
        snoozedRepos: [],
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false
      });

      const originalCreateElement = document.createElement.bind(document);
      let capturedLink;

      jest.spyOn(document, 'createElement').mockImplementation((tag) => {
        const element = originalCreateElement(tag);
        if (tag === 'a') {
          capturedLink = element;
          element.click = jest.fn();
        }
        return element;
      });

      await exportSettings();

      expect(capturedLink.click).toHaveBeenCalled();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

      document.createElement.mockRestore();
    });

    test('shows success notification', async () => {
      getSettings.mockResolvedValueOnce({
        watchedRepos: [],
        mutedRepos: [],
        pinnedRepos: [],
        filters: { prs: true, issues: true, releases: true },
        notifications: { prs: true, issues: true, releases: true },
        theme: 'system',
        colorTheme: 'polar',
        checkInterval: 15,
        snoozeHours: 1,
        snoozedRepos: [],
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false
      });

      await exportSettings();

      expect(mockNotifications.success).toHaveBeenCalledWith('Settings exported successfully');
    });

    test('handles export errors', async () => {
      allowUnexpectedConsole('error');
      getSettings.mockRejectedValueOnce(new Error('Storage error'));

      await exportSettings();

      expect(mockNotifications.error).toHaveBeenCalledWith('Failed to export settings');
    });

    test('handles JSON stringification errors', async () => {
      allowUnexpectedConsole('error');
      // Create a circular reference that JSON.stringify will fail on
      const circular = { a: 1 };
      circular.self = circular;

      getSettings.mockResolvedValueOnce({
        watchedRepos: [circular]
      });

      await exportSettings();

      expect(mockNotifications.error).toHaveBeenCalledWith('Failed to export settings');
    });
  });

  describe('handleImportFile', () => {
    let mockEvent;
    let mockFile;

    beforeEach(() => {
      mockFile = {
        text: jest.fn()
      };

      mockEvent = {
        target: {
          files: [mockFile],
          value: 'fake-file-path'
        }
      };

      global.confirm = jest.fn(() => true);
    });

    test('does nothing if no file selected', async () => {
      mockEvent.target.files = [];

      await handleImportFile(mockEvent);

      expect(mockFile.text).not.toHaveBeenCalled();
      expect(updateSettings).not.toHaveBeenCalled();
      expect(setWatchedRepos).not.toHaveBeenCalled();
    });

    test('imports valid settings file', async () => {
      const importData = {
        version: '1.0.0',
        exportedAt: '2023-12-25T10:00:00Z',
        settings: {
          watchedRepos: ['owner/repo1'],
          mutedRepos: ['owner/muted'],
          filters: { prs: true, issues: false, releases: true },
          theme: 'dark',
          checkInterval: 30
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(setWatchedRepos).toHaveBeenCalledWith(['owner/repo1']);
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          mutedRepos: ['owner/muted'],
          theme: 'dark',
          checkInterval: 30
        })
      );
    });

    test('shows confirmation dialog before importing', async () => {
      const importData = {
        settings: {
          watchedRepos: ['owner/repo1']
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(confirm).toHaveBeenCalledWith(
        expect.stringContaining('This will replace your current settings')
      );
    });

    test('cancels import if user declines confirmation', async () => {
      global.confirm = jest.fn(() => false);

      const importData = {
        settings: {
          watchedRepos: ['owner/repo1']
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(updateSettings).not.toHaveBeenCalled();
      expect(setWatchedRepos).not.toHaveBeenCalled();
      expect(mockNotifications.info).toHaveBeenCalledWith('Import cancelled');
      expect(mockEvent.target.value).toBe('');
    });

    test('uses default values for missing settings', async () => {
      const importData = {
        settings: {
          watchedRepos: ['owner/repo1']
          // Other settings missing
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(setWatchedRepos).toHaveBeenCalledWith(['owner/repo1']);
      const setCall = updateSettings.mock.calls[0][0];
      expect(setCall.mutedRepos).toEqual([]);
      expect(setCall.pinnedRepos).toEqual([]);
      expect(setCall.filters).toEqual({ prs: true, issues: true, releases: true });
      expect(setCall.theme).toBe('dark');
      expect(setCall.checkInterval).toBe(15);
    });

    test('skips invalid repository names and replaces invalid settings', async () => {
      mockFile.text.mockResolvedValueOnce(JSON.stringify({
        settings: {
          watchedRepos: ['owner/repo1', { fullName: 'owner/repo2' }, '../user', 'owner/..', 'owner/repo?x=1', null],
          checkInterval: 0.0001,
          theme: 'neon'
        }
      }));

      await handleImportFile(mockEvent);

      expect(setWatchedRepos).toHaveBeenCalledWith(['owner/repo1', { fullName: 'owner/repo2' }]);
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({ checkInterval: 15, theme: 'dark' }));
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'updateInterval', interval: 15 });
      expect(mockNotifications.warning).toHaveBeenCalledWith('Settings imported. Skipped 4 invalid repository names.');
    });

    test('sends message to update check interval', async () => {
      const importData = {
        settings: {
          watchedRepos: [],
          checkInterval: 60
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
        action: 'updateInterval',
        interval: 60
      });
    });

    test('calls loadSettingsCallback if provided', async () => {
      const loadSettingsCallback = jest.fn(() => Promise.resolve());

      const importData = {
        settings: {
          watchedRepos: []
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent, loadSettingsCallback);

      expect(setWatchedRepos).toHaveBeenCalledWith([]);
      expect(loadSettingsCallback).toHaveBeenCalled();
    });

    test('shows success notification and schedules page reload', async () => {
      allowUnexpectedConsole('error');
      jest.useFakeTimers();

      const importData = {
        settings: {
          watchedRepos: []
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(mockNotifications.success).toHaveBeenCalledWith(
        expect.stringContaining('Settings imported successfully')
      );

      // Verify the reload timer fires without throwing
      await jest.advanceTimersByTimeAsync(1500);

      jest.useRealTimers();
    });

    test('handles invalid JSON', async () => {
      allowUnexpectedConsole('error');
      mockFile.text.mockResolvedValueOnce('invalid json');

      await handleImportFile(mockEvent);

      expect(mockNotifications.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to import settings')
      );
      expect(mockEvent.target.value).toBe('');
    });

    test('handles missing settings property', async () => {
      allowUnexpectedConsole('error');
      const importData = {
        version: '1.0.0'
        // Missing settings property
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(mockNotifications.error).toHaveBeenCalledWith(
        expect.stringContaining('Invalid settings file format')
      );
    });

    test('handles file read errors', async () => {
      allowUnexpectedConsole('error');
      mockFile.text.mockRejectedValueOnce(new Error('File read error'));

      await handleImportFile(mockEvent);

      expect(mockNotifications.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to import settings')
      );
      expect(mockEvent.target.value).toBe('');
    });

    test('handles storage errors', async () => {
      allowUnexpectedConsole('error');
      const importData = {
        settings: {
          watchedRepos: []
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));
      updateSettings.mockRejectedValueOnce(new Error('Storage error'));

      await handleImportFile(mockEvent);

      expect(mockNotifications.error).toHaveBeenCalled();
      expect(mockEvent.target.value).toBe('');
    });

    test('clears file input value after successful import', async () => {
      const importData = {
        settings: {
          watchedRepos: []
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(setWatchedRepos).toHaveBeenCalledWith([]);
      expect(mockEvent.target.value).toBe('');
    });

    test('clears file input value even after errors', async () => {
      allowUnexpectedConsole('error');
      mockFile.text.mockRejectedValueOnce(new Error('Test error'));

      await handleImportFile(mockEvent);

      expect(mockEvent.target.value).toBe('');
    });

    test('handles callback errors gracefully', async () => {
      allowUnexpectedConsole('error');
      const failingCallback = jest.fn(() => Promise.reject(new Error('Callback error')));

      const importData = {
        settings: {
          watchedRepos: []
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent, failingCallback);

      expect(mockNotifications.error).toHaveBeenCalled();
    });

    test('imports all settings properties correctly', async () => {
      const importData = {
        settings: {
          watchedRepos: ['owner/repo1', 'owner/repo2'],
          mutedRepos: ['owner/muted1'],
          pinnedRepos: ['owner/pinned1'],
          filters: { prs: false, issues: true, releases: false },
          notifications: { prs: true, issues: false, releases: true },
          theme: 'light',
          checkInterval: 30,
          snoozeHours: 4,
          snoozedRepos: [{ repo: 'owner/snoozed1', expiresAt: 1800000000000 }]
        }
      };

      mockFile.text.mockResolvedValueOnce(JSON.stringify(importData));

      await handleImportFile(mockEvent);

      expect(setWatchedRepos).toHaveBeenCalledWith(['owner/repo1', 'owner/repo2']);
      expect(updateSettings).toHaveBeenCalledWith(expect.objectContaining({
        mutedRepos: ['owner/muted1'],
        pinnedRepos: ['owner/pinned1'],
        filters: { prs: false, issues: true, releases: false },
        notifications: { prs: true, issues: false, releases: true },
        theme: 'light',
        checkInterval: 30,
        snoozeHours: 4,
        snoozedRepos: [{ repo: 'owner/snoozed1', expiresAt: 1800000000000 }]
      }));
    });
  });

  describe('integration scenarios', () => {
    test('exported settings can be reimported', async () => {
      // First, export settings
      const originalSettings = {
        watchedRepos: ['owner/repo1'],
        mutedRepos: ['owner/muted'],
        filters: { prs: true, issues: false, releases: true },
        theme: 'dark',
        colorTheme: 'polar',
        notifications: { prs: true, issues: true, releases: true },
        checkInterval: 30,
        snoozeHours: 1,
        snoozedRepos: [],
        pinnedRepos: [],
        itemExpiryHours: null,
        markReadOnSnooze: false,
        allowUnlimitedRepos: false
      };

      getSettings.mockResolvedValueOnce(originalSettings);

      await exportSettings();

      // Get the exported JSON
      const blobCall = global.Blob.mock.calls[0];
      const exportedJson = blobCall[0][0];

      // Now import it back
      const mockFile = {
        text: jest.fn(() => Promise.resolve(exportedJson))
      };

      const mockEvent = {
        target: {
          files: [mockFile],
          value: 'fake-path'
        }
      };

      global.confirm = jest.fn(() => true);

      await handleImportFile(mockEvent);

      // Verify the imported settings match the original
      const importedSettings = updateSettings.mock.calls[0][0];
      expect(setWatchedRepos).toHaveBeenCalledWith(originalSettings.watchedRepos);
      expect(importedSettings.mutedRepos).toEqual(originalSettings.mutedRepos);
      expect(importedSettings.theme).toBe(originalSettings.theme);
      expect(importedSettings.checkInterval).toBe(originalSettings.checkInterval);
    });
  });
});

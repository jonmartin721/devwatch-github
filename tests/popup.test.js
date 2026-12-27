import { jest, describe, test, beforeEach, expect } from '@jest/globals';

const { toggleSearch, toggleArchive } = await import('../popup/popup.js');
const { stateManager, useState } = await import('../shared/state-manager.js');

describe('Popup Main Functions', () => {
  beforeEach(() => {
    // Setup complete DOM structure for popup
    document.body.innerHTML = `
      <div id="searchBox" style="display: none;">
        <input id="searchInput" type="text" />
      </div>
      <button id="searchBtn"></button>
      <button id="archiveBtn"></button>
      <div id="activityList"></div>
      <div id="errorMessage"></div>
      <button class="filter-btn active" data-type="all">All</button>
    `;

    // Mock state manager
    global.stateManager = {
      initialize: jest.fn(() => Promise.resolve()),
      state: {
        allActivities: [],
        currentFilter: 'all',
        searchQuery: '',
        showArchive: false,
        readItems: [],
      },
    };

    // Mock Chrome APIs
    global.chrome = {
      storage: {
        local: {
          get: jest.fn(() => Promise.resolve({})),
          set: jest.fn(() => Promise.resolve()),
        },
        sync: {
          get: jest.fn(() => Promise.resolve({})),
          set: jest.fn(() => Promise.resolve()),
        },
      },
      runtime: {
        sendMessage: jest.fn(() => Promise.resolve()),
        openOptionsPage: jest.fn(),
      },
    };
  });

  describe('toggleSearch', () => {
    test('shows search box when hidden', () => {
      const searchBox = document.getElementById('searchBox');
      const searchBtn = document.getElementById('searchBtn');

      searchBox.classList.add('hidden');

      toggleSearch();

      expect(searchBox.classList.contains('hidden')).toBe(false);
      expect(searchBtn.classList.contains('active')).toBe(true);
    });

    test('hides search box when visible', () => {
      const searchBox = document.getElementById('searchBox');
      const searchBtn = document.getElementById('searchBtn');
      const searchInput = document.getElementById('searchInput');

      searchBox.classList.remove('hidden');
      searchBtn.classList.add('active');
      searchInput.value = 'test query';

      toggleSearch();

      expect(searchBox.classList.contains('hidden')).toBe(true);
      expect(searchBtn.classList.contains('active')).toBe(false);
      expect(searchInput.value).toBe('');
    });

    test('focuses search input when showing', () => {
      const searchBox = document.getElementById('searchBox');
      const searchInput = document.getElementById('searchInput');
      searchInput.focus = jest.fn();

      searchBox.classList.add('hidden');

      toggleSearch();

      expect(searchInput.focus).toHaveBeenCalled();
    });
  });

  describe('toggleArchive', () => {
    test('switches between the feed and the archive', () => {
      stateManager.initialized = true;

      toggleArchive();
      expect(useState().showArchive).toBe(true);

      toggleArchive();
      expect(useState().showArchive).toBe(false);
    });
  });
});

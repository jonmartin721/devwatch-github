import { findAll, getInput } from '../../shared/dom.js';
import { getState, getVisibleActivities, onStateChange, setState } from '../state.js';

const ARROW_KEYS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

function updateFilters() {
  const activities = getVisibleActivities({ currentFilter: 'all' });

  findAll('.filter-btn').forEach((button) => {
    const { type } = button.dataset;
    const isActive = type === getState().currentFilter;
    const count = activities.filter((activity) => type === 'all' || activity.type === type).length;

    button.classList.toggle('active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
    button.querySelector('.filter-count').textContent = String(count);
  });
}

function setSearchOpen(isOpen) {
  const button = document.getElementById('searchBtn');
  const input = getInput('searchInput');

  document.getElementById('searchBox').classList.toggle('hidden', !isOpen);
  button.classList.toggle('active', isOpen);
  button.setAttribute('aria-expanded', String(isOpen));

  if (isOpen) {
    input.focus();
  } else {
    input.value = '';
    setState({ searchQuery: '' });
  }
}

function isSearchOpen() {
  return !document.getElementById('searchBox').classList.contains('hidden');
}

export function toggleSearch() {
  setSearchOpen(!isSearchOpen());
}

/** @returns {boolean} Whether it was open */
export function closeSearch() {
  const wasOpen = isSearchOpen();
  if (wasOpen) {
    setSearchOpen(false);
  }
  return wasOpen;
}

export function toggleArchive() {
  setState({ showArchive: !getState().showArchive });
}

/**
 * Sets up what decides which part of the feed is on screen
 */
export function setupFilters() {
  const input = getInput('searchInput');
  input.addEventListener('input', () => setState({ searchQuery: input.value }));
  document.getElementById('searchBtn').addEventListener('click', toggleSearch);

  const buttons = findAll('.filter-btn');
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => setState({ currentFilter: button.dataset.type }));
    button.addEventListener('keydown', (event) => {
      const step = ARROW_KEYS[event.key];
      if (step) {
        event.preventDefault();
        const next = buttons[(index + step + buttons.length) % buttons.length];
        next.focus();
        next.click();
      }
    });
  });

  onStateChange(updateFilters);
}

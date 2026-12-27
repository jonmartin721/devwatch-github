import { findAll } from '../../shared/dom.js';

const STORAGE_KEY = 'activeTab';
const DEFAULT_TAB = 'repositories';

function getNextIndex(key, index, count) {
  switch (key) {
    case 'ArrowUp':
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'ArrowDown':
    case 'ArrowRight':
      return (index + 1) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * Opens the tab in the address, or the one that was open last
 */
export function setupTabs() {
  const tabs = findAll('.tab-button');
  const panels = findAll('.tab-panel');
  const names = tabs.map((tab) => tab.dataset.tab);

  function openTab(name, { focusTab = false } = {}) {
    tabs.forEach((tab) => {
      const isActive = tab.dataset.tab === name;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
      tab.tabIndex = isActive ? 0 : -1;
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.tab !== name;
    });

    localStorage.setItem(STORAGE_KEY, name);
    // Changes the address without scrolling
    history.replaceState(null, '', `#${name}`);

    if (focusTab) {
      tabs[names.indexOf(name)].focus();
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => openTab(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => {
      const nextIndex = getNextIndex(event.key, index, tabs.length);
      if (nextIndex !== null) {
        event.preventDefault();
        openTab(names[nextIndex], { focusTab: true });
      }
    });
  });

  findAll('a[data-tab]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      openTab(link.dataset.tab, { focusTab: true });
    });
  });

  const requestedTab = window.location.hash.slice(1) || localStorage.getItem(STORAGE_KEY);
  openTab(names.includes(requestedTab) ? requestedTab : DEFAULT_TAB);
}

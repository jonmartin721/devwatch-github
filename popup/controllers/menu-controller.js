import { getButton } from '../../shared/dom.js';

function getMenuParts() {
  return {
    button: document.getElementById('menuBtn'),
    menu: document.getElementById('moreMenu'),
  };
}

function getMenuItems(menu) {
  return [...menu.querySelectorAll('[role="menuitem"]')].filter(
    (item) => !item.disabled && !item.classList.contains('hidden')
  );
}

export function isMenuOpen() {
  const { menu } = getMenuParts();
  return Boolean(menu) && !menu.classList.contains('hidden');
}

export function openMenu() {
  const { button, menu } = getMenuParts();
  menu.classList.remove('hidden');
  button.setAttribute('aria-expanded', 'true');
  getMenuItems(menu)[0]?.focus();
}

/**
 * Closes the menu
 * @param {Object} [options] - Close options
 * @param {boolean} [options.returnFocus] - Move focus back to the menu button
 */
export function closeMenu({ returnFocus = false } = {}) {
  const { button, menu } = getMenuParts();
  if (!isMenuOpen()) return;

  menu.classList.add('hidden');
  button.setAttribute('aria-expanded', 'false');
  if (returnFocus) button.focus();
}

export function setupMenu() {
  const { button, menu } = getMenuParts();
  if (!button || !menu) return;

  button.addEventListener('click', () => {
    if (isMenuOpen()) {
      closeMenu();
    } else {
      openMenu();
    }
  });

  menu.addEventListener('click', (e) => {
    if (/** @type {HTMLElement} */ (e.target).closest('[role="menuitem"]')) {
      closeMenu({ returnFocus: true });
    }
  });

  menu.addEventListener('keydown', (e) => {
    const items = getMenuItems(menu);
    const position = items.indexOf(document.activeElement);
    const targets = {
      ArrowDown: items[(position + 1) % items.length],
      ArrowUp: items[(position - 1 + items.length) % items.length],
      Home: items[0],
      End: items[items.length - 1],
    };

    if (targets[e.key]) {
      e.preventDefault();
      targets[e.key].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu({ returnFocus: true });
    } else if (e.key === 'Tab') {
      closeMenu();
    }
  });

  document.addEventListener('click', (e) => {
    const target = /** @type {Node} */ (e.target);
    if (!menu.contains(target) && !button.contains(target)) {
      closeMenu();
    }
  });
}

/**
 * Updates the menu entries that depend on what the feed shows
 * @param {Object} feed - Current feed summary
 * @param {number} feed.unreadCount - Unread items in the current view
 * @param {number} feed.repoCount - Repositories in the current view
 * @param {boolean} feed.allCollapsed - Whether every visible repository is collapsed
 * @param {boolean} feed.showArchive - Whether the archive is open
 */
export function updateMenu({ unreadCount, repoCount, allCollapsed, showArchive }) {
  const markAllBtn = getButton('markAllReadBtn');
  const collapseBtn = document.getElementById('collapseAllBtn');
  const archiveLabel = document.getElementById('archiveLabel');

  if (markAllBtn) markAllBtn.disabled = showArchive || unreadCount === 0;
  if (collapseBtn) {
    collapseBtn.classList.toggle('hidden', repoCount < 2);
    collapseBtn.textContent = allCollapsed ? 'Expand all' : 'Collapse all';
  }
  if (archiveLabel) archiveLabel.textContent = showArchive ? 'Back to feed' : 'Archive';
}

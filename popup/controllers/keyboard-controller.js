import { checkGitHub } from './activity-controller.js';
import { closeSearch, toggleArchive, toggleSearch } from './filter-controller.js';
import { closeMenu } from './menu-controller.js';

const SHORTCUTS = { r: checkGitHub, s: toggleSearch, a: toggleArchive };

export function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      // Without this, Chrome closes the popup
      if (closeMenu({ returnFocus: true }) || closeSearch()) {
        event.preventDefault();
      }
      return;
    }

    const isTyping = /** @type {HTMLElement} */ (event.target).tagName === 'INPUT';
    const runShortcut = SHORTCUTS[event.key.toLowerCase()];
    if (runShortcut && !isTyping && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      runShortcut();
    }
  });
}

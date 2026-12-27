import { beforeEach, describe, expect, test } from '@jest/globals';
import {
  closeMenu,
  isMenuOpen,
  openMenu,
  setupMenu,
  updateMenu,
} from '../popup/controllers/menu-controller.js';

const byId = (id) => document.getElementById(id);
const press = (key) =>
  document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  );

describe('Menu Controller', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <button id="menuBtn" aria-expanded="false"></button>
      <div id="moreMenu" class="hidden" role="menu">
        <button id="markAllReadBtn" role="menuitem">Mark all as read</button>
        <button id="collapseAllBtn" role="menuitem">Collapse all</button>
        <button id="archiveBtn" role="menuitem"><span id="archiveLabel">Archive</span></button>
      </div>
      <p id="outside"></p>
    `;
    setupMenu();
  });

  test('opens from the button, focuses the first entry and closes again', () => {
    byId('menuBtn').click();
    expect(isMenuOpen()).toBe(true);
    expect(byId('menuBtn').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(byId('markAllReadBtn'));

    byId('menuBtn').click();
    expect(isMenuOpen()).toBe(false);
    expect(byId('menuBtn').getAttribute('aria-expanded')).toBe('false');
  });

  test('moves with the arrow, Home and End keys and skips disabled entries', () => {
    byId('collapseAllBtn').disabled = true;
    openMenu();

    press('ArrowDown');
    expect(document.activeElement).toBe(byId('archiveBtn'));
    press('ArrowDown');
    expect(document.activeElement).toBe(byId('markAllReadBtn'));
    press('ArrowUp');
    expect(document.activeElement).toBe(byId('archiveBtn'));
    press('Home');
    expect(document.activeElement).toBe(byId('markAllReadBtn'));
    press('End');
    expect(document.activeElement).toBe(byId('archiveBtn'));
  });

  test('Escape closes it and returns focus to the button', () => {
    openMenu();
    press('Escape');

    expect(isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(byId('menuBtn'));
  });

  test('closes after picking an entry, tabbing away or clicking elsewhere', () => {
    openMenu();
    byId('archiveBtn').click();
    expect(isMenuOpen()).toBe(false);

    openMenu();
    press('Tab');
    expect(isMenuOpen()).toBe(false);

    openMenu();
    byId('outside').click();
    expect(isMenuOpen()).toBe(false);
  });

  test('entries follow the feed', () => {
    updateMenu({ unreadCount: 0, repoCount: 1, allCollapsed: false, showArchive: false });
    expect(byId('markAllReadBtn').disabled).toBe(true);
    expect(byId('collapseAllBtn').classList.contains('hidden')).toBe(true);
    expect(byId('archiveLabel').textContent).toBe('Archive');

    updateMenu({ unreadCount: 3, repoCount: 2, allCollapsed: true, showArchive: false });
    expect(byId('markAllReadBtn').disabled).toBe(false);
    expect(byId('collapseAllBtn').textContent).toBe('Expand all');

    updateMenu({ unreadCount: 0, repoCount: 2, allCollapsed: false, showArchive: true });
    expect(byId('archiveLabel').textContent).toBe('Back to feed');
  });

  test('closing a closed menu leaves focus alone', () => {
    byId('markAllReadBtn').focus();
    closeMenu({ returnFocus: true });
    expect(document.activeElement).not.toBe(byId('menuBtn'));
  });
});

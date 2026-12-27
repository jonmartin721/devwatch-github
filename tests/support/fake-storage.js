import { vi } from 'vitest';

/**
 * An in-memory chrome.storage that keeps what is saved, tells listeners about
 * changes and answers later, like Chrome does. Use it to test what ends up
 * stored instead of which calls were made.
 */

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function createArea(areaName, initialItems, notify) {
  let items = clone(initialItems);

  // Runs later, with chrome.runtime.lastError set for callbacks when it fails
  const respond = (callback, action) =>
    Promise.resolve().then(() => {
      let result;
      let error = null;

      try {
        result = action();
      } catch (actionError) {
        error = actionError;
      }

      if (!callback) {
        if (error) throw error;
        return result;
      }

      chrome.runtime.lastError = error;
      try {
        callback(result);
      } finally {
        chrome.runtime.lastError = null;
      }
      return undefined;
    });

  const area = {
    /** Set to a function that gets the names and throws to make a read fail */
    onGet: null,
    /** Set to a function that gets the items and throws to make a save fail */
    onSet: null,
    /** Set to a function that gets the names and throws to make a removal fail */
    onRemove: null,
    /** What is stored now */
    read: () => clone(items),

    get: vi.fn((keys, callback) =>
      respond(callback, () => {
        area.onGet?.(keys);
        if (keys === null || keys === undefined) return clone(items);
        const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
        return clone(
          Object.fromEntries(names.filter((name) => name in items).map((name) => [name, items[name]]))
        );
      })
    ),
    set: vi.fn((newItems, callback) =>
      respond(callback, () => {
        area.onSet?.(newItems);
        const changes = {};
        Object.entries(clone(newItems)).forEach(([name, newValue]) => {
          changes[name] = { oldValue: items[name], newValue };
          items[name] = newValue;
        });
        notify(changes, areaName);
      })
    ),
    remove: vi.fn((keys, callback) =>
      respond(callback, () => {
        area.onRemove?.(keys);
        const changes = {};
        [keys]
          .flat()
          .filter((name) => name in items)
          .forEach((name) => {
            changes[name] = { oldValue: items[name] };
            delete items[name];
          });
        notify(changes, areaName);
      })
    ),
    clear: vi.fn((callback) =>
      respond(callback, () => {
        const changes = Object.fromEntries(
          Object.entries(items).map(([name, oldValue]) => [name, { oldValue }])
        );
        items = {};
        notify(changes, areaName);
      })
    ),
  };

  return area;
}

/**
 * Replace chrome.storage for one test.
 * @param {Object} initial
 * @param {Object} initial.local - Items in local storage
 * @param {Object} initial.sync - Items in sync storage
 * @returns {Object} The new chrome.storage
 */
export function useFakeStorage({ local = {}, sync = {} } = {}) {
  const listeners = new Set();
  const notify = (changes, areaName) => {
    if (Object.keys(changes).length > 0) {
      listeners.forEach((listener) => listener(changes, areaName));
    }
  };

  chrome.storage = {
    local: createArea('local', local, notify),
    sync: createArea('sync', sync, notify),
    session: createArea('session', {}, notify),
    onChanged: {
      addListener: vi.fn((listener) => listeners.add(listener)),
      removeListener: vi.fn((listener) => listeners.delete(listener)),
    },
  };

  return chrome.storage;
}

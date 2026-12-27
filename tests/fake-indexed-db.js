/**
 * An in-memory stand-in for the parts of IndexedDB that
 * shared/auth-encryption.js uses. jsdom doesn't include one.
 */
export function createFakeIndexedDB() {
  const stores = new Map();

  function transaction(storeName, mode = 'readonly') {
    const values = stores.get(storeName);
    const current = {
      objectStore: () => ({
        get(key) {
          const request = {};
          Promise.resolve()
            .then(() => {
              request.result = values.get(key);
              request.onsuccess();
              current.oncomplete();
            })
            .catch((error) => {
              current.error = error;
              current.onabort();
            });
          return request;
        },
        put(value, key) {
          if (mode !== 'readwrite') {
            throw new Error('The transaction is read-only.');
          }
          values.set(key, value);
        },
      }),
    };
    return current;
  }

  return {
    open() {
      const request = {
        result: {
          createObjectStore: (name) => stores.set(name, new Map()),
          transaction,
          close() {},
        },
      };
      Promise.resolve().then(() => {
        if (stores.size === 0) {
          request.onupgradeneeded();
        }
        request.onsuccess();
      });
      return request;
    },
  };
}

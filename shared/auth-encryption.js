/**
 * Encrypts the GitHub sign-in before it is written to extension storage.
 *
 * The key is a non-extractable CryptoKey in IndexedDB. Extension pages and the
 * service worker can use it, but no script can read or export it.
 */

const KEY_DATABASE = 'devwatch-keys';
const KEY_STORE = 'keys';
const KEY_ID = 'githubAuthSession';
const ALGORITHM = 'AES-GCM';
const IV_BYTES = 12;

function openKeyDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEY_DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(KEY_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Read the saved key. A new key is saved only if there isn't one yet, in the
 * same transaction, so the popup and service worker always end up sharing one.
 * @param {CryptoKey|null} newKey - Key to save when none exists
 * @returns {Promise<CryptoKey|null>} The saved key, or null
 */
async function getSavedKey(newKey = null) {
  const database = await openKeyDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(KEY_STORE, newKey ? 'readwrite' : 'readonly');
      const store = transaction.objectStore(KEY_STORE);
      const request = store.get(KEY_ID);
      let key = null;

      request.onsuccess = () => {
        key = request.result ?? newKey;
        if (!request.result && newKey) {
          store.put(newKey, KEY_ID);
        }
      };
      transaction.oncomplete = () => resolve(key);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

async function getOrCreateKey() {
  const savedKey = await getSavedKey();
  if (savedKey) {
    return savedKey;
  }

  const newKey = await crypto.subtle.generateKey(
    { name: ALGORITHM, length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return getSavedKey(newKey);
}

function toBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), character => character.charCodeAt(0));
}

/**
 * @param {*} value - Value read from storage
 * @returns {boolean} True if the value was written by encryptAuthSession
 */
export function isEncryptedAuthSession(value) {
  return typeof value?.iv === 'string' && typeof value?.data === 'string';
}

/**
 * @param {Object} session - Auth session to encrypt
 * @returns {Promise<{iv: string, data: string}>} Value that is safe to store
 */
export async function encryptAuthSession(session) {
  const key = await getOrCreateKey();
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv },
    key,
    new TextEncoder().encode(JSON.stringify(session))
  );

  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

/**
 * @param {{iv: string, data: string}} encrypted - Value from encryptAuthSession
 * @returns {Promise<Object>} The auth session
 */
export async function decryptAuthSession({ iv, data }) {
  const key = await getSavedKey();
  if (!key) {
    throw new Error('The key for the saved GitHub sign-in is missing');
  }

  const decrypted = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: fromBase64(iv) },
    key,
    fromBase64(data)
  );
  return JSON.parse(new TextDecoder().decode(decrypted));
}

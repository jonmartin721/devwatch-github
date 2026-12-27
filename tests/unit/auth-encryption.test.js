import { describe, test, expect, beforeEach } from 'vitest';
import { createFakeIndexedDB } from '../support/fake-indexed-db.js';
import {
  decryptAuthSession,
  encryptAuthSession,
  isEncryptedAuthSession,
} from '../../shared/auth-encryption.js';

const session = { accessToken: 'gho_secret', username: 'octocat' };

describe('auth encryption', () => {
  beforeEach(() => {
    global.indexedDB = createFakeIndexedDB();
  });

  test('returns the same session after encrypting and decrypting', async () => {
    const encrypted = await encryptAuthSession(session);

    expect(isEncryptedAuthSession(encrypted)).toBe(true);
    expect(await decryptAuthSession(encrypted)).toEqual(session);
  });

  test('leaves nothing readable in the stored value', async () => {
    const encrypted = await encryptAuthSession(session);

    expect(Object.keys(encrypted)).toEqual(['iv', 'data']);
    expect(atob(encrypted.data)).not.toContain('gho_secret');
    expect(atob(encrypted.data)).not.toContain('octocat');
  });

  test('encrypts the same session differently each time', async () => {
    const first = await encryptAuthSession(session);
    const second = await encryptAuthSession(session);

    expect(first.iv).not.toBe(second.iv);
    expect(first.data).not.toBe(second.data);
  });

  test('shares one key when two pages create it at the same time', async () => {
    const [first, second] = await Promise.all([
      encryptAuthSession(session),
      encryptAuthSession({ accessToken: 'gho_other' }),
    ]);

    expect(await decryptAuthSession(first)).toEqual(session);
    expect(await decryptAuthSession(second)).toEqual({ accessToken: 'gho_other' });
  });

  test('rejects a changed value', async () => {
    const encrypted = await encryptAuthSession(session);
    const data = atob(encrypted.data);
    const changed = btoa(String.fromCharCode(data.charCodeAt(0) ^ 1) + data.slice(1));

    await expect(decryptAuthSession({ ...encrypted, data: changed })).rejects.toThrow();
  });

  test('rejects when the key is gone', async () => {
    const encrypted = await encryptAuthSession(session);
    global.indexedDB = createFakeIndexedDB();

    await expect(decryptAuthSession(encrypted)).rejects.toThrow(
      'key for the saved GitHub sign-in is missing'
    );
  });

  test.each([null, undefined, session, 'text', { iv: [1], data: [2] }])(
    'does not mistake %j for an encrypted session',
    (value) => {
      expect(isEncryptedAuthSession(value)).toBe(false);
    }
  );
});

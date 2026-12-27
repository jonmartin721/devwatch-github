import { describe, expect, test } from '@jest/globals';
import { getDefaultSettings, normalizeSettings } from '../shared/settings-schema.js';

describe('normalizeSettings', () => {
  test.each([
    ['checkInterval', 5],
    ['checkInterval', 60],
    ['snoozeHours', 24],
    ['theme', 'system'],
    ['colorTheme', 'terminal-ledger'],
    ['itemExpiryHours', 168],
  ])('keeps %s set to %j', (key, value) => {
    expect(normalizeSettings({ [key]: value })[key]).toBe(value);
  });

  test.each([
    ['checkInterval', 0.0001],
    ['checkInterval', -5],
    ['checkInterval', null],
    ['checkInterval', 'often'],
    ['snoozeHours', 100000],
    ['theme', 'neon'],
    ['theme', { toString: 'dark' }],
    ['colorTheme', '"><script>'],
    ['itemExpiryHours', 0],
    ['itemExpiryHours', 169],
    ['itemExpiryHours', 'soon'],
  ])('replaces %s set to %j with the default', (key, value) => {
    expect(normalizeSettings({ [key]: value })[key]).toBe(getDefaultSettings()[key]);
  });

  test('drops list entries that are not repositories', () => {
    const snoozed = { repo: 'owner/snoozed', expiresAt: 1800000000000 };
    const settings = normalizeSettings({
      mutedRepos: ['owner/muted', null, 5],
      pinnedRepos: 'owner/pinned',
      snoozedRepos: [snoozed, null, 'owner/other', { repo: 'owner/other', expiresAt: 'later' }],
    });

    expect(settings.mutedRepos).toEqual(['owner/muted']);
    expect(settings.pinnedRepos).toEqual([]);
    expect(settings.snoozedRepos).toEqual([snoozed]);
  });
});

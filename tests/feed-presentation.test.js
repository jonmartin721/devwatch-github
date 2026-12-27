import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { formatCompactTime, getActivityByline } from '../shared/feed-presentation.js';

describe('formatCompactTime', () => {
  const now = new Date(2026, 5, 15, 12).getTime();
  const ago = (minutes) => new Date(now - minutes * 60000).toISOString();

  beforeEach(() => jest.useFakeTimers({ now }));
  afterEach(() => jest.useRealTimers());

  test.each([
    [0.5, 'now'],
    [3, '3m'],
    [59, '59m'],
    [60, '1h'],
    [23 * 60, '23h'],
    [24 * 60, '1d'],
    [6 * 24 * 60, '6d'],
  ])('%s minutes ago is %s', (minutes, expected) => {
    expect(formatCompactTime(ago(minutes))).toBe(expected);
  });

  test('older activity shows the date', () => {
    const date = new Date(now - 10 * 24 * 60 * 60000);
    expect(formatCompactTime(date.toISOString())).toBe(
      date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    );
  });

  test('an invalid date shows nothing', () => {
    expect(formatCompactTime('not a date')).toBe('');
  });
});

describe('getActivityByline', () => {
  test.each([
    [{ type: 'pr', number: 482, author: 'ada' }, '#482 by ada'],
    [{ type: 'issue', author: 'ada' }, 'by ada'],
    [{ type: 'issue', number: 9 }, '#9'],
    [{ type: 'release', author: 'ada' }, 'Released by ada'],
    [{ type: 'release' }, 'Released'],
    [{ type: 'pr' }, ''],
  ])('describes %j', (activity, expected) => {
    expect(getActivityByline(activity)).toBe(expected);
  });
});

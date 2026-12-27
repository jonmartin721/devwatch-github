import { describe, expect, test } from '@jest/globals';
import { getReleaseNotes } from '../scripts/release-notes.js';

const CHANGELOG = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '## [1.1.0] - 2026-01-02',
  '',
  '### Added',
  '- New thing',
  '',
  '## [1.0.0] - 2026-01-01',
  '',
  '- First release',
].join('\r\n');

describe('getReleaseNotes', () => {
  test('returns only the requested version', () => {
    expect(getReleaseNotes(CHANGELOG, '1.1.0')).toBe('### Added\n- New thing');
  });

  test('reads the last version in the file', () => {
    expect(getReleaseNotes(CHANGELOG, '1.0.0')).toBe('- First release');
  });

  test('returns nothing for a version without an entry', () => {
    expect(getReleaseNotes(CHANGELOG, '1.0.3')).toBe('');
  });
});

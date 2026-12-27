import { describe, test, expect } from '@jest/globals';

import { createSvg, getMuteIcon, getPinIcon } from '../shared/icons.js';

describe('icons', () => {
  test('draws a path at the asked size and class', () => {
    const container = document.createElement('div');
    container.innerHTML = createSvg('<path d="M0 0"/>', 24, 20, 'my-icon');
    const svg = container.querySelector('svg');

    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['24', '20']);
    expect(svg.getAttribute('class')).toBe('my-icon');
    expect(svg.querySelector('path').getAttribute('d')).toBe('M0 0');
  });

  test('is 16 pixels without a class by default', () => {
    expect(createSvg('<path/>')).toContain('width="16" height="16"');
    expect(createSvg('<path/>')).not.toContain('class=');
  });

  test('crosses out the bell of a muted repository', () => {
    expect(getMuteIcon(true)).toContain('<line x1="2" x2="22" y1="2" y2="22"/>');
    expect(getMuteIcon(false)).not.toContain('<line');
  });

  test('fills the pin of a pinned repository', () => {
    expect(getPinIcon(true)).toContain('fill="currentColor"');
    expect(getPinIcon(false)).not.toContain('fill="currentColor"');
  });
});

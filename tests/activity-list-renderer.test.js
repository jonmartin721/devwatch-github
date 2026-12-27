import { describe, test, expect, beforeEach } from '@jest/globals';

import { ActivityListRenderer } from '../popup/views/activity-list-renderer.js';

describe('ActivityListRenderer', () => {
  let renderer;
  let container;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    renderer = new ActivityListRenderer(container);
  });

  describe('generateRenderKey', () => {
    test('generates unique key from activities and options', () => {
      const activities = [{ id: '1' }, { id: '2' }];
      const options = { readItems: ['1'] };

      const key = renderer.generateRenderKey(activities, options);

      expect(key).toBe('1,2|repos:|readItems:1');
    });

    test('generates different keys for different activities', () => {
      const key1 = renderer.generateRenderKey([{ id: '1' }], {});
      const key2 = renderer.generateRenderKey([{ id: '2' }], {});

      expect(key1).not.toBe(key2);
    });

    test('generates different keys for different options', () => {
      const activities = [{ id: '1' }];
      const key1 = renderer.generateRenderKey(activities, { readItems: ['1'] });
      const key2 = renderer.generateRenderKey(activities, { readItems: [] });

      expect(key1).not.toBe(key2);
    });
  });

  describe('generateSingleActivityHTML', () => {
    test('generates HTML for activity', () => {
      const activity = {
        id: '123',
        type: 'pr',
        number: 1,
        author: 'ada',
        title: 'Test PR',
        createdAt: new Date().toISOString(),
        url: 'https://github.com/test/repo/pull/1',
      };

      const html = renderer.generateSingleActivityHTML(activity);

      expect(html).toContain('Test PR');
      expect(html).toContain('title="Pull Request"');
      expect(html).toContain('#1 by ada');
      expect(html).toContain('data-action="mark-read"');
      expect(html).toContain('https://github.com/test/repo/pull/1');
    });

    test('read activity has no mark as read button', () => {
      const html = renderer.generateSingleActivityHTML(
        {
          id: '124',
          type: 'issue',
          title: 'Test Issue',
          createdAt: new Date().toISOString(),
          url: 'https://github.com/test/repo/issues/1',
        },
        true
      );

      expect(html).toContain('Test Issue');
      expect(html).not.toContain('data-action="mark-read"');
    });

    test('caches generated HTML', () => {
      const activity = {
        id: '125',
        type: 'ReleaseEvent',
        title: 'v1.0.0',
        createdAt: new Date().toISOString(),
        url: 'https://github.com/test/repo/releases/tag/v1.0.0',
      };

      const html1 = renderer.generateSingleActivityHTML(activity);
      const html2 = renderer.generateSingleActivityHTML(activity);

      expect(html1).toBe(html2);
      expect(renderer.itemCache.has('125-false')).toBe(true);
    });

    test('keeps markup and quotes in activity data as text', () => {
      container.innerHTML = renderer.generateSingleActivityHTML({
        id: '126',
        type: 'issue',
        number: 2,
        title: '" onclick="alert(1)" x="<img src=x onerror=alert(1)>',
        author: '<b>ada</b>',
        createdAt: new Date().toISOString(),
        url: 'https://github.com/test/repo/issues/2?a="b"',
      });

      const item = container.querySelector('.activity-item');
      expect(item.hasAttribute('onclick')).toBe(false);
      expect(container.querySelector('img, b')).toBeNull();
      expect(item.dataset.url).toBe('https://github.com/test/repo/issues/2?a="b"');
      expect(item.querySelector('.activity-title').textContent).toContain('<img src=x onerror=alert(1)>');
    });
  });

  describe('generateGroupedHTML', () => {
    test('generates HTML grouped by repository', () => {
      const activities = [
        {
          id: '1',
          type: 'PullRequestEvent',
          title: 'PR 1',
          createdAt: new Date().toISOString(),
          url: 'https://github.com/owner/repo1/pull/1',
          repo: 'owner/repo1',
        },
        {
          id: '2',
          type: 'IssuesEvent',
          title: 'Issue 1',
          createdAt: new Date().toISOString(),
          url: 'https://github.com/owner/repo1/issues/1',
          repo: 'owner/repo1',
        },
        {
          id: '3',
          type: 'ReleaseEvent',
          title: 'v1.0.0',
          createdAt: new Date().toISOString(),
          url: 'https://github.com/owner/repo2/releases/tag/v1.0.0',
          repo: 'owner/repo2',
        },
      ];

      const html = renderer.generateGroupedHTML(activities);

      expect(html).toContain('owner/repo1');
      expect(html).toContain('owner/repo2');
      expect(html).toContain('repo-unread-count">2<');
      expect(html).toContain('repo-unread-count">1<');
    });
  });

  describe('render', () => {
    const createActivity = (id) => ({
      id: String(id),
      type: 'pr',
      title: `PR ${id}`,
      createdAt: new Date().toISOString(),
      url: `https://github.com/test/repo/pull/${id}`,
      repo: 'test/repo',
    });

    test('shows the first 50 items', () => {
      renderer.render(Array.from({ length: 60 }, (_, index) => createActivity(index)));

      expect(container.querySelectorAll('.activity-item')).toHaveLength(50);
    });

    test('leaves the page alone when nothing changed', () => {
      expect(renderer.render([createActivity(1)])).toBe(true);
      const item = container.querySelector('.activity-item');

      expect(renderer.render([createActivity(1)])).toBe(false);
      expect(container.querySelector('.activity-item')).toBe(item);
    });

    test('draws new items and what was read since', () => {
      renderer.render([createActivity(1)]);

      expect(renderer.render([createActivity(2), createActivity(1)], { readItems: ['1'] })).toBe(true);
      expect(container.querySelectorAll('.activity-item.unread')).toHaveLength(1);
      expect(container.querySelectorAll('.activity-item.read')).toHaveLength(1);
    });
  });

  describe('cleanupCache', () => {
    test('removes old cache entries', () => {
      renderer.itemCache.set('old', { html: '<div>old</div>', timestamp: Date.now() - 400000 });
      renderer.itemCache.set('recent', { html: '<div>recent</div>', timestamp: Date.now() });

      renderer.cleanupCache();

      expect(renderer.itemCache.has('old')).toBe(false);
      expect(renderer.itemCache.has('recent')).toBe(true);
    });

    test('handles empty cache', () => {
      expect(() => renderer.cleanupCache()).not.toThrow();
    });
  });
});

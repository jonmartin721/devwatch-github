import { describe, test, expect, beforeEach, vi } from 'vitest';

import { renderSnoozedRepos, unsnoozeRepo } from '../../../options/controllers/snooze-controller.js';
import { NotificationManager } from '../../../shared/ui/notification-manager.js';
import { useFakeStorage } from '../../support/fake-storage.js';

const notifications = NotificationManager.getInstance();

describe('Snooze Controller', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="snoozedReposList"></div>';
    vi.spyOn(notifications, 'info').mockImplementation(() => {});
    vi.spyOn(notifications, 'error').mockImplementation(() => {});
  });

  test('renderSnoozedRepos shows empty state', () => {
    renderSnoozedRepos([]);

    const container = document.getElementById('snoozedReposList');
    expect(container.innerHTML).toContain('No snoozed repositories');
  });

  test('renderSnoozedRepos displays active snoozes', () => {
    const futureTime = Date.now() + 2 * 60 * 60 * 1000;
    const snoozedRepos = [{ repo: 'owner/repo', expiresAt: futureTime }];

    renderSnoozedRepos(snoozedRepos);

    const container = document.getElementById('snoozedReposList');
    expect(container.innerHTML).toContain('owner/repo');
  });

  test('renderSnoozedRepos filters expired snoozes', () => {
    const pastTime = Date.now() - 1 * 60 * 60 * 1000;
    const snoozedRepos = [{ repo: 'owner/expired', expiresAt: pastTime }];

    renderSnoozedRepos(snoozedRepos);

    const container = document.getElementById('snoozedReposList');
    expect(container.innerHTML).not.toContain('owner/expired');
  });

  test('unsnoozeRepo ends one snooze and keeps the others exactly', async () => {
    const snoozedRepos = ['octo/one', 'octo/two', 'octo/three'].map((repo, index) => ({
      repo,
      expiresAt: Date.now() + 3600000 + index,
    }));
    const storage = useFakeStorage({ sync: { snoozedRepos } });
    await unsnoozeRepo('octo/two');

    expect(storage.sync.read()).toEqual({ snoozedRepos: [snoozedRepos[0], snoozedRepos[2]] });
    expect(document.getElementById('snoozedReposList').textContent).not.toContain('octo/two');
    expect(document.getElementById('snoozedReposList').textContent).toContain('octo/three');
    expect(notifications.info).toHaveBeenCalledWith('Unsnoozed octo/two');
  });

  test('unsnoozeRepo says so when saving fails', async () => {
    allowUnexpectedConsole('error');
    const snoozedRepos = [{ repo: 'octo/one', expiresAt: Date.now() + 3600000 }];
    const storage = useFakeStorage({ sync: { snoozedRepos } });
    storage.sync.onSet = () => {
      throw new Error('disk error');
    };
    await unsnoozeRepo('octo/one');

    expect(storage.sync.read()).toEqual({ snoozedRepos });
    expect(notifications.error).toHaveBeenCalledWith('Failed to unsnooze octo/one');
  });
});

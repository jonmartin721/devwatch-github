import { describe, test, expect, beforeEach, vi } from 'vitest';

import { toggleMuteRepo, togglePinRepo } from '../../../options/controllers/repository-controller.js';
import { NotificationManager } from '../../../shared/ui/notification-manager.js';
import { useFakeStorage } from '../../support/fake-storage.js';

const notifications = NotificationManager.getInstance();

let storage;
let render;

beforeEach(() => {
  render = vi.fn();
  vi.spyOn(notifications, 'info').mockImplementation(() => {});
  vi.spyOn(notifications, 'error').mockImplementation(() => {});
});

describe.each([
  ['mute', toggleMuteRepo, 'mutedRepos', 'Failed to mute octo/one'],
  ['pin', togglePinRepo, 'pinnedRepos', 'Failed to pin octo/one'],
])('%s switch', (_name, toggleRepo, key, failure) => {
  test('turns on and off, keeping what another page saved', async () => {
    storage = useFakeStorage({ sync: { [key]: ['octo/elsewhere'] } });
    const state = { [key]: [] };
    await toggleRepo('octo/one', true, state, render);
    expect(storage.sync.read()[key]).toEqual(['octo/elsewhere', 'octo/one']);
    expect(state[key]).toEqual(['octo/elsewhere', 'octo/one']);

    await toggleRepo('octo/one', false, state, render);
    expect(storage.sync.read()[key]).toEqual(['octo/elsewhere']);
    expect(state[key]).toEqual(['octo/elsewhere']);
    expect(render).toHaveBeenCalledTimes(2);
  });

  test('does not list a repository twice', async () => {
    storage = useFakeStorage({ sync: { [key]: ['octo/one'] } });
    await toggleRepo('octo/one', true, { [key]: ['octo/one'] });

    expect(storage.sync.read()[key]).toEqual(['octo/one']);
  });

  test('says so and shows the old state when saving fails', async () => {
    allowUnexpectedConsole('error');
    storage = useFakeStorage();
    storage.sync.onSet = () => {
      throw new Error('disk error');
    };
    const state = { [key]: [] };
    await toggleRepo('octo/one', true, state, render);

    expect(state[key]).toEqual([]);
    expect(render).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith(failure);
    expect(notifications.info).not.toHaveBeenCalled();
  });
});

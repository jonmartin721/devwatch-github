import { test as base, chromium, expect } from '@playwright/test';

import { extensionPath } from './build-extension.js';
import { createFakeGitHub, minutesAgo } from './github.js';

export { expect };

export const watch = (fullName) => ({ fullName, addedAt: '2026-01-01T00:00:00.000Z' });
export const setupDone = {
  onboarding_state: { currentStep: 4, completed: true, skippedSteps: [], data: {} },
};

export const activity = (id, repo, { type = 'issue', minutes = 60 } = {}) => ({
  id,
  repo,
  type,
  title: `Title ${id}`,
  author: 'octocat',
  createdAt: minutesAgo(minutes),
  url: `https://github.com/${repo}/issues/1`,
});

/** Colors and positions are only final once nothing moves anymore */
export async function finishAnimations(page) {
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().map((animation) => animation.finished))
  );
}

/**
 * Loads the packaged extension in Chromium with a new profile. Every request
 * outside of it is answered by `github`. A tab that the extension opens can't be
 * answered, so its address leads nowhere and nothing leaves the machine.
 */
export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from this argument
  github: async ({}, use) => {
    await use(createFakeGitHub());
  },

  context: async ({ github }, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--host-resolver-rules=MAP * ~NOTFOUND',
        '--mute-audio',
      ],
    });
    await context.route(/^https?:/, github.answer);
    await use(context);
    await context.close();
  },

  worker: async ({ context }, use) => {
    const [running] = context.serviceWorkers();
    const worker = running ?? (await context.waitForEvent('serviceworker'));

    // It checks once when it's installed, which would find what a test adds
    await expect.poll(() => worker.evaluate(() => chrome.alarms.get('checkGitHub'))).toBeTruthy();
    await use(worker);
  },

  /** Puts items in chrome.storage, and reads them back */
  storage: async ({ worker }, use) => {
    await use({
      set: ({ local = {}, sync = {} }) =>
        worker.evaluate(
          async (items) => {
            await chrome.storage.local.set(items.local);
            await chrome.storage.sync.set(items.sync);
          },
          { local, sync }
        ),
      get: (area, key) =>
        worker.evaluate(async ([name, item]) => (await chrome.storage[name].get(item))[item], [area, key]),
    });
  },

  /** Fails a test on an error in the console, except the ones it says it expects */
  consoleErrors: [
    async ({ page }, use) => {
      const errors = [];
      const expected = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

      await use({ expect: (pattern) => expected.push(pattern) });
      expect(errors.filter((error) => !expected.some((pattern) => pattern.test(error)))).toEqual([]);
    },
    { auto: true },
  ],

  /** Addresses of the tabs that are open */
  getTabs: async ({ worker }, use) => {
    await use(() =>
      worker.evaluate(async () =>
        (await chrome.tabs.query({})).map(({ url, pendingUrl }) => pendingUrl || url)
      )
    );
  },

  /** Opens a page of the extension */
  open: async ({ page, worker }, use) => {
    await use(async (path) => {
      await page.goto(new URL(path, worker.url()).href);
      return page;
    });
  },

  /** Opens the popup with setup done and these items in storage */
  openPopup: async ({ open, storage }, use) => {
    await use(async ({ local = {}, sync = {} } = {}) => {
      await storage.set({ local: { ...setupDone, ...local }, sync });
      return open('/popup/popup.html');
    });
  },

  /** Opens one section of settings with these items in storage */
  openSettings: async ({ open, storage }, use) => {
    await use(async (section, { local = {}, sync = {} } = {}) => {
      await storage.set({ local: { ...setupDone, ...local }, sync });
      return open(`/options/options.html#${section}`);
    });
  },
});

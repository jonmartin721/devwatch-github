# Tests

```bash
npm test                          # unit and page tests
npm run test:watch                # only what changed, while you work
npm run test:coverage             # with coverage, as CI runs it
npx vitest run tests/unit/auth    # one file or folder

npx playwright install chromium   # once, for the browser tests
npm run test:e2e                  # the packaged extension in Chromium
npx playwright test settings      # one file of those
```

## Where things are

| Folder           | What it covers                                                                         |
| ---------------- | -------------------------------------------------------------------------------------- |
| `unit/`          | Modules in `shared/` and `scripts/`, and the service worker in `background.js`         |
| `pages/popup/`   | The popup and its setup                                                                |
| `pages/options/` | The settings page                                                                      |
| `e2e/`           | What people do with the extension, in a real browser, and accessibility in every theme |
| `support/`       | Stand-ins for Chrome and GitHub, and the setup that runs before every test file        |

A unit test has the name of its module: `shared/auth.js` is covered by `unit/auth.test.js`. A page test has the name of what people do there: `pages/options/import.test.js` covers importing repositories.

## Stand-ins

- `useFakeStorage()` is a `chrome.storage` in memory. It answers later and tells listeners about changes, like Chrome does. Every test starts with an empty one. Pass `{ local, sync }` to start with something in it, and check what was saved with `storage.local.read()`.
- `mockGitHub()` answers requests. Give it parts of addresses and what they return. Any other repository is found, and anything else is an empty list.
- `mockSignIn()` lets someone sign in. Give it what GitHub says each time DevWatch asks if the code was approved.
- `openSettings()` and `openPopup()` open the real page with the real service worker behind it. Pass `{ local, sync, session, github }` to decide what is saved, who is signed in and what GitHub answers. `openSetup()` opens the popup at one step of setup, and `openFeed()` with activity from two repositories.
- `createIssue()`, `createPullRequest()` and `createRelease()` make items the way the GitHub API sends them.

## Writing a test

- Test what a person or Chrome would notice: click the button, then look at the page or at what was saved.
- Use the real modules. Replace only what is outside the extension: Chrome, GitHub and the clock.
- Name it after what happens: `keeps both when two items are marked at the same time`.
- Break the code once and check that the test fails.
- An unexpected `console.error` or `console.warn` fails the test. When one belongs there, call `allowUnexpectedConsole('error')` first.
- Wait with `vi.waitFor()` for something to show up, not for a fixed time. To check that nothing happens, `await settle()` first.

CI fails when coverage drops below the limits in `vitest.config.js`.

## Browser tests

These load the files that go to the Chrome Web Store, with your changes to them. Run `git add` on a new file first, or it isn't in there.

- Use one for what only a real browser can show: alarms, notifications, layout, color contrast, and Chrome stopping the service worker. Details belong in `unit/` and `pages/`.
- `openPopup()` and `openSettings()` start with setup done. Pass `{ local, sync }` to put something in storage first.
- `github` answers every request, so nothing reaches GitHub or npm. Add what it should find with `github.addItem()`.
- An error in the console fails the test, unless it says so with `consoleErrors.expect()`.
- When a test fails, `test-results/` has a recording to step through with `npx playwright show-trace`.

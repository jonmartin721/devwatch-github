# Tests

```bash
npm test                          # everything once
npm run test:watch                # only what changed, while you work
npm run test:coverage             # with coverage, as CI runs it
npx vitest run tests/unit/auth    # one file or folder
```

## Where things are

| Folder           | What it covers                                                                  |
| ---------------- | ------------------------------------------------------------------------------- |
| `unit/`          | Modules in `shared/` and `scripts/`, and the service worker in `background.js`  |
| `pages/popup/`   | The popup and its setup                                                         |
| `pages/options/` | The settings page                                                               |
| `support/`       | Stand-ins for Chrome and GitHub, and the setup that runs before every test file |

A test file has the name of what it tests: `shared/auth.js` is covered by `unit/auth.test.js`.

## Stand-ins

- `useFakeStorage()` is a `chrome.storage` in memory. It answers later and tells listeners about changes, like Chrome does. Every test starts with an empty one. Pass `{ local, sync }` to start with something in it, and check what was saved with `storage.local.read()`.
- `mockGitHub()` answers requests. Give it parts of addresses and what they return. Anything else returns an empty list.
- `createIssue()`, `createPullRequest()` and `createRelease()` make items the way the GitHub API sends them.

## Writing a test

- Test what a person or Chrome would notice: click the button, then look at the page or at what was saved.
- Use the real modules. Replace only what is outside the extension: Chrome, GitHub and the clock.
- Name it after what happens: `keeps both when two items are marked at the same time`.
- Break the code once and check that the test fails.
- An unexpected `console.error` or `console.warn` fails the test. When one belongs there, call `allowUnexpectedConsole('error')` first.
- Wait with `vi.waitFor()` for something to show up, not for a fixed time.

CI fails when coverage drops below the limits in `vitest.config.js`.

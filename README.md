# GitHub Devwatch

A Chrome extension that shows new pull requests, issues and releases from the GitHub repositories you pick, in one feed.

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/dbgjgcaphfcfgppicmbiafcgcabikjch?label=Chrome%20Web%20Store&color=16348C)](https://chromewebstore.google.com/detail/github-devwatch/dbgjgcaphfcfgppicmbiafcgcabikjch)
[![CI](https://github.com/jonmartin721/devwatch-github/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jonmartin721/devwatch-github/actions/workflows/ci.yml)
[![Coverage](https://codecov.io/gh/jonmartin721/devwatch-github/branch/main/graph/badge.svg)](https://codecov.io/gh/jonmartin721/devwatch-github)
[![License: MIT](https://img.shields.io/badge/license-MIT-16348C)](LICENSE)

![The DevWatch popup, with new activity from the editor, router and charts repositories](screenshots/readme-banner.png)

**[Get it from the Chrome Web Store](https://chromewebstore.google.com/detail/github-devwatch/dbgjgcaphfcfgppicmbiafcgcabikjch)**

## What it does

- Groups new activity by repository, each with its own color
- Sends browser notifications for the activity types you choose, and shows an unread count on its icon
- Checks every 5, 15, 30 or 60 minutes
- Watches public repositories without signing in
- Keeps favorite repositories at the top, and mutes or snoozes noisy ones
- Searches and filters the feed, and keeps items you've read in an archive
- Comes in six color themes, dark or light

![Adding repositories during setup, and the popup with its menu open](screenshots/readme-popup.png)

## Get started

1. Add DevWatch from the [Chrome Web Store](https://chromewebstore.google.com/detail/github-devwatch/dbgjgcaphfcfgppicmbiafcgcabikjch).
2. Click its icon and connect GitHub, or continue without it.
3. Add repositories by name, GitHub link or npm package.
4. Choose what to track and what to be notified about.

In the popup, press <kbd>S</kbd> to search, <kbd>R</kbd> to check now and <kbd>A</kbd> to open the archive.

### Do I need to connect GitHub?

Only for private repositories, importing your own repositories, or watching more than a few.

|                                                    | Without GitHub | Connected           |
| -------------------------------------------------- | -------------- | ------------------- |
| Public repositories                                | Yes            | Yes                 |
| Private repositories                               | No             | If you include them |
| Import repositories you own, watch or have starred | No             | Yes                 |
| GitHub requests per hour                           | 60             | 5,000               |

Each check uses one request per repository for each activity type you track. With all three types on and a check every 15 minutes, 60 requests cover about 5 repositories.

Connecting covers public repositories. Tick **Include private repositories** to add yours. That asks for GitHub's `repo` permission, which also allows changes, because GitHub has no read-only version. DevWatch only reads activity.

To remove private access later, untick the box under **Setup** in settings and reconnect GitHub. GitHub may keep listing the permission for DevWatch. To remove it there too, revoke DevWatch in your [authorized apps on GitHub](https://github.com/settings/applications), then connect again.

## Settings

![The settings page, with a list of watched repositories](screenshots/readme-settings.png)

- Watch up to 50 repositories, or turn on **Unlimited repositories** under Data
- Remove old activity automatically after 1 to 168 hours. DevWatch keeps at most 2,000 items
- Export your settings to a file and import them on another computer. Your GitHub sign-in isn't included

## Privacy

There is no DevWatch server and no analytics. The extension connects to:

- `api.github.com` to check for activity
- `github.com` to sign in
- `registry.npmjs.org` when you add a repository by its npm package name
- Google Fonts for the interface font

Your GitHub sign-in is encrypted and stays on your device, along with your repository list and activity. Other settings sync through Chrome if you have sync turned on. The [privacy policy](PRIVACY.md) and [security policy](SECURITY.md) have the details.

## Development

The extension is plain JavaScript and runs straight from the source, with no build step.

```bash
git clone https://github.com/jonmartin721/devwatch-github.git
cd devwatch-github
npm install
```

To load it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder.

| Command             | What it does                                                                     |
| ------------------- | -------------------------------------------------------------------------------- |
| `npm test`          | Runs the unit and page tests                                                     |
| `npm run test:e2e`  | Runs the packaged extension in Chromium, after `npx playwright install chromium` |
| `npm run lint`      | Checks the code style                                                            |
| `npm run format`    | Formats the code                                                                 |
| `npm run typecheck` | Checks the types                                                                 |
| `npm run validate`  | Checks everything but Chromium, and that the extension is ready to package       |

| Path            | What's in it                                                        |
| --------------- | ------------------------------------------------------------------- |
| `background.js` | Scheduled checks, notifications and the unread count                |
| `popup/`        | The feed and first-time setup                                       |
| `options/`      | The settings page                                                   |
| `shared/`       | GitHub requests, storage, themes and everything else both pages use |
| `tests/`        | Unit and page tests, and tests in a real browser                    |

## Contributing

Bug reports and ideas are welcome in [issues](https://github.com/jonmartin721/devwatch-github/issues), including anything that gets in the way of a keyboard or screen reader. [CONTRIBUTING.md](CONTRIBUTING.md) covers pull requests and releases, and the [changelog](CHANGELOG.md) lists what changed in each version.

Ideas for later include comment and mention notifications, more than one GitHub account, a full page view and translations.

## License

[MIT](LICENSE)

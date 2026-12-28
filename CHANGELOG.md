# Changelog

All notable changes to GitHub Devwatch will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- In settings the name of the next repository is no longer erased when you type it right after adding one

## [1.3.2] - 2026-12-27

### Changed

- Items in the feed are links, so you can middle-click one to open it in a background tab
- The repositories step in setup opens right away. It used to wait until GitHub sent its suggestions
- When you add a popular repository in settings, another one takes its place

### Fixed

- Screen readers read an item in the feed as a link with its type and title, and "Mark as read" as a button of its own
- Screen readers no longer read the last update and the number of repositories as entries of the menu
- In settings, the buttons next to a repository say which repository they belong to
- Every setup step has a main heading, and the title in settings is part of the page header
- When marking an item as read or snoozing a repository fails, it stays in the feed. It used to look gone until you opened the popup again
- Setup says why a suggested repository couldn't be added
- When you use the keyboard, you keep your place in the feed and in the repository list in settings after changing something there
- Messages in setup are always in view, and screen readers read them
- Pressing S during setup no longer opens the search of the feed
- Settings says a repository was updated "1 week ago" instead of "1 weeks ago"

## [1.3.1] - 2026-12-27

### Changed

- If you used a personal access token before 1.1.0, the popup tells you to reconnect GitHub. DevWatch deletes the old token when it updates
- Settings says when your GitHub sign-in expired or was revoked. It used to keep saying "Connected"
- The privacy policy says how to remove access to private repositories on GitHub's side too

### Fixed

- Activity from while you were offline, or while GitHub was down or limiting requests, shows up at the next check that works
- When only pull requests, issues or releases fail to load, the other types still come in and the failed one is tried again
- DevWatch finds everything after a long break. It used to find 30 of each type at most
- Using DevWatch on two computers no longer makes one of them skip activity
- Muting or snoozing a repository hides its activity without deleting it. It comes back when you unmute it or the snooze ends
- Muting a repository by mistake and unmuting it right away keeps the activity that came in before
- Activity isn't skipped or repeated when your computer's clock was wrong
- Changes made in the popup, in settings and by a background check at the same time are all kept
- Clearing the archive keeps activity that arrived while the popup was open
- You no longer get the same notification twice when two checks start together
- Importing a settings file with no repository list keeps the repositories you have. If an import fails, your settings go back to how they were
- Repositories added in settings before 1.1.0 are no longer lost in the update
- The number on the icon stays when a check finds nothing new and after Chrome restarts
- Setup starts from the activity and notifications you already chose
- Disconnecting GitHub, resetting DevWatch or continuing without GitHub cancels a sign-in that's still waiting for approval
- The feed loads again when your connection comes back while the popup is open
- Resetting DevWatch also sets the check interval back right away
- The import window stays on screen when you have a lot of repositories
- A settings page that's already open shows the activity and notifications you choose in setup
- Activity and notification switches are visible in high contrast mode

## [1.3.0] - 2026-12-26

The first Chrome Web Store update since 1.0.0. If you're updating from 1.0.2 or earlier, connect GitHub again in settings. Sign-in through GitHub replaces personal access tokens. Chrome will also ask you to approve access to github.com, which sign-in needs.

### Changed

- Connecting GitHub no longer gives DevWatch access to your private repositories. Tick "Include private repositories" during setup or in settings to add them
- If you connected before this version, your access stays the same. To remove private access, untick "Include private repositories" in settings and reconnect GitHub
- The settings sidebar shows whether private repositories are included
- Your GitHub sign-in is encrypted before it's saved on your device. If you're already connected, you stay connected

### Fixed

- Errors for private repositories say when to reconnect GitHub, or that an organization may be blocking access
- Activity is no longer skipped when GitHub briefly blocks requests that come too fast
- Importing a settings file skips invalid repository names and replaces invalid settings with the defaults
- The privacy policy says that your repository list stays on your device. It used to say the list syncs through Chrome

## [1.2.0] - 2026-12-25

Released on GitHub only. If you're updating from 1.0.2 or earlier, connect GitHub again in settings. Sign-in through GitHub replaces personal access tokens. Chrome will also ask you to approve access to github.com, which sign-in needs.

### Added

- Filter tabs in the popup show how many items each type has
- "Mark all as read", "Collapse all" and the GitHub requests left, in a new menu in the popup

### Changed

- New popup design. Every repository has its own block, color and letter tile, with its activity on a branch line
- Setup, the settings page and all six color themes match the new popup
- New installs start in dark mode. If you already use DevWatch, your theme stays the same
- The settings page has shorter text, and the color themes show a preview
- Click anywhere on an item to open it on GitHub

### Fixed

- Finishing setup opens your feed instead of an empty popup
- Quotes in a title no longer break the item in the feed
- "Collapse all" works when some of your repositories have no activity
- Settings says that muting a repository also hides it from your feed

## [1.1.0] - 2026-12-25

Released on GitHub only. If you're updating from 1.0.2 or earlier, connect GitHub again in settings. Sign-in through GitHub replaces personal access tokens. Chrome will also ask you to approve access to github.com, which sign-in needs.

### Added

- Public repositories can be watched without connecting GitHub
- Setup can suggest repositories from your GitHub account
- Popular repositories can be added from the settings page
- Six color themes in the appearance settings
- The settings sidebar shows the connected account and the API requests left

### Changed

- GitHub stays connected after Chrome restarts, until you disconnect it or reset DevWatch
- The GitHub sign-in code is copied to the clipboard for you
- New design for the popup, setup and settings pages, with a new icon
- The theme follows your system unless you pick one
- The help page shows the notes for the latest release

### Fixed

- The Track and Notify choices made during setup are saved
- Activity is no longer skipped when GitHub's rate limit cuts a check short
- Clear All Data keeps your repositories and GitHub connection
- Errors for private, deleted and rate limited repositories now say what went wrong instead of blaming the network

### Security

- Access tokens saved by 1.0.2 and earlier are removed from extension storage

## [1.0.3] - 2026-03-14

Released on GitHub only.

### Added

- GitHub sign-in through the OAuth device flow, replacing personal access tokens
- Full keyboard navigation and ARIA labels for the settings tabs

### Security

- GitHub sign-in sessions stay in Chrome session storage only
- The GitHub verification URL is checked before a browser tab opens
- Stricter rules for remote avatar images and extension page content
- Repository details are sanitized before setup displays them

## [1.0.2] - 2025-11-19

### Fixed

- Fixed test failures in popup repository controller due to Chrome storage API mocks using callback-based API instead of promise-based
- Fixed lint warnings for unused variables in test files

### Changed

- Expanded test coverage from ~40% to 47% line coverage
- Added comprehensive tests for background service worker message handlers
- Added tests for rate limiting and storage quota handling
- Added tests for badge expiry filtering
- Added tests for token validation edge cases
- Added animation timing tests using Jest fake timers
- Updated Jest coverage thresholds and collection patterns

### Added

- New test files for notification manager, theme controller, activity list view, and repository list view

## [1.0.1] - 2025-11-19

### Fixed

- Fixed ESLint v9 flat config setup after upgrade (CI was broken due to missing @eslint/js dependency)
- Fixed manifest description length to comply with Chrome Web Store requirements (120 char limit)

### Changed

- Updated ESLint from 8.57.1 to 9.39.1 with proper flat config support
- Updated Jest and jest-environment-jsdom to v30.2.0
- Updated @types/chrome to latest version
- Updated GitHub Actions dependencies (checkout, setup-node, gh-release)
- Cleaned up unused variables and imports across codebase
- Configured ESLint to ignore underscore-prefixed intentionally unused variables

### Documentation

- Updated encryption algorithm documentation for clarity
- Refreshed popup and settings page screenshots

## [1.0.0] - 2025-11-18

**Initial stable release** of GitHub Devwatch - A Chrome extension for monitoring GitHub repository activity across multiple repos with real-time notifications.

### Core Features

**Repository Monitoring**

- Multi-repository monitoring with GitHub API integration
- Support for watching unlimited repositories (within GitHub API rate limits)
- Parallel repository fetching for improved performance
- Automatic activity polling with configurable intervals (5, 15, 30, 60 minutes)
- Activity filtering by type (Pull Requests, Issues, Releases)
- Real-time badge counter showing unread activity count
- Browser notifications for new activity (configurable per-repo)
- Repository pinning to keep important repos at the top
- Repository mute and snooze controls for temporary notification silencing
- Optional mark-as-read when snoozing repositories
- Bulk import from GitHub (watched, starred, and participating repos)

**User Interface**

- Clean, modern popup interface with activity feed
- Collapsible repository sections for better organization
- Search and filter functionality for activities
- Archive view for viewing previously read activities
- Onboarding wizard for first-time setup
- Dark mode, light mode, and system theme support
- Responsive design with mobile-friendly layout
- Custom scrollbar styling for better aesthetics
- Toast notifications for user feedback
- Keyboard navigation support throughout the UI

**Settings & Configuration**

- Redesigned options page with tabbed navigation (Setup, Repositories, Settings, Help)
- Token input integrated into setup wizard
- Repository management with visual cards and action buttons
- Activity type filters (enable/disable PRs, Issues, Releases)
- Configurable item expiry (auto-hide old activities)
- Settings backup and restore functionality
- GitHub token import from multiple sources
- Enhanced help documentation with changelog viewer

**Security & Privacy**

- AES-256 encrypted token storage with session caching
- Automatic token migration from unencrypted to encrypted storage
- Content Security Policy to prevent script injection
- XSS protection through input sanitization
- URL validation to prevent malicious redirects
- Repository name validation against GitHub's format
- No third-party services or analytics
- All data stored locally on user's device

**Developer Experience**

- MVC architecture with modular code organization
- Shared utility modules for better maintainability
- Comprehensive test suite with Jest (316+ tests)
- GitHub Actions CI/CD pipeline with automated testing
- Codecov integration for test coverage tracking
- Automated CHANGELOG validation before releases
- Dependabot for automated dependency updates
- ESLint and Prettier for code quality
- Pre-commit hooks for linting
- Pre-push validation (lint, typecheck, test, build)
- Build validation script for extension packaging
- Chrome extension packaging script

**Accessibility**

- WCAG 2.1 Level A compliance
- Full keyboard navigation support
- ARIA labels and roles throughout the UI
- Screen reader friendly error messages
- Focus indicators for interactive elements
- Semantic HTML structure

### Recent Improvements

**Project Governance**

- Added CODE_OF_CONDUCT.md for contributor guidelines
- Added SECURITY.md with vulnerability reporting process and security measures

**CI/CD Enhancements**

- Integrated Codecov for automated test coverage tracking
- Added CHANGELOG validation in release workflow (blocks releases without changelog entries)
- Enabled Dependabot for npm and GitHub Actions dependencies
- Weekly dependency update schedule with grouped minor/patch updates
- Added pre-commit hook for linting

**Documentation Updates**

- Updated README with AES-256 encryption details and Codecov badge
- Updated PRIVACY.md to reflect encrypted token storage
- Added comprehensive release process documentation to CONTRIBUTING.md
- Included version guidelines and CHANGELOG requirements for maintainers

**Code Quality**

- Removed debug console.log statements across codebase
- Cleaned up unused imports and variables
- Fixed badge count to respect item expiry settings
- Made updateLastUpdated async and use actual lastCheck timestamp
- Various bug fixes and performance improvements

**UI/UX Improvements**

- Redesigned options page with improved visual hierarchy
- Moved token input into primary setup step card
- Added repository section cards with icons and count badges
- Improved mobile responsiveness throughout settings
- Added changelog viewer to help section
- Enhanced scrollbar styling in popup
- Added hover effects and animations for better feedback

**Testing**

- Added test coverage for activity-item-view component
- Added test coverage for repository-validator
- Updated and improved existing test suites
- Achieved 58% overall test coverage

### Technical Details

- **Manifest Version:** 3 (Chrome Extension Manifest V3)
- **Framework:** Vanilla JavaScript (no external dependencies for core functionality)
- **Architecture:** Model-View-Controller (MVC) pattern
- **Storage:** Chrome Storage API (sync for settings, local for activity data)
- **API:** GitHub REST API v3
- **Testing:** Jest with jsdom
- **Build Tools:** Node.js build scripts
- **Supported Browsers:** Chrome, Edge, and other Chromium-based browsers

### Known Limitations

- GitHub API rate limit: 5,000 requests/hour for authenticated users
- Extension uses ~1-3 API requests per repository per check
- Recommended check interval: 15+ minutes for multiple repos
- Maximum sync storage: 100KB (used for settings)
- Maximum local storage: 5MB+ (used for activity history)

---

## Future Releases

Features planned for upcoming versions:

- Comment notifications
- Mention tracking
- Multiple GitHub account support
- Custom notification filters
- Custom notification sounds
- Internationalization (i18n) support

---

[Unreleased]: https://github.com/jonmartin721/devwatch-github/compare/v1.3.2...HEAD
[1.3.2]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.3.2
[1.3.1]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.3.1
[1.3.0]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.3.0
[1.2.0]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.2.0
[1.1.0]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.1.0
[1.0.3]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.0.3
[1.0.2]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.0.2
[1.0.1]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.0.1
[1.0.0]: https://github.com/jonmartin721/devwatch-github/releases/tag/v1.0.0

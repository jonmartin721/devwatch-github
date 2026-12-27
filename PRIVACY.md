# Privacy Policy for GitHub Devwatch

**Last Updated: December 27, 2026**

## Overview

GitHub Devwatch is a Chrome extension for monitoring activity on GitHub repositories. This policy explains what the extension stores, when it makes network requests, and what is not collected.

## Data Collection and Usage

### What Data We Collect

GitHub Devwatch collects and stores the following data **locally on your device only**:

1. **GitHub OAuth Session**
   - Created when you connect GitHub through the built-in device-flow sign-in
   - Optional. You can watch public repositories without connecting GitHub
   - Gives no access to private repositories unless you choose to include them
   - Includes your GitHub username, which DevWatch shows in its settings
   - Encrypted in Chrome's local extension storage on your device, and kept after Chrome restarts
   - Cleared when you disconnect GitHub in DevWatch, reset DevWatch or uninstall the extension
   - Used only to authenticate with GitHub's API
   - Not sent to third-party services operated by this project
   - Never shared with anyone

2. **Repository Watch List**
   - List of GitHub repositories you choose to monitor
   - Stored in Chrome's local extension storage on your device, and not synced
   - Only used to fetch activity from those repositories

3. **Extension Settings**
   - Your preferences (check interval, notification settings, theme, etc.) and the names of your favorite, muted and snoozed repositories
   - Stored in Chrome's sync storage
   - Synced across your Chrome browsers if you're signed into Chrome

4. **Activity Data**
   - Recent activity from your watched repositories (up to 2000 items)
   - Cached locally for offline viewing
   - Trimmed automatically when the activity limit is reached or cleanup rules apply

### What We DON'T Collect

- We do **NOT** receive any of the data above. There is no DevWatch server
- We do **NOT** track your browsing activity
- We do **NOT** use analytics or telemetry
- We do **NOT** sell your data, or share it beyond the requests listed under Third-Party Services

## How Data is Used

All data collected is used exclusively to provide the extension's functionality:

- Your GitHub connection authenticates API requests to GitHub
- Your repository list determines which repositories to monitor
- Your settings customize how the extension behaves
- Activity data is displayed in the extension popup for your review

## Data Storage

- The extension uses Chrome storage APIs for settings, cached activity, and GitHub sign-in handling
- Settings sync across your Chrome browsers if you use Chrome Sync
- Your GitHub sign-in, repository list and activity use local storage rather than Chrome sync, so they stay on this device
- You can clear all data at any time by uninstalling the extension or using "Reset DevWatch" in settings

## Third-Party Services

### GitHub API

This extension communicates with GitHub's API (api.github.com) to fetch repository activity. When you use this extension:

- API requests are made directly from your browser to GitHub
- Requests include your GitHub OAuth access token if you connected GitHub
- GitHub's privacy policy and terms of service apply to these interactions
- See GitHub's privacy policy at: https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement

### NPM Registry (Optional)

When you add a repository by NPM package name, the extension communicates with the NPM registry (registry.npmjs.org):

- This is entirely optional and only happens when you use the "Add by NPM package" feature
- Used to look up the GitHub repository associated with an NPM package
- No authentication or personal data is sent to NPM
- NPM's privacy policy applies to these interactions

### Google Fonts

The popup and settings pages load the Mona Sans font from Google Fonts (fonts.googleapis.com and fonts.gstatic.com):

- Google receives the request, including your IP address
- No GitHub data, settings or activity is sent
- Google's privacy policy applies to these requests

### No Other Third Parties

GitHub Devwatch does **NOT**:

- Use advertising networks
- Use analytics services
- Connect to any servers we operate
- Share data with any other third-party services

## Permissions Explained

When you connect GitHub, the extension asks GitHub for:

- **read:user**: To show which account is connected
- **repo**: Only if you choose to include private repositories. GitHub has no read-only version of this permission, so it also allows changes. The extension only reads activity

The extension requests the following Chrome permissions:

- **storage**: To save your settings, GitHub sign-in state, and activity data locally
- **alarms**: To periodically check for new repository activity
- **notifications**: To show you browser notifications for new activity
- **Host permission for api.github.com**: To fetch repository activity from GitHub's API
- **Host permission for github.com**: To sign in to GitHub from the extension

These permissions are used only for the stated functionality and nothing else.

## Your Control and Rights

You have complete control over your data:

- **View Your Data**: All settings are visible in the extension's options page
- **Delete Your Data**: Uninstall the extension to remove all data, or use "Reset DevWatch" in settings
- **Export Your Data**: Use the backup/restore feature to export your settings
- **Remove Private Access**: Untick "Include private repositories" under Setup in settings and reconnect GitHub. GitHub may keep listing the permission for DevWatch. To remove it there too, revoke the OAuth app as described below, then connect again
- **Revoke Access**: Disconnect locally in DevWatch, and revoke the OAuth app in GitHub's authorized applications settings at any time

## Security

Current builds include several concrete safeguards:

- All API requests use HTTPS
- The GitHub auth session is encrypted in local extension storage on your device and is only sent to GitHub
- The codebase includes input sanitization and GitHub URL validation checks
- Extension pages use a Content Security Policy

These measures reduce risk in normal use, but they should not be read as a formal security certification or third-party audit.

## Changes to This Policy

We may update this privacy policy from time to time. Changes will be reflected in:

- The "Last Updated" date at the top of this document
- The extension's release notes in CHANGELOG.md

## Children's Privacy

This extension is not directed at children under 13. We do not knowingly collect information from children.

## Contact

If you have questions about this privacy policy or the extension:

- Open an issue on GitHub: https://github.com/jonmartin721/devwatch-github/issues
- Developer: Jonathan Martin

## Open Source

This extension is open source. You can review the code to verify these privacy claims:
https://github.com/jonmartin721/devwatch-github

## Consent

By installing and using GitHub Devwatch, you consent to this privacy policy.

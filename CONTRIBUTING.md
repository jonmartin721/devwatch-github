# Contributing

Bug reports and ideas go in [issues](https://github.com/jonmartin721/devwatch-github/issues/new/choose). Open one before you start on anything bigger than a fix, so we can agree on it first. Report security problems [by email](SECURITY.md) instead.

## Set up

Fork and clone the repository, then run this in its folder:

```bash
npm install
npx playwright install chromium   # once, for the browser tests
```

The README covers [loading it in Chrome](README.md#development), the commands and the folders. `npm install` also adds two Git hooks: every commit is linted and checked for formatting, and every push runs `npm run validate`.

## Make a change

- Use plain JavaScript modules. There is no build step, and nothing from npm goes into the extension.
- Describe types in JSDoc comments. TypeScript checks them.
- Change what is saved with `updateLocalItems()` or `updateSyncItems()`, so two changes at the same time both survive.
- Pass text from GitHub through `escapeHtml()` before it goes into the page.
- Add a test that fails without your change. [tests/README.md](tests/README.md) explains where it goes and what is there to help.
- Look at interface changes in every theme, and try them with the keyboard.
- Add a line under Unreleased in [CHANGELOG.md](CHANGELOG.md) for anything people will notice.

## Open a pull request

Run `npm run validate` and `npm run test:e2e` first. Keep it to one subject, with one idea per commit. It can be merged once linting, types, tests, browser tests and packaging pass.

## Release a version

For maintainers. Versions follow [Semantic Versioning](https://semver.org/).

1. Set the version in `manifest.json`, and in `package.json` with `npm version X.Y.Z --no-git-tag-version`
2. Move what is under Unreleased in `CHANGELOG.md` to `## [X.Y.Z] - YYYY-MM-DD`
3. Merge that into `main`, then push a tag:

   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

The tag starts [release.yml](.github/workflows/release.yml). It checks that the versions match, runs every test, and creates the GitHub release with the zip and the changelog entry. It also sends the zip to the Chrome Web Store when the `CHROME_PUBLISHER_ID`, `GOOGLE_IDENTITY_PROVIDER` and `GOOGLE_SERVICE_ACCOUNT` repository variables are set. Without them, upload the zip in the developer dashboard.

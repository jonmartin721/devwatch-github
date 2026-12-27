#!/usr/bin/env node

// Zips the committed extension files for the Chrome Web Store.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const packagedPaths = [
  'manifest.json',
  'background.js',
  'popup',
  'options',
  'icons',
  'shared',
  'LICENSE',
  'README.md',
  'CHANGELOG.md',
];

/**
 * @param {string} output - Where to write the archive, ending in .zip or .tar
 * @param {string} [commit] - What to package
 */
export function packageExtension(output, commit = 'HEAD') {
  execFileSync(
    'git',
    ['-c', 'core.autocrlf=false', 'archive', `--output=${path.resolve(output)}`, commit, ...packagedPaths],
    { cwd: rootDir, stdio: 'inherit' }
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  const zipName = `devwatch-github-v${version}.zip`;
  packageExtension(path.join(rootDir, zipName));
  console.log(`Created ${zipName}`);
}

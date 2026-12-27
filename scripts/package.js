#!/usr/bin/env node

// Zips the committed extension files for the Chrome Web Store.

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
const zipName = `devwatch-github-v${version}.zip`;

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

execFileSync(
  'git',
  ['-c', 'core.autocrlf=false', 'archive', '--format=zip', `--output=${zipName}`, 'HEAD', ...packagedPaths],
  { cwd: rootDir, stdio: 'inherit' }
);

console.log(`Created ${zipName}`);

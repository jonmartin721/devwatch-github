#!/usr/bin/env node

// Prints the CHANGELOG.md section for the version in manifest.json.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const scriptPath = fileURLToPath(import.meta.url);
const rootDir = path.join(path.dirname(scriptPath), '..');

export function getReleaseNotes(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start === -1) {
    return '';
  }

  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  const end = length === -1 ? lines.length : start + 1 + length;
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const { version } = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  const notes = getReleaseNotes(fs.readFileSync(path.join(rootDir, 'CHANGELOG.md'), 'utf8'), version);

  if (!notes) {
    console.error(`CHANGELOG.md has no notes for ${version}`);
    process.exit(1);
  }

  console.log(notes);
}

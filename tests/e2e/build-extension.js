import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

import { packageExtension } from '../../scripts/package.js';

export const extensionPath = path.resolve('test-results/extension');

/**
 * Unpack the files that ship to the store, with changes that aren't committed yet.
 */
export default function buildExtension() {
  const archive = path.join(path.dirname(extensionPath), 'extension.tar');
  const uncommitted = execFileSync('git', ['stash', 'create'], { encoding: 'utf8' }).trim();

  rmSync(extensionPath, { recursive: true, force: true });
  mkdirSync(extensionPath, { recursive: true });
  packageExtension(archive, uncommitted || 'HEAD');
  execFileSync('tar', ['-xf', path.join('..', path.basename(archive))], { cwd: extensionPath });
  rmSync(archive);
}

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';

/**
 * On Windows and macOS a disk does not tell `Sheet.tsx` from `sheet.ts`: an import of `./Sheet.js`
 * finds whichever the bundler tries first, and the build fails there while Linux passes. A pull
 * request builds installers on Linux alone, so the names are held to it here (U.32's
 * `ShortcutSheet.tsx` beside `shortcutSheet.ts` broke develop).
 */

/** Files whose paths differ only by case, or modules that do so once their extension is dropped. */
function clashes(paths) {
  const seen = new Map();
  const found = [];
  for (const path of paths) {
    const stem = path.replace(/\.(tsx?|[cm]?jsx?)$/, '');
    const other = seen.get(stem.toLowerCase());
    if (other !== undefined && other.stem !== stem) found.push(`${other.path} and ${path}`);
    else seen.set(stem.toLowerCase(), { stem, path });
  }
  return found;
}

test('no two files differ only by case', () => {
  const root = join(import.meta.dirname, '../..');
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  assert.deepEqual(clashes(files.split('\0').filter(Boolean)), []);
});

test('a component beside a module of its name in lower case is found', () => {
  assert.deepEqual(clashes(['src/Sheet.tsx', 'src/sheet.ts']), ['src/Sheet.tsx and src/sheet.ts']);
  assert.deepEqual(clashes(['docs/A.md', 'docs/a.md']), ['docs/A.md and docs/a.md']);
  assert.deepEqual(clashes(['src/sheet.ts', 'src/sheet.test.ts', 'other/Sheet.tsx']), []);
});

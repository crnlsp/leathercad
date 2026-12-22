import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

/**
 * Two modules whose names differ only by case are one file to Windows and
 * macOS: `./ShortcutSheet.js` found `shortcutSheet.ts` there, and only there
 * did the build fail. An import names no `.ts` or `.tsx`, so neither does this.
 */
test('no two modules differ only by the case of their names', () => {
  const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.mjs'], { encoding: 'utf8' });
  const byName = Map.groupBy(files.trim().split('\n'), (file) =>
    file.replace(/\.(tsx?|mjs)$/, '').toLowerCase(),
  );
  assert.deepEqual(
    [...byName.values()].filter((same) => same.length > 1),
    [],
  );
});

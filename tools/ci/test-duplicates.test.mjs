import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/**
 * A helper copied into a second test file drifts from the first: one is fixed, the other is not.
 * Within a package it belongs in `test/` (`e2e/` keeps its own beside the specs), and a test is
 * written once. Packages are held apart, because one's tests cannot import another's.
 */

/** Shorter than this and a copy costs less to read than an import. */
const LINES = 4;

const root = join(import.meta.dirname, '../..');

/** The folder whose test files can share a helper. */
const home = (file) => /^(?:packages|apps|tests)\/[^/]+/.exec(file)?.[0] ?? 'e2e';

const plain = (code) =>
  code
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Each top-level helper and each test of a file: its name, and its code without its comments. */
export function pieces(text) {
  const helpers = text.matchAll(
    /^(?:export )?(?:(?:async )?function (\w+)[\s\S]*?^\}$|const (\w+) = [\s\S]*?;$(?=\n(?:\n|\S)))/gm,
  );
  const tests = text.matchAll(/^( *)(?:it|test)\((['"`])(.*?)\2, [\s\S]*?^\1\}(?:, \d+)?\);$/gm);
  return [
    ...[...helpers].map((m) => ({ name: m[1] ?? m[2], code: m[0] })),
    // Its title aside: the same test under two titles is still one test.
    ...[...tests].map((m) => ({ name: `"${m[3]}"`, code: m[0].replace(m[3], '') })),
  ].filter(({ code }) => code.split('\n').length >= LINES);
}

/** Every piece found twice in one home. */
export function copies(files) {
  const seen = new Map();
  for (const { file, text } of files) {
    for (const { name, code } of pieces(text)) {
      const key = `${home(file)} ${plain(code)}`;
      seen.set(key, [...(seen.get(key) ?? []), `${name} in ${file}`]);
    }
  }
  return [...seen.values()].filter((places) => places.length > 1);
}

test('finds a helper written twice in one package, and not one in another', () => {
  const helper = 'const at = (x) => {\n  // why\n  const y = x;\n  return y;\n};\n\n';
  const file = (path, text = helper) => ({ file: path, text });

  assert.equal(
    copies([file('packages/a/src/x.test.ts'), file('packages/a/src/y.test.ts')]).length,
    1,
  );
  assert.equal(
    copies([file('packages/a/src/x.test.ts'), file('packages/b/src/y.test.ts')]).length,
    0,
  );
});

test('finds a test written twice under two titles', () => {
  const body = (title) =>
    `  it('${title}', () => {\n    const a = 1;\n    expect(a).toBe(1);\n  });\n`;
  const text = `describe('a', () => {\n${body('one')}\n${body('two')}});\n`;

  assert.equal(copies([{ file: 'packages/a/src/x.test.ts', text }]).length, 1);
});

test('no helper and no test is written twice in a package', () => {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '*.test.ts', '*.test.tsx', 'packages/*/test/*.ts', 'tests/*.ts', 'e2e/*.ts'],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    .filter((file) => file !== '')
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));

  assert.deepEqual(copies(files), []);
});

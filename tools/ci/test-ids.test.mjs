import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * `expect(getByTestId('x')).toHaveCount(0)` passes for ever once nothing in the
 * app is called `x`: renamed, removed, or misspelt from the start. So an id an
 * E2E test says is absent must be one the app can render.
 */

const read = (...globs) =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...globs], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file !== '')
    .flatMap((file) => {
      try {
        return [{ file, text: readFileSync(file, 'utf8') }];
      } catch {
        return []; // Deleted, and not yet committed.
      }
    });

/** The ids a file says are absent, written out: a built one cannot be looked up. */
function absentIds(text) {
  return [...text.matchAll(/expect\((?:(?!expect\()[^;])*?\)\s*\.toHaveCount\(0\)/g)].flatMap(
    (statement) => {
      const ids = [...statement[0].matchAll(/getByTestId\(\s*'([^']+)'\s*,?\s*\)/g)];
      const last = ids.at(-1);
      return last === undefined ? [] : [last[1]];
    },
  );
}

/** Whether the app's source gives something this id, whole or built from a template. */
function rendersIn(source) {
  const written = new Set();
  const built = [];
  // Whatever is given to a test id, up to the end of its value: a string, a template, a choice of them.
  for (const [, value] of source.matchAll(
    /(?:data-testid|\b\w*[tT]estId\w*)\??\s*[=:]\s*(\{(?:`[^`]*`|[^`}])*\}|[^\n]*)/g,
  )) {
    for (const [, quoted] of value.matchAll(/['"]([\w-]+)['"]/g)) written.add(quoted);
    for (const [, template] of value.matchAll(/`([^`]+)`/g)) {
      const parts = template.split(/\$\{[^}]*\}/);
      if (parts.join('').length < 3) continue;
      built.push(new RegExp(`^${parts.join('.+')}$`));
    }
  }
  return (id) => written.has(id) || built.some((pattern) => pattern.test(id));
}

/** The ids a file finds something by, which a passing test proves the app renders. */
function usedIds(text) {
  const all = [...text.matchAll(/getByTestId\(\s*'([^']+)'/g)].map(([, id]) => id);
  for (const id of absentIds(text)) all.splice(all.indexOf(id), 1);
  return all;
}

test('every test id an E2E test says is absent is one the app can render', () => {
  const app = read('apps/desktop/src/renderer/*.ts', 'apps/desktop/src/renderer/*.tsx')
    .filter(({ file }) => !file.includes('.test.'))
    .map(({ text }) => text)
    .join('\n');
  const renders = rendersIn(app);

  const e2e = read('e2e/*.ts');
  const used = new Set(e2e.flatMap(({ text }) => usedIds(text)));
  const dead = e2e.flatMap(({ file, text }) =>
    absentIds(text)
      .filter((id) => !renders(id) && !used.has(id))
      .map((id) => `${file}: ${id}`),
  );

  assert.deepEqual(dead, []);
});

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { readWithin } from './readWithin.js';

const folder = mkdtempSync(join(tmpdir(), 'leathercad-read-within-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const file = (name: string, content: string): string => {
  const path = join(folder, name);
  writeFileSync(path, content);
  return path;
};

describe('readWithin', () => {
  it('reads a file up to the limit, whole', async () => {
    await expect(readWithin(file('a', 'abc'), 3)).resolves.toEqual(new TextEncoder().encode('abc'));
    await expect(readWithin(file('empty', ''), 3)).resolves.toEqual(new Uint8Array());
  });

  it('is null for a file over the limit', async () => {
    await expect(readWithin(file('big', 'abcd'), 3)).resolves.toBeNull();
  });

  it('is null for what is not a file', async () => {
    await expect(readWithin(folder, 1000)).resolves.toBeNull();
  });

  it('rejects for a file that is not there', async () => {
    await expect(readWithin(join(folder, 'gone'), 3)).rejects.toThrow();
  });
});

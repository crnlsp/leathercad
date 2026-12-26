import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['stat']);
});

import { refusals } from './refusals.js';
import { isGone } from './setAside.js';

let dir: string;
beforeEach(() => {
  refusals.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'leathercad-aside-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A project said to be gone is taken off the recent list, and its tab is not opened again. */
it('a file is gone only when it is not there, not when it is out of reach for now', async () => {
  const file = join(dir, 'Belt.lcp');
  expect(await isGone(file)).toBe(true);
  writeFileSync(file, 'belt');
  expect(await isGone(file)).toBe(false);
  for (const code of ['EACCES', 'EBUSY', 'EIO', 'ETIMEDOUT']) {
    refusals.push({ call: 'stat', code });
    expect(await isGone(file), code).toBe(false);
  }
});

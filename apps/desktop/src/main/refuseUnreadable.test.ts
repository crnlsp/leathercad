import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RESOURCE_LIMITS } from '@leathercad/core';
import { afterAll, describe, expect, it } from 'vitest';

import { REFUSAL } from '../shared/refusals.js';
import { refuseUnreadable } from './refuseUnreadable.js';

const dir = mkdtempSync(join(tmpdir(), 'leathercad-unreadable-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A file of so many bytes, of which none takes room on the disk. */
async function sized(name: string, bytes: number) {
  const path = join(dir, name);
  writeFileSync(path, '');
  truncateSync(path, bytes);
  return stat(path);
}

describe('a project that cannot be one, whatever is in it (1.8’s QA, L18)', () => {
  it('is refused before it is read: a folder, and a file past the limit', async () => {
    const folder = join(dir, 'Patterns.lcp');
    mkdirSync(folder);
    const found = await stat(folder);
    expect(() => refuseUnreadable(found)).toThrow(REFUSAL.folder);

    const over = await sized('Huge.lcp', RESOURCE_LIMITS.archiveBytes + 1);
    expect(() => refuseUnreadable(over)).toThrow(REFUSAL.tooLarge);
  });

  it('is not one as large as a project may be', async () => {
    const at = await sized('Large.lcp', RESOURCE_LIMITS.archiveBytes);
    expect(() => refuseUnreadable(at)).not.toThrow();
  });
});

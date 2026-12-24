import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { KeptCopies } from './keptCopies.js';

/** Unsaved work kept as the window closes (8.12), against a real folder. */

let root: string;
let dir: string;
const WALLET = '01JB5M00000000000000WALLET';
const BELT = '01JB5M000000000000000BELT0';
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'leathercad-kept-'));
  dir = join(root, 'unsaved');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('kept copies', () => {
  it('writes a tab’s copy whole, and reads it back', async () => {
    const kept = new KeptCopies(dir);
    await kept.write(WALLET, bytes('the wallet'));
    expect(new TextDecoder().decode((await kept.read(WALLET))!)).toBe('the wallet');
    expect(kept.has(WALLET)).toBe(true);
    expect(kept.has(BELT)).toBe(false);
  });

  it('knows a copy left on disk only once it is handed over', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('last time'));
    const next = new KeptCopies(dir);
    expect(next.has(WALLET)).toBe(false);
    expect(await next.read(WALLET)).not.toBeNull();
  });

  it('removes the copies a session no longer names, and nothing else', async () => {
    const kept = new KeptCopies(dir);
    await kept.write(WALLET, bytes('the wallet'));
    await kept.write(BELT, bytes('the belt'));
    writeFileSync(join(dir, 'notes.txt'), 'not a copy');
    await kept.keepOnly(new Set([BELT]));
    expect(readdirSync(dir).sort()).toEqual([`${BELT}.lcp`, 'notes.txt']);
  });

  it('lets a session go on naming a copy it was handed, so a crash straight after a start loses nothing (QA3)', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('kept'));
    const next = new KeptCopies(dir);
    expect(await next.read(WALLET)).not.toBeNull();
    expect(next.has(WALLET)).toBe(true);
    expect(await next.read(BELT)).toBeNull();
    expect(next.has(BELT)).toBe(false);
  });

  it('refuses a tab that is not a ULID: a tab never names a path', async () => {
    const kept = new KeptCopies(dir);
    await expect(kept.write('../../project', bytes('x'))).rejects.toThrow();
    expect(await kept.read('../../project')).toBeNull();
    expect(existsSync(dir)).toBe(false);
  });
});

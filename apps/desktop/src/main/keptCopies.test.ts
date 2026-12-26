import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['readFile', 'readdir', 'rename']);
});

import { KeptCopies } from './keptCopies.js';
import { refusals } from './refusals.js';

/** Unsaved work kept as the window closes (8.12), against a real folder. */

let root: string;
let dir: string;
const WALLET = '01JB5M00000000000000WALLET';
const BELT = '01JB5M000000000000000BELT0';
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

beforeEach(() => {
  refusals.length = 0;
  root = mkdtempSync(join(tmpdir(), 'leathercad-kept-'));
  dir = join(root, 'unsaved');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The tab the wallet's copy is work of, as the last session had it. */
const belt = {
  path: '/p/Belt.lcp',
  kept: WALLET,
  view: 'sheets' as const,
  camera: { x: 1, y: 2, percent: 50 },
  seen: 1234,
};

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

  it('sets aside a copy that is damaged: never handed over again, and never deleted', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('damaged'));
    const next = new KeptCopies(dir);
    await next.read(WALLET);
    expect(await next.setAside(WALLET)).toBe(join(dir, `${WALLET}.lcp.corrupt`));
    expect(next.has(WALLET)).toBe(false);
    expect((await next.naming({ tabs: [], active: null })).tabs).toEqual([]);
    // The starts after it, whose session does not name it.
    await new KeptCopies(dir).keepOnly(new Set());
    expect(readdirSync(dir)).toEqual([`${WALLET}.lcp.corrupt`]);
    expect(await new KeptCopies(dir).all()).toEqual([]);
  });

  it('goes on naming one it could not move, so no start deletes it', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('damaged'));
    const next = new KeptCopies(dir);
    await next.read(WALLET, belt);
    refusals.push({ call: 'rename', code: 'EBUSY' });
    expect(await next.setAside(WALLET)).toBe(join(dir, `${WALLET}.lcp`));
    expect(await next.naming({ tabs: [], active: null })).toEqual({ tabs: [belt], active: null });
    expect(next.has(WALLET)).toBe(true);
    expect(readFileSync(join(dir, `${WALLET}.lcp`), 'utf8')).toBe('damaged');
  });

  it('never writes over one set aside before', async () => {
    const kept = new KeptCopies(dir);
    for (const which of ['first', 'second']) {
      await kept.write(WALLET, bytes(which));
      await kept.setAside(WALLET);
    }
    expect(readFileSync(join(dir, `${WALLET}.lcp.corrupt`), 'utf8')).toBe('first');
    expect(readFileSync(join(dir, `${WALLET}.lcp.corrupt-2`), 'utf8')).toBe('second');
  });

  it('says where a copy that is not there was set aside, by a start that did not say so', async () => {
    const kept = new KeptCopies(dir);
    await kept.write(WALLET, bytes('damaged'));
    const aside = await kept.setAside(WALLET);
    const next = new KeptCopies(dir);
    expect(await next.read(WALLET)).toBeNull();
    expect(await next.setAsideBefore(WALLET)).toBe(aside);
    expect(await next.setAsideBefore(BELT)).toBeNull();
  });

  it('sets aside only a copy it was handed or wrote', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('not mine'));
    await expect(new KeptCopies(dir).setAside(WALLET)).rejects.toThrow();
    await expect(new KeptCopies(dir).setAside('../../project')).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([`${WALLET}.lcp`]);
  });

  it('lists every copy there is, for a start that has lost its list of tabs', async () => {
    const kept = new KeptCopies(dir);
    expect(await kept.all()).toEqual([]);
    await kept.write(WALLET, bytes('the wallet'));
    await kept.write(BELT, bytes('the belt'));
    writeFileSync(join(dir, 'notes.txt'), 'not a copy');
    expect([...(await kept.all())].sort()).toEqual([BELT, WALLET].sort());
  });

  it('refuses a tab that is not a ULID: a tab never names a path', async () => {
    const kept = new KeptCopies(dir);
    await expect(kept.write('../../project', bytes('x'))).rejects.toThrow();
    expect(await kept.read('../../project')).toBeNull();
    expect(existsSync(dir)).toBe(false);
  });
});

describe('a kept copy a start could not open', () => {
  it.each(['EBUSY', 'EMFILE'])(
    'is as it was, and named for the next start with its project, after one %s',
    async (code) => {
      await new KeptCopies(dir).write(WALLET, bytes('the wallet'));
      const start = new KeptCopies(dir);
      refusals.push({ call: 'readFile', code });
      await expect(start.read(WALLET, belt)).rejects.toThrow(code);
      expect(readdirSync(dir)).toEqual([`${WALLET}.lcp`]);

      // The project open as last saved, moved on in: the copy is its tab's.
      const open = { ...belt, kept: null, view: 'design' as const, camera: null };
      const { seen: _seen, ...unwatched } = open;
      const other = { ...unwatched, path: '/p/Bag.lcp' };
      const named = await start.naming({ tabs: [other, unwatched], active: 0 });
      expect(named).toEqual({ tabs: [other, { ...open, kept: WALLET }], active: 0 });

      // The next start opens it, and only what the session says is kept from then on.
      const next = new KeptCopies(dir);
      await next.keepOnly(new Set(named.tabs.flatMap(({ kept }) => kept ?? [])));
      expect(await next.read(WALLET, belt)).toEqual(bytes('the wallet'));
      expect((await next.naming({ tabs: [], active: null })).tabs).toEqual([]);
    },
  );

  it('is work of its own beside its project’s newer work, which is kept too', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('older'));
    const start = new KeptCopies(dir);
    await start.read(WALLET, belt);
    start.hold(WALLET);
    const newer = { ...belt, kept: BELT };
    expect((await start.naming({ tabs: [newer], active: 0 })).tabs).toEqual([
      newer,
      { ...belt, path: null },
    ]);
  });

  it('is let go of once a start opens it', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('the wallet'));
    const start = new KeptCopies(dir);
    refusals.push({ call: 'readFile', code: 'EBUSY' });
    await expect(start.read(WALLET)).rejects.toThrow('EBUSY');
    // macOS: the window closed, and the next one is handed the session again.
    await start.read(WALLET);
    expect((await start.naming({ tabs: [], active: null })).tabs).toEqual([]);
  });
});

describe('kept copies that cannot be listed', () => {
  it('are not none', async () => {
    refusals.push({ call: 'readdir', code: 'EMFILE' });
    await expect(new KeptCopies(dir).all()).rejects.toThrow('EMFILE');
    expect(await new KeptCopies(dir).all()).toEqual([]);
  });

  it('keep a session from being kept until they can be, and are named in it then', async () => {
    await new KeptCopies(dir).write(WALLET, bytes('the wallet'));
    const start = new KeptCopies(dir);
    refusals.push({ call: 'readdir', code: 'EMFILE' }, { call: 'readdir', code: 'EMFILE' });
    await expect(start.all()).rejects.toThrow('EMFILE');
    await start.write(BELT, bytes('the belt'));
    const session = { tabs: [{ ...belt, kept: BELT }], active: 0 };
    await expect(start.naming(session)).rejects.toThrow('EMFILE');
    expect((await start.naming(session)).tabs.map(({ kept }) => kept)).toEqual([BELT, WALLET]);
  });
});

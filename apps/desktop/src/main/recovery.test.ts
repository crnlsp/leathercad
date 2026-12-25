import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['readFile', 'stat', 'rename']);
});

import { RecoveryStore } from './recovery.js';
import { refusals } from './refusals.js';

/**
 * Crash recovery's file handling (slice 5.3b), against a real directory.
 *
 * Every rule here is about not losing, and not overwriting, someone's work:
 * a copy is whole or absent, a live session is never touched, a corrupt copy
 * is set aside rather than trusted, and nothing is deleted before its time.
 */

let dir: string;
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const files = (): string[] => readdirSync(dir).sort();
/** A tab's id, which names its copy since 8.12: a ULID. */
const TAB = '01JB5M0000000000000000TAB1';
const OTHER_TAB = '01JB5M0000000000000000TAB2';

function session(pid: number, startedAt = 1000): RecoveryStore {
  return new RecoveryStore(dir, { pid, startedAt });
}

beforeEach(() => {
  refusals.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'leathercad-recovery-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('writing a copy', () => {
  it('writes the whole copy under the session’s own name, with nothing left over', async () => {
    const store = session(101);
    await store.write(TAB, bytes('first'));
    await store.write(TAB, bytes('second'));

    expect(files()).toEqual([`101-1000-${TAB}.lcp`]);
    expect(readFileSync(join(dir, `101-1000-${TAB}.lcp`), 'utf8')).toBe('second');
  });

  it('creates the directory it needs', async () => {
    const nested = join(dir, 'state', 'recovery');
    const store = new RecoveryStore(nested, { pid: 7, startedAt: 1 });
    await store.write(TAB, bytes('x'));
    expect(readdirSync(nested)).toEqual([`7-1-${TAB}.lcp`]);
  });

  it('clears only its own copy', async () => {
    const mine = session(101);
    const theirs = session(202);
    await mine.write(TAB, bytes('mine'));
    await theirs.write(TAB, bytes('theirs'));

    await mine.clear(TAB);
    await mine.clear(TAB); // clearing twice is not an error
    expect(files()).toEqual([`202-1000-${TAB}.lcp`]);
  });
});

describe('saving while a copy is being written', () => {
  // The invariant: saving must not leave a stale copy that a later start
  // offers as if it were newer unsaved work. The renderer asks for a copy on
  // a timer and for a clear when the project is saved; the two arrive in that
  // order, but a write is a temporary file and a rename, and a clear that ran
  // while the write was still in flight was undone by the rename landing
  // after it.
  it('clears a copy whose write was still in flight when the project was saved', async () => {
    const store = session(101);
    const writing = store.write(TAB, bytes('unsaved work'));
    const clearing = store.clear(TAB); // the save lands mid-write
    await Promise.all([writing, clearing]);

    expect(files()).toEqual([]);
    expect(await session(102).findAbandoned()).toBeNull();
  });

  it('keeps the order it was asked in: a write after the clear is kept', async () => {
    const store = session(101);
    const first = store.write(TAB, bytes('before the save'));
    const cleared = store.clear(TAB);
    const after = store.write(TAB, bytes('edited after the save'));
    await Promise.all([first, cleared, after]);

    expect(readFileSync(join(dir, `101-1000-${TAB}.lcp`), 'utf8')).toBe('edited after the save');
  });

  it('does not let a write still in flight at a clean exit leave a copy behind', async () => {
    // A clean exit deletes synchronously, on its way out; a write that lands
    // after it would be offered by the next start as work the maker never
    // saved.
    const store = session(101);
    const writing = store.write(TAB, bytes('unsaved work'));
    store.releaseOnQuit();
    await writing;
    expect(files()).toEqual([]);
  });

  it('leaves the last whole copy as it was when the next cannot be written', async () => {
    const store = session(101);
    await store.write(TAB, bytes('a minute ago'));
    // Bytes no file can take, in place of a disk with no room for them.
    await expect(store.write(TAB, { length: 1 } as Uint8Array)).rejects.toThrow();
    expect(files()).toEqual([`101-1000-${TAB}.lcp`]);
    expect(readFileSync(join(dir, `101-1000-${TAB}.lcp`), 'utf8')).toBe('a minute ago');
  });

  it('carries on after a failed write, so the clear still happens', async () => {
    const store = session(101);
    rmSync(dir, { recursive: true, force: true });
    writeFileSync(dir, 'not a directory'); // the write cannot succeed
    const failing = store.write(TAB, bytes('x'));
    const clearing = store.clear(TAB);
    await expect(failing).rejects.toThrow();
    await expect(clearing).resolves.toBeUndefined();
    rmSync(dir, { force: true });
    mkdirSync(dir);
  });
});

describe('finding what a crash left behind', () => {
  it('offers nothing when there is nothing', async () => {
    expect(await session(1).findAbandoned()).toBeNull();
  });

  it('never offers its own copy', async () => {
    const me = session(101);
    await me.write(TAB, bytes('mine'));

    expect(await me.findAbandoned()).toBeNull();
  });

  // Only one LeatherCAD runs (8.11), so a copy that is not this session's is a
  // dead one's, whatever has its process number now: another program, after a
  // restart, or this very app where it has the same number at every start.
  it('offers a crashed session’s copy though its process number is in use again', async () => {
    await session(process.pid, 1).write(TAB, bytes('from before the crash'));
    await session(1, 1).write(OTHER_TAB, bytes('process 1 always runs'));

    const me = new RecoveryStore(dir, { pid: process.pid, startedAt: 2 });
    const first = await me.findAbandoned();
    await me.adopt(first!.id);
    const second = await me.findAbandoned();
    expect([first!.id, second?.id].sort()).toEqual(
      [`${String(process.pid)}-1-${TAB}`, `1-1-${OTHER_TAB}`].sort(),
    );
  });

  it('offers a crashed session’s copy, the newest first', async () => {
    const older = session(301, 1);
    await older.write(TAB, bytes('older'));
    const newer = session(302, 2);
    await newer.write(TAB, bytes('newer'));
    utimesSync(join(dir, `301-1-${TAB}.lcp`), new Date(1_000_000), new Date(1_000_000));
    utimesSync(join(dir, `302-2-${TAB}.lcp`), new Date(2_000_000), new Date(2_000_000));

    const found = await session(101).findAbandoned();
    expect(found?.id).toBe(`302-2-${TAB}`);
    expect(new TextDecoder().decode(found!.data)).toBe('newer');
    expect(found?.savedAt).toBe(new Date(2_000_000).toISOString());
  });

  it('survives a crash in the middle of a write: the last whole copy is what is found', async () => {
    const crashed = session(401);
    await crashed.write(TAB, bytes('whole'));
    // The process died between writing the temporary file and renaming it.
    writeFileSync(join(dir, `401-1000-${TAB}.lcp.abc123.tmp`), 'half a zi');

    const me = session(101);
    const found = await me.findAbandoned();
    expect(new TextDecoder().decode(found!.data)).toBe('whole');
    // The dead session's scrap is swept; nothing ever reads it.
    expect(files()).toEqual([`401-1000-${TAB}.lcp`]);
  });

  it('leaves this process’s own temporary file alone: a window that died may have been mid-write', async () => {
    const me = session(501);
    await me.write(TAB, bytes('mine'));
    writeFileSync(join(dir, `501-1000-${TAB}.lcp.def456.tmp`), 'being written');
    me.rendererGone();
    await me.findAbandoned();
    expect(files()).toContain(`501-1000-${TAB}.lcp.def456.tmp`);
  });

  it.each(['EBUSY', 'EMFILE'])(
    'finds a copy whose read fails once with %s, says why, and leaves it for the next start',
    async (code) => {
      await session(801).write(TAB, bytes('the work'));
      await session(802).write(TAB, bytes('behind it'));
      utimesSync(join(dir, `802-1000-${TAB}.lcp`), new Date(1000), new Date(1000));
      const me = session(101);
      refusals.push({ call: 'readFile', code });
      const found = await me.findAbandoned();
      expect(found).toMatchObject({ id: `801-1000-${TAB}`, data: null });
      expect(found?.refusal).toMatch(new RegExp(`^${code}`));
      await me.keep(found!.id);
      expect((await me.findAbandoned())?.data).toEqual(bytes('behind it'));
      me.releaseOnQuit();
      expect((await session(102).findAbandoned())?.data).toEqual(bytes('the work'));
    },
  );

  it('finds a copy the disk will not date, after the others', async () => {
    await session(801).write(TAB, bytes('the work'));
    refusals.push({ call: 'stat', code: 'EMFILE' });
    expect((await session(101).findAbandoned())?.data).toEqual(bytes('the work'));
  });

  it('fails, rather than finds nothing, when it cannot look', async () => {
    const inTheWay = join(dir, 'recovery');
    writeFileSync(inTheWay, 'a file where the folder should be');
    const store = new RecoveryStore(inTheWay, { pid: 7, startedAt: 1 });
    await expect(store.findAbandoned()).rejects.toThrow(/ENOTDIR|ENOENT/);
    // But no folder at all is only a first start.
    await expect(
      new RecoveryStore(join(dir, 'none'), { pid: 7, startedAt: 1 }).findAbandoned(),
    ).resolves.toBeNull();
  });

  it('ignores files that are not recovery copies', async () => {
    writeFileSync(join(dir, 'notes.txt'), 'hello');
    writeFileSync(join(dir, 'project.lcp'), 'a project somebody put here');
    expect(await session(101).findAbandoned()).toBeNull();
    expect(files()).toEqual(['notes.txt', 'project.lcp']);
  });
});

describe('answering the offer', () => {
  it('keeps a copy the maker declined, and lets it go only at a clean exit', async () => {
    const crashed = session(601);
    await crashed.write(TAB, bytes('declined'));

    const me = session(101);
    const found = await me.findAbandoned();
    await me.adopt(found!.id);
    // Not offered twice in the same session, and still on disk.
    expect(await me.findAbandoned()).toBeNull();
    expect(files()).toEqual([`601-1000-${TAB}.lcp`]);

    me.releaseOnQuit();
    expect(files()).toEqual([]);
  });

  it('sets a corrupt copy aside instead of offering it again or deleting it', async () => {
    const crashed = session(701);
    await crashed.write(TAB, bytes('not a zip at all'));

    const me = session(101);
    const found = await me.findAbandoned();
    const at = await me.setAside(found!.id);

    // Where it is now, to be told.
    expect(at).toBe(join(dir, `701-1000-${TAB}.lcp.corrupt`));
    expect(files()).toEqual([`701-1000-${TAB}.lcp.corrupt`]);
    expect(await me.findAbandoned()).toBeNull();
    me.releaseOnQuit();
    expect(files()).toEqual([`701-1000-${TAB}.lcp.corrupt`]);
  });

  it('leaves a corrupt copy that cannot be moved where it is, and still goes on to the next', async () => {
    await session(701).write(TAB, bytes('not a zip at all'));
    await session(702).write(TAB, bytes('good'));
    utimesSync(join(dir, `702-1000-${TAB}.lcp`), new Date(1000), new Date(1000));
    refusals.push({ call: 'rename', code: 'EBUSY' });

    const me = session(101);
    expect(await me.setAside((await me.findAbandoned())!.id)).toBe(
      join(dir, `701-1000-${TAB}.lcp`),
    );
    expect((await me.findAbandoned())?.id).toBe(`702-1000-${TAB}`);
    me.releaseOnQuit();
    expect(readFileSync(join(dir, `701-1000-${TAB}.lcp`), 'utf8')).toBe('not a zip at all');
  });

  it('keeps a copy this build cannot open through a clean exit, and does not hide the one behind it', async () => {
    await session(701).write(TAB, bytes('beyond this build'));
    await session(702).write(TAB, bytes('good'));
    utimesSync(join(dir, `702-1000-${TAB}.lcp`), new Date(1000), new Date(1000));

    const me = session(101);
    await me.keep((await me.findAbandoned())!.id);
    expect((await me.findAbandoned())?.id).toBe(`702-1000-${TAB}`);
    me.releaseOnQuit();
    expect((await session(102).findAbandoned())?.id).toBe(`701-1000-${TAB}`);
  });

  it('refuses to act on anything but a recovery copy’s id', async () => {
    const me = session(101);
    await expect(me.adopt('../project')).rejects.toThrow();
    await expect(me.setAside('/etc/passwd')).rejects.toThrow();
    await expect(me.keep('../project')).rejects.toThrow();
  });
});

describe('recovering: the recovered tab’s own copy, then the old one taken over', () => {
  // The renderer asks for both at once, so a quit just after recovering finds
  // them both asked; the store keeps them in order.
  async function crashedCopy(): Promise<string> {
    const crashed = session(601);
    await crashed.write(TAB, bytes('before the crash'));
    return (await session(101).findAbandoned())!.id;
  }

  it('takes the old copy over only once the new one is written: one is on disk at every moment', async () => {
    const old = await crashedCopy();
    const me = session(101);
    const writing = me.write(OTHER_TAB, bytes('recovered'));
    const adopting = me.adopt(old);
    me.releaseOnQuit(); // a clean exit before either has landed
    await Promise.all([writing, adopting]);

    expect(files()).toEqual([`${old}.lcp`]);
  });

  it('leaves nothing behind at a clean exit that waits for what was asked', async () => {
    const old = await crashedCopy();
    const me = session(101);
    void me.write(OTHER_TAB, bytes('recovered'));
    void me.adopt(old);
    void me.clear(OTHER_TAB); // saved at once
    await me.settled();
    me.releaseOnQuit();

    expect(files()).toEqual([]);
  });

  it('offers the old copy to the next window when the one taking it over dies first', async () => {
    const old = await crashedCopy();
    const me = session(101);
    const writing = me.write(OTHER_TAB, bytes('recovered'));
    const adopting = me.adopt(old);
    me.rendererGone();
    await Promise.all([writing, adopting]);
    me.releaseOnQuit();

    expect(files()).toContain(`${old}.lcp`);
  });
});

describe('a clean exit', () => {
  it('removes this session’s copy and the ones it took over, and nobody else’s', async () => {
    const other = session(202);
    await other.write(TAB, bytes('theirs'));
    const me = session(101);
    await me.write(TAB, bytes('mine'));

    me.releaseOnQuit();
    expect(files()).toEqual([`202-1000-${TAB}.lcp`]);
  });

  it('keeps everything when told the window crashed, so the next start can offer it', async () => {
    const me = session(101);
    await me.write(TAB, bytes('mine'));
    me.rendererGone();
    me.releaseOnQuit();
    expect(files()).toEqual([`101-1000-${TAB}.lcp`]);
    expect(statSync(join(dir, `101-1000-${TAB}.lcp`)).size).toBeGreaterThan(0);
  });
});

/**
 * QA2, F1: a window whose whole interface failed to draw — a render error no
 * notice could catch — lives on, blank, and its close asks nothing. Its quit
 * is not a clean exit.
 */
describe('a quit after the window failed', () => {
  it('keeps the window’s copy, and the next start offers it', async () => {
    const me = session(101);
    await me.write(TAB, bytes('before the failure'));
    me.windowFailed();
    me.releaseOnQuit();

    const next = session(102);
    const found = await next.findAbandoned();
    expect(found?.id).toBe(`101-1000-${TAB}`);
    expect(new TextDecoder().decode(found?.data)).toBe('before the failure');
  });

  it('keeps the copy the failed window writes last, as it fails', async () => {
    const me = session(101);
    await me.write(TAB, bytes('a minute old'));
    me.windowFailed();
    await me.write(TAB, bytes('the latest work'));
    me.releaseOnQuit();

    const kept = files().map((name) => readFileSync(join(dir, name), 'utf8'));
    expect(kept).toContain('the latest work');
  });

  it('keeps the copies the session had taken over from a crash before', async () => {
    const old = `202-1000-${TAB}`;
    writeFileSync(join(dir, `${old}.lcp`), 'theirs');
    const me = session(101);
    await me.adopt(old);
    me.windowFailed();
    me.releaseOnQuit();

    expect(files()).toContain(`${old}.lcp`);
  });
});

describe('a window opened again after its renderer crashed (macOS keeps the app running)', () => {
  it('offers the crashed renderer’s copy, though its process is still alive', async () => {
    const me = session(101);
    await me.write(TAB, bytes('before the crash'));
    me.rendererGone();

    const found = await me.findAbandoned();
    expect(found?.id).toBe(`101-1000-${TAB}`);
    expect(new TextDecoder().decode(found?.data)).toBe('before the crash');
  });

  it('never lets the new window’s clean start delete it', async () => {
    const me = session(101);
    await me.write(TAB, bytes('before the crash'));
    me.rendererGone();

    // The new renderer mounts clean and clears "its" copy.
    await me.clear(TAB);
    expect(files()).toContain(`101-1000-${TAB}.lcp`);
  });

  it('writes the new window’s copy under a name of its own', async () => {
    const me = session(101);
    await me.write(TAB, bytes('before the crash'));
    me.rendererGone();
    await me.write(TAB, bytes('after'));

    expect(readFileSync(join(dir, `101-1000-${TAB}.lcp`), 'utf8')).toBe('before the crash');
    expect(files()).toHaveLength(2);
    // And the new copy is its own, so it is never offered back to itself.
    expect((await me.findAbandoned())?.id).toBe(`101-1000-${TAB}`);
  });

  it('lets the copy go at a clean exit once the new window has taken it over', async () => {
    const me = session(101);
    await me.write(TAB, bytes('before the crash'));
    me.rendererGone();
    await me.adopt(`101-1000-${TAB}`);
    me.releaseOnQuit();
    expect(files()).toEqual([]);
  });

  it('still lets the new window’s own copy go at a clean exit', async () => {
    const me = session(101);
    me.rendererGone();
    await me.write(TAB, bytes('after'));
    me.releaseOnQuit();
    expect(files()).toEqual([]);
  });

  it('keeps a copy taken over before the crash, for the next window or start to offer', async () => {
    const earlier = session(202);
    await earlier.write(TAB, bytes('an earlier crash'));
    const me = session(101);
    await me.adopt(`202-1000-${TAB}`);
    me.rendererGone();
    me.releaseOnQuit();

    expect(files()).toEqual([`202-1000-${TAB}.lcp`]);
  });

  it('offers what the second of two crashed windows left', async () => {
    const me = session(101);
    await me.write(TAB, bytes('first'));
    me.rendererGone();
    await me.adopt(`101-1000-${TAB}`);
    await me.write(TAB, bytes('second'));
    utimesSync(join(dir, `101-1000-${TAB}.lcp`), new Date(1000), new Date(1000));
    me.rendererGone();

    const found = await me.findAbandoned();
    expect(found?.id).toBe(`101-1001-${TAB}`);
    expect(new TextDecoder().decode(found?.data)).toBe('second');
  });

  it('puts a write the crashed window asked for where that window’s copy is', async () => {
    const me = session(101);
    const inFlight = me.write(TAB, bytes('last words'));
    me.rendererGone();
    await inFlight;
    await me.clear(TAB);

    expect(readFileSync(join(dir, `101-1000-${TAB}.lcp`), 'utf8')).toBe('last words');
  });
});

describe('a copy per tab (8.12)', () => {
  it('keeps each tab’s copy apart, and clears only the one asked', async () => {
    const me = session(101);
    await me.write(TAB, bytes('wallet'));
    await me.write(OTHER_TAB, bytes('belt'));
    expect(files()).toEqual([`101-1000-${TAB}.lcp`, `101-1000-${OTHER_TAB}.lcp`]);

    await me.clear(TAB);
    expect(files()).toEqual([`101-1000-${OTHER_TAB}.lcp`]);
  });

  it('offers every tab a crashed session left, one after another', async () => {
    const crashed = session(301);
    await crashed.write(TAB, bytes('wallet'));
    await crashed.write(OTHER_TAB, bytes('belt'));

    const me = session(101);
    const first = await me.findAbandoned();
    await me.adopt(first!.id);
    const second = await me.findAbandoned();
    expect(second).not.toBeNull();
    expect(second!.id).not.toBe(first!.id);
    await me.adopt(second!.id);
    expect(await me.findAbandoned()).toBeNull();
  });

  it('still finds a copy 1.5 left, one per session with no tab', async () => {
    writeFileSync(join(dir, '301-1000.lcp'), 'from 1.5');
    const found = await session(101).findAbandoned();
    expect(found?.id).toBe('301-1000');
  });

  it('removes all of this session’s tabs’ copies at a clean exit', async () => {
    const me = session(101);
    await me.write(TAB, bytes('wallet'));
    await me.write(OTHER_TAB, bytes('belt'));
    me.releaseOnQuit();
    expect(files()).toEqual([]);
  });

  it('keeps every tab’s copy when the window crashed, and offers them', async () => {
    const me = session(101);
    await me.write(TAB, bytes('wallet'));
    await me.write(OTHER_TAB, bytes('belt'));
    me.rendererGone();
    const first = await me.findAbandoned();
    await me.adopt(first!.id);
    expect(await me.findAbandoned()).not.toBeNull();
  });

  it('refuses a tab that is not a ULID: a tab never names a path', async () => {
    const me = session(101);
    await expect(me.write('../../project', bytes('x'))).rejects.toThrow();
    await expect(me.clear('a/b')).rejects.toThrow();
    expect(files()).toEqual([]);
  });
});

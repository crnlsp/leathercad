import {
  DocumentStore,
  addPart,
  emptyDocument,
  rectShape,
  rectanglePart,
  setProjectName,
  type Command,
} from '@leathercad/document';
import { UnsavableProjectError, loadProject } from '@leathercad/persist';
import type { PlatformHost } from '@leathercad/platform';
import { describe, expect, it } from 'vitest';

import { createLcpEncoder, type LcpWorker } from './lcpEncoder.js';
import { runLcpJob, type LcpJob, type LcpReply } from './lcpJob.js';
import { keptCopyOf, newTab } from './projectTabs.js';
import { RecoveryCopies } from './recoveryCopies.js';

/** A worker that answers when told to: the thread boundary, faked. */
class FakeWorker implements LcpWorker {
  onmessage: LcpWorker['onmessage'] = null;
  onerror: LcpWorker['onerror'] = null;
  onmessageerror: LcpWorker['onmessageerror'] = null;
  readonly asked: LcpJob[] = [];

  postMessage(message: LcpJob): void {
    this.asked.push(structuredClone(message));
  }

  terminate(): void {}

  answer(): void {
    let data: LcpReply;
    try {
      data = { ok: true, bytes: runLcpJob(this.asked.shift()!) };
    } catch (error) {
      data = { ok: false, message: String(error) };
    }
    this.onmessage?.call(this as unknown as Worker, { data } as MessageEvent<LcpReply>);
  }
}

/** Wider than a file may hold: a copy of it is refused, as a save of it is. */
const wide: Command = addPart(
  rectanglePart('part', 'outline', 'Wide', rectShape({ x: 0, y: 0 }, 150_000, 10)),
);

/** A tab with unsaved work, the copies, and every write, clear and adoption asked, in order. */
function setup(writes: 'land' | 'fail' = 'land') {
  const disk = { writes, /** What happens while a copy is being written. */ during: () => {} };
  /** What the maker is told of copies not written: why, and null once they are. */
  const told: unknown[] = [];
  const store = new DocumentStore(emptyDocument('proj'));
  const tab = newTab('tab-1', store);
  store.dispatch(setProjectName('Wallet'));
  const asked: string[] = [];
  const copies: Uint8Array[] = [];
  /** The tabs no copy can be made of, as the maker is told of them. */
  const unsavable: [string, UnsavableProjectError | null][] = [];
  const host = {
    writeRecovery: (id: string, data: Uint8Array) => {
      asked.push(`write ${id}`);
      disk.during();
      copies.push(data);
      return disk.writes === 'land' ? Promise.resolve() : Promise.reject(new Error('disk full'));
    },
    clearRecovery: (id: string) => {
      asked.push(`clear ${id}`);
      return Promise.resolve();
    },
  } as unknown as PlatformHost;
  const worker = new FakeWorker();
  const recovery = new RecoveryCopies(
    () => host,
    createLcpEncoder(() => worker),
    () => new Date('2026-11-02T10:00:00.000Z'),
    (error) => told.push(error),
    (of, error) => unsavable.push([of.id, error]),
  );
  const copyOf = async (each = tab): Promise<void> => {
    const writing = recovery.write(each, '1.8.1').catch(() => undefined);
    worker.answer();
    await writing;
  };
  return { store, tab, asked, copies, worker, recovery, disk, told, unsavable, copyOf };
}

describe('recovery copies made off the window’s thread (PERF-009)', () => {
  it('writes a tab’s copy once it is made, of the document it was asked of', async () => {
    const { store, tab, asked, copies, worker, recovery } = setup();
    const asOf = store.getState().document;

    const writing = recovery.write(tab, '1.6.0');
    store.dispatch(setProjectName('Wallet, edited while the copy was made'));
    worker.answer();
    await writing;

    expect(asked).toEqual(['write tab-1']);
    expect(loadProject(copies[0]!).project).toEqual(asOf.project);
  });

  it('leaves no copy of a tab saved while its copy was being made', async () => {
    const { store, tab, asked, worker, recovery } = setup();

    const writing = recovery.write(tab, '1.6.0');
    // Saved: clean again, so its copy is cleared — and must not land after.
    tab.savedDocument = store.getState().document;
    recovery.clearSettled([tab]);
    worker.answer();
    await writing;

    expect(asked).toEqual(['clear tab-1']);
  });

  it('leaves no copy of a tab closed while its copy was being made', async () => {
    const { tab, asked, worker, recovery } = setup();

    const writing = recovery.write(tab, '1.6.0');
    recovery.clearSettled([]);
    worker.answer();
    await writing;

    expect(asked).toEqual(['clear tab-1']);
  });

  it('makes one copy of a tab at a time, and the next of what changed since', async () => {
    const { store, tab, worker, recovery } = setup();

    const writing = recovery.write(tab, '1.6.0');
    store.dispatch(setProjectName('Wallet, edited'));
    expect(recovery.due(tab)).toBe(false);

    worker.answer();
    await writing;
    expect(recovery.due(tab)).toBe(true);
  });

  it('asks for the tab’s own copy before letting a crashed session’s go', async () => {
    const { tab, asked, worker, recovery } = setup();

    const writing = recovery.write(tab, '1.6.0', () => {
      asked.push('adopt crashed');
      return Promise.resolve();
    });
    worker.answer();
    await writing;

    expect(asked).toEqual(['write tab-1', 'adopt crashed']);
  });

  it('writes a copy that did not land again at the next interval', async () => {
    const { tab, worker, recovery } = setup('fail');

    const writing = recovery.write(tab, '1.6.0');
    worker.answer();
    await expect(writing).rejects.toThrow('disk full');

    expect(recovery.due(tab)).toBe(true);
  });

  it('says when no copy can be made, does not try the same again, and says when one is made', async () => {
    const { store, tab, asked, told, unsavable, worker, recovery } = setup();
    const write = async () => {
      const written = recovery.write(tab, '1.6.0');
      worker.answer();
      await written;
    };
    store.dispatch(wide);
    await expect(write()).rejects.toBeInstanceOf(UnsavableProjectError);
    expect(asked).toEqual([]);
    expect(unsavable).toEqual([['tab-1', expect.any(UnsavableProjectError)]]);
    expect(recovery.due(tab)).toBe(false);

    store.undo();
    expect(recovery.due(tab)).toBe(true);
    await write();
    expect(asked).toEqual(['write tab-1']);
    expect(unsavable.at(-1)).toEqual(['tab-1', null]);

    // Saved, with nothing left to recover: nothing left to say either.
    store.dispatch(wide);
    await expect(write()).rejects.toBeInstanceOf(UnsavableProjectError);
    tab.savedDocument = store.getState().document;
    recovery.clearSettled([tab]);
    expect(unsavable.at(-1)).toEqual(['tab-1', null]);
    // The disk takes copies all the while, and is not blamed.
    expect(told).toEqual([]);
  });

  // QA3: work kept as the window closed was deleted if the app died in its first minute.
  it('lets a kept copy go only once newer work of its tab is on disk', async () => {
    const { store, tab, asked, worker, recovery } = setup();
    tab.kept = { id: 'kept-1', document: store.getState().document };
    expect(recovery.due(tab)).toBe(false);
    expect(keptCopyOf(tab)).toBe('kept-1');

    store.dispatch(setProjectName('Wallet, wider'));
    expect(recovery.due(tab)).toBe(true);
    const written = recovery.write(tab, '0.0.0');
    expect(keptCopyOf(tab)).toBe('kept-1');
    worker.answer();
    await written;
    expect(asked).toEqual(['write tab-1']);
    expect(keptCopyOf(tab)).toBeNull();
  });

  it('keeps it when the newer copy could not be written', async () => {
    const { store, tab, worker, recovery } = setup('fail');
    tab.kept = { id: 'kept-1', document: store.getState().document };
    store.dispatch(setProjectName('Wallet, wider'));
    const written = recovery.write(tab, '0.0.0');
    worker.answer();
    await expect(written).rejects.toThrow('disk full');
    expect(keptCopyOf(tab)).toBe('kept-1');
  });
});

/** 1.8's QA, L11: a full disk was never mentioned, and a crash then lost the work. */
describe('copies that cannot be written', () => {
  const full = new Error('disk full');

  it('are told once, not at each interval, nor again after a save', async () => {
    const { store, tab, recovery, told, copyOf } = setup('fail');
    await copyOf();
    await copyOf();
    tab.savedDocument = store.getState().document;
    recovery.clearSettled([tab]);
    store.dispatch(setProjectName('Wallet, worked on after the save'));
    await copyOf();
    expect(told).toEqual([full]);
  });

  it('are told over once one is written, and told again if it happens again', async () => {
    const { disk, told, copyOf } = setup('fail');
    await copyOf();
    disk.writes = 'land';
    await copyOf();
    await copyOf();
    expect(told).toEqual([full, null]);
    disk.writes = 'fail';
    await copyOf();
    expect(told).toEqual([full, null, full]);
  });

  it('are not told over while another project’s are still refused, unless it is closed', async () => {
    const { recovery, disk, told, copyOf } = setup('fail');
    const small = newTab('tab-2', new DocumentStore(emptyDocument('small')));
    small.store.dispatch(setProjectName('Small'));
    await copyOf();
    disk.writes = 'land';
    await copyOf(small);
    expect(told).toEqual([full]);
    recovery.clearSettled([small]);
    await copyOf(small);
    expect(told).toEqual([full, null]);
  });

  it('are told over by the next one, once the one refused is saved', async () => {
    const { store, tab, recovery, disk, told, copyOf } = setup('fail');
    const other = newTab('tab-2', new DocumentStore(emptyDocument('other')));
    other.store.dispatch(setProjectName('Other'));
    await copyOf();
    // As the maker was told to: saved, with room made, and then closed.
    tab.savedDocument = store.getState().document;
    recovery.clearSettled([tab, other]);
    recovery.clearSettled([other]);
    disk.writes = 'land';
    await copyOf(other);
    expect(told).toEqual([full, null]);
  });

  it('are told over, though nothing is left to copy, once there is room again', async () => {
    const { store, tab, asked, recovery, disk, told, copyOf } = setup('fail');
    await copyOf();
    await recovery.retry();
    // Not while the work still waits for a copy: that is due at the next interval.
    expect(asked).toEqual(['write tab-1']);
    tab.savedDocument = store.getState().document;
    recovery.clearSettled([tab]);
    await recovery.retry();
    expect(told).toEqual([full]);
    disk.writes = 'land';
    await recovery.retry();
    expect(told).toEqual([full, null]);
    // The copy tried is of work that is saved, so it never stays.
    expect(asked.slice(-2)).toEqual(['write tab-1', 'clear tab-1']);
    asked.length = 0;
    await recovery.retry();
    expect(asked).toEqual([]);
  });

  it('are not tried over the newer copy of a tab worked on again', async () => {
    const { store, tab, asked, worker, recovery, disk, copyOf } = setup('fail');
    await copyOf();
    tab.savedDocument = store.getState().document;
    recovery.clearSettled([tab]);
    disk.writes = 'land';
    store.dispatch(setProjectName('Worked on again'));
    const writing = recovery.write(tab, '1.8.1');
    asked.length = 0;
    await recovery.retry();
    expect(asked).toEqual([]);
    worker.answer();
    await writing;
    expect(asked).toEqual(['write tab-1']);
  });

  it('are told over by the next one, though the one refused was closed meanwhile', async () => {
    const { recovery, disk, told, copyOf } = setup('fail');
    const other = newTab('tab-2', new DocumentStore(emptyDocument('other')));
    other.store.dispatch(setProjectName('Other'));
    await copyOf(other);
    disk.during = () => recovery.clearSettled([other]);
    await copyOf();
    disk.during = () => {};
    disk.writes = 'land';
    await copyOf(other);
    expect(told).toEqual([full, null]);
  });

  it('are told over by the next one, though no copy can be made of the one refused', async () => {
    const { store, tab, disk, told, unsavable, copyOf } = setup('fail');
    const other = newTab('tab-2', new DocumentStore(emptyDocument('other')));
    other.store.dispatch(setProjectName('Other'));
    await copyOf();
    store.dispatch(wide);
    await copyOf();
    expect(unsavable).toEqual([[tab.id, expect.any(UnsavableProjectError)]]);
    disk.writes = 'land';
    await copyOf(other);
    expect(told).toEqual([full, null]);
  });

  it('are not said of a project undone clean while its copy was being refused', async () => {
    const { store, tab, worker, recovery, unsavable } = setup();
    tab.savedDocument = store.getState().document;
    store.dispatch(wide);
    const writing = recovery.write(tab, '1.8.1').catch(() => undefined);
    store.undo();
    recovery.clearSettled([tab]);
    worker.answer();
    await writing;
    expect(unsavable).toEqual([[tab.id, null]]);
  });

  it('are told when a copy cannot even be made', async () => {
    const told: unknown[] = [];
    const recovery = new RecoveryCopies(
      () => ({}) as PlatformHost,
      () => Promise.reject(full),
      () => new Date(0),
      (error) => told.push(error),
      () => undefined,
    );
    const tab = newTab('tab-1', new DocumentStore(emptyDocument('proj')));
    await expect(recovery.write(tab, '1.8.1')).rejects.toThrow('disk full');
    expect(told).toEqual([full]);
  });
});

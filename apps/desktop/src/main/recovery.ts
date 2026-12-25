import { readdirSync, unlinkSync } from 'node:fs';
import { readFile, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import type { RecoveredCopy } from '@leathercad/platform';

import { writeFileAtomic } from './atomicWrite.js';
import { isMissing, setAside } from './setAside.js';

/**
 * `<pid>-<start>-<tab>.lcp`: a recovery copy, and the only file this store
 * reads. The tab is a ULID (8.12); 1.5 wrote one copy per session, without
 * one, and such a copy is still found. Its name without `.lcp` is its id.
 */
const COPY = /^(\d+)-(\d+)(?:-[0-9A-Z]{26})?\.lcp$/;
/** A write that has not been renamed into place yet: the copy's name, `.<hex>.tmp`. */
const SCRAP = /^(\d+)-(\d+)(?:-[0-9A-Z]{26})?\.lcp\.[0-9a-f]+\.tmp$/;
const ID = /^\d+-\d+(?:-[0-9A-Z]{26})?$/;
/** A tab's id, as the renderer names its copy: a ULID, never a path. */
const TAB = /^[0-9A-Z]{26}$/;

/**
 * The recovery copies of crash recovery (slice 5.3b), in one directory.
 *
 * **One file per tab of a session** (8.12), named for the process, the moment
 * it started and the tab, so each open project has its own and no session
 * writes over another's. A copy is written atomically — a temporary file
 * renamed into place — so a reader only ever sees a whole one, and a crash
 * mid-write leaves the previous copy intact. A copy that is not this session's
 * belongs to one that did not end cleanly; that is what startup offers.
 *
 * Not this session's is enough, because one LeatherCAD runs at a time (8.11).
 * Asking whether the copy's process was still running was not (QA3): numbers
 * are used again, so another program with the dead app's hid its copies, and
 * where the app has the same number at every start they were never offered.
 *
 * It never reads or writes anything but its own `<pid>-<start>.lcp` files, so
 * it cannot touch a project, wherever that is. No Electron here: the directory,
 * and the session are given, so it is tested on real files.
 */
export class RecoveryStore {
  /** This session: `<pid>-<start>`, moved on each time its renderer dies. */
  private id: string;
  /** The tabs this session has written a copy for, since its renderer last died. */
  private readonly tabs = new Set<string>();
  private readonly adopted = new Set<string>();
  /** Copies answered for but not taken over: not found again, and never deleted. */
  private readonly left = new Set<string>();
  /** How many of this session's renderers have died: each next one is named past them. */
  private deaths = 0;
  /** Set by a clean exit: from here on, a copy that lands is removed. */
  private released = false;
  /** Set when the window's interface failed (QA2): no exit of this session is clean. */
  private failed = false;
  /** This session's writes and clears, one after another in the order asked. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly directory: string,
    private readonly session: { readonly pid: number; readonly startedAt: number },
  ) {
    this.id = `${String(session.pid)}-${String(session.startedAt)}`;
  }

  /**
   * Replaces a tab's copy with `data`, whole or not at all.
   *
   * Writes and clears run **in the order they were asked**. A write is a
   * temporary file and a rename; a clear that ran while one was in flight was
   * undone when the rename landed after it — so a project saved mid-write kept
   * a stale copy, which a later start would offer as newer unsaved work.
   */
  async write(tab: string, data: Uint8Array): Promise<void> {
    this.checkTab(tab);
    // Named when asked: a write the renderer asked for just before it died
    // lands in that renderer's copy, not the next window's.
    this.tabs.add(tab);
    const path = this.pathOf(`${this.id}-${tab}`);
    return this.inOrder(async () => {
      if (this.released) return;
      await writeFileAtomic(path, data);
      // A clean exit released this session while the write was in flight.
      if (this.released) await unlink(path).catch(() => undefined);
    });
  }

  /** Removes a tab's copy: its project is saved, or closed, or clean again. */
  async clear(tab: string): Promise<void> {
    this.checkTab(tab);
    const path = this.pathOf(`${this.id}-${tab}`);
    return this.inOrder(() => unlink(path).catch(() => undefined));
  }

  /** Runs `task` after everything asked before it, whether that succeeded or not. */
  private inOrder(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * The newest copy a crashed session left, or null.
   *
   * Sweeps a dead session's half-written temporary files on the way — they are
   * never read — and leaves this process's alone: a window that died may have
   * asked for a write still under way.
   * A copy this session has already answered for is not offered again. One that
   * is there but cannot be read is found too, with the reason, so it can be
   * said. Throws when the folder is there but cannot be looked in.
   */
  async findAbandoned(): Promise<RecoveredCopy | null> {
    const names = await readdir(this.directory).catch((error: unknown): string[] => {
      // No folder yet: no copy was ever written.
      if (isMissing(error)) return [];
      throw error;
    });

    for (const name of names) {
      const scrap = SCRAP.exec(name);
      if (scrap !== null && !this.isThisProcess(Number(scrap[1]), Number(scrap[2]))) {
        await unlink(join(this.directory, name)).catch(() => undefined);
      }
    }

    const candidates: { id: string; modified: Date }[] = [];
    for (const name of names) {
      if (!COPY.test(name)) continue;
      const id = name.slice(0, -'.lcp'.length);
      if (this.isOwn(id) || this.adopted.has(id) || this.left.has(id)) continue;
      const modified = await stat(join(this.directory, name)).then(
        (info) => info.mtime,
        // There, but the disk will not say when: the oldest, and found last.
        (error: unknown) => (isMissing(error) ? null : new Date(0)),
      );
      if (modified !== null) candidates.push({ id, modified });
    }
    const [newest] = candidates.sort((a, b) => b.modified.getTime() - a.modified.getTime());
    if (newest === undefined) return null;

    const found = { id: newest.id, savedAt: newest.modified.toISOString() };
    try {
      const data = await readFile(this.pathOf(newest.id));
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      return { ...found, data: bytes, refusal: null };
    } catch (error) {
      return { ...found, data: null, refusal: (error as Error).message };
    }
  }

  /** Leaves a found copy as it is, for the next start: the disk may give it up then, or another build open it. */
  async keep(id: string): Promise<void> {
    this.checkId(id);
    this.left.add(id);
    return Promise.resolve();
  }

  /**
   * Takes over a crashed session's copy: kept on disk, not offered again this
   * session, and deleted at a clean exit. Answering *Not now* — or recovering,
   * once this session has written its own copy — is never an immediate delete.
   */
  async adopt(id: string): Promise<void> {
    this.checkId(id);
    // After the writes asked before it — recovering asks for the tab's own
    // copy and this at once — so one copy of the work is on disk at every
    // moment. Asked by a window that has died since, it goes where that
    // window's adoptions went: to the next window.
    const asker = this.id;
    return this.inOrder(() => {
      if (this.id === asker) this.adopted.add(id);
      return Promise.resolve();
    });
  }

  /** Resolves once every write, clear and adoption asked for so far has run: what a clean exit waits for. */
  settled(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  /**
   * Sets aside a copy that was read and is damaged: renamed to `.corrupt`, so it is never
   * offered again but is kept for anyone who wants to look at it. Gives back
   * where it is now. One that cannot be renamed is left, and not found again
   * this session, so it does not hide the copies behind it.
   */
  async setAside(id: string): Promise<string> {
    this.checkId(id);
    const at = await setAside(this.pathOf(id));
    this.left.add(id);
    return at;
  }

  /**
   * The window's renderer died, taking its unsaved work with it. The process
   * lives on — to a quit, or on macOS to a new window — so the dead renderer's
   * copy, and any it had taken over, are set aside: offered to the next window,
   * never cleared by it, and kept at quit for the next start unless a window
   * takes them over again. The next window writes
   * and clears a copy of its own.
   */
  rendererGone(): void {
    this.tabs.clear();
    this.adopted.clear();
    this.left.clear();
    // A start time no other process of this pid can have: this one is running.
    const next = this.session.startedAt + ++this.deaths;
    this.id = `${String(this.session.pid)}-${String(next)}`;
  }

  /**
   * The window's interface failed to draw, past any notice that could catch
   * it (QA2): its renderer lives on, blank, its unsaved-changes question gone
   * with the interface. Its copies are set aside as for a renderer that died,
   * and from here on nothing of this session's is deleted at quit — not even
   * the copy the failing window writes last, as it fails — so the quit that
   * follows is not mistaken for a clean exit, and the next start offers them.
   */
  windowFailed(): void {
    this.failed = true;
    this.rendererGone();
  }

  /**
   * A clean exit: this session's copy and the ones it took over go. Synchronous,
   * because the process is on its way out; the quit waits for `settled` first,
   * so what the window asked for has landed, and a write asked for after this
   * is removed as it lands. After `windowFailed`, the exit was not clean, and
   * nothing goes.
   */
  releaseOnQuit(): void {
    if (this.failed) return;
    this.released = true;
    const own = [...this.tabs].map((tab) => `${this.id}-${tab}`);
    for (const id of [...own, ...this.adopted]) {
      try {
        unlinkSync(this.pathOf(id));
      } catch {
        // Already gone, or never written: a clean exit either way.
      }
    }
    this.sweepOwnScraps();
  }

  private sweepOwnScraps(): void {
    try {
      for (const name of readdirSync(this.directory)) {
        if (name.startsWith(`${this.id}-`) && name.endsWith('.tmp')) {
          unlinkSync(join(this.directory, name));
        }
      }
    } catch {
      // No directory: nothing was ever written.
    }
  }

  /** A copy this session is writing: its session part is this one's. Never offered to itself. */
  private isOwn(id: string): boolean {
    return id === this.id || id.startsWith(`${this.id}-`);
  }

  /** Whether a session's name is one of this process's: its own, or a window's of it that died. */
  private isThisProcess(pid: number, startedAt: number): boolean {
    return pid === this.session.pid && startedAt >= this.session.startedAt;
  }

  private checkTab(tab: string): void {
    // A tab's id names its copy: never a path, never anything but a ULID.
    if (!TAB.test(tab)) throw new Error(`Not a tab: ${tab}`);
  }

  private checkId(id: string): void {
    // Only a session id names a file here: never a path, never a project.
    if (!ID.test(id)) throw new Error(`Not a recovery copy: ${id}`);
  }

  private pathOf(id: string): string {
    return join(this.directory, `${id}.lcp`);
  }
}

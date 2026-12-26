import { access, mkdir, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { writeFileAtomic } from './atomicWrite.js';
import { tabOfCopy, type Session, type SessionTab } from './preferences.js';
import { isMissing, setAside } from './setAside.js';

/** A tab's id, as the renderer names its kept copy: a ULID, never a path. */
const TAB = /^[0-9A-Z]{26}$/;
/** `<tab>.lcp`: a kept copy, and the only file this store reads or removes. */
const COPY = /^([0-9A-Z]{26})\.lcp$/;

/**
 * The unsaved work kept when the window closes (8.12), with *Keep unsaved
 * projects* on in Settings: one ordinary `.lcp` per tab, in a folder of the
 * app's own, opened again at the next start as unsaved work.
 *
 * Not crash recovery, which is for a session that did not end: this is for one
 * that ended as the maker asked. A copy is written whole or not at all, and
 * only one this session wrote, or was handed at its start, can be named in the
 * session it is kept for — handed work is, until newer work of it is on disk. No Electron here; tested on real files.
 */
export class KeptCopies {
  /** The copies written, or read back, this session: the only ones a session may name. */
  private readonly ours = new Set<string>();
  /** The tabs of the last session that `read` was asked for, by their copies. */
  private readonly asked = new Map<string, SessionTab>();
  /** Those of them still to be opened, by a later start: every session names them until one is. */
  private readonly held = new Map<string, SessionTab>();
  /** The folder could not be looked in: there may be copies nothing here knows of. */
  private unlisted = false;

  constructor(private readonly directory: string) {}

  async write(tab: string, data: Uint8Array): Promise<void> {
    if (!TAB.test(tab)) throw new Error(`Not a tab: ${tab}`);
    await mkdir(this.directory, { recursive: true });
    await writeFileAtomic(this.pathOf(tab), data);
    this.ours.add(tab);
  }

  /** Whether this session wrote the copy or was handed it: what a kept session may name. */
  has(tab: string): boolean {
    return this.ours.has(tab);
  }

  /**
   * A kept copy's bytes, or null when there is none. `of` is the tab it was
   * kept for. Throws for one that is there but cannot be read, and holds it:
   * the next start asks for it again.
   */
  async read(tab: string, of: SessionTab = tabOfCopy(tab)): Promise<Uint8Array | null> {
    if (!TAB.test(tab)) return null;
    this.asked.set(tab, of);
    try {
      const data = await readFile(this.pathOf(tab));
      this.ours.add(tab);
      this.held.delete(tab);
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    } catch (error) {
      if (isMissing(error)) return null;
      this.ours.add(tab);
      this.hold(tab);
      throw error;
    }
  }

  /** Where a copy that is not there was set aside, by a session that ended before saying so; or null. */
  async setAsideBefore(tab: string): Promise<string | null> {
    const aside = `${this.pathOf(tab)}.corrupt`;
    return access(aside).then(
      () => aside,
      () => null,
    );
  }

  /** Leaves a copy for the next start, with the tab it was kept for: this one cannot open it. */
  hold(tab: string): void {
    if (!this.ours.has(tab)) throw new Error(`Not a kept copy: ${tab}`);
    this.held.set(tab, this.asked.get(tab) ?? tabOfCopy(tab));
  }

  /** Every copy there is, whether or not a session names it. Throws when that cannot be told. */
  async all(): Promise<string[]> {
    this.unlisted = true;
    const names = await readdir(this.directory).catch((error: unknown): string[] => {
      if (isMissing(error)) return [];
      throw error;
    });
    this.unlisted = false;
    return names.flatMap((name) => COPY.exec(name)?.[1] ?? []);
  }

  /**
   * Sets aside a copy that was read and is damaged, and gives back where it is
   * now. No session names it from here on, and nothing deletes it. One that
   * could not be moved is held instead.
   */
  async setAside(tab: string): Promise<string> {
    if (!this.ours.has(tab)) throw new Error(`Not a kept copy: ${tab}`);
    const path = this.pathOf(tab);
    const at = await setAside(path);
    if (at === path) this.hold(tab);
    else this.ours.delete(tab);
    return at;
  }

  /**
   * A session with the copies still to be opened named in it, or the next start
   * would remove them as work let go: on their project's own tab, where that is
   * open with no work of its own kept, and otherwise on the tab they were kept
   * for. Throws while there may be copies that nothing names, so that no session
   * is kept that leaves them out.
   */
  async naming(session: Session): Promise<Session> {
    if (this.unlisted) {
      for (const tab of await this.all()) {
        if (this.ours.has(tab)) continue;
        this.ours.add(tab);
        this.hold(tab);
      }
    }
    const tabs = [...session.tabs];
    for (const held of this.held.values()) {
      const at = held.path === null ? -1 : tabs.findIndex(({ path }) => path === held.path);
      const open = tabs[at];
      if (open === undefined) tabs.push(held);
      else if (open.kept === null) tabs[at] = { ...held, view: open.view, camera: open.camera };
      else tabs.push({ ...held, path: null });
    }
    return { tabs, active: session.active };
  }

  /** Removes every kept copy but these: what the last session, read whole, no longer names. */
  async keepOnly(tabs: ReadonlySet<string>): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.directory);
    } catch {
      return;
    }
    for (const name of names) {
      const copy = COPY.exec(name);
      if (copy !== null && !tabs.has(copy[1]!)) {
        await unlink(join(this.directory, name)).catch(() => undefined);
      }
    }
  }

  private pathOf(tab: string): string {
    return join(this.directory, `${tab}.lcp`);
  }
}

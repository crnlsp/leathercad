import { watch, type FSWatcher } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { isGone, isMissing } from './setAside.js';

/** What happened to an open project's file outside the app (8.12). */
export type OutsideChange = 'changed' | 'gone';

/** How long a burst of events for one file is let settle: an editor's save is several. */
const SETTLE_MS = 300;

/** How long before a file the disk would not tell of is looked at again. */
const AGAIN_MS = 2000;

/**
 * Watches the files of the open projects for changes made outside the app
 * (8.12): another editor, a sync client, a file manager moving one away.
 *
 * It watches each file's **folder**, not the file: a program that saves the
 * way this app does — a temporary file renamed over the old one — leaves a
 * watch on the old file looking at nothing. A change is a new modification
 * time, against the one last seen; the app's own writes are told to it
 * (`saw`), so they are never news. No Electron here: the clock, the folder
 * watch and `stat` are Node's, and it is tested on real files.
 */
export class ProjectWatch {
  /** Each watched file's modification time, as last seen — null when it was not there. */
  private readonly known = new Map<string, number | null>();
  /**
   * The modification time of each file as the app itself last read or wrote it:
   * what tells a save that the file has moved on since (QA3). Not `known`,
   * which moves on with every change told.
   */
  private readonly ours = new Map<string, number>();
  private readonly folders = new Map<string, FSWatcher>();
  private readonly settling = new Map<string, NodeJS.Timeout>();

  constructor(private readonly onChange: (path: string, change: OutsideChange) => void) {}

  /** Watches exactly these files from now on; the rest are let go. */
  async watch(paths: readonly string[]): Promise<void> {
    const wanted = new Set(paths);
    for (const path of [...this.known.keys()]) {
      if (!wanted.has(path)) this.known.delete(path);
    }
    for (const path of wanted) {
      if (this.known.has(path)) continue;
      const ours = this.ours.get(path);
      this.known.set(path, ours ?? (await modified(path).catch(() => null)));
      // Changed since the app read it, before it was watched — or while the
      // app was closed, for work kept of it (QA3).
      if (ours !== undefined) void this.look(path);
    }
    const folders = new Set([...wanted].map((path) => dirname(path)));
    for (const [folder, watcher] of this.folders) {
      if (!folders.has(folder)) {
        watcher.close();
        this.folders.delete(folder);
      }
    }
    for (const folder of folders) this.watchFolder(folder);
  }

  /**
   * The app has just written this file, or read it: what it holds now is not
   * news. When the disk will not say what time it bears, the time before
   * stands, and the next save asks: once too often rather than not at all.
   */
  async saw(path: string): Promise<void> {
    const now = await modified(path).catch(() => undefined);
    if (now !== undefined) this.took(path, now);
    // Written back into a folder that had gone, whose watch went with it.
    if (this.known.has(path)) this.watchFolder(dirname(path));
  }

  /** As `saw`, for a file read when its modification time was `at` — null when it had none. */
  took(path: string, at: number | null): void {
    if (at === null) this.ours.delete(path);
    else this.ours.set(path, at);
    if (this.known.has(path)) this.known.set(path, at);
  }

  /** The file's modification time as the app last read or wrote it, or null. */
  lastSeen(path: string): number | null {
    return this.ours.get(path) ?? null;
  }

  /** The app renamed a file: it is the same one, under its new name. */
  moved(from: string, to: string): void {
    this.took(to, this.lastSeen(from));
    this.ours.delete(from);
    // Watched under its new name at once: until the renderer says so, the old
    // one would be news, a project moved away by someone else.
    const seen = this.known.get(from);
    if (seen === undefined) return;
    this.known.delete(from);
    this.known.set(to, seen);
  }

  /** Whether an open project has this file, there or gone. */
  watches(path: string): boolean {
    return this.known.has(path);
  }

  /**
   * Whether another program has written the file since the app last read or
   * wrote it. Not for one deleted, or never read: there is nothing to lose.
   * Rejects when that cannot be told: it is not a no.
   */
  async changedSince(path: string): Promise<boolean> {
    const ours = this.ours.get(path);
    if (ours === undefined) return false;
    const now = await modified(path);
    return now !== null && now !== ours;
  }

  /** Stops every watch: the app is quitting. */
  close(): void {
    for (const watcher of this.folders.values()) watcher.close();
    for (const timer of this.settling.values()) clearTimeout(timer);
    this.folders.clear();
    this.settling.clear();
    this.known.clear();
  }

  private watchFolder(folder: string): void {
    if (this.folders.has(folder)) return;
    try {
      const watcher = watch(folder, (_event, name) => this.heard(folder, name));
      // A folder that goes away ends its watch; its files are then gone.
      watcher.on('error', () => this.forgetFolder(folder));
      this.folders.set(folder, watcher);
    } catch {
      // A folder that cannot be watched — gone already, or a network drive
      // that does not tell — is simply not watched.
    }
  }

  private heard(folder: string, name: string | Buffer | null): void {
    // Some platforms do not say which file: every watched one there is looked
    // at. So it is when the folder itself is named: it was moved or renamed.
    const paths = [...this.known.keys()].filter(
      (path) =>
        dirname(path) === folder &&
        (name === null || [basename(path), basename(folder)].includes(String(name))),
    );
    for (const path of paths) this.lookIn(path, SETTLE_MS);
  }

  private lookIn(path: string, ms: number): void {
    clearTimeout(this.settling.get(path));
    this.settling.set(
      path,
      setTimeout(() => {
        this.settling.delete(path);
        void this.look(path);
      }, ms),
    );
  }

  private forgetFolder(folder: string): void {
    this.dropFolder(folder);
    for (const path of this.known.keys()) if (dirname(path) === folder) void this.look(path);
  }

  private dropFolder(folder: string): void {
    this.folders.get(folder)?.close();
    this.folders.delete(folder);
  }

  /** Compares the file with what was last seen, and says what changed. */
  async look(path: string): Promise<void> {
    if (!this.known.has(path)) return;
    const before = this.known.get(path) ?? null;
    const now = await modified(path).catch(() => undefined);
    if (!this.known.has(path)) return;
    if (now === undefined) {
      // Out of reach for now says nothing of the file: no news, until it can be told.
      this.lookIn(path, AGAIN_MS);
      return;
    }
    if (now === before) return;
    this.known.set(path, now);
    if (now === null) {
      // A folder moved away takes its watch along, to where the file is not.
      if (await isGone(dirname(path))) this.dropFolder(dirname(path));
      this.onChange(path, 'gone');
    } else this.onChange(path, 'changed');
  }
}

/** A file's modification time, or null when there is none. Rejects when the disk will not say. */
async function modified(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

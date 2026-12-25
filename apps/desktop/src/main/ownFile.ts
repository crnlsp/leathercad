import { existsSync, readFileSync } from 'node:fs';

import { writeFileAtomic } from './atomicWrite.js';
import { isMissing, setAside } from './setAside.js';

/**
 * A JSON file the app keeps for itself — the preferences, the printers'
 * corrections, what is known about the templates — which holds everything of
 * its kind, and so is written whole. One that is there and cannot be used is
 * not an empty one: it is never written over (the rule in `setAside.ts`). One
 * the disk will not give up is whole, for all anyone knows, so it is not even
 * moved: nothing is kept until it can be read.
 */
export class OwnFile {
  /** Why the disk would not give the file up. It may by the next time it is asked. */
  unread: Error | null = null;
  /** The file was read and is damaged: set aside before the first write over it. */
  private damaged = false;
  /** No file was there to read. One that is there and cannot be read is not a first run. */
  missing = false;

  constructor(readonly path: string) {}

  /** What the file says; null when there is none, and when it cannot be used (`trouble`). */
  read(): string | null {
    this.unread = null;
    this.damaged = false;
    this.missing = false;
    try {
      const text = readFileSync(this.path, 'utf8');
      this.damaged = isDamaged(text);
      return this.damaged ? null : text;
    } catch (error) {
      this.missing = isMissing(error);
      if (!this.missing) this.unread = error as Error;
      return null;
    }
  }

  /** Whether one that could not be used was set aside, now or at an earlier start. */
  get wasSetAside(): boolean {
    return existsSync(`${this.path}.corrupt`);
  }

  /** Why the file is not being used, for the log; null when it is, or there is none. */
  get trouble(): string | null {
    return this.unread?.message ?? (this.damaged ? 'damaged' : null);
  }

  /**
   * Before a write: sets a damaged file aside, so that what is left of it is
   * not lost. Throws when it cannot be, and over a file that could not be
   * read, so that nothing is written.
   */
  async makeRoom(): Promise<void> {
    if (this.unread !== null) throw this.unread;
    if (!this.damaged) return;
    if ((await setAside(this.path)) === this.path) {
      throw new Error(`${this.path} is damaged and could not be set aside`);
    }
    this.damaged = false;
  }

  /** Writes the file whole, atomically. `makeRoom` comes first. */
  async write(value: unknown): Promise<void> {
    await writeFileAtomic(
      this.path,
      new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`),
    );
  }
}

/** Whether the file is damaged as a whole, so that nothing in it can be used. */
function isDamaged(text: string): boolean {
  try {
    const raw: unknown = JSON.parse(text);
    return typeof raw !== 'object' || raw === null || Array.isArray(raw);
  } catch {
    return true;
  }
}

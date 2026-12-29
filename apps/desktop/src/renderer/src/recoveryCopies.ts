import { UnsavableProjectError } from '@leathercad/persist';
import type { PlatformHost } from '@leathercad/platform';

import type { LcpJob } from './lcpJob.js';
import { isDirty, type ProjectTab } from './projectTabs.js';

/**
 * The recovery copies one window writes, a copy per tab (5.3b, 8.12), each
 * made into bytes off the window's thread (PERF-009).
 *
 * Each tab's document last written, or being written, to its copy is kept, and
 * set before the copy is made — not after it lands — so a save while it is
 * being made finds it to clear. A copy is made one at a time for a tab, and
 * written only if it is still that tab's when it is ready: a tab saved or
 * closed meanwhile has nothing to recover, and a copy written after its clear
 * would be offered after a crash as unsaved work that is in fact on disk. The
 * main process runs writes and clears in the order they are asked.
 *
 * **A project whose copy would not open again gets none, and the maker is
 * told** through `onUnsavable`: a save of it is refused the same way, so a crash
 * would lose work nobody knew was at risk. It is tried again once it changes.
 */
export class RecoveryCopies {
  private readonly written = new Map<string, unknown>();
  private readonly making = new Set<string>();
  /** The tabs whose last copy could not be written, and whether that has been told. */
  private readonly refused = new Set<string>();
  private told = false;
  /** The copy the disk refused last, to try again once no tab waits for one. */
  private tried: { readonly id: string; readonly bytes: Uint8Array } | null = null;

  constructor(
    private readonly host: () => PlatformHost,
    private readonly encode: (job: LcpJob) => Promise<Uint8Array>,
    private readonly now: () => Date,
    /**
     * Told why when copies stop being written, and null once they are again:
     * not at each interval, nor for each tab, nor after each save.
     */
    private readonly onRefused: (error: unknown) => void,
    /** A tab no copy can be made of, and why; null once one is, or none is needed. */
    private readonly onUnsavable: (tab: ProjectTab, error: UnsavableProjectError | null) => void,
  ) {}

  /**
   * Whether a tab's copy is due: unsaved work, no gesture under way, changed
   * since its copy, and no copy of it being made now.
   */
  due(tab: ProjectTab): boolean {
    const { document } = tab.store.getState();
    // Nothing shown that a gesture may yet cancel; one held is work like any other (U.37).
    const settled = document === tab.store.committedDocument;
    return (
      isDirty(tab) &&
      // Its kept copy is still named by the session, and holds this very work.
      tab.kept?.document !== document &&
      settled &&
      !this.making.has(tab.id) &&
      this.written.get(tab.id) !== document
    );
  }

  /**
   * Makes a tab's copy of its document as it is now, and asks for it to be
   * written; `alongside`, when given, is asked at the same moment, after the
   * write, whether the copy is written or not.
   */
  async write(
    tab: ProjectTab,
    applicationVersion: string,
    alongside?: () => Promise<void>,
  ): Promise<void> {
    const { document } = tab.store.getState();
    this.written.set(tab.id, document);
    this.making.add(tab.id);

    let bytes: Uint8Array;
    try {
      bytes = await this.encode({
        project: document.project,
        applicationVersion,
        at: this.now().toISOString(),
      });
    } catch (error) {
      if (error instanceof UnsavableProjectError) {
        // Made again from the same project, it would be refused again: the
        // project's doing, not the disk's, and only while it is that project.
        this.refused.delete(tab.id);
        if (this.written.get(tab.id) === document) this.onUnsavable(tab, error);
      } else this.unwritten(tab, document, error);
      await alongside?.();
      throw error;
    } finally {
      this.making.delete(tab.id);
    }

    // Saved, reloaded or closed while it was made: not this tab's copy now.
    if (this.written.get(tab.id) !== document) {
      await alongside?.();
      return;
    }
    try {
      await Promise.all([this.host().writeRecovery(tab.id, bytes), alongside?.()]);
      // Newer work is on disk now, so the session may let the kept copy go.
      tab.kept = null;
      this.onUnsavable(tab, null);
      this.landed(tab);
    } catch (error) {
      this.tried = { id: tab.id, bytes };
      this.unwritten(tab, document, error);
      throw error;
    }
  }

  /**
   * Tries the refused copy again when nothing unsaved is left to copy, so that
   * *The disk is full* does not stay, untrue, until the next edit. The copy is
   * of work saved or let go, so its clear is asked with it; and never of a tab
   * with newer work, whose own copy it would replace.
   */
  async retry(): Promise<void> {
    if (!this.told || this.refused.size > 0 || this.tried === null) return;
    const { id, bytes } = this.tried;
    if (this.written.has(id)) return;
    const host = this.host();
    const [written] = await Promise.allSettled([
      host.writeRecovery(id, bytes),
      host.clearRecovery(id),
    ]);
    if (written.status === 'fulfilled') this.over();
  }

  /** Forgets, and clears, the copies of tabs clean again or closed: nothing of them to recover. */
  clearSettled(open: readonly ProjectTab[]): void {
    for (const id of [...this.written.keys()]) {
      const tab = open.find((each) => each.id === id);
      if (tab !== undefined && isDirty(tab)) continue;
      // No copy to wait for. That one was refused stays told until one lands.
      this.refused.delete(id);
      this.written.delete(id);
      if (tab !== undefined) this.onUnsavable(tab, null);
      void this.host()
        .clearRecovery(id)
        .catch(() => undefined);
    }
  }

  /** Not written: written again at the next interval. */
  private unwritten(tab: ProjectTab, document: unknown, error: unknown): void {
    // Settled meanwhile, it waits for no copy.
    if (this.written.get(tab.id) === document) {
      this.written.set(tab.id, null);
      this.refused.add(tab.id);
    }
    if (this.told) return;
    this.told = true;
    this.onRefused(error);
  }

  /** Written. Over only once no other tab's is refused: a small copy may fit where a large one does not. */
  private landed(tab: ProjectTab): void {
    this.refused.delete(tab.id);
    this.over();
  }

  private over(): void {
    if (!this.told || this.refused.size > 0) return;
    this.told = false;
    this.tried = null;
    this.onRefused(null);
  }
}

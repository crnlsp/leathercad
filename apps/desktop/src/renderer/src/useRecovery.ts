import { ResourceLimitError } from '@leathercad/core';
import type { Project } from '@leathercad/domain';
import { UnsavableProjectError, type MigrationNote } from '@leathercad/persist';
import type { PlatformHost } from '@leathercad/platform';
import { useCallback, useEffect, useRef, useState } from 'react';

import { encodeProject } from './lcpEncoder.js';
import type { LeftOut } from './leftOut.js';
import { NotRecoverableError, type ProjectTab, type ProjectTabs } from './projectTabs.js';
import { RecoveryCopies } from './recoveryCopies.js';
import { findRecovery, type RecoveryOffer } from './recoverySearch.js';

/**
 * Crash recovery in the renderer (slice 5.3b), a copy per tab since 8.12.
 *
 * - **Writing.** While a tab has unsaved work, at most once an interval — a
 *   minute — its project is written to that tab's recovery copy: never during
 *   a drag, and not again until it changes. Every tab, not only the one in
 *   front: a crash takes them all. The copy is made off the window's thread
 *   (`RecoveryCopies`, PERF-009); the main process owns the files and writes
 *   them atomically. While they cannot be written, `unwritten` says why; a
 *   project no copy can be made of says so in its tab.
 * - **Clearing.** When a tab is clean again — saved, reloaded — or closed, its
 *   copy goes: there is nothing of it to recover.
 * - **Offering.** At startup, the copies a crashed session left are offered
 *   one at a time, newest first, each loaded with `loadProject` exactly as a
 *   file is and recovered into a tab of its own. One that does not load is
 *   set aside and told, never fatal, and the next is tried (`findRecovery`).
 *
 * The file this recovers is never written: a recovered project opens untitled.
 */
export function useRecovery({
  tabs,
  openTabs,
  revision,
  host,
  appVersion,
  adoptRecovered,
  onLeftOut,
}: {
  tabs: ProjectTabs;
  /** The open tabs, as the window last read them: a change looks at the copies again. */
  openTabs: readonly ProjectTab[];
  /** Changes as the active tab's document does, so a tab saved or undone clean is seen. */
  revision: unknown;
  host: () => PlatformHost;
  appVersion: string;
  /** Opens the recovered project in a tab of its own (8.12), and gives the tab back. */
  adoptRecovered: (project: Project, notes: readonly MigrationNote[]) => ProjectTab;
  /** Tells the maker of copies that could not be read. */
  onLeftOut: (left: readonly LeftOut[]) => void;
}): {
  /** Why copies are not being written just now; null while they are. */
  unwritten: unknown;
  error: unknown;
  offer: RecoveryOffer | null;
  recover: () => Promise<void>;
  decline: () => Promise<void>;
} {
  const [error, setError] = useState<unknown>(null);
  const [offer, setOffer] = useState<RecoveryOffer | null>(null);
  // Each tab's document last written to its copy, so an unchanged project is
  // not written again, and the copies that exist are known.
  const [unwritten, setUnwritten] = useState<unknown>(null);
  const [copies] = useState(
    () =>
      new RecoveryCopies(
        host,
        encodeProject,
        () => new Date(),
        setUnwritten,
        (tab, error) => {
          // A save refused for the same reason has said more, and only this
          // hook's own word is taken back.
          const { error: shown } = tab.file;
          if (
            error === null
              ? !(shown instanceof NotRecoverableError)
              : shown instanceof UnsavableProjectError
          )
            return;
          const said = error === null ? null : new NotRecoverableError(error);
          tabs.update(tab.id, (each) => {
            each.file = { ...each.file, error: said };
          });
        },
      ),
  );

  const findNext = useCallback(async () => {
    const { offer, error, left } = await findRecovery(host());
    setError(error);
    setOffer(offer);
    if (left.length > 0) onLeftOut(left);
  }, [host, onLeftOut]);

  // Startup: what did a crash leave?
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current) return;
    looked.current = true;
    void findNext();
  }, [findNext]);

  // While any tab is dirty: its copy, at most once an interval.
  useEffect(() => {
    let timer: number | undefined;
    let cancelled = false;
    void host()
      .getRecoveryIntervalMs()
      .then(
        (intervalMs) => {
          if (cancelled) return;
          timer = window.setInterval(() => {
            for (const tab of tabs.tabs) {
              if (copies.due(tab)) void copies.write(tab, appVersion).catch(() => undefined);
            }
          }, intervalMs);
        },
        () => undefined,
      );
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      // The window never unmounts on a close or a reload, only when its whole
      // interface fails (QA2): then each tab's latest work is copied now, not
      // up to a minute ago, for the next start to offer. A version arriving
      // only writes a copy that was due a little early.
      for (const tab of tabs.tabs) {
        if (copies.due(tab)) void copies.write(tab, appVersion).catch(() => undefined);
      }
    };
  }, [appVersion, copies, host, tabs]);

  // A tab clean again, or closed: nothing of it to recover.
  useEffect(() => {
    copies.clearSettled(openTabs);
  }, [copies, openTabs, revision]);

  const recover = useCallback(async () => {
    if (offer === null || offer.project === null) return;
    let tab: ProjectTab;
    try {
      tab = adoptRecovered(offer.project, offer.notes);
    } catch (error) {
      // A resource refusal keeps both the offer and its only copy on disk.
      setError(error);
      return;
    }
    setError(null);
    setOffer(null);
    // The tab's own copy first, and only then is the old one let go (at a
    // clean exit): at every moment there is at least one copy on disk. Both
    // asked for at once, once the copy is made — the main process takes them
    // in that order — so a quit straight after recovering finds the old one
    // taken over, not left for the next start to offer again.
    await copies
      .write(tab, appVersion, () =>
        host()
          .resolveRecovery(offer.id, 'adopt')
          .catch(() => undefined),
      )
      .catch(() => undefined);
    // A crash with several tabs open left a copy of each: the next.
    await findNext();
  }, [adoptRecovered, appVersion, copies, findNext, host, offer]);

  const decline = useCallback(async () => {
    if (offer === null) return;
    setError(null);
    setOffer(null);
    // Dismissing a refused recovery keeps its file even through a clean exit:
    // this build has not made a usable replacement copy of it. Any other is kept
    // on disk until this session exits cleanly — never deleted on the spot.
    const refused = offer.project === null || error instanceof ResourceLimitError;
    await host()
      .resolveRecovery(offer.id, refused ? 'keep' : 'adopt')
      .catch(() => undefined);
    await findNext();
  }, [error, findNext, host, offer]);

  return { unwritten, error, offer, recover, decline };
}

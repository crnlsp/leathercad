import type { FirstPiece, RecentFile } from '@leathercad/platform';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { changed, lineFor, localDay, moved, pieceAt } from './firstPiece.js';
import type { ProjectTab } from './projectTabs.js';

/**
 * The first piece's checklist (9.42), kept up with what the maker does: a
 * changed project saved is its second step, and a file renamed or saved
 * elsewhere is followed. The rules are `firstPiece.ts`'s.
 */
export function useFirstPiece({
  at,
  keep,
  active,
  openTabs,
  worked,
  recent,
}: {
  at: FirstPiece;
  keep: (next: FirstPiece) => void;
  /** The project in front, or null on the start screen. */
  active: ProjectTab | null;
  openTabs: readonly ProjectTab[];
  /** Whether that project has been changed since it opened, and is saved as it is. */
  worked: boolean;
  recent: readonly RecentFile[];
}) {
  // The checklist as it is now, for a step that ends after the render it began
  // in: a template read, a dialog answered.
  const latest = useRef(at);
  useLayoutEffect(() => {
    latest.current = at;
  }, [at]);
  const step = useCallback(
    (apply: (from: FirstPiece) => FirstPiece) => {
      const next = apply(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      keep(next);
    },
    [keep],
  );

  // The day, read again as the window is come back to: it may have been left open overnight.
  const [today, setToday] = useState(() => localDay(new Date()));
  useEffect(() => {
    const read = (): void => setToday(localDay(new Date()));
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);

  const path = active?.file.path ?? null;
  useEffect(() => {
    if (worked && path !== null) step((from) => changed(from, path));
  }, [worked, path, step]);

  // Each tab's file as it was last seen, by the tab's id.
  const files = useRef<ReadonlyMap<string, string | null>>(new Map());
  useEffect(() => {
    for (const { id, file } of openTabs) {
      const was = files.current.get(id) ?? null;
      const { path: now } = file;
      if (was !== null && now !== null) step((from) => moved(from, was, now));
    }
    files.current = new Map(openTabs.map(({ id, file }) => [id, file.path]));
  }, [openTabs, step]);

  return {
    step,
    line: lineFor(at, path, today),
    where: pieceAt(at, {
      open: active !== null,
      active: path,
      known: [
        ...recent.map((file) => file.path),
        ...openTabs.flatMap(({ file }) => (file.path === null ? [] : [file.path])),
      ],
    }),
  };
}

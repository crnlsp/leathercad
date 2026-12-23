import type { RecentFile } from '@leathercad/platform';
import { useEffect, useState } from 'react';

import { drawRecents, type DrawingCache } from './recentDrawings.js';

/**
 * How long one project may take to draw. The audit's largest takes a third of
 * a second; past this it goes without, and the next one is not held up.
 */
const PATIENCE_MS = 5000;

const cache: DrawingCache = new Map();

/**
 * One worker for a run of drawings, ended with it. A drawing is only a
 * picture, so a worker that cannot start, stops or goes quiet costs the card
 * its picture and nothing else: it is never drawn on the window's thread.
 */
function drawer() {
  let worker: Worker | null = null;
  const end = (): void => {
    worker?.terminate();
    worker = null;
  };
  const draw = (bytes: Uint8Array): Promise<string | null> =>
    new Promise((resolve) => {
      const done = (drawing: string | null): void => {
        clearTimeout(timer);
        if (drawing === null) end();
        resolve(drawing);
      };
      const timer = setTimeout(() => done(null), PATIENCE_MS);
      try {
        worker ??= new Worker(new URL('./recentDrawingWorker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = ({ data }: MessageEvent<string | null>): void => done(data);
        worker.onerror = (event): void => {
          event.preventDefault();
          done(null);
        };
        worker.postMessage(bytes, [bytes.buffer]);
      } catch {
        done(null);
      }
    });
  return { draw, end };
}

/** The recent projects' pictures by path, filled in as each is drawn (U.34). */
export function useRecentDrawings(
  recent: readonly RecentFile[],
  read: (path: string) => Promise<Uint8Array | null>,
): ReadonlyMap<string, string | null> {
  const [drawings, setDrawings] = useState<ReadonlyMap<string, string | null>>(
    () => new Map([...cache].map(([path, kept]) => [path, kept.drawing])),
  );
  useEffect(() => {
    let cancelled = false;
    const { draw, end } = drawer();
    void drawRecents(recent, cache, {
      read,
      draw,
      found: (path, drawing) => {
        if (cancelled) return;
        setDrawings((each) =>
          each.get(path) === drawing ? each : new Map(each).set(path, drawing),
        );
      },
      cancelled: () => cancelled,
    }).finally(end);
    return () => {
      cancelled = true;
      end();
    };
  }, [recent, read]);
  return drawings;
}

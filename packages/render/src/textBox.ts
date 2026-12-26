import type { Mm } from '@leathercad/core';
import { RectOps, type Rect } from '@leathercad/geometry';
import { layoutText } from '@leathercad/typography';

import { CANVAS } from './theme/index.js';

/** The widest a character the board's typeface lacks is set in another, in ems. */
const FALLBACK_EM = 1.25;

/**
 * How wide a line is at least and at most, in CSS pixels, by the regular
 * weight's advances, the ones to hand: SemiBold's are wider, and so may
 * another typeface's be.
 */
export function widthPx(
  words: string,
  { weight, sizePx }: { readonly weight: number; readonly sizePx: number },
): { readonly least: number; readonly most: number } {
  const { widthMm: least, glyphs } = layoutText(words, sizePx);
  const lacking = glyphs.filter((glyph) => glyph.missing).length;
  const widerBy = weight === CANVAS.text.name.weight ? CANVAS.text.semiBoldWiderBy : 1;
  return { least, most: least * widerBy + lacking * FALLBACK_EM * sizePx };
}

/** Where words are already, and so where others would be written over them. */
export interface TakenRoom {
  take(box: Rect, by?: object): void;
  /** Whether nothing is there but what `by` took itself. */
  isFree(box: Rect, by?: object): boolean;
}

/**
 * Boxes kept by the rows of the board they cross, `rowMm` high — a line of
 * words — so each is held against those on its own rows, not against every
 * word of two hundred pieces, each frame.
 */
export function takenRoom(rowMm: Mm): TakenRoom {
  const rows = new Map<number, { readonly box: Rect; readonly by: object | undefined }[]>();
  const rowsOf = (box: Rect): number[] => {
    const first = Math.floor(box.minY / rowMm);
    return Array.from({ length: Math.floor(box.maxY / rowMm) - first + 1 }, (_, i) => first + i);
  };
  return {
    take(box, by) {
      for (const row of rowsOf(box)) {
        const known = rows.get(row);
        if (known === undefined) rows.set(row, [{ box, by }]);
        else known.push({ box, by });
      }
    },
    isFree: (box, by) =>
      !rowsOf(box).some((row) =>
        rows
          .get(row)
          ?.some(
            (other) => (by === undefined || other.by !== by) && RectOps.intersects(other.box, box),
          ),
      ),
  };
}

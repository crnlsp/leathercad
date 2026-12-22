import {
  layoutSheets,
  sheetsLayers,
  sheetsPages,
  type SheetPlan,
  type SheetsEmphasis,
  type SheetsPage,
} from '@leathercad/export';
import { RectOps, type Rect } from '@leathercad/geometry';
import { SHEET, clearCanvas, renderDisplayList, type ViewportView } from '@leathercad/render';

import type { I18n } from '../../shared/i18n.js';
import { sheetsWords } from './sheetWords.js';

/**
 * Paints pages of the Sheets view: the one way the app draws a sheet, on the
 * Sheets view and in Print (U.29), so the two cannot differ. Only the pages
 * `view` can see any of are drawn (PERF-003).
 */
export function paintSheetPages(
  context: CanvasRenderingContext2D,
  pages: readonly SheetsPage[],
  view: ViewportView,
  emphasis: SheetsEmphasis = {},
): void {
  clearCanvas(context, view, SHEET.ground);
  for (const layer of sheetsLayers(pages, view, emphasis)) {
    renderDisplayList(
      context,
      layer.list,
      view,
      layer.clipMm === null ? {} : { clipMm: layer.clipMm },
    );
  }
}

/**
 * Sheet `number` (from 1) alone, as the Sheets view draws it, and where its
 * paper lies there. Only that page is built, so looking at one sheet costs the
 * same whether the project takes one or a thousand: all 33 of the 5.8 m strap
 * held the window for a quarter of a second, and 19 MiB (U.29).
 */
export function sheetAlone(
  plan: SheetPlan,
  number: number,
  { now, i18n }: { readonly now: Date; readonly i18n: I18n },
): { readonly page: SheetsPage; readonly paperMm: Rect } {
  const layout = layoutSheets(plan);
  const frame = layout.frames.find((one) => one.index === number - 1);
  if (frame === undefined) throw new RangeError(`no sheet ${String(number)} in this plan`);
  const [page] = sheetsPages(
    plan,
    { ...layout, frames: [frame], groups: [] },
    { now, words: sheetsWords(i18n) },
  );
  const { origin, widthMm, heightMm } = frame;
  return {
    page: page!,
    paperMm: RectOps.fromCorners(origin, { x: origin.x + widthMm, y: origin.y + heightMm }),
  };
}

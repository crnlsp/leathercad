import { Viewport } from '@leathercad/editor';
import type { SheetPlan } from '@leathercad/export';
import { CANVAS } from '@leathercad/render';
import { FONT_FAMILY } from '@leathercad/typography';
import { useEffect, useRef } from 'react';

import { observePixelRatio, pixelRatio, resizeBackingStore } from './canvasDensity.js';
import { useI18n } from './i18n.js';
import { paintSheetPages, sheetAlone } from './paintSheets.js';

/** Room round the paper for its heading and a turned piece's note, in CSS pixels. */
const PADDING_PX = 48;

/**
 * One sheet as the Sheets view draws it, whole and as large as its box allows
 * (U.29). To look at only: nothing on it is picked, moved or zoomed.
 */
export function SheetDrawing({ plan, number }: { plan: SheetPlan; number: number }) {
  const i18n = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = box.current;
    const canvas = ref.current;
    const context = canvas?.getContext('2d') ?? null;
    if (container === null || canvas === null || context === null) return;
    const { page, paperMm } = sheetAlone(plan, number, { now: new Date(), i18n });
    const viewport = new Viewport();

    const paint = (): void => {
      const dpr = pixelRatio();
      const width = Math.round(container.clientWidth * dpr);
      const height = Math.round(container.clientHeight * dpr);
      if (width === 0 || height === 0) return;
      resizeBackingStore(canvas, width, height);
      viewport.resize(width, height, dpr);
      viewport.fitTo(paperMm, PADDING_PX * dpr);
      paintSheetPages(context, [page], viewport.toView());
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(container);
    const stopDensity = observePixelRatio(paint);
    // The heading's typeface may not have been used yet, as on the board.
    let gone = false;
    void document.fonts.load(`${String(CANVAS.text.name.weight)} 16px "${FONT_FAMILY}"`).then(
      () => {
        if (!gone) paint();
      },
      () => undefined,
    );
    return () => {
      gone = true;
      observer.disconnect();
      stopDensity();
    };
  }, [plan, i18n, number]);

  return (
    <div ref={box} className="sheet-drawing">
      <canvas
        ref={ref}
        role="img"
        aria-label={i18n.t('status.sheetOf', {
          number,
          count: plan.sheets.length,
        })}
        data-page={number}
      />
    </div>
  );
}

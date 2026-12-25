import { MM_PER_INCH, approxEq, formatNumber, type LengthUnit } from '@leathercad/core';
import { MatOps, type Vec2 } from '@leathercad/geometry';

import {
  labelPrecisionFor,
  labelStepFor,
  majorStepFor,
  niceTickStepMm,
  ticksInRange,
} from '../ticks.js';
import { cssPxPerMm, visibleBoundsMm, worldToCss, type ViewportView } from '../view.js';
import { vendoredFamily, type Canvas2DLike } from './backend.js';
import { CANVAS } from '../theme/index.js';

/**
 * Draws the drafting ground's grid: three tiers at 1, 10 and 100 mm, each with
 * its own contrast step, each dropping out at the zoom where it would become
 * texture (UI Foundations §9.1). The axes go last, on top.
 *
 * Fixed millimetre tiers rather than an adaptive mesh: the one mesh this
 * replaced produced moiré zoomed in and vanished zoomed out, and a grid square
 * that changes size with the zoom is not a unit anyone can count in.
 *
 * Drawn in CSS pixels, so a grid line is one CSS pixel wide and a tier
 * appears at the same zoom on any display (R-02).
 *
 * In inches the tiers are a tenth, one and ten inches (9.32), each dropping
 * out at the spacing on screen its millimetre tier does. Drawn only: nothing
 * snaps to the grid.
 */
export function renderGrid(ctx: Canvas2DLike, view: ViewportView, unit: LengthUnit = 'mm'): void {
  const bounds = visibleBoundsMm(view);
  const transform = worldToCss(view);
  const zoom = cssPxPerMm(view);
  const width = view.widthPx / view.dpr;
  const height = view.heightPx / view.dpr;

  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.lineWidth = 1;
  ctx.setLineDash([]);

  // The finest square: 1 mm, or a tenth of an inch.
  const square = unit === 'in' ? MM_PER_INCH / 10 : 1;
  const tiers = CANVAS.grid.map((tier) => ({
    ...tier,
    stepMm: tier.stepMm * square,
    minPxPerMm: tier.minPxPerMm / square,
  }));
  tiers.forEach((tier, index) => {
    if (zoom < tier.minPxPerMm) return;
    // A line the next tier up will draw is left to it, so every line is drawn
    // once, in the strongest colour it has a right to.
    const coarser = tiers[index + 1]?.stepMm ?? null;

    ctx.strokeStyle = tier.colour;
    ctx.beginPath();
    for (const x of ticksInRange(bounds.minX, bounds.maxX, tier.stepMm)) {
      if (coarser !== null && isMultiple(x, coarser)) continue;
      const px = crisp(MatOps.apply(transform, { x, y: 0 }).x);
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
    }
    for (const y of ticksInRange(bounds.minY, bounds.maxY, tier.stepMm)) {
      if (coarser !== null && isMultiple(y, coarser)) continue;
      const py = crisp(MatOps.apply(transform, { x: 0, y }).y);
      ctx.moveTo(0, py);
      ctx.lineTo(width, py);
    }
    ctx.stroke();
  });

  ctx.strokeStyle = CANVAS.axis;
  ctx.beginPath();
  const origin = MatOps.apply(transform, { x: 0, y: 0 });
  ctx.moveTo(crisp(origin.x), 0);
  ctx.lineTo(crisp(origin.x), height);
  ctx.moveTo(0, crisp(origin.y));
  ctx.lineTo(width, crisp(origin.y));
  ctx.stroke();

  ctx.restore();
}

/** A ruler's look. Every size is in CSS pixels: the rulers scale with the display. */
export interface RulerStyle {
  readonly thicknessPx: number;
  /**
   * The left ruler needs more room than the top one: its labels run across
   * the strip rather than along it, and "−160" does not fit in 22 px.
   */
  readonly leftThicknessPx: number;
  readonly background: string;
  /** The hairline where a ruler meets the ground. */
  readonly edge: string;
  readonly tick: string;
  readonly text: string;
  /** The tick that follows the pointer (§9.2). */
  readonly cursor: string;
  readonly fontPx: number;
  readonly fontWeight: number;
  readonly fontFamily: string;
}

export const DEFAULT_RULER_STYLE: RulerStyle = {
  thicknessPx: CANVAS.ruler.thicknessPx,
  leftThicknessPx: CANVAS.ruler.leftThicknessPx,
  // On the ground they measure (UI Foundations §5.2, §9.2).
  background: CANVAS.ruler.background,
  edge: CANVAS.ruler.edge,
  tick: CANVAS.ruler.tick,
  text: CANVAS.ruler.text,
  cursor: CANVAS.cursorTick,
  // `--t-num-micro` (UI Foundations §4.2): nothing below 11 px, and a
  // measurement one weight above body.
  fontPx: 11,
  fontWeight: 500,
  // The vendored face, not a platform monospace. Plex's digits are already
  // tabular — every one has the same advance — so the ruler's figures line up
  // without asking the host for a typewriter font that differs on every
  // machine and makes a rendered reference unreproducible.
  fontFamily: vendoredFamily(),
};

/**
 * Draws rulers along the top and left edges, in the unit lengths are shown in.
 *
 * The whole point of the application is that a stated millimetre is a real
 * millimetre, so the ruler is not decoration — it is the thing that lets
 * someone check the claim on screen before they ever reach a printer.
 *
 * Drawn in CSS pixels, like the grid: the same ruler on any display, its
 * ticks as far apart and as long at 2× as at 1×.
 */
export function renderRulers(
  ctx: Canvas2DLike,
  view: ViewportView,
  style: RulerStyle = DEFAULT_RULER_STYLE,
  /** Where the pointer is, for the tick that follows it on both rulers. */
  cursorMm: Vec2 | null = null,
  unit: LengthUnit = 'mm',
): void {
  // Every step and tick below is a number of `unit`, so that a label is a
  // round one; `unitMm` turns it back to where it is on the board.
  const unitMm = unit === 'in' ? MM_PER_INCH : 1;
  const visible = visibleBoundsMm(view);
  const bounds = {
    minX: visible.minX / unitMm,
    maxX: visible.maxX / unitMm,
    minY: visible.minY / unitMm,
    maxY: visible.maxY / unitMm,
  };
  const zoom = cssPxPerMm(view) * unitMm;
  const minorStep = niceTickStepMm(7, zoom);
  const majorStep = majorStepFor(minorStep);
  const precision = labelPrecisionFor(majorStep);
  const transform = worldToCss(view);
  const width = view.widthPx / view.dpr;
  const height = view.heightPx / view.dpr;
  const top = style.thicknessPx;
  const left = style.leftThicknessPx;

  // Labels thin, never overlap. Plex Sans digits and the minus are all 0.6 em
  // wide, so a label's width is known without measuring it: the widest one
  // across the top, and one line's height down the side, plus a gap.
  const widestLabel = Math.max(
    formatNumber(bounds.minX, precision).length,
    formatNumber(bounds.maxX, precision).length,
  );
  const topLabelStep = labelStepFor(
    majorStep,
    zoom,
    widestLabel * 0.6 * style.fontPx + style.fontPx,
  );
  const leftLabelStep = labelStepFor(majorStep, zoom, style.fontPx * 2);

  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.setLineDash([]);
  ctx.lineWidth = 1;

  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, width, top);
  ctx.fillRect(0, 0, left, height);

  ctx.font = `${style.fontWeight} ${style.fontPx}px ${style.fontFamily}`;
  ctx.fillStyle = style.text;
  ctx.strokeStyle = style.tick;

  // Top ruler.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.beginPath();
  for (const x of ticksInRange(bounds.minX, bounds.maxX, minorStep)) {
    const px = crisp(MatOps.apply(transform, { x: x * unitMm, y: 0 }).x);
    if (px < left) continue;
    const major = isMultiple(x, majorStep);
    ctx.moveTo(px, major ? top - 9 : top - 4);
    ctx.lineTo(px, top);
    if (major && isMultiple(x, topLabelStep)) {
      ctx.fillText(formatNumber(x, precision), px + 3, top - 11);
    }
  }
  ctx.stroke();

  // Left ruler. Labels stay upright rather than rotated — a rotated number is
  // harder to read — and are left-aligned from the edge so a long one like
  // "−160" has the whole strip to run into instead of overflowing off-canvas.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.beginPath();
  for (const y of ticksInRange(bounds.minY, bounds.maxY, minorStep)) {
    const py = crisp(MatOps.apply(transform, { x: 0, y: y * unitMm }).y);
    if (py < top) continue;
    const major = isMultiple(y, majorStep);
    ctx.moveTo(major ? left - 9 : left - 4, py);
    ctx.lineTo(left, py);
    if (major && isMultiple(y, leftLabelStep)) ctx.fillText(formatNumber(y, precision), 3, py);
  }
  ctx.stroke();

  // The hairlines where the rulers meet the ground.
  ctx.strokeStyle = style.edge;
  ctx.beginPath();
  ctx.moveTo(left, crisp(top - 1));
  ctx.lineTo(width, crisp(top - 1));
  ctx.moveTo(crisp(left - 1), top);
  ctx.lineTo(crisp(left - 1), height);
  ctx.stroke();

  // The cursor tick on both rulers: a drafting affordance that reads the
  // pointer's position off the scale it is being measured against (§9.2).
  if (cursorMm !== null) {
    const at = MatOps.apply(transform, cursorMm);
    ctx.strokeStyle = style.cursor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (at.x >= left && at.x <= width) {
      ctx.moveTo(at.x, 0);
      ctx.lineTo(at.x, top);
    }
    if (at.y >= top && at.y <= height) {
      ctx.moveTo(0, at.y);
      ctx.lineTo(left, at.y);
    }
    ctx.stroke();
  }

  // Corner patch, so the two rulers meet cleanly.
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, left, top);

  ctx.restore();
}

/**
 * Snaps to a half CSS pixel.
 *
 * A one-pixel line centred on an integer coordinate straddles two pixel rows
 * and renders as two grey ones; centred on a half it lands on exactly one —
 * and on a 2× display, on exactly two device rows.
 */
function crisp(value: number): number {
  return Math.round(value) + 0.5;
}

/**
 * Whether a tick lies on a coarser step, both in the ruler's unit. Ticks are
 * generated by index, so one is either float noise from a multiple or a whole
 * minor step away from it — never anywhere near `EPS_POINT`.
 */
function isMultiple(value: number, step: number): boolean {
  return approxEq(value, Math.round(value / step) * step);
}

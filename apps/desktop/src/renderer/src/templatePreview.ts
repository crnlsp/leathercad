import { drawnBounds } from '@leathercad/document';
import { evaluate, type Project } from '@leathercad/domain';
import type { LengthUnit } from '@leathercad/core';
import { RectOps, type Rect } from '@leathercad/geometry';
import {
  FASTENER_LINE,
  GROUND,
  buildDisplayList,
  renderToSvgString,
  type DisplayItem,
  type ViewportView,
} from '@leathercad/render';

/** Device pixels to each CSS pixel: sharp on a dense display, and still small. */
const DPR = 2;

/** The ground kept clear around the drawing, in CSS pixels. */
const MARGIN = 8;

/**
 * How many times taller than wide a drawing lies down from. A picture is about
 * one and a half to two times as wide as it is tall, so past this an upright
 * strap is a line down the middle of an empty card, and lying down it is drawn
 * at least half as large again. Below it, a turn gains less than it costs: the
 * picture no longer reads as the board shows it.
 */
export const LIES_DOWN_FROM = 3;

/**
 * How a drawing with these bounds sits in a `width` × `height` picture: all of
 * it, in proportion, and a quarter turn clockwise when it is far taller than
 * wide. Its own scale, not the board's `Viewport`, whose smallest zoom cut the
 * ends off anything over a metre (a belt). `view` is of the drawing upright;
 * the turn is of the finished picture.
 */
export function pictureOf(
  bounds: Rect,
  width: number,
  height: number,
): { view: ViewportView; lying: boolean; widthPx: number; heightPx: number } {
  const across = RectOps.width(bounds);
  const up = RectOps.height(bounds);
  const lying = up > LIES_DOWN_FROM * across;
  const [widthPx, heightPx] = [width * DPR, height * DPR];
  const [viewWidth, viewHeight] = lying ? [heightPx, widthPx] : [widthPx, heightPx];
  const room = (px: number): number => px - 2 * MARGIN * DPR;
  // A straight line has no width or no height; a point has neither, and any scale shows it.
  const scale = Math.min(
    across > 0 ? room(viewWidth) / across : Number.POSITIVE_INFINITY,
    up > 0 ? room(viewHeight) / up : Number.POSITIVE_INFINITY,
  );
  return {
    view: {
      centreMm: RectOps.centre(bounds),
      scale: Number.isFinite(scale) ? scale : DPR,
      widthPx: viewWidth,
      heightPx: viewHeight,
      dpr: DPR,
    },
    lying,
    widthPx,
    heightPx,
  };
}

/**
 * What a list row's thumbnail keeps: the lines, fills and folds that make the
 * shape. Words, dimensions, holes, markers and construction are a few pixels
 * there, and only blur what it is (8.14); the large preview keeps them. So is
 * the circle saying how wide a hole's hardware is (9.3a), a line of its own
 * weight: the hole itself stays.
 */
const SHAPE_KINDS: ReadonlySet<DisplayItem['kind']> = new Set([
  'path',
  'fill',
  'hatch',
  'fold-tick',
]);
const isHardwareWidth = (item: DisplayItem): boolean =>
  item.kind === 'path' && item.role === 'hardware' && item.stroke.widthPx === FASTENER_LINE.widthPx;
const shapeOnly = (item: DisplayItem): boolean =>
  SHAPE_KINDS.has(item.kind) &&
  item.role !== 'annotation' &&
  item.role !== 'construction' &&
  !isHardwareWidth(item);

/**
 * A template drawn (8.14): its pieces as the board draws them, on the board's
 * ground, framed whole in `width` × `height` CSS pixels — all of it, its
 * dimensions in the maker's unit (9.32), or its `shape`, only what makes its
 * outline, for a list row. Built by the board's own pipeline — the display list
 * and the SVG backend, which own the screen's flip — so a thumbnail is the
 * drawing, not a picture of it. A long upright one lies on its side
 * (`pictureOf`). Null for a project that draws nothing. An image's `src`: a
 * `data:` URL, which the CSP allows.
 */
export function templatePreview(
  project: Project,
  width: number,
  height: number,
  detail: 'shape' | { readonly dimensionsIn: LengthUnit },
): string | null {
  const resolved = evaluate(project);
  const bounds = drawnBounds(resolved);
  if (bounds === null) return null;
  const { view, lying, widthPx, heightPx } = pictureOf(bounds, width, height);
  const list =
    detail === 'shape'
      ? { items: buildDisplayList(resolved, { view }).items.filter(shapeOnly) }
      : buildDisplayList(resolved, { view, lengthUnit: detail.dimensionsIn });
  const drawing = renderToSvgString(list, view, { background: GROUND.ground });
  const svg = lying
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${String(widthPx)}" height="${String(heightPx)}" ` +
      `viewBox="0 0 ${String(widthPx)} ${String(heightPx)}">` +
      `<g transform="matrix(0 1 -1 0 ${String(widthPx)} 0)">${drawing}</g></svg>`
    : drawing;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** How many pieces a template cuts: each part as many times as it is cut. */
export function piecesOf(project: Project): number {
  return project.parts.reduce((total, part) => total + part.quantity, 0);
}

/** A template's overall size in millimetres: the box its pieces are drawn in, or null. */
export function overallOf(project: Project): { width: number; height: number } | null {
  const bounds = drawnBounds(evaluate(project));
  return bounds === null
    ? null
    : { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
}

import type { Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';

import type { ViewportView } from '../src/view.js';

/** 800 × 600 CSS px, 2 CSS px to the millimetre, the rectangle's centre in the middle. */
export const view = (centre: Vec2 = { x: 50, y: 25 }, cssPxPerMm = 2, dpr = 1): ViewportView => ({
  centreMm: centre,
  scale: cssPxPerMm * dpr,
  widthPx: 800 * dpr,
  heightPx: 600 * dpr,
  dpr,
});

/** Any point on or near a board. */
export const point = fc.record({
  x: fc.double({ min: -500, max: 500, noNaN: true }),
  y: fc.double({ min: -500, max: 500, noNaN: true }),
});

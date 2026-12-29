/**
 * @leathercad/render — turning resolved geometry into pixels.
 *
 * Owns the **only** millimetre-to-pixel conversion on the screen side, and one
 * of the only two Y flips in the codebase (the other is the SVG writer). Every
 * layer beneath this one is Y-up millimetres and knows nothing about screens.
 */

export {
  ACCENT,
  ALIGNMENT_MARK,
  CANVAS,
  DASH_LEGIBLE_PX,
  DENSITY,
  DIMENSION_MARKS,
  FASTENER_LINE,
  GROUND,
  MOTION_TIMING,
  NOMINAL_IRON,
  PAPER_FURNITURE,
  ROLE_STYLES,
  SHEET,
  SHELL,
  STATE,
  cssVariables,
  screenDash,
  type Density,
  type RoleStyle,
} from './theme/index.js';

export type { ViewportView } from './view.js';
export {
  TRUE_SIZE_CSS_PX_PER_MM,
  cssPxPerMm,
  mmToPixels,
  pixelsToMm,
  widestPixelsToMm,
  scaleAtZoomPercent,
  nextZoomStop,
  shownZoomPercent,
  ZOOM_LIMITS,
  ZOOM_STOPS,
  screenToWorld,
  visibleBoundsMm,
  worldToScreen,
  zoomPercent,
} from './view.js';

export type { BoundedItem, Extent } from './extent.js';
export { EDGE_PX, extentOf, itemsReachingView, reachesView, unionExtent } from './extent.js';

export type { DisplayItem, DisplayList, Stroke } from './displayList.js';
export {
  ROLE_STROKES,
  boardTextItem,
  documentTextItem,
  dotsItem,
  markerItem,
  pathItem,
  placedTextItem,
  textItem,
} from './displayList.js';

export type { Stitching } from './captions.js';
export {
  CAPTION_GAP_MM,
  CAPTION_SIZE_MM,
  describePart,
  describeSize,
  stitchingOf,
  titleOf,
} from './captions.js';

export type { Ring } from './leather.js';
export { linkTickShape } from './leather.js';

export type { Canvas2DLike, RenderOptions } from './canvas2d/backend.js';
export { clearCanvas, renderDisplayList, tracePath } from './canvas2d/backend.js';

export { labelPrecisionFor, majorStepFor, niceTickStepMm, ticksInRange } from './ticks.js';

export type { RulerStyle } from './canvas2d/grid.js';
export { dimensionNumber } from './dimensionNumber.js';
export { DEFAULT_RULER_STYLE, renderGrid, renderRulers } from './canvas2d/grid.js';

export type { BuildOptions, Caption } from './buildDisplayList.js';
export { DIAGNOSTIC_COLOURS, buildDisplayList } from './buildDisplayList.js';
export { guideDisplayList } from './guides.js';

export type { SvgOptions } from './svg/backend.js';
export { renderToSvgString } from './svg/backend.js';

export type { PixelBox } from './thumbnail.js';
export { thumbnailPath } from './thumbnail.js';

export type {
  ChipBox,
  CssBox,
  PlacedValueChips,
  ValueChip,
  ValueChipsInput,
} from './valueChips.js';
export { VALUE_CHIPS, placeValueChips } from './valueChips.js';
export type { PlacedSelectionBar, SelectionBarInput } from './selectionBar.js';
export { placeSelectionBar } from './selectionBar.js';

export { cornerNumbers } from './cornerNumbers.js';
export type { EdgeOf } from './edgeLight.js';
export { edgeLight } from './edgeLight.js';
export { seamOverlay } from './seamOverlay.js';
export { alignmentTick } from './alignmentTick.js';
export { grainArrow } from './grainArrow.js';
export { skiveTicks } from './skiveTicks.js';

/**
 * @leathercad/editor — viewport, tools, snapping and hit testing.
 *
 * Owns interaction. The document is mutated only through dispatched commands;
 * nothing here writes to it directly. See CLAUDE.md invariant 5.
 */

export { Viewport } from './viewport.js';

export type {
  KeyInput,
  MakerDefaults,
  PointerInput,
  SizeDraft,
  SizeField,
  Tool,
  ToolContext,
} from './tool.js';
export { ToolManager } from './tool.js';
export type { CrosshairStop, CrosshairUse } from './crosshair.js';
export type { AlignLabel } from './align.js';
export type { Clearance, MoveReadout } from './distances.js';

export { featuresWithin, pickAt } from './hitTest.js';

export type {
  AxisCandidate,
  AxisKind,
  IndexedCandidate,
  Measured,
  SnapCandidate,
  Snapped,
  SnapIndex,
  SnapIndexOptions,
  SnapKind,
  SnapOptions,
  SnapSource,
} from './snap.js';
export { buildSnapIndex, decideSnap, snap, snapGlyph } from './snap.js';

export { createArcTool } from './tools/arcTool.js';
export { createCircleTool } from './tools/circleTool.js';
export type { EditPointsOptions } from './tools/editPointsTool.js';
export {
  createEditPointsTool,
  DEFAULT_EDIT_POINTS,
  pointsUnderEdit,
} from './tools/editPointsTool.js';
export type { DrawCommit, DrawMode, DrawnSource } from './tools/commitDrawn.js';
export {
  createDrawCommit,
  drawRefusal,
  drawTargetNotice,
  targetPart,
} from './tools/commitDrawn.js';
export type { HardwareOptions } from './tools/hardwareTool.js';
export { createHardwareTool, DEFAULT_HARDWARE } from './tools/hardwareTool.js';
export { createMeasureTool } from './tools/measureTool.js';
export { anchorNear, anchorPointOf } from './anchorPick.js';
export { createLineTool, createPolylineTool } from './tools/polylineTool.js';
export { createRectangleTool } from './tools/rectangleTool.js';
export { createRotateTool } from './tools/rotateTool.js';
export { createScaleTool } from './tools/scaleTool.js';
export { createSelectTool } from './tools/selectTool.js';
export { createGuideTool } from './tools/guideTool.js';
export { createTextTool } from './tools/textTool.js';
export { selectionPivot } from './tools/selectionPivot.js';

export type { Path } from './path.js';
export {
  bbox,
  closed,
  end,
  isEmpty,
  isValid,
  length,
  open,
  path,
  polyline,
  reverse,
  start,
  toCubics,
  transform,
  unsafePath,
  validate,
  vertices,
} from './path.js';

export type { Orientation } from './area.js';
export {
  area,
  centreOfArea,
  isCounterClockwise,
  orientation,
  signedArea,
  withOrientation,
} from './area.js';

export type { FillRule } from './contains.js';
export {
  closestPointOnPath,
  containsPoint,
  distanceToPath,
  isPointOnPath,
  windingNumber,
} from './contains.js';

export {
  flattenPath,
  flattenedParameters,
  flattenSegment,
  flattenToPolyline,
  maxAngleStepForSagitta,
} from './flatten.js';

export type { PathLocation } from './measure.js';
export { PathMeasure, measure } from './measure.js';

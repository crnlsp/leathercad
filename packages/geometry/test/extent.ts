import * as MatOps from '../src/mat2x3.js';
import * as PathOps from '../src/path/index.js';
import type { Vec2 } from '../src/vec2.js';

/** How far a path reaches along a direction: the exact box of it turned upright. */
export function extentAlong(p: PathOps.Path, direction: Vec2): number {
  const turned = PathOps.transform(p, MatOps.fromRotation(-Math.atan2(direction.y, direction.x)));
  const box = PathOps.bbox(turned)!;
  return box.maxX - box.minX;
}

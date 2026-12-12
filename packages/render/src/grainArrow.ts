import type { GrainMark } from '@leathercad/domain';
import { PathOps, Vec2Ops, type Path, type Vec2 } from '@leathercad/geometry';

import { GRAIN_ARROW } from './theme/index.js';

/**
 * A piece's grain arrow as it is drawn, on the board and on paper alike (9.22):
 * a shaft along the grain, centred on the mark, and an open head at each end —
 * double-headed, since a grain runs both ways. True millimetres, in the
 * marking role.
 *
 * Every stroke starts at a tip — each half of the shaft and each side of a
 * head — so the marking role's dash rhythm inks every tip, and the two ends
 * are drawn alike wherever the role dashes.
 *
 * Its length is the theme's, shortened to stay well inside the mark's room, so
 * on a narrow piece it never reaches a cut line. The heads shorten with it.
 */
export function grainArrow({ point, direction, roomMm }: GrainMark): Path[] {
  const length = Math.min(GRAIN_ARROW.lengthMm, 2 * roomMm * GRAIN_ARROW.ofRoom);
  const head = Math.min(GRAIN_ARROW.headMm, length / 3);
  return [direction, Vec2Ops.scale(direction, -1)].flatMap((forward) =>
    end(Vec2Ops.add(point, Vec2Ops.scale(forward, length / 2)), point, forward, head),
  );
}

/** One end of the arrow: its half of the shaft and its head, each stroke from the tip. */
function end(tip: Vec2, centre: Vec2, forward: Vec2, head: number): Path[] {
  const angle = (GRAIN_ARROW.headDeg * Math.PI) / 180;
  const back = Vec2Ops.scale(forward, -head * Math.cos(angle));
  const side = Vec2Ops.scale(Vec2Ops.perp(forward), head * Math.sin(angle));
  return [
    PathOps.polyline([tip, centre], false),
    PathOps.polyline([tip, Vec2Ops.add(Vec2Ops.add(tip, back), side)], false),
    PathOps.polyline([tip, Vec2Ops.sub(Vec2Ops.add(tip, back), side)], false),
  ];
}

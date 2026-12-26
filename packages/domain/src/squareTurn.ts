import { EPS_ANGLE, EPS_LENGTH, approxEq, approxZero, type Radians } from '@leathercad/core';
import { Vec2Ops, type Path, type Vec2 } from '@leathercad/geometry';

const QUARTER = Math.PI / 2;

/**
 * How far a closed outline drawn square lies turned: one whose straight sides
 * all lie along two directions square to each other, both there, whatever arcs
 * or curves join them — a rectangle, rounded or not, once it is a drawn path.
 * `undefined` when it lies straight, or is not that shape.
 *
 * It cannot say which side was its width, so the turn is the one nearest to
 * how it lies, an eighth of a turn at most; just that far, to the left.
 */
export function squareTurnOf(path: Path): Radians | undefined {
  if (!path.closed) return undefined;
  const sides = path.segments
    .flatMap((segment) => (segment.kind === 'line' ? [Vec2Ops.sub(segment.b, segment.a)] : []))
    .filter((side) => !approxZero(Vec2Ops.len(side), EPS_LENGTH));
  // By the longest, whose direction the last bits of its ends move least.
  const longest = sides.reduce<Vec2 | null>(
    (best, side) => (best === null || Vec2Ops.len(side) > Vec2Ops.len(best) ? side : best),
    null,
  );
  if (longest === null) return undefined;

  const span = Vec2Ops.len(longest);
  const along = { x: longest.x / span, y: longest.y / span };
  let across = false;
  for (const side of sides) {
    const length = Vec2Ops.len(side);
    // Off a direction by an angle that counts, and by a length that does: the
    // ends of a very short side are not known to an angle that fine.
    const isAlong = (off: number): boolean =>
      approxZero(off / length, EPS_ANGLE) || approxZero(off, EPS_LENGTH);
    if (isAlong(Vec2Ops.dot(along, side))) across = true;
    else if (!isAlong(Vec2Ops.cross(along, side))) return undefined;
  }
  if (!across) return undefined;

  const angle = Vec2Ops.angleOf(along);
  const turned = angle - Math.round(angle / QUARTER) * QUARTER;
  if (approxZero(turned, EPS_ANGLE)) return undefined;
  return approxEq(turned, -QUARTER / 2, EPS_ANGLE) ? QUARTER / 2 : turned;
}

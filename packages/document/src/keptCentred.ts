import { QUANTUM_MM, approxZero, type Mm } from '@leathercad/core';
import {
  evaluate,
  keepsItsSize,
  projectAsDrawn,
  type FeatureId,
  type ParametricShape,
  type Project,
} from '@leathercad/domain';
import { MatOps, PathOps, Vec2Ops, type Mat2x3, type Vec2 } from '@leathercad/geometry';

type Rectangle = Extract<ParametricShape, { type: 'rect' }>;

/** From one side of something to the other, along one direction of its piece. */
interface Extent {
  readonly from: Mm;
  readonly to: Mm;
}

/** Along the piece's width, and along its height, in the frame it is turned to. */
interface Extents {
  readonly across: Extent;
  readonly up: Extent;
}

/**
 * Where a new width or height typed for a piece's outline takes what is drawn
 * on the piece (9.31): one transform for each feature that moves, none for the
 * rest.
 *
 * One direction at a time, and only where the outline's own sides moved:
 *
 * - **Centred stays centred.** What had its middle on the outline's middle has
 *   it on the new one: a wallet's fold, a pocket's divider, a strap's slot,
 *   screws and hole line. It is put there, not moved by half the difference,
 *   so rounding never builds up.
 * - **Edge to edge stays edge to edge.** A drawn line that ran from one side to
 *   the other is stretched to the new sides, as Scale stretches it. What is
 *   made to a size (`keepsItsSize`), or typed as a shape, is centred instead.
 * - Anything else stays exactly where it is, two holes either side of the
 *   middle included: neither is on it.
 *
 * What is derived has no transform: it follows what it is built from. Within a
 * storage quantum is on the middle, as it is on an edge (D29).
 *
 * On a turned rectangle a new width slides the outline up as well as widening
 * it, because it is turned about its own middle, so both directions are read.
 */
export function keptCentred(
  project: Project,
  outlineId: FeatureId,
  before: Rectangle,
  after: Rectangle,
): ReadonlyMap<FeatureId, Mat2x3> {
  const moves = new Map<FeatureId, Mat2x3>();
  // Turned and resized at once is no one field's doing, and has no one frame.
  if (before.rotation !== after.rotation) return moves;
  // As drawn: a typed size is the drawn outline's, and a fold drawn in its
  // middle is still on it, whatever an allowance adds to one side (9.1b).
  const part = evaluate(projectAsDrawn(project)).parts.find((each) =>
    each.features.some(({ feature }) => feature.id === outlineId),
  );
  if (part === undefined) return moves;

  const toFrame = MatOps.fromRotation(-before.rotation);
  const toBoard = MatOps.fromRotation(before.rotation);
  const was = sidesOf(before, toFrame);
  const is = sidesOf(after, toFrame);

  for (const entry of part.features) {
    const { feature } = entry;
    if (!entry.ok || feature.id === outlineId) continue;
    if (feature.source.kind === 'derived' || feature.source.kind === 'measurement') continue;
    const box = PathOps.bbox(PathOps.transform(entry.path, toFrame));
    if (box === null) continue;

    const stretches = feature.source.kind === 'path' && !keepsItsSize(feature);
    const across = carried({ from: box.minX, to: box.maxX }, was.across, is.across, stretches);
    const up = carried({ from: box.minY, to: box.maxY }, was.up, is.up, stretches);
    if (across === null && up === null) continue;
    const scale = { x: across?.scale ?? 1, y: up?.scale ?? 1 };
    const shift = { x: across?.shift ?? 0, y: up?.shift ?? 0 };
    moves.set(
      feature.id,
      scale.x === 1 && scale.y === 1
        ? MatOps.fromTranslation(MatOps.applyDirection(toBoard, shift))
        : MatOps.composeAll(
            toFrame,
            MatOps.fromScale(scale.x, scale.y),
            MatOps.fromTranslation(shift),
            toBoard,
          ),
    );
  }
  return moves;
}

/** Scaled about zero, then shifted, along one direction. */
interface Carried {
  readonly scale: number;
  readonly shift: Mm;
}

/** How something lying at `at` follows a piece whose sides went from `was` to `is`; null when it stays. */
function carried(at: Extent, was: Extent, is: Extent, stretches: boolean): Carried | null {
  if (approxZero(is.from - was.from) && approxZero(is.to - was.to)) return null;
  if (stretches && isNear(at.from, was.from) && isNear(at.to, was.to)) {
    const scale = (is.to - is.from) / (at.to - at.from);
    return { scale, shift: is.from - at.from * scale };
  }
  return isNear(middleOf(at), middleOf(was))
    ? { scale: 1, shift: middleOf(is) - middleOf(at) }
    : null;
}

const middleOf = ({ from, to }: Extent): Mm => (from + to) / 2;
const isNear = (a: Mm, b: Mm): boolean => Math.abs(a - b) <= QUANTUM_MM;

/** Where a rectangle's sides are, in the frame it is turned to. It is turned about its own middle. */
function sidesOf(shape: Rectangle, toFrame: Mat2x3): Extents {
  const { origin, width, height } = shape;
  const middle: Vec2 = MatOps.apply(toFrame, Vec2Ops.add(origin, { x: width / 2, y: height / 2 }));
  return {
    across: { from: middle.x - width / 2, to: middle.x + width / 2 },
    up: { from: middle.y - height / 2, to: middle.y + height / 2 },
  };
}

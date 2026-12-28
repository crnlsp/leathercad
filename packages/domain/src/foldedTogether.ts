import { MatOps, Vec2Ops, type Mat2x3, type Vec2 } from '@leathercad/geometry';

import type { PunchedHole } from './material.js';

/**
 * How many pieces of hardware a hole and its counterparts take in one piece of
 * leather: one each, but one for all that lie on each other once the leather is
 * folded (9.38). `features` is each feature's holes, `folds` a mirror about
 * each straight fold.
 *
 * **Lying on each other** is a centre inside the other's hole: hardware goes
 * through both, and there is no room for two. So a mirror's angle, which a file
 * rounds, does not change what is bought. Read from where the holes are and not
 * from their mirrors, since what meets is often not what was mirrored: of a
 * pair and its copy beside it, each copy mirrors its own half.
 *
 * Holes of one feature are never each other's: every hole of a row is bought
 * for, one that crosses a fold too.
 *
 * A hole is asked only of those in the squares round where a fold puts it, and
 * those it meets are taken out. So the work, for each fold, is the number of
 * holes times how many lie that near without meeting: next to none in a design.
 * A damaged file that heaps thousands just out of reach still costs their square.
 */
export function hardwareThrough(
  features: readonly (readonly PunchedHole[])[],
  folds: readonly Mat2x3[],
): number {
  const holes = features.flatMap((each, of) => each.map((hole) => ({ ...hole, of })));
  if (features.length < 2 || folds.length === 0) return holes.length;

  // Counterparts are the size of their original, so one size of square suits all.
  const cellMm = holes[0]?.radiusMm ?? 0;
  const cellOf = ({ x, y }: Vec2) => [Math.floor(x / cellMm), Math.floor(y / cellMm)] as const;
  const left = new Map<string, Set<(typeof holes)[number]>>();
  for (const hole of holes) {
    const key = cellOf(hole.centre).join();
    const cell = left.get(key);
    if (cell === undefined) left.set(key, new Set([hole]));
    else cell.add(hole);
  }
  const take = (hole: (typeof holes)[number]) =>
    left.get(cellOf(hole.centre).join())?.delete(hole) === true;
  const near = (at: Vec2) => {
    const [column, row] = cellOf(at);
    return [column - 1, column, column + 1].flatMap((x) =>
      [row - 1, row, row + 1].flatMap((y) => [...(left.get([x, y].join()) ?? [])]),
    );
  };

  let pieces = 0;
  for (const first of holes) {
    if (!take(first)) continue;
    pieces++;
    // Grows as it is walked: a piece folded twice has layers beyond the next.
    const through = [first];
    for (const hole of through) {
      for (const fold of folds) {
        const at = MatOps.apply(fold, hole.centre);
        for (const other of near(at)) {
          if (other.of === hole.of || Vec2Ops.dist(at, other.centre) > other.radiusMm) continue;
          take(other);
          through.push(other);
        }
      }
    }
  }
  return pieces;
}

import { approxEq } from './epsilon.js';
import { assertFinite } from './guard.js';

/**
 * The grid every stored coordinate snaps to: 0.1 micrometre.
 *
 * Chosen to sit far below anything physically meaningful (a 600 dpi printer
 * dot is 42 µm) while being coarse enough that values which *should* coincide
 * actually do.
 */
export const QUANTUM_MM = 1e-4;

const PER_MM = 1 / QUANTUM_MM;

/**
 * The decimals a project file writes a parameter to (`stableJson`): two finer
 * than the grid, for what is not on it, an angle above all. A stored path and
 * a guide are written exactly.
 */
export const FILE_DECIMALS = 6;

/**
 * The step of those decimals, so a number read back is at most half of it off.
 * For an angle that is radians, and grows with distance: a mirror image 2 m
 * from its line lands up to 2e-3 mm away, twenty times the grid.
 */
export const FILE_STEP = 10 ** -FILE_DECIMALS;

/**
 * A number as a project file keeps it, so what is on the board is what the
 * reopened file draws. For one that was **measured** and is not on the grid,
 * where `quantise` would move what it was measured from: a hole in the middle
 * of a side 60.0001 mm long is half a quantum from its corners. What a maker
 * types is quantised.
 */
export function asFiled(value: number): number {
  assertFinite(value, 'filed value');
  const written = Number(value.toFixed(FILE_DECIMALS));
  return Object.is(written, -0) ? 0 : written;
}

/**
 * The most a stored coordinate or size may be, either way: ±100 m, far past
 * any hide (file-format.md §5). The file format refuses anything beyond it, so
 * a field refuses it too — one bound, read by both.
 */
export const COORDINATE_LIMIT_MM = 100_000;

/**
 * Snaps a coordinate to the storage grid.
 *
 * Applied to every value entering the model — typed, clicked or snapped — and
 * it buys three things at once:
 *
 * 1. Coincidence becomes exact. Two endpoints the user snapped together are
 *    bitwise equal, not "equal within epsilon", so no downstream algorithm has
 *    to guess.
 * 2. Saving is byte-stable, which makes .lcp files diff cleanly in git and
 *    makes a re-save of an untouched document a no-op.
 * 3. It matches Clipper2's integer space exactly (1 unit = 1e-4 mm), so the
 *    conversion into offsetting is lossless.
 *
 * Only for values being *stored*. Intermediate computation runs at full double
 * precision; quantising mid-algorithm would accumulate error, not remove it.
 */
export function quantise(value: number): number {
  assertFinite(value, 'quantise value');
  const snapped = Math.round(value * PER_MM) / PER_MM;
  // Past about 1.8e304 the grid itself overflows: Infinity is no coordinate.
  assertFinite(snapped, 'quantise value on the grid');
  // -0 and 0 are indistinguishable to a user but not to Object.is, and the
  // difference would surface as a spurious document round-trip failure.
  return Object.is(snapped, -0) ? 0 : snapped;
}

/**
 * A limit snapped to the storage grid without crossing it: the largest stored
 * value that is not more than `value`, give or take `EPS_POINT` — so a limit
 * that float noise left a hair under a grid point keeps that point.
 *
 * For a value offered as the most that fits (R-12's "Enter uses 30.0"): half
 * of a stored 60.0001 mm is 30.00005, which `quantise` rounds up to a radius a
 * rectangle 60.0001 mm tall would draw smaller.
 */
export function quantiseAtMost(value: number): number {
  const snapped = quantise(value);
  return snapped > value && !approxEq(snapped, value) ? quantise(snapped - QUANTUM_MM) : snapped;
}

/**
 * A need snapped to the storage grid without falling short of it: the
 * smallest stored value that is not less than `value`, give or take
 * `EPS_POINT`. For a width offered as the least its corners fit in (U.14):
 * two corners of 30.00005 mm need 60.0001, which `quantise` rounds down.
 */
export function quantiseAtLeast(value: number): number {
  const snapped = quantise(value);
  return snapped < value && !approxEq(snapped, value) ? quantise(snapped + QUANTUM_MM) : snapped;
}

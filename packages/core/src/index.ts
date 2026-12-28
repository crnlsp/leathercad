/**
 * @leathercad/core — the bottom layer.
 *
 * Tolerances, quantisation, guards, ids, Result, how a number is written, and
 * a printer's scale correction, which the four layers that touch it must agree on.
 * Imports nothing.
 * Everything else in the workspace is built on top of it.
 */

/**
 * Millimetres are the source of truth throughout LeatherCAD.
 *
 * A documentation alias, not a branded type: TypeScript arithmetic drops a
 * brand on every add and multiply, which would mean thousands of re-casts in
 * the geometry engine for a mistake the layering already prevents —
 * packages/geometry cannot reference pixels at all. See CLAUDE.md invariant 1.
 */
export type Mm = number;

/** Radians. Angles are counter-clockwise from +X, and Y points up. */
export type Radians = number;

export {
  EPS_ANGLE,
  EPS_AREA,
  EPS_COEFFICIENT,
  EPS_LENGTH,
  EPS_NEWTON_SLOPE,
  EPS_PARAM,
  EPS_POINT,
  EPS_RATIO,
  EPS_REL_CUBIC_DISCRIMINANT,
  EPS_REL_QUADRATIC_DISCRIMINANT,
  EPS_REL_ROOT,
  approxCmp,
  approxEq,
  approxGte,
  approxLte,
  approxZero,
} from './epsilon.js';

export {
  COORDINATE_LIMIT_MM,
  QUANTUM_MM,
  FILE_DECIMALS,
  FILE_STEP,
  asFiled,
  quantise,
  quantiseAtLeast,
  quantiseAtMost,
} from './quantise.js';

export {
  MINUS,
  MM_PER_INCH,
  formatAngle,
  formatEditable,
  formatEditableLength,
  formatLength,
  formatMm,
  formatNumber,
  roundAsWritten,
  lengthIn,
  lengthPrecision,
  parseNumber,
  type LengthUnit,
} from './format.js';

export { parseLength, type LengthError } from './length.js';

export { assertFinite, invariant } from './guard.js';

export { cleanName } from './name.js';

export { CROCKFORD_ALPHABET, createIdFactory, type IdSource, type Ulid } from './id.js';

export { err, isErr, isOk, ok, unwrap, type Err, type Ok, type Result } from './result.js';

export {
  CORRECTION_LIMIT,
  NO_CORRECTION,
  correctionFrom,
  isAllowedCorrection,
  isNoCorrection,
  type ScaleCorrection,
} from './calibration.js';

export {
  RESOURCE_LIMITS,
  ResourceLimitError,
  checkResourceLimit,
  type Resource,
} from './resources.js';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  PROBLEM_CODES,
  problem,
  problemKey,
  sameProblem,
  subjectOf,
  type Problem,
  type ProblemCode,
  type ProblemFacts,
} from './index.js';

const named = { featureId: 'f-1', featureName: 'Stitch line' };
const pieces = { gussetName: 'Gusset', panelName: 'Front' };

/**
 * One sample per code, typed over every code: a code added without a sample
 * here does not compile. The words for each are the app's, and tested there
 * (apps/desktop/src/renderer/src/problemText.test.ts).
 */
const SAMPLES: { readonly [K in ProblemCode]: ProblemFacts[K] } = {
  SEAM_REQUIRES_CLOSED_LINE: { seamId: 's-1', holeSetId: 'f-1' },
  SEAM_HOLE_COUNT_MISMATCH: {
    seamId: 's-1',
    a: {
      holeSetId: 'f-1',
      stretch: { kind: 'whole' },
      partId: 'p-1',
      partName: 'Pocket',
      count: 11,
      lengthMm: 40,
    },
    b: {
      holeSetId: 'f-2',
      stretch: { kind: 'whole' },
      partId: 'p-2',
      partName: 'Outer',
      count: 10,
      lengthMm: 41,
    },
    driftMm: 1,
    worstPair: 10,
  },
  SEAM_HOLES_DRIFT: {
    seamId: 's-1',
    a: {
      holeSetId: 'f-1',
      stretch: { kind: 'whole' },
      partId: 'p-1',
      partName: 'Pocket',
      count: 11,
      lengthMm: 40,
    },
    b: {
      holeSetId: 'f-2',
      stretch: { kind: 'whole' },
      partId: 'p-2',
      partName: 'Outer',
      count: 10,
      lengthMm: 41,
    },
    driftMm: 1,
    worstPair: 10,
  },
  SEAM_NOT_A_HOLE_SET: { seamId: 's-1', holeSetId: 'f-1' },
  SEAM_HAS_NO_LENGTH: { seamId: 's-1' },
  SEAM_SIDE_MISSING: { seamId: 's-1', holeSetId: 'f-1' },
  SEAM_JOINS_ITSELF: { seamId: 's-1', holeSetId: 'f-1' },
  SEAM_PAIRS_NO_HOLES: { seamId: 's-1' },
  SEAM_RUNS_OFF_THE_LINE: { seamId: 's-1', holeSetId: 'f-1', lengthMm: 40, availableMm: 20 },
  DUPLICATE_ID: { featureId: 'f-1' },
  SOURCE_MISSING: named,
  FOLLOWS_ITSELF: named,
  WOULD_LOOP: { ...named, sourceId: 'f-2', sourceName: 'Outline' },
  CYCLE: named,
  DERIVATION_INCOMPATIBLE: { ...named, rule: 'holes-need-stitch-line' },
  PART_ALREADY_HAS_OUTER: { ...named, partName: 'Panel', outerName: 'Outline' },
  CONTOUR_NOT_CLOSED: { ...named, role: 'outer', closable: true },
  FEATURE_LOCKED: named,

  FEATURE_MISSING: { featureId: 'f-1' },
  NOT_DERIVED: named,
  NOT_A_DRAWN_PATH: named,
  NOT_A_SHAPE: named,
  HOLE_STAYS_ROUND: named,
  NO_STRAIGHT_EDGE: named,
  PLACED_BY_ORIGINAL: { ...named, sourceName: 'Snap' },
  POINT_EDIT_DEGENERATE: named,
  ROUNDING_DOES_NOT_FIT: { ...named, radiusMm: 60 },
  NOT_A_ROUNDED_CORNER: named,
  FIX_NO_LONGER_APPLIES: { why: 'changed' },
  CORNER_IN_USE: { ...named, usedByName: 'Stitch line' },
  EDGE_IN_USE: { ...named, usedByName: 'Snap' },
  DERIVED_MOVED_ALONE: { ...named, rootId: 'f-2', rootName: 'Outline' },
  MIRROR_WOULD_SCALE: { ...named, sourceName: 'Outline' },
  MIRROR_NO_AXIS: {},
  DIMENSION_NOT_MIRRORED: named,
  MIRROR_FOLD_MISSING: { ...named, foldId: 'f-9' },
  MEASURE_REF_MISSING: named,
  MEASURE_NEEDS_ANCHOR: {},
  MEASURE_ACROSS_PARTS: { otherPartName: 'Back' },
  FOLLOWS_ANOTHER_PART: { ...named, sourceName: 'Outline', otherPartName: 'Back' },
  MIRROR_OUTLINE_ACROSS_FOLD: { ...named, partName: 'Shell' },
  MIRROR_PLACED_BY_FOLD: { ...named, foldName: 'Fold', sourceName: 'Card slot' },
  FOLD_NOT_STRAIGHT: {},
  TRANSFORM_FLATTENS: {},
  WOULD_BECOME_ELLIPSE: { shape: 'circle' },
  WOULD_SHEAR: {},
  TEXT_WOULD_DISTORT: {},
  TEXT_WOULD_READ_BACKWARDS: {},
  NO_TARGET_PART: { what: 'line' },
  HARDWARE_NOT_SIZED: { name: 'Line 20 snap' },
  TARGET_SPANS_PARTS: { what: 'line' },
  PARAMETER_INVALID: { ...named, parameter: 'width', requirement: 'finite', value: Number.NaN },
  OFFSET_COLLAPSED: { ...named, distanceMm: 60, side: 'inward' },
  OFFSET_SPLIT: { ...named, droppedPieces: 2 },
  ANCHOR_MISSING: { ...named, anchor: 9, available: 4 },
  HOLE_NOT_PLACED: { ...named, sourceName: 'Outline', edge: 3, corners: 4, why: 'not-straight' },
  SOURCE_FAILED: { ...named, sourceId: 'f-2', sourceName: 'Outline' },
  GEOMETRY_FAILED: { ...named, detail: 'something the geometry layer said' },
  TEXT_GLYPH_MISSING: {
    partId: 'p-1',
    partName: 'Gusset',
    featureId: 'f-1',
    featureName: 'Label',
    text: '漢',
    characters: '漢',
  },
  CONTOUR_SELF_INTERSECTS: { featureId: 'f-1', featureName: 'Outline', crossings: 1 },
  CONTOUR_HAS_NO_AREA: named,
  TEXT_TOO_SMALL_TO_PRINT: { ...named, capHeightMm: 1.047, minimumMm: 1.5 },
  HOLES_OVERLAP: { ...named, spacingMm: 3.2, diameterMm: 4 },
  HOLE_SPACING_DEVIATION: { ...named, achievedMm: 5, pitchMm: 3.85 },
  HOLE_SPACING_UNEVEN: { ...named, narrowestMm: 3.7, widestMm: 4.1 },
  HOLE_COUNT_TOO_LOW: { ...named, count: 1 },
  EMPTY_PART: { partId: 'p-1', partName: 'Gusset' },
  PART_HAS_NO_OUTER_CONTOUR: { partId: 'p-1', partName: 'Gusset' },
  CUT_OUT_OUTSIDE_PART: { featureId: 'f-1', featureName: 'Card slot' },
  OUTSIDE_PART: { ...named, what: 'holes', atEnds: false },
  HOLE_TOO_CLOSE_TO_EDGE: { ...named, clearanceMm: 0.8, minimumMm: 1.5, atEnds: false },
  POCKET_TOO_NARROW: { ...named, content: 'id-1', widthMm: 89, neededMm: 89.6, easeMm: 4 },
  POCKET_TOO_SHALLOW: { ...named, content: 'size', depthMm: 44.3487, neededMm: 53.98 },
  POCKET_NOT_MEASURABLE: { ...named, reading: 'opening' },
  FOLD_ALLOWANCE_NOT_APPLIED: { ...named, foldId: 'f-2', foldName: 'Fold', why: 'not-crossed' },
  FOLD_ALLOWANCE_REFUSED: { ...named, why: 'drawn-beyond', aboutName: 'Slot' },
  FOLD_ALLOWANCE_APPLIED: named,
  GUSSET_FIT_REFUSED: { ...pieces, why: 'drawn-beyond', aboutName: 'Slot' },
  GUSSET_FITTED: named,
  GUSSET_NOT_FITTED: { ...named, ...pieces, seamId: 's-1', why: 'sharp-corner' },
  DRAWN_BEYOND_FIT: { ...named, seamId: 's-1', panelName: 'Front', changeMm: 11.7 },
  DRAWN_BEYOND_FOLD: { ...named, foldId: 'f-2', foldName: 'Fold', allowanceMm: 3.14 },
  HARDWARE_OVER_STITCHING: {
    ...named,
    by: 'hole',
    stitchingId: 'f-2',
    stitchingName: 'Holes',
    holes: 2,
  },
  HARDWARE_ON_FOLD: { ...named, by: 'hole', foldId: 'f-2', foldName: 'Fold' },
  HARDWARE_HOLES_MEET: { ...named, by: 'cap', otherId: 'f-2', otherName: 'Rivet 4 mm' },
  HARDWARE_OVERHANGS: { ...named, overhangMm: 3.55 },
  STRAP_TOO_WIDE: { ...named, hardwareName: 'D-ring', widthMm: 24, insideMm: 20 },
};

const everyCode = Object.keys(SAMPLES) as ProblemCode[];
const sample = (code: ProblemCode): Problem => problem(code, SAMPLES[code] as never);

describe('problem identity', () => {
  it('registers every code, and nothing that is not one', () => {
    expect(Object.keys(PROBLEM_CODES).sort()).toEqual([...everyCode].sort());
  });

  it.each(everyCode)('%s names the invariant it protects', (code) => {
    // The forms in docs/domain-model.md §8: S1–S10, E1–E4, DR1–DR6, X1–X10.
    expect(PROBLEM_CODES[code].protects).toMatch(/^(S|E|DR|X)\d+$/);
  });

  it('keeps refusals out of the diagnostic categories, and the reverse', () => {
    // ADR 0013: structural and interaction problems are refused, never listed;
    // outcomes and rules are listed, never refused.
    for (const code of everyCode) {
      const { category, protects } = PROBLEM_CODES[code];
      const family = protects.replace(/\d+$/, '');
      const expected = {
        S: 'structural',
        X: 'interaction',
        E: 'outcome',
        DR: 'rule',
      }[family];
      expect(category, code).toBe(expected);
    }
  });

  it('keys an occurrence by its code and subject', () => {
    expect(problemKey(sample('SOURCE_MISSING'))).toBe('SOURCE_MISSING:f-1');
    expect(problemKey(sample('EMPTY_PART'))).toBe('EMPTY_PART:p-1');
    expect(problemKey(sample('NO_TARGET_PART'))).toBe('NO_TARGET_PART:');
  });

  it('tells two table rows apart on one feature', () => {
    const a = problem('DERIVATION_INCOMPATIBLE', { ...named, rule: 'allowance-needs-outer' });
    const b = problem('DERIVATION_INCOMPATIBLE', { ...named, rule: 'allowance-needs-closed-line' });
    expect(problemKey(a)).not.toBe(problemKey(b));
  });

  it('finds the subject a problem is about', () => {
    expect(subjectOf(sample('OFFSET_COLLAPSED'))).toEqual({ featureId: 'f-1' });
    expect(subjectOf(sample('EMPTY_PART'))).toEqual({ partId: 'p-1' });
    expect(subjectOf(sample('WOULD_SHEAR'))).toEqual({});
  });
});

describe('sameProblem', () => {
  it('is true for the same code and facts, built twice', () => {
    expect(sameProblem(sample('DERIVED_MOVED_ALONE'), sample('DERIVED_MOVED_ALONE'))).toBe(true);
  });

  it('is false when a fact differs', () => {
    const a = problem('OFFSET_COLLAPSED', { ...named, distanceMm: 60, side: 'inward' });
    const b = problem('OFFSET_COLLAPSED', { ...named, distanceMm: 61, side: 'inward' });
    expect(sameProblem(a, b)).toBe(false);
  });

  it('treats null as a problem of its own', () => {
    expect(sameProblem(null, null)).toBe(true);
    expect(sameProblem(sample('WOULD_SHEAR'), null)).toBe(false);
  });

  it('is reflexive and symmetric over any facts', () => {
    fc.assert(
      fc.property(fc.constantFrom(...everyCode), fc.constantFrom(...everyCode), (x, y) => {
        const a = sample(x);
        const b = sample(y);
        return sameProblem(a, a) && sameProblem(a, b) === sameProblem(b, a);
      }),
    );
  });
});

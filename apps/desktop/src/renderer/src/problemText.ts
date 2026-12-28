import {
  SEAM_DRIFT_LIMIT_MM,
  type Problem,
  type ProblemCode,
  type ProblemFacts,
} from '@leathercad/domain';

import type { MessageKey, Translate } from '../../shared/i18n.js';
import {
  THICKNESS_UNIT,
  bare,
  longerThan,
  pastBy,
  pitch,
  reading,
  shortOf,
  toolSize,
  typed,
  type Length,
} from '../../shared/lengths.js';

/**
 * The message catalogue: the one place a problem becomes words, in the
 * interface's language (ADR 0018).
 *
 * The domain reports a problem as a code and facts; the words are the
 * locale's, under `problems.<CODE>` in `src/locales/`. This picks which of
 * them a problem's facts call for and fills them in, so the status bar, the
 * problems panel, a refusal and the loader's error all say the same thing.
 * Typed over every code, so a code without words does not compile.
 */

type Describe<K extends ProblemCode> = (facts: ProblemFacts[K], t: Translate) => string;

const CATALOGUE: { readonly [K in ProblemCode]: Describe<K> } = {
  SEAM_REQUIRES_CLOSED_LINE: (_, t) => t('problems.SEAM_REQUIRES_CLOSED_LINE.description'),
  SEAM_HOLE_COUNT_MISMATCH: (f, t) =>
    t('problems.SEAM_HOLE_COUNT_MISMATCH.description', {
      a: f.a.partName,
      b: f.b.partName,
      countA: f.a.count,
      countB: f.b.count,
    }),
  SEAM_HOLES_DRIFT: (f, t) =>
    t('problems.SEAM_HOLES_DRIFT.description', {
      a: f.a.partName,
      b: f.b.partName,
      pair: f.worstPair ?? 0,
      drift: reading(f.driftMm),
    }),
  SEAM_NOT_A_HOLE_SET: (_, t) => t('problems.SEAM_NOT_A_HOLE_SET.description'),
  SEAM_HAS_NO_LENGTH: (_, t) => t('problems.SEAM_HAS_NO_LENGTH.description'),
  SEAM_SIDE_MISSING: (_, t) => t('problems.SEAM_SIDE_MISSING.description'),
  SEAM_JOINS_ITSELF: (_, t) => t('problems.SEAM_JOINS_ITSELF.description'),
  SEAM_PAIRS_NO_HOLES: (_, t) => t('problems.SEAM_PAIRS_NO_HOLES.description'),
  SEAM_RUNS_OFF_THE_LINE: (f, t) =>
    t('problems.SEAM_RUNS_OFF_THE_LINE.description', {
      length: reading(f.lengthMm),
      available: reading(f.availableMm),
    }),
  DUPLICATE_ID: (f, t) => t('problems.DUPLICATE_ID.description', f),
  SOURCE_MISSING: (f, t) => t('problems.SOURCE_MISSING.description', f),
  FOLLOWS_ITSELF: (f, t) => t('problems.FOLLOWS_ITSELF.description', f),
  WOULD_LOOP: (f, t) => t('problems.WOULD_LOOP.description', f),
  CYCLE: (f, t) => t('problems.CYCLE.description', f),
  DERIVATION_INCOMPATIBLE: (f, t) => t(`problems.DERIVATION_INCOMPATIBLE.rule.${f.rule}`),
  PART_ALREADY_HAS_OUTER: (f, t) =>
    t(`problems.PART_ALREADY_HAS_OUTER.${f.allowance === true ? 'allowance' : 'description'}`, {
      partName: f.partName,
      outerName: f.outerName,
    }),
  CONTOUR_NOT_CLOSED: (f, t) =>
    t(`problems.CONTOUR_NOT_CLOSED.${f.role}${f.closable ? 'Closable' : ''}`, {
      subject: 'drawing' in f ? t(`problems.drawing.${f.drawing}`) : f.featureName,
    }),

  MEASURE_REF_MISSING: (f, t) => t('problems.MEASURE_REF_MISSING.description', f),
  MEASURE_NEEDS_ANCHOR: (_, t) => t('problems.MEASURE_NEEDS_ANCHOR.description'),
  MEASURE_ACROSS_PARTS: (f, t) => t('problems.MEASURE_ACROSS_PARTS.description', f),
  FOLLOWS_ANOTHER_PART: (f, t) => t('problems.FOLLOWS_ANOTHER_PART.description', f),

  MIRROR_FOLD_MISSING: (f, t) => t('problems.MIRROR_FOLD_MISSING.description', f),
  MIRROR_OUTLINE_ACROSS_FOLD: (f, t) => t('problems.MIRROR_OUTLINE_ACROSS_FOLD.description', f),
  MIRROR_PLACED_BY_FOLD: (f, t) => t('problems.MIRROR_PLACED_BY_FOLD.description', f),
  FOLD_NOT_STRAIGHT: (_, t) => t('problems.FOLD_NOT_STRAIGHT.description'),
  MIRROR_WOULD_SCALE: (f, t) => t('problems.MIRROR_WOULD_SCALE.description', f),
  MIRROR_NO_AXIS: (_, t) => t('problems.MIRROR_NO_AXIS.description'),

  FOLD_ALLOWANCE_REFUSED: (f, t) =>
    t(`problems.FOLD_ALLOWANCE_REFUSED.reason.${f.why}`, {
      fold: f.featureName,
      about: 'aboutName' in f ? f.aboutName : '',
    }),
  FOLD_ALLOWANCE_APPLIED: (f, t) => t('problems.FOLD_ALLOWANCE_APPLIED.description', f),
  FOLD_ALLOWANCE_NOT_APPLIED: (f, t) =>
    t('problems.FOLD_ALLOWANCE_NOT_APPLIED.description', {
      featureName: f.featureName,
      // The same sentence *Add allowance* gives, so the two never differ.
      reason: t(`problems.FOLD_ALLOWANCE_REFUSED.reason.${f.why}`, { fold: f.foldName }),
    }),
  DRAWN_BEYOND_FOLD: (f, t) =>
    t('problems.DRAWN_BEYOND_FOLD.description', {
      featureName: f.featureName,
      foldName: f.foldName,
      allowance: reading(f.allowanceMm),
    }),
  GUSSET_FIT_REFUSED: (f, t) =>
    t(`problems.GUSSET_FIT_REFUSED.reason.${f.why}`, {
      gusset: f.gussetName,
      panel: f.panelName,
      about: 'aboutName' in f ? f.aboutName : '',
    }),
  GUSSET_FITTED: (f, t) => t('problems.GUSSET_FITTED.description', f),
  GUSSET_NOT_FITTED: (f, t) =>
    t('problems.GUSSET_NOT_FITTED.description', {
      gusset: f.gussetName,
      // The same sentence *Fit gusset* gives, so the two never differ.
      reason: t(`problems.GUSSET_FIT_REFUSED.reason.${f.why}`, {
        gusset: f.gussetName,
        panel: f.panelName,
      }),
    }),
  DRAWN_BEYOND_FIT: (f, t) =>
    t(`problems.DRAWN_BEYOND_FIT.${f.changeMm > 0 ? 'out' : 'in'}`, {
      featureName: f.featureName,
      panel: f.panelName,
      change: reading(Math.abs(f.changeMm)),
    }),

  FEATURE_LOCKED: (f, t) => t('problems.FEATURE_LOCKED.description', f),
  FEATURE_MISSING: (_, t) => t('problems.FEATURE_MISSING.description'),
  NOT_A_DRAWN_PATH: (f, t) => t('problems.NOT_A_DRAWN_PATH.description', f),
  NOT_A_SHAPE: (f, t) => t('problems.NOT_A_SHAPE.description', f),
  HOLE_STAYS_ROUND: (f, t) => t('problems.HOLE_STAYS_ROUND.description', f),
  NO_STRAIGHT_EDGE: (f, t) => t('problems.NO_STRAIGHT_EDGE.description', f),
  PLACED_BY_ORIGINAL: (f, t) => t('problems.PLACED_BY_ORIGINAL.description', f),
  POINT_EDIT_DEGENERATE: (f, t) => t('problems.POINT_EDIT_DEGENERATE.description', f),
  ROUNDING_DOES_NOT_FIT: (f, t) =>
    t('problems.ROUNDING_DOES_NOT_FIT.description', {
      featureName: f.featureName,
      radius: typed(f.radiusMm),
    }),
  NOT_A_ROUNDED_CORNER: (f, t) => t('problems.NOT_A_ROUNDED_CORNER.description', f),
  FIX_NO_LONGER_APPLIES: (f, t) => t(`problems.FIX_NO_LONGER_APPLIES.${f.why}`),
  CORNER_IN_USE: (f, t) => t('problems.CORNER_IN_USE.description', f),
  EDGE_IN_USE: (f, t) => t('problems.EDGE_IN_USE.description', f),
  NOT_DERIVED: (f, t) => t('problems.NOT_DERIVED.description', f),
  DERIVED_MOVED_ALONE: (f, t) => t('problems.DERIVED_MOVED_ALONE.description', f),
  TRANSFORM_FLATTENS: (_, t) => t('problems.TRANSFORM_FLATTENS.description'),
  WOULD_BECOME_ELLIPSE: (_, t) => t('problems.WOULD_BECOME_ELLIPSE.description'),
  WOULD_SHEAR: (_, t) => t('problems.WOULD_SHEAR.description'),
  // Shift, held: named in words, as a sentence names it on any platform (U.3).
  TEXT_WOULD_DISTORT: (_, t) =>
    t('problems.TEXT_WOULD_DISTORT.description', { shift: t('keys.Shift') }),
  DIMENSION_NOT_MIRRORED: (f, t) => t('problems.DIMENSION_NOT_MIRRORED.description', f),
  TEXT_WOULD_READ_BACKWARDS: (_, t) => t('problems.TEXT_WOULD_READ_BACKWARDS.description'),
  HARDWARE_NOT_SIZED: (f, t) => t('problems.HARDWARE_NOT_SIZED.description', f),
  NO_TARGET_PART: (f, t) => t(`problems.NO_TARGET_PART.${f.what}`),
  TARGET_SPANS_PARTS: (_, t) => t('problems.TARGET_SPANS_PARTS.description'),

  PARAMETER_INVALID: (f, t) => {
    const about = {
      featureName: f.featureName,
      parameter: t(`problems.PARAMETER_INVALID.parameter.${f.parameter}`),
    };
    // The rule, not the value, for a floor: a pitch of 1e-300 would round to
    // "0" here, and a positive number must not be called zero.
    return f.requirement === 'at-least'
      ? t('problems.PARAMETER_INVALID.at-least', {
          ...about,
          minimum: TOOL_SIZES.has(f.parameter) ? pitch(f.minimum) : reading(f.minimum),
        })
      : f.requirement === 'at-most'
        ? t('problems.PARAMETER_INVALID.at-most', { ...about, maximum: pitch(f.maximum) })
        : t(`problems.PARAMETER_INVALID.${f.requirement}`, { ...about, value: valueOf(f) });
  },
  OFFSET_COLLAPSED: (f, t) =>
    t(`problems.OFFSET_COLLAPSED.${f.side}`, { distance: typed(f.distanceMm) }),
  OFFSET_SPLIT: (f, t) =>
    t('problems.OFFSET_SPLIT.description', {
      featureName: f.featureName,
      pieces: f.droppedPieces + 1,
      count: f.droppedPieces,
    }),
  ANCHOR_MISSING: (f, t) =>
    typeof f.anchor === 'string'
      ? t(`problems.ANCHOR_MISSING.${f.anchor}`)
      : f.available < 1
        ? t('problems.ANCHOR_MISSING.noCorners')
        : t('problems.ANCHOR_MISSING.description', {
            // Named as Properties and the board number them, from 1.
            anchor: f.anchor + 1,
            available: f.available,
          }),
  HOLE_NOT_PLACED: (f, t) =>
    t(`problems.HOLE_NOT_PLACED.${f.why}`, {
      featureName: f.featureName,
      sourceName: f.sourceName,
      // An edge is between two corners, named as the board numbers them, from 1.
      from: f.edge + 1,
      to: ((f.edge + 1) % f.corners) + 1,
    }),
  SOURCE_FAILED: (f, t) => t('problems.SOURCE_FAILED.description', f),
  GEOMETRY_FAILED: (f, t) => t('problems.GEOMETRY_FAILED.description', f),

  TEXT_GLYPH_MISSING: (f, t) =>
    t(`problems.TEXT_GLYPH_MISSING.${f.featureId === undefined ? 'part' : 'label'}`, {
      text: f.text,
      characters: f.characters,
    }),

  TEXT_TOO_SMALL_TO_PRINT: (f, t) =>
    t('problems.TEXT_TOO_SMALL_TO_PRINT.description', {
      featureName: f.featureName,
      // A warning just below the limit must not round up to the limit it names.
      height: reading(f.capHeightMm, 4),
      minimum: reading(f.minimumMm),
    }),

  CONTOUR_SELF_INTERSECTS: (f, t) =>
    t('problems.CONTOUR_SELF_INTERSECTS.description', {
      featureName: f.featureName,
      count: Math.max(1, f.crossings),
    }),
  HOLES_OVERLAP: (f, t) =>
    t('problems.HOLES_OVERLAP.description', {
      featureName: f.featureName,
      spacing: pitch(f.spacingMm),
      diameter: pitch(f.diameterMm),
    }),
  HOLE_SPACING_DEVIATION: (f, t) =>
    t('problems.HOLE_SPACING_DEVIATION.description', {
      achieved: pitch(f.achievedMm),
      pitch: pitch(f.pitchMm),
    }),
  HOLE_SPACING_UNEVEN: (f, t) =>
    t('problems.HOLE_SPACING_UNEVEN.description', {
      featureName: f.featureName,
      narrowest: pitch(f.narrowestMm),
      widest: pitch(f.widestMm),
    }),
  HOLE_COUNT_TOO_LOW: (f, t) =>
    f.count < 1
      ? t('problems.HOLE_COUNT_TOO_LOW.none', { featureName: f.featureName })
      : t('problems.HOLE_COUNT_TOO_LOW.description', {
          featureName: f.featureName,
          count: f.count,
        }),
  PART_HAS_NO_OUTER_CONTOUR: (f, t) => t('problems.PART_HAS_NO_OUTER_CONTOUR.description', f),
  CONTOUR_HAS_NO_AREA: (f, t) => t('problems.CONTOUR_HAS_NO_AREA.description', f),
  CUT_OUT_OUTSIDE_PART: (f, t) => t('problems.CUT_OUT_OUTSIDE_PART.description', f),
  OUTSIDE_PART: (f, t) => t(`problems.OUTSIDE_PART.${f.what}`, { featureName: f.featureName }),
  HOLE_TOO_CLOSE_TO_EDGE: (f, t) =>
    t('problems.HOLE_TOO_CLOSE_TO_EDGE.description', {
      featureName: f.featureName,
      clearance: reading(f.clearanceMm),
      minimum: reading(f.minimumMm),
    }),

  HARDWARE_OVER_STITCHING: (f, t) =>
    f.holes < 1
      ? t(`problems.HARDWARE_OVER_STITCHING.${f.by === 'cap' ? 'capLine' : 'line'}`, f)
      : t(`problems.HARDWARE_OVER_STITCHING.${f.by === 'cap' ? 'cap' : 'description'}`, {
          featureName: f.featureName,
          stitchingName: f.stitchingName,
          count: f.holes,
        }),
  HARDWARE_ON_FOLD: (f, t) =>
    t(`problems.HARDWARE_ON_FOLD.${f.by === 'cap' ? 'cap' : 'description'}`, f),
  HARDWARE_HOLES_MEET: (f, t) =>
    t(`problems.HARDWARE_HOLES_MEET.${f.by === 'cap' ? 'cap' : 'description'}`, f),
  HARDWARE_OVERHANGS: (f, t) =>
    t('problems.HARDWARE_OVERHANGS.description', {
      featureName: f.featureName,
      overhang: pastBy(f.overhangMm),
    }),
  // Both in millimetres: the leather is held against a size it is sold by.
  STRAP_TOO_WIDE: (f, t) =>
    t('problems.STRAP_TOO_WIDE.description', {
      featureName: f.featureName,
      hardwareName: f.hardwareName,
      width: toolSize(longerThan(f.widthMm, f.insideMm)),
      inside: toolSize(reading(f.insideMm)),
    }),

  EMPTY_PART: (f, t) => t('problems.EMPTY_PART.description', f),
  POCKET_TOO_NARROW: (f, t) =>
    t(`problems.POCKET_TOO_NARROW.${f.content}`, {
      featureName: f.featureName,
      width: shortOf(f.widthMm, f.neededMm),
      ease: reading(f.easeMm),
      needed: reading(f.neededMm),
    }),
  POCKET_TOO_SHALLOW: (f, t) =>
    t(`problems.POCKET_TOO_SHALLOW.${f.content}`, {
      featureName: f.featureName,
      depth: shortOf(f.depthMm, f.neededMm),
      needed: reading(f.neededMm),
    }),
  POCKET_NOT_MEASURABLE: (f, t) =>
    t(`problems.POCKET_NOT_MEASURABLE.${f.reading}`, { featureName: f.featureName }),
};

// The catalogue above supplies the reason with the occurrence's facts and
// variants. Refusals keep their existing message; every listed code needs a fix
// too, held to the domain registry by the 9.15 audit.
const FIXES: { readonly [K in ProblemCode]?: MessageKey | Describe<K> } = {
  SEAM_HOLE_COUNT_MISMATCH: 'problems.SEAM_HOLE_COUNT_MISMATCH.fix',
  SEAM_HOLES_DRIFT: (_, t) =>
    t('problems.SEAM_HOLES_DRIFT.fix', { limit: reading(SEAM_DRIFT_LIMIT_MM) }),
  SEAM_SIDE_MISSING: 'problems.SEAM_SIDE_MISSING.fix',
  SEAM_JOINS_ITSELF: 'problems.SEAM_JOINS_ITSELF.fix',
  SEAM_PAIRS_NO_HOLES: 'problems.SEAM_PAIRS_NO_HOLES.fix',
  SEAM_RUNS_OFF_THE_LINE: 'problems.SEAM_RUNS_OFF_THE_LINE.fix',
  PARAMETER_INVALID: 'problems.PARAMETER_INVALID.fix',
  OFFSET_COLLAPSED: 'problems.OFFSET_COLLAPSED.fix',
  OFFSET_SPLIT: 'problems.OFFSET_SPLIT.fix',
  ANCHOR_MISSING: (f, t) =>
    t(
      typeof f.anchor === 'string'
        ? 'problems.ANCHOR_MISSING.endpointFix'
        : 'problems.ANCHOR_MISSING.fix',
    ),
  HOLE_NOT_PLACED: 'problems.HOLE_NOT_PLACED.fix',
  SOURCE_FAILED: 'problems.SOURCE_FAILED.fix',
  GEOMETRY_FAILED: 'problems.GEOMETRY_FAILED.fix',
  FOLD_NOT_STRAIGHT: 'problems.FOLD_NOT_STRAIGHT.fix',
  FOLD_ALLOWANCE_NOT_APPLIED: 'problems.FOLD_ALLOWANCE_NOT_APPLIED.fix',
  DRAWN_BEYOND_FOLD: 'problems.DRAWN_BEYOND_FOLD.fix',
  GUSSET_NOT_FITTED: 'problems.GUSSET_NOT_FITTED.fix',
  DRAWN_BEYOND_FIT: 'problems.DRAWN_BEYOND_FIT.fix',
  TEXT_GLYPH_MISSING: (f, t) =>
    t(`problems.TEXT_GLYPH_MISSING.${f.featureId === undefined ? 'fixPart' : 'fixLabel'}`),
  TEXT_TOO_SMALL_TO_PRINT: 'problems.TEXT_TOO_SMALL_TO_PRINT.fix',
  CONTOUR_SELF_INTERSECTS: 'problems.CONTOUR_SELF_INTERSECTS.fix',
  CONTOUR_HAS_NO_AREA: 'problems.CONTOUR_HAS_NO_AREA.fix',
  HOLES_OVERLAP: 'problems.HOLES_OVERLAP.fix',
  HARDWARE_OVER_STITCHING: (f, t) =>
    t(`problems.HARDWARE_OVER_STITCHING.${f.by === 'cap' ? 'fixCap' : 'fix'}`),
  HARDWARE_ON_FOLD: (f, t) => t(`problems.HARDWARE_ON_FOLD.${f.by === 'cap' ? 'fixCap' : 'fix'}`),
  HARDWARE_HOLES_MEET: (f, t) =>
    t(`problems.HARDWARE_HOLES_MEET.${f.by === 'cap' ? 'fixCap' : 'fix'}`),
  HARDWARE_OVERHANGS: 'problems.HARDWARE_OVERHANGS.fix',
  STRAP_TOO_WIDE: 'problems.STRAP_TOO_WIDE.fix',
  HOLE_SPACING_DEVIATION: 'problems.HOLE_SPACING_DEVIATION.fix',
  HOLE_SPACING_UNEVEN: 'problems.HOLE_SPACING_UNEVEN.fix',
  HOLE_COUNT_TOO_LOW: 'problems.HOLE_COUNT_TOO_LOW.fix',
  EMPTY_PART: 'problems.EMPTY_PART.fix',
  PART_HAS_NO_OUTER_CONTOUR: 'problems.PART_HAS_NO_OUTER_CONTOUR.fix',
  CUT_OUT_OUTSIDE_PART: 'problems.CUT_OUT_OUTSIDE_PART.fix',
  // Only the end holes at fault: the offsets move them, where the inset moves every hole (Q47).
  OUTSIDE_PART: (f, t) =>
    t(
      f.what === 'holes' && f.atEnds
        ? 'problems.OUTSIDE_PART.fixEnds'
        : 'problems.OUTSIDE_PART.fix',
    ),
  HOLE_TOO_CLOSE_TO_EDGE: (f, t) =>
    t(f.atEnds ? 'problems.HOLE_TOO_CLOSE_TO_EDGE.fixEnds' : 'problems.HOLE_TOO_CLOSE_TO_EDGE.fix'),
  POCKET_TOO_NARROW: 'problems.POCKET_TOO_NARROW.fix',
  POCKET_TOO_SHALLOW: 'problems.POCKET_TOO_SHALLOW.fix',
  POCKET_NOT_MEASURABLE: 'problems.POCKET_NOT_MEASURABLE.fix',
};

/** The facts and reason, and an action for every listed problem (9.15). */
export function problemExplanation(
  p: Problem,
  t: Translate,
): {
  readonly why: string;
  readonly fix: string | null;
} {
  // The union of entries cannot be narrowed by `p.code` alone; the catalogue's
  // mapped type is what guarantees this entry takes these facts.
  // A code that is no own key (`toString`, `__proto__`) would call the prototype's.
  if (!Object.hasOwn(CATALOGUE, p.code)) throw new RangeError(`Unknown problem code ${p.code}`);
  const describe = CATALOGUE[p.code] as Describe<ProblemCode>;
  const why = describe(p.facts as never, t);
  const fix = Object.hasOwn(FIXES, p.code)
    ? (FIXES[p.code] as MessageKey | Describe<ProblemCode>)
    : undefined;
  if (fix === undefined) return { why, fix: null };
  return { why, fix: typeof fix === 'string' ? t(fix) : fix(p.facts as never, t) };
}

/** One complete message for every surface, including Properties and export notices. */
export function describeProblem(p: Problem, t: Translate): string {
  const { why, fix } = problemExplanation(p, t);
  return fix === null ? why : `${why} ${fix}`;
}

/** A few words naming the kind of problem, for a list. */
export function problemTitle(p: Problem, t: Translate): string {
  switch (p.code) {
    case 'HARDWARE_OVER_STITCHING':
    case 'HARDWARE_ON_FOLD':
    case 'HARDWARE_HOLES_MEET':
      return t(`problems.${p.code}.${p.facts.by === 'cap' ? 'capTitle' : 'title'}`);
    default:
      return t(`problems.${p.code}.title`);
  }
}

/**
 * The sentence, prefixed with its subject's name when it does not already say
 * it — for a surface with no other way to show which feature is meant: the
 * loader's error, where a file can hold dozens.
 */
export function describeProblemWithSubject(p: Problem, t: Translate): string {
  const sentence = describeProblem(p, t);
  const facts = p.facts as Partial<Record<'featureName' | 'partName', string>>;
  const name = facts.featureName ?? facts.partName;
  return name === undefined || sentence.includes(name)
    ? sentence
    : t('problems.withSubject', { name, sentence });
}

/** The parameters that are angles or directions, which no unit of length changes. */
const NOT_LENGTHS: ReadonlySet<ProblemFacts['PARAMETER_INVALID']['parameter']> = new Set([
  'mirror angle',
  'mirror axis',
  'rotation',
  'start angle',
  'sweep',
  'tooth slant',
]);

/** The parameters that are an iron's: in millimetres, as their fields are. */
const TOOL_SIZES: ReadonlySet<ProblemFacts['PARAMETER_INVALID']['parameter']> = new Set([
  'pitch',
  'tooth diameter',
  'tooth length',
  'tooth width',
]);

/** The value a parameter has, as its field shows it: enough precision to recognise, no float noise. */
function valueOf(f: ProblemFacts['PARAMETER_INVALID']): string | Length {
  if (NOT_LENGTHS.has(f.parameter)) return String(Math.round(f.value * 10_000) / 10_000);
  const length = typed(f.value, 4);
  if (TOOL_SIZES.has(f.parameter)) return bare(toolSize(length));
  return bare(f.parameter === 'thickness left' ? { ...length, always: THICKNESS_UNIT } : length);
}

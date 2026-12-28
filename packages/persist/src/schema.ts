import { COORDINATE_LIMIT_MM, EPS_ANGLE } from '@leathercad/core';
import { z } from 'zod';
import {
  ORIENTATIONS,
  PAPER_NAMES,
  isHardwareName,
  isHardwareWidth,
  type Orientation,
  type PaperName,
} from '@leathercad/domain';

/**
 * What a `.lcp` file on disk may contain.
 *
 * **Every object is loose** (`z.looseObject`): a key this build does not know
 * is kept, not stripped, and `stableJson` writes it back. A newer build may add
 * an optional field — a grain direction on a part, a note on the project — and
 * opening its file here and saving must not delete it (file-format.md §4.3,
 * slice 5.2). Known keys are validated exactly as before, and zod never honours
 * a `__proto__` key. The manifest is the exception: it describes the writer,
 * and is written fresh on every save.
 *
 * Deliberately a separate description from the domain types rather than
 * generated from them. This describes the *file format*, which drifts from the
 * in-memory model as migrations accumulate; a generated schema would silently
 * accept whatever the current types happen to be, which is the opposite of
 * what a format check is for.
 *
 * See docs/file-format.md §5.
 */

/** Rejects NaN, Infinity, and coordinates outside the documented range — the one a field refuses past. */
const mm = z
  .number()
  .finite()
  .min(-COORDINATE_LIMIT_MM, {
    message: `coordinate below the -${String(COORDINATE_LIMIT_MM)} mm limit`,
  })
  .max(COORDINATE_LIMIT_MM, {
    message: `coordinate above the ${String(COORDINATE_LIMIT_MM)} mm limit`,
  });

const nonNegativeMm = mm.min(0, { message: 'must not be negative' });

const positiveMm = nonNegativeMm.refine((value) => value > 0, {
  message: 'must be greater than zero',
});

const vec2 = z.looseObject({ x: mm, y: mm });

const cornerRadii = z.looseObject({
  bottomLeft: nonNegativeMm,
  bottomRight: nonNegativeMm,
  topRight: nonNegativeMm,
  topLeft: nonNegativeMm,
});

const parametricShape = z.discriminatedUnion('type', [
  z.looseObject({
    type: z.literal('rect'),
    origin: vec2,
    width: mm,
    height: mm,
    radii: cornerRadii,
    // Defaulted, so `fixtures/format/v1.lcp` — written before slice 3.7 added
    // this — still opens and reads as an unrotated panel.
    rotation: z.number().finite().default(0),
  }),
  z.looseObject({ type: z.literal('circle'), centre: vec2, radius: nonNegativeMm }),
  // Mirrors the arc *segment* below, deliberately: the parametric record and
  // the geometry it evaluates to carry the same four numbers, so neither can
  // drift into meaning something the other does not.
  z.looseObject({
    type: z.literal('arc'),
    centre: vec2,
    radius: nonNegativeMm,
    startAngle: z.number().finite(),
    sweepAngle: z.number().finite(),
  }),
]);

const segment = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('line'), a: vec2, b: vec2 }),
  z.looseObject({
    kind: z.literal('arc'),
    centre: vec2,
    radius: nonNegativeMm,
    startAngle: z.number().finite(),
    // arc()'s own bound, so a file holds no arc the geometry would refuse.
    sweepAngle: z
      .number()
      .finite()
      .min(-Math.PI * 2 - EPS_ANGLE)
      .max(Math.PI * 2 + EPS_ANGLE),
  }),
  z.looseObject({
    kind: z.literal('cubic'),
    p0: vec2,
    p1: vec2,
    p2: vec2,
    p3: vec2,
  }),
]);

const path = z.looseObject({ segments: z.array(segment), closed: z.boolean() });

/**
 * What a derived feature does to the one it follows.
 *
 * The stitch pitch is stored as a **value**, not as an iron preset id: a file
 * must open identically on a machine that has never heard of the author's iron
 * library. `ironLabel` rides along purely so the panel can name it.
 */
const run = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('whole') }),
  z.looseObject({
    kind: z.literal('between'),
    fromAnchor: z.number().int().nonnegative(),
    toAnchor: z.number().int().nonnegative(),
  }),
]);

const derivation = z.discriminatedUnion('type', [
  z.looseObject({
    type: z.literal('offset'),
    distanceMm: mm,
    side: z.enum(['inward', 'outward']),
    run,
  }),
  // Version 17 (9.21): a skive band along an outline's run. Its width and the
  // thickness the skiving leaves, never its edges or its hatching —
  // evaluation draws them. Sizes are evaluation's to name, as a row's are.
  z.looseObject({
    type: z.literal('skive-band'),
    widthMm: nonNegativeMm,
    thicknessLeftMm: nonNegativeMm,
    run,
  }),
  z.looseObject({
    type: z.literal('stitch-holes'),
    pitchMm: nonNegativeMm,
    mode: z.enum(['fit-whole', 'exact-pitch']),
    corners: z.enum(['continuous', 'hole-at-corner']),
    startOffsetMm: nonNegativeMm.optional(),
    endOffsetMm: nonNegativeMm.optional(),
    ironLabel: z.string().optional(),
    // Version 14 (9.26): the iron's tooth, as values. A size that cuts nothing
    // is refused here; a slit longer than the pitch is evaluation's to name.
    tooth: z
      .discriminatedUnion('kind', [
        z.looseObject({
          kind: z.literal('slit'),
          lengthMm: positiveMm,
          widthMm: positiveMm,
          slantDeg: z.number().finite(),
        }),
        z.looseObject({ kind: z.literal('round'), diameterMm: positiveMm }),
      ])
      .optional(),
  }),
  // Version 11 (4.14): a row of punched holes along a marking line. The pitch
  // and the radius, never the holes — evaluation places them. Both are checked
  // for size by evaluation, which names the feature, rather than here.
  z.looseObject({
    type: z.literal('hole-row'),
    pitchMm: nonNegativeMm,
    radiusMm: nonNegativeMm,
  }),
  // Version 22 (9.24a): a hardware hole placed from an edge. Which edge and how
  // far, never where that puts it. A distance is signed: past the edge is a
  // place too, which the drawing then warns of. Whether the outline has such an
  // edge is evaluation's to say, as it is of a run's corners.
  z.looseObject({
    type: z.literal('from-edge'),
    radiusMm: nonNegativeMm,
    edge: z.number().int().nonnegative(),
    insetMm: mm,
    along: z.discriminatedUnion('from', [
      z.looseObject({ from: z.literal('middle'), offsetMm: mm }),
      z.looseObject({
        from: z.literal('side'),
        side: z.enum(['before', 'after']),
        insetMm: mm,
      }),
    ]),
  }),
  // A counterpart's placement, and the only thing it owns (ADR 0012). The
  // glide is signed — it slides either way along the axis — so it is a plain
  // millimetre rather than a non-negative one.
  z.looseObject({
    type: z.literal('mirror'),
    axis: z.discriminatedUnion('kind', [
      // Captured once, by *Mirror ↔ / ↕*.
      z.looseObject({ kind: z.literal('line'), origin: vec2, angleRad: z.number().finite() }),
      // Tracks a fold line: the first `references` edge in the format.
      z.looseObject({ kind: z.literal('fold'), foldId: z.string().min(1) }),
    ]),
    glideMm: mm,
  }),
]);

/**
 * A label's words, position and size — never its outlines.
 *
 * Derived geometry is never persisted (§3.3): the glyphs are regenerated from
 * the vendored typeface on load, so improving the typesetting improves every
 * file that already exists.
 */
const textSource = z.looseObject({
  kind: z.literal('text'),
  text: z.string().min(1, { message: 'a label must have words' }),
  at: vec2,
  sizeMm: nonNegativeMm.refine((value) => value > 0, { message: 'must be greater than zero' }),
  rotationRad: z.number().finite(),
});

const measureRef = z.discriminatedUnion('kind', [
  z.looseObject({
    kind: z.literal('anchor'),
    featureId: z.string().min(1),
    anchor: z.number().int().nonnegative(),
  }),
  // Version 12 (Q15): a corner of the box an outline fills, which a piece's
  // overall size is measured between. Which corner, never where it is.
  z.looseObject({
    kind: z.literal('extent'),
    featureId: z.string().min(1),
    x: z.enum(['min', 'max']),
    y: z.enum(['min', 'max']),
  }),
]);

/**
 * A dimension's two ends, and how to read between them.
 *
 * **No value is stored.** The number is read from the model on every
 * evaluation (X6), which is what stops a dimension drifting from the geometry
 * the way a typed label does.
 */
const measureSource = z.looseObject({
  kind: z.literal('measurement'),
  measure: z.enum(['horizontal', 'vertical', 'aligned']),
  a: measureRef,
  b: measureRef,
  offsetMm: mm,
  precision: z.union([z.literal(0), z.literal(1), z.literal(2)]),
});

const geometrySource = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('path'), path }),
  z.looseObject({ kind: z.literal('shape'), shape: parametricShape }),
  z.looseObject({ kind: z.literal('derived'), sourceId: z.string().min(1), op: derivation }),
  measureSource,
]);

const pocketRequirement = z.looseObject({
  content: z.discriminatedUnion('kind', [
    z.looseObject({ kind: z.literal('id-1') }),
    z.looseObject({ kind: z.literal('size'), widthMm: positiveMm, heightMm: positiveMm }),
  ]),
  easeMm: nonNegativeMm,
  fully: z.boolean(),
});

const foldNesting = z.looseObject({
  layer: z.enum(['outer', 'inner']),
  // Not checked against the pieces: one since deleted is reported, not refused.
  otherPartId: z.string().min(1),
  betweenMm: nonNegativeMm,
});

// Version 19 (9.1b): where the outline is opened and which side moves out. By
// how much is read from the pieces (§3.3), and whether the fold is there is
// reported, not refused.
const appliedFoldAllowance = z.looseObject({
  foldId: z.string().min(1),
  side: z.enum(['left', 'right']),
});

// Version 21 (9.3a): the hardware a hole is for, as values. What it may say is
// what `setFastener` takes, by the domain's one rule. That it covers its hole is
// the command's to keep: a file where it does not still opens.
const hardwareName = z.string().refine(isHardwareName, { message: 'hardware must have a name' });
const hardwareSize = z.number().refine(isHardwareWidth, {
  message: `hardware must be wider than nothing and at most ${String(COORDINATE_LIMIT_MM)} mm`,
});
const fastener = z.looseObject({ name: hardwareName, widthMm: hardwareSize });

// The ring or buckle a fold goes round (9.39), by the same rule. One narrower
// than the leather through it still opens: a design rule says so.
const foldHardware = z.looseObject({
  name: hardwareName,
  insideMm: hardwareSize,
  thicknessMm: hardwareSize,
});

const featureBase = {
  id: z.string().min(1),
  name: z.string(),
  visible: z.boolean(),
  locked: z.boolean(),
  source: geometrySource,
  // Version 4: the name of what a feature followed before a delete froze it.
  frozenFrom: z.string().optional(),
};

const feature = z.discriminatedUnion('kind', [
  z.looseObject({
    ...featureBase,
    kind: z.literal('cut-contour'),
    role: z.enum(['outer', 'inner']),
    foldAllowance: appliedFoldAllowance.optional(),
  }),
  z.looseObject({
    ...featureBase,
    kind: z.literal('stitch-line'),
    // What a pocket holds (9.14b): metadata, read only by a design rule, so
    // the format version stays (§4.5 rule 3) and 1.6 carries it through.
    holds: pocketRequirement.optional(),
  }),
  z.looseObject({ ...featureBase, kind: z.literal('stitch-hole-set') }),
  z.looseObject({
    ...featureBase,
    kind: z.literal('fold-line'),
    direction: z.enum(['mountain', 'valley']),
    // Version 18 (9.1a): the piece it folds with. Read only for its allowance.
    nesting: foldNesting.optional(),
    // What it goes round (9.39): metadata, as a pocket's `holds` is, so the
    // format version stays.
    holds: foldHardware.optional(),
  }),
  z.looseObject({
    ...featureBase,
    kind: z.literal('marking-line'),
    purpose: z.enum(['glue-area', 'alignment', 'logo', 'skive', 'other']),
  }),
  // The hole's position and size are its `circle` source, not fields here —
  // so this variant adds a kind, not a second way to hold a position.
  z.looseObject({
    ...featureBase,
    kind: z.literal('hardware-hole'),
    // `stud` since version 21.
    hardwareType: z.enum(['rivet', 'snap', 'screw', 'eyelet', 'stud', 'other']),
    fastener: fastener.optional(),
    // Counted with another hole (9.38): metadata, read only by the list to buy
    // from, so the format version stays (§4.5 rule 3).
    countedElsewhere: z.literal(true).optional(),
  }),
  // Version 11: a row of holes, always derived from a marking line (4.14).
  z.looseObject({ ...featureBase, kind: z.literal('hole-row'), fastener: fastener.optional() }),
  // Version 5. The only feature whose source is text, and the only one allowed
  // to be: `source` is overridden here, so a label cannot hold a path and
  // nothing else can hold words.
  z.looseObject({
    ...featureBase,
    kind: z.literal('text-label'),
    source: textSource,
  }),
  z.looseObject({
    ...featureBase,
    kind: z.literal('measurement'),
    source: measureSource,
  }),
]);

const part = z
  .looseObject({
    id: z.string().min(1),
    name: z.string(),
    quantity: z.number().int().min(1),
    // Version 15 (Q21): cut as a mirrored pair. Present only when true, and
    // only on an even count: half a piece cannot be turned over.
    mirroredPair: z.literal(true).optional(),
    // Version 16 (9.22): which way the grain runs, in degrees in the piece's
    // own frame, folded onto [0, 180) since a grain has no head. Absent: not said.
    grainDeg: z.number().min(0).lt(180).optional(),
    // Version 18 (9.1a): one thickness for the piece, which each fold said
    // for itself until then. Absent: not said.
    leatherThicknessMm: positiveMm.optional(),
    features: z.array(feature),
  })
  .refine((one) => one.mirroredPair !== true || one.quantity % 2 === 0, {
    message: 'A mirrored pair needs an even quantity',
    path: ['quantity'],
  });

const settings = z.looseObject({
  gridSpacingMm: nonNegativeMm,
  defaultStitchInsetMm: nonNegativeMm,
  defaultIronPitchMm: nonNegativeMm,
  // The names rather than the dimensions: a stored 210 x 297 would be a second
  // definition of A4, free to drift from the one in the domain.
  paper: z.enum(PAPER_NAMES as [PaperName, ...PaperName[]]),
  orientation: z.enum(ORIENTATIONS as [Orientation, ...Orientation[]]),
});

const seamAnchor = z.union([z.number().int().nonnegative(), z.enum(['start', 'end'])]);

const seamSide = z.looseObject({
  holeSetId: z.string().min(1),
  stretch: z.discriminatedUnion('kind', [
    z.looseObject({ kind: z.literal('whole') }),
    z.looseObject({
      kind: z.literal('between'),
      fromAnchor: seamAnchor,
      toAnchor: seamAnchor,
    }),
    z.looseObject({
      kind: z.literal('from'),
      anchor: seamAnchor,
      toward: z.enum(['next', 'previous']),
    }),
  ]),
});

const seamMarks = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('ends') }),
  z.looseObject({ kind: z.literal('every'), n: z.number().int().min(1) }),
]);

// Which end moves and how it is joined, never how far (9.1c, §3.3).
const seamGusset = z.looseObject({
  side: z.enum(['a', 'b']),
  joint: z.enum(['turned', 'on-panel', 'round-panel']).optional(),
  fit: z.enum(['start', 'end']).optional(),
});

export const ProjectSchema = z
  .looseObject({
    id: z.string().min(1),
    name: z.string(),
    settings,
    parts: z.array(part),
    // Advisory metadata, backward-compatible through 1.6's loose root object;
    // its marks print, so they arrived with format 13 (9.13).
    seams: z
      .array(
        z.looseObject({
          id: z.string().min(1),
          a: seamSide,
          b: seamSide,
          marks: seamMarks.optional(),
          gusset: seamGusset.optional(),
        }),
      )
      .optional(),
    // Metadata (§4.5 rule 3): what the maker accepted, and the cause it was
    // found from. Read only to mark a warning accepted (9.16).
    acceptedWarnings: z
      .array(z.looseObject({ problemKey: z.string().min(1), cause: z.json() }))
      .optional(),
    guides: z
      .array(
        z.looseObject({
          id: z.string().min(1),
          origin: vec2,
          angleRad: z.number().finite(),
        }),
      )
      .optional(),
  })
  .superRefine((project, context) => {
    const ids = new Set(project.parts.flatMap((piece) => piece.features.map((entry) => entry.id)));
    for (const [index, guide] of (project.guides ?? []).entries()) {
      if (ids.has(guide.id))
        context.addIssue({
          code: 'custom',
          path: ['guides', index, 'id'],
          message: 'duplicate guide id',
        });
      ids.add(guide.id);
    }
  });

export const ManifestSchema = z.object({
  formatVersion: z.number().int().min(1),
  application: z.string(),
  applicationVersion: z.string(),
  createdUtc: z.string(),
  modifiedUtc: z.string(),
});

export type Manifest = z.infer<typeof ManifestSchema>;

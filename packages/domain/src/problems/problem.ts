import type { Mm } from '@leathercad/core';
import type { Path, Vec2 } from '@leathercad/geometry';

import type { EdgePlacementRefusal } from '../edgePlacement.js';
import type { FeatureId, PartId, PocketContent, SeamId, SeamAnchor, SeamSide } from '../feature.js';

/**
 * What the domain knows about something being wrong — as facts, never as a
 * sentence.
 *
 * A problem carries the names and numbers a message needs, and nothing a
 * surface decides: no wording, no colour, no icon. That is what lets the same
 * problem be a status-bar notice, a row in the problems panel and a loader
 * error, and what lets a test assert `{ code: 'OFFSET_COLLAPSED', facts: {
 * distanceMm: 60 } }` and survive every rewording.
 *
 * Sentences are the app's, in the interface's language (ADR 0018): the domain
 * has none to reach for. See
 * docs/superpowers/specs/2026-09-15-diagnostic-channel-design.md.
 */

export type Severity = 'error' | 'warning' | 'info';

/**
 * The feature a problem is about, named as it was when the problem was found.
 *
 * A name is the user's data rather than presentation, and capturing it here
 * means a message never needs the project to look it up in.
 */
type About = {
  readonly featureId: FeatureId;
  readonly featureName: string;
};

/** What a tool was about to put on a part. */
export type PlacedThing = 'line' | 'label' | 'cut-out';

/**
 * A number of a feature's that no geometry could be built from, by the name
 * the maker knows it by. An id, not words: the app says it in its language.
 */
export type ParameterName =
  | 'position'
  | 'width'
  | 'height'
  | 'rotation'
  | 'corner radius'
  | 'radius'
  | 'start angle'
  | 'sweep'
  | 'text size'
  | 'inset'
  | 'allowance'
  | 'glide'
  | 'mirror axis'
  | 'mirror angle'
  | 'pitch'
  | 'start offset'
  | 'end offset'
  | 'tooth length'
  | 'tooth width'
  | 'tooth slant'
  | 'tooth diameter'
  | 'thickness left';

/** A contour still being drawn, by what it is being drawn as: it has no name yet. */
export type DrawnContour = 'outline' | 'seam' | 'cut-out';

/** The row of the derivation compatibility table (domain-model.md §4.2) that refused. */
export type CompatibilityRule =
  | 'holes-need-hole-set'
  | 'holes-need-stitch-line'
  | 'row-needs-hole-row'
  | 'row-needs-marking-line'
  | 'skive-needs-skive-marking'
  | 'skive-needs-outline'
  | 'place-needs-hardware-hole'
  | 'place-needs-outline'
  | 'inset-needs-stitch-line'
  | 'inset-needs-outline'
  | 'allowance-needs-outline'
  | 'allowance-needs-stitch-line'
  | 'allowance-needs-outer'
  | 'allowance-needs-whole-run'
  | 'allowance-needs-closed-line'
  | 'fold-allowance-needs-outer'
  | 'fold-allowance-needs-drawn-outline'
  | 'fold-allowance-needs-fold'
  | 'fold-allowance-needs-own-fold'
  | 'fold-allowance-needs-drawn-fold'
  | 'mirror-keeps-kind'
  | 'mirror-keeps-role';

/**
 * Why a fold's allowance does not come out in its outline (9.1b): it has no
 * reading (9.1a), it makes the other piece longer rather than this one, or the
 * outline cannot be opened along the fold (docs/geometry.md §9a).
 */
export type FoldAllowanceObstacle =
  | 'not-said'
  | 'other-piece-gone'
  | 'thickness-not-said'
  | 'inner-layer'
  | 'fold-bent'
  | 'not-crossed'
  | 'curve-crossed'
  | 'crossed-again';

/**
 * Why how long a gusset must be cannot be read (9.1c, docs/geometry.md §9b).
 * The last six are asked only where the gusset stands edge to edge, whose
 * length depends on how the panel turns and on the gusset's leather.
 */
export type GussetReadingObstacle =
  /** A hole set, or the corner the seam runs to, is missing. */
  | 'side-missing'
  /** Both sides are on one piece: neither is a gusset to the other. */
  | 'same-piece'
  /** How it meets the panel is not said. */
  | 'joint-not-said'
  /** One side of the seam takes its length from the other. */
  | 'length-follows'
  | 'thickness-not-said'
  /** The gusset's own stitching bends, so it is no straight strip. */
  | 'gusset-not-straight'
  /** Neither the panel's stitching nor its outline was made from the other. */
  | 'margin-not-known'
  /** The panel's stitching has a drawn curve that is not an arc. */
  | 'curve-not-read'
  | 'sharp-corner'
  /** The panel turns more tightly than the gusset's thickness lets it. */
  | 'bend-too-tight';

/** Why a gusset's outline cannot be made the length its seam needs (9.1c). */
export type GussetFitObstacle =
  | GussetReadingObstacle
  /** The outline follows another feature. */
  | 'outline-not-drawn'
  /** It has a fold's allowance: an outline is changed in one place only. */
  | 'opened-at-fold'
  /** It is fitted to another seam. */
  | 'already'
  /** The seam's stitching was drawn, or follows something else, and would not move. */
  | 'stitching-not-following'
  /** The panel is a gusset fitted to another seam itself. */
  | 'panel-fitted'
  /** The seam has no straight part that is crossed once. */
  | 'no-straight-part'
  /** The straight part is shorter than what must come off, or has a corner in it. */
  | 'too-short'
  /** The outline's edges are not square across the strip there. */
  | 'not-square'
  | 'curve-crossed'
  | 'crossed-again';

/** The two pieces of a seam with a gusset, by the names a message gives them. */
interface GussetPieces {
  readonly gussetName: string;
  readonly panelName: string;
}

/**
 * Every problem code, and the facts it carries.
 *
 * The keys of this map *are* the set of codes: `PROBLEM_CODES` and the message
 * catalogue are both typed over it, so a code added here without a
 * registration or a message does not compile.
 */
interface SeamPairFacts {
  readonly seamId: SeamId;
  readonly a: SeamSide & {
    readonly partId: PartId;
    readonly partName: string;
    readonly count: number;
    readonly lengthMm: Mm;
  };
  readonly b: SeamSide & {
    readonly partId: PartId;
    readonly partName: string;
    readonly count: number;
    readonly lengthMm: Mm;
  };
  readonly worstPair: number | null;
  readonly driftMm: Mm;
}

export interface ProblemFacts {
  readonly SEAM_REQUIRES_CLOSED_LINE: { readonly seamId: SeamId; readonly holeSetId: FeatureId };
  readonly SEAM_HOLE_COUNT_MISMATCH: SeamPairFacts;
  readonly SEAM_HOLES_DRIFT: SeamPairFacts;
  readonly SEAM_JOINS_ITSELF: { readonly seamId: SeamId; readonly holeSetId: FeatureId };
  readonly SEAM_PAIRS_NO_HOLES: { readonly seamId: SeamId };
  readonly SEAM_NOT_A_HOLE_SET: { readonly seamId: SeamId; readonly holeSetId: FeatureId };
  readonly SEAM_HAS_NO_LENGTH: { readonly seamId: SeamId };
  readonly SEAM_SIDE_MISSING: { readonly seamId: SeamId; readonly holeSetId: FeatureId };
  readonly SEAM_RUNS_OFF_THE_LINE: {
    readonly seamId: SeamId;
    readonly holeSetId: FeatureId;
    readonly lengthMm: Mm;
    readonly availableMm: Mm;
  };
  // ——— Structural (S): refused by commands and the loader ———
  readonly DUPLICATE_ID: { readonly featureId: FeatureId };
  readonly SOURCE_MISSING: About;
  readonly FOLLOWS_ITSELF: About;
  readonly WOULD_LOOP: About & { readonly sourceId: FeatureId; readonly sourceName: string };
  readonly CYCLE: About;
  readonly DERIVATION_INCOMPATIBLE: About & { readonly rule: CompatibilityRule };
  /** S5: a part is one piece of leather, so it has one edge. */
  readonly PART_ALREADY_HAS_OUTER: About & {
    readonly partName: string;
    readonly outerName: string;
    /**
     * Asked for a seam allowance from the stitching (U6): the leather between
     * the outline and the stitching already is one, so there is nothing to
     * draw as a cut-out instead.
     */
    readonly allowance?: true;
  };
  /**
   * S6: an outline or a cut-out has to enclose an area to be cut out.
   *
   * Raised by the loader about a feature, and by a drawing mode about one the
   * user is in the middle of drawing — which does not exist yet, and so has no
   * id or name: it is named by what it is being drawn as.
   */
  readonly CONTOUR_NOT_CLOSED: (About | { readonly drawing: DrawnContour }) & {
    readonly role: 'outer' | 'inner';
    /**
     * Whether closing it is a correction the user can actually make.
     *
     * A run of points can be closed; an arc has two ends and always will, so
     * telling its author to "close the shape" is advice nothing accepts —
     * the same defect as sending someone to draw a second outline. False only
     * where the shape itself cannot enclose anything.
     */
    readonly closable: boolean;
  };
  /** S7: a locked feature changes only by being unlocked. */
  readonly FEATURE_LOCKED: About;
  /** S2: the fold a mirror is folded about has to exist. */
  readonly MIRROR_FOLD_MISSING: About & { readonly foldId: FeatureId };
  /** S2: a dimension names two places, and both have to exist. */
  readonly MEASURE_REF_MISSING: About;
  /** S5: a part has one edge, so its outline cannot be mirrored into itself. */
  readonly MIRROR_OUTLINE_ACROSS_FOLD: About & { readonly partName: string };
  /**
   * S4: what a feature is laid on has to be in its own part.
   *
   * A stitch line offset from another part's outline lies on that other part,
   * so the piece it belongs to printed across the board to reach it (Q11).
   */
  readonly FOLLOWS_ANOTHER_PART: About & {
    readonly sourceName: string;
    readonly otherPartName: string;
  };

  // ——— Interaction (X): refused at a gesture ———
  readonly FEATURE_MISSING: { readonly featureId: FeatureId };
  readonly NOT_DERIVED: About;
  readonly DERIVED_MOVED_ALONE: About & { readonly rootId: FeatureId; readonly rootName: string };
  /**
   * X3: a counterpart is the size of its original.
   *
   * Its placement is a reflection and a slide, which can say where a piece is
   * but not how big — so a scale has no parameter to land in, and is refused
   * rather than quietly dropped.
   */
  readonly MIRROR_WOULD_SCALE: About & { readonly sourceName: string };
  /** X3: nothing to take a mirror axis from. */
  readonly MIRROR_NO_AXIS: Record<string, never>;
  /**
   * X3: a dimension measures the drawing, so it is never a reflected copy.
   *
   * A mirror is a derivation, and a dimension has nowhere to hold one: its
   * source is the two places it measures. Mirroring it would convert it into
   * something that is neither, which is what X3 forbids.
   */
  readonly DIMENSION_NOT_MIRRORED: About;
  /**
   * X3: a dimension end needs a durable place, and this is not one.
   *
   * Empty space, a point along an edge, a grid position — none of them survive
   * the drawing changing, so a dimension to one would read as authoritative
   * while quietly going stale (ADR 0010).
   */
  readonly MEASURE_NEEDS_ANCHOR: Record<string, never>;
  /** X3: a dimension measures one piece; both its ends are on it (Q11). */
  readonly MEASURE_ACROSS_PARTS: { readonly otherPartName: string };
  /**
   * X1: only a drawn path has points to move, add or remove (3.9b). A shape is
   * edited by its measurements, and a derived feature follows its source.
   */
  readonly NOT_A_DRAWN_PATH: About;
  /**
   * X1: only a shape has parameters to give up (3.12). A drawn path already is
   * one, and a derived feature follows what it was made from.
   */
  readonly NOT_A_SHAPE: About;
  /**
   * X1: a hardware hole is punched, and a punch is round, so it is never
   * converted to a drawn path (3.12). An oval hole is a cut-out.
   */
  readonly HOLE_STAYS_ROUND: About;
  /**
   * X1: a hole is kept at its distances from a straight edge that has a corner
   * at one end at least, and there is none to keep it from (9.24b).
   */
  readonly NO_STRAIGHT_EDGE: About;
  /** X1: a counterpart's place is where its original's is mirrored to, and no edge's (9.24b). */
  readonly PLACED_BY_ORIGINAL: About & { readonly sourceName: string };
  /**
   * X1: a point edit that would leave too few points — three for a closed
   * path, two for an open one — or a side of no length (3.9b).
   */
  readonly POINT_EDIT_DEGENERATE: About;
  /**
   * X1: a corner rounded to this radius would use up a side, or the point is
   * not a corner between two straight sides (3.9d).
   */
  readonly ROUNDING_DOES_NOT_FIT: About & { readonly radiusMm: number };
  /** X1: sharpening asked of something that is not a rounded corner (3.9d). */
  readonly NOT_A_ROUNDED_CORNER: About;
  /**
   * X1: a fix offered for a problem (9.17) that no longer applies — the
   * problem has gone, or the pattern changed so the fix would be another one.
   */
  readonly FIX_NO_LONGER_APPLIES: { readonly why: 'resolved' | 'changed' };
  /**
   * X3: a stitch run or a dimension is attached to a corner the point edit
   * would take away — by removing its point, splitting its rounding, or
   * straightening it. Moving the attachment to another corner is the silent
   * wrongness ADR 0010 exists to prevent, so the edit is refused (3.9b).
   */
  readonly CORNER_IN_USE: About & { readonly usedByName: string };
  /**
   * X3: a hole is measured from an edge the edit would put a corner in (9.24a),
   * so that it is two edges, and neither is the one the hole was measured from.
   */
  readonly EDGE_IN_USE: About & { readonly usedByName: string };
  /**
   * X3: a fold-tracked counterpart is placed by its fold, not by dragging.
   *
   * The general rule this is the first instance of: dragging a derived, linked
   * result must not silently break or half-alter the relationship. Absorbing
   * the drag would slide one half of a folded piece along the spine; silently
   * detaching from the fold would break the link the maker asked for (X3). So
   * it is refused, and the message names the two things that do move it.
   */
  readonly MIRROR_PLACED_BY_FOLD: About & {
    readonly foldName: string;
    readonly sourceName: string;
  };
  /**
   * X1: adding the fold's allowance would not do what was asked, so nothing is
   * changed (9.1b). `about` names the feature in the way, where there is one.
   */
  readonly FOLD_ALLOWANCE_REFUSED: About &
    (
      | {
          readonly why:
            | FoldAllowanceObstacle
            /** The piece has no outline yet. */
            | 'no-outline'
            /** The outline follows another feature, which is where to add it. */
            | 'outline-not-drawn'
            /** The fold follows another feature, which places it. */
            | 'fold-not-drawn';
        }
      | {
          readonly why:
            /** Something drawn lies past the fold on both sides: it would not move. */
            | 'drawn-beyond'
            /** Something that follows the outline could not be built from the longer one. */
            | 'would-break'
            /** This outline is already opened at a fold: one each. */
            | 'already';
          readonly aboutName: string;
        }
    );
  /**
   * X1: the outline's points, or its fold's, are shown where the allowance
   * puts them and stored where they were drawn, so a drag of one would land
   * somewhere else (9.1b). Taken off, edited and added again, it does not.
   */
  readonly FOLD_ALLOWANCE_APPLIED: About;
  /** X1: fitting the gusset would not do what was asked, so nothing is changed (9.1c). */
  readonly GUSSET_FIT_REFUSED: GussetPieces &
    (
      | {
          readonly why:
            | GussetFitObstacle
            /** The piece has no outline yet. */
            | 'no-outline';
        }
      | {
          readonly why:
            /** Something drawn lies past the place on both sides: it would not move. */
            | 'drawn-beyond'
            /** Something that follows the outline could not be built from the new one. */
            | 'would-break';
          readonly aboutName: string;
        }
    );
  /** X1: as `FOLD_ALLOWANCE_APPLIED`, of a gusset fitted to its seam (9.1c). */
  readonly GUSSET_FITTED: About;
  readonly TRANSFORM_FLATTENS: Record<string, never>;
  readonly WOULD_BECOME_ELLIPSE: { readonly shape: 'circle' | 'arc' };
  readonly WOULD_SHEAR: Record<string, never>;
  readonly TEXT_WOULD_DISTORT: Record<string, never>;
  readonly TEXT_WOULD_READ_BACKWARDS: Record<string, never>;
  /** `what` is the thing being placed, so one code serves every tool. */
  readonly NO_TARGET_PART: { readonly what: PlacedThing };
  readonly TARGET_SPANS_PARTS: { readonly what: PlacedThing };
  /** Hardware picked from the maker's list before its hole or its width was typed (9.3b). */
  readonly HARDWARE_NOT_SIZED: { readonly name: string };

  // ——— Evaluation outcomes (E): a feature that did not resolve ———
  readonly PARAMETER_INVALID: About & {
    readonly parameter: ParameterName;
    readonly value: number;
  } & (
      | { readonly requirement: 'finite' | 'positive' | 'non-negative' }
      /** Under a floor the editor enforces too — a pitch finer than any iron (5.6). */
      | { readonly requirement: 'at-least'; readonly minimum: Mm }
      /** Over a ceiling the editor enforces too — a slit longer than the pitch (9.26). */
      | { readonly requirement: 'at-most'; readonly maximum: Mm }
    );
  readonly OFFSET_COLLAPSED: About & {
    readonly distanceMm: Mm;
    readonly side: 'inward' | 'outward';
  };
  readonly OFFSET_SPLIT: About & { readonly droppedPieces: number };
  readonly ANCHOR_MISSING: About & {
    readonly anchor: SeamAnchor;
    readonly available: number;
    readonly seamId?: SeamId;
  };
  readonly SOURCE_FAILED: About & { readonly sourceId: FeatureId; readonly sourceName: string };
  readonly GEOMETRY_FAILED: About & { readonly detail: string };
  /** E1: an outline that has a fold's allowance, and cannot be opened by it (9.1b). */
  readonly FOLD_ALLOWANCE_NOT_APPLIED: About & {
    readonly foldId: FeatureId;
    readonly foldName: string;
    readonly why: FoldAllowanceObstacle;
  };
  /** E1: a gusset's outline that is to be fitted to its seam, and cannot be (9.1c). */
  readonly GUSSET_NOT_FITTED: About &
    GussetPieces & { readonly seamId: SeamId; readonly why: GussetFitObstacle };
  /**
   * E4: the edge a hole is measured from is gone, is straight no longer, or has
   * no corner to measure from (9.24a). The hole is left out rather than moved to
   * another edge.
   */
  readonly HOLE_NOT_PLACED: About & {
    readonly sourceName: string;
    /** The edge from this corner to the next one, and how many corners there are. */
    readonly edge: number;
    readonly corners: number;
    readonly why: EdgePlacementRefusal;
  };
  /** E1: a bent or curved fold has no single line to mirror about. */
  readonly FOLD_NOT_STRAIGHT: Record<string, never>;
  /**
   * Text the vendored typeface cannot print: a part's name, or a label's own
   * words. The feature is named when there is one, so the panel can point at
   * the label rather than at the part it sits on.
   */
  readonly TEXT_GLYPH_MISSING: {
    readonly partId: PartId;
    readonly partName: string;
    readonly featureId?: FeatureId;
    readonly featureName?: string;
    readonly text: string;
    /** The distinct characters with no glyph, in the order they appear. */
    readonly characters: string;
  };

  // ——— Design rules (DR): legal, and probably wrong for leather ———
  readonly TEXT_TOO_SMALL_TO_PRINT: About & {
    /** The vendored font's capital height at this label's em size, in millimetres. */
    readonly capHeightMm: Mm;
    readonly minimumMm: Mm;
  };
  readonly CONTOUR_SELF_INTERSECTS: About & { readonly crossings: number };
  /** A cut outline that encloses nothing: its mean width is under `EPS_LENGTH` (`validate`). */
  readonly CONTOUR_HAS_NO_AREA: About;
  readonly HOLES_OVERLAP: About & {
    /** The nearest two neighbours, centre to centre. */
    readonly spacingMm: Mm;
    readonly diameterMm: Mm;
  };
  readonly HOLE_SPACING_DEVIATION: About & { readonly achievedMm: Mm; readonly pitchMm: Mm };
  readonly HOLE_SPACING_UNEVEN: About & { readonly narrowestMm: Mm; readonly widestMm: Mm };
  readonly HOLE_COUNT_TOO_LOW: About & { readonly count: number };
  readonly EMPTY_PART: { readonly partId: PartId; readonly partName: string };
  readonly PART_HAS_NO_OUTER_CONTOUR: { readonly partId: PartId; readonly partName: string };
  readonly CUT_OUT_OUTSIDE_PART: About;
  readonly OUTSIDE_PART: About &
    (
      | { readonly what: 'line' }
      | {
          readonly what: 'holes';
          /** Only the end holes of an open hole set are off: its start and end offsets move them (Q47). */
          readonly atEnds: boolean;
        }
    );
  readonly HOLE_TOO_CLOSE_TO_EDGE: About & {
    /** The nearest edge, in millimetres. */
    readonly clearanceMm: Mm;
    readonly minimumMm: Mm;
    /** Only the end holes of an open hole set are too near: its start and end offsets move them (Q47). */
    readonly atEnds: boolean;
  };
  /** DR8: the width between the stitch lines is less than the content's width and the ease. */
  readonly POCKET_TOO_NARROW: About & {
    readonly content: PocketContent['kind'];
    readonly widthMm: Mm;
    /** The content's width plus the ease. */
    readonly neededMm: Mm;
    readonly easeMm: Mm;
  };
  /** DR8, asked for by *Holds it fully*: the depth below the opening is less than the content's height (D22: no ease). */
  readonly POCKET_TOO_SHALLOW: About & {
    readonly content: PocketContent['kind'];
    /** From the opening the leather makes, not from the stitch ends. */
    readonly depthMm: Mm;
    /** The content's height. */
    readonly neededMm: Mm;
  };
  /**
   * DR8: the maker said what the pocket holds, and the stitching has no
   * reading to check it against — no unambiguous U (`width`), or, held
   * fully, no opening found on the outline (`opening`). Said, so a
   * requirement is never silently unchecked.
   */
  readonly POCKET_NOT_MEASURABLE: About & { readonly reading: 'width' | 'opening' };
  /**
   * DR9: drawn past a fold with an allowance, on the side that moves (9.1b).
   * The outline moves with the allowance and this does not, so it is in the
   * right place only until the allowance changes.
   */
  readonly DRAWN_BEYOND_FOLD: About & {
    readonly foldId: FeatureId;
    readonly foldName: string;
    readonly allowanceMm: Mm;
  };
  /**
   * DR9: drawn on a fitted gusset, on the end that moves (9.1c): as
   * `DRAWN_BEYOND_FOLD`, out by however much the fit changes.
   */
  readonly DRAWN_BEYOND_FIT: About & {
    readonly seamId: SeamId;
    readonly panelName: string;
    /** How much longer the outline is than it was drawn, below zero when shorter. */
    readonly changeMm: Mm;
  };
  /**
   * DR10: a punched hole cuts stitch holes away, or the thread between two of
   * them (9.23a); or only its cap covers them (9.23b).
   */
  readonly HARDWARE_OVER_STITCHING: About & {
    readonly by: HitBy;
    /** The hole set whose holes it cuts away; else the stitch line. */
    readonly stitchingId: FeatureId;
    readonly stitchingName: string;
    /** How many stitch holes it cuts away or covers; 0 where it is on the line and misses them all. */
    readonly holes: number;
  };
  /** DR10: a punched hole, or only its cap, is on a fold (9.23a, 9.23b). */
  readonly HARDWARE_ON_FOLD: About & {
    readonly by: HitBy;
    readonly foldId: FeatureId;
    readonly foldName: string;
  };
  /**
   * DR3: two punched holes cut as one (9.23a); or, by the cap, the cap on
   * either reaches the other's hole or cap (9.23b). Said on the later in the
   * parts list.
   */
  readonly HARDWARE_HOLES_MEET: About & {
    readonly by: HitBy;
    readonly otherId: FeatureId;
    readonly otherName: string;
  };
  /** DR2: the cap on a hole that is on the leather reaches past an edge of it (9.23b). */
  readonly HARDWARE_OVERHANGS: About & {
    /** How far past the edge, at the hole where it is farthest. */
    readonly overhangMm: Mm;
  };
  /** DR11: the leather along a fold is wider than the ring or buckle it goes round (9.39). */
  readonly STRAP_TOO_WIDE: About & {
    /** The maker's name for the ring or buckle. */
    readonly hardwareName: string;
    /** The leather's width where it folds, edge to edge (`leatherAlongFold`). */
    readonly widthMm: Mm;
    readonly insideMm: Mm;
  };
}

/** Whether a punched hole hits a thing itself, or only the cap on it does. */
type HitBy = 'hole' | 'cap';

export type ProblemCode = keyof ProblemFacts;

/** A problem: one code, and exactly the facts that code carries. */
export type Problem<K extends ProblemCode = ProblemCode> = {
  [C in K]: { readonly code: C; readonly facts: ProblemFacts[C] };
}[K];

export function problem<K extends ProblemCode>(code: K, facts: ProblemFacts[K]): Problem<K> {
  return { code, facts } as Problem<K>;
}

/**
 * Where on the design a problem is, in millimetres.
 *
 * Domain information, not a drawing instruction: whether a location becomes a
 * dashed outline, a dot, or somewhere to zoom to is a surface's decision.
 */
export type ProblemLocation =
  /** Where an outline crosses itself. */
  | { readonly kind: 'points'; readonly points: readonly Vec2[] }
  /** The geometry a failure is about — what a failed feature was being built from. */
  | { readonly kind: 'path'; readonly path: Path };

/**
 * A problem found in the design, placed in it.
 *
 * Only outcomes and rules become diagnostics. A structural or interaction
 * problem is refused where it happens and never exists in a document to be
 * listed (ADR 0013).
 */
export interface Diagnostic {
  readonly problem: Problem;
  readonly severity: Severity;
  readonly partId: PartId;
  /** Absent for a problem with a whole part, such as `EMPTY_PART`. */
  readonly featureId?: FeatureId;
  /** Other features the problem involves: what a `SOURCE_FAILED` follows. */
  readonly related: readonly FeatureId[];
  readonly location?: ProblemLocation;
  /** A warning the maker accepted, its cause unchanged since (9.16). Absent otherwise. */
  readonly accepted?: true;
}

/** The feature or part a problem is about, when it is about one. */
export function subjectOf(p: Problem): {
  readonly featureId?: FeatureId;
  readonly partId?: PartId;
} {
  const facts = p.facts as Partial<Record<'featureId' | 'partId', string>>;
  if (facts.featureId !== undefined) return { featureId: facts.featureId };
  if (facts.partId !== undefined) return { partId: facts.partId };
  return {};
}

/**
 * What tells apart two problems of one code on one subject, when a code can
 * occur twice there — or nothing. Only ids and parameter names: never a
 * measured value, a count or a name, which change with an edit that leaves the
 * problem the same one.
 *
 * Limit: `ANCHOR_MISSING` is told apart by the anchor's index, a parameter of
 * the feature, so steady until the user re-points it; a warning accepted on it
 * then reads as new, which is the safe way to be wrong.
 */
function qualifierOf(p: Problem): string | number | undefined {
  if ('seamId' in p.facts)
    return `${p.facts.seamId}:${'holeSetId' in p.facts ? p.facts.holeSetId : ''}`;
  switch (p.code) {
    case 'DERIVATION_INCOMPATIBLE':
      return p.facts.rule;
    case 'PARAMETER_INVALID':
      return p.facts.parameter;
    case 'SOURCE_FAILED':
    case 'WOULD_LOOP':
      return p.facts.sourceId;
    case 'MIRROR_FOLD_MISSING':
      return p.facts.foldId;
    case 'OUTSIDE_PART':
      return p.facts.what;
    case 'ANCHOR_MISSING':
      return p.facts.anchor;
    case 'POCKET_NOT_MEASURABLE':
      return p.facts.reading;
    case 'HARDWARE_OVER_STITCHING':
      return hitBy(p.facts.stitchingId, p.facts.by);
    case 'HARDWARE_ON_FOLD':
      return hitBy(p.facts.foldId, p.facts.by);
    case 'HARDWARE_HOLES_MEET':
      return hitBy(p.facts.otherId, p.facts.by);
    default:
      return undefined;
  }
}

/**
 * What a row hits by one of its holes, and by the caps of its others, are two
 * things to weigh (9.23b). The hole's is the id alone, as it was before there were
 * caps: warnings accepted then are kept by it.
 */
const hitBy = (id: FeatureId, by: HitBy): string => (by === 'cap' ? `${id}:cap` : id);

/**
 * The identity of one occurrence: code, the id of what it is about, and — for a
 * code that can occur twice on one subject — what tells the two apart.
 *
 * Built from stable ids alone, so it survives any edit that leaves the problem
 * the same one (moving, resizing, adding something else, renaming) and is never
 * a position in a list. What `followRefusal` diffs to find a problem a re-point
 * would introduce, what React keys a list by, and what 9.16's accepted warnings
 * will store.
 */
export function problemKey(p: Problem): string {
  const subject = subjectOf(p);
  const base = `${p.code}:${subject.featureId ?? subject.partId ?? ''}`;
  const qualifier = qualifierOf(p);
  return qualifier === undefined ? base : `${base}:${qualifier}`;
}

/**
 * Whether two problems say the same thing.
 *
 * A tool is asked for its notice on every pointer move and builds a fresh
 * problem each time. Comparing by value is what stops the status bar
 * re-rendering sixty times a second for an unchanged refusal. Facts are flat,
 * so this is a shallow comparison; `Object.is` compares identity, not
 * measurement — a fact that differs in the last bit is simply a new notice.
 */
export function sameProblem(a: Problem | null, b: Problem | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.code !== b.code) return false;

  const fa = a.facts as Readonly<Record<string, unknown>>;
  const fb = b.facts as Readonly<Record<string, unknown>>;
  const keys = Object.keys(fa);
  if (keys.length !== Object.keys(fb).length) return false;
  return keys.every((key) => Object.is(fa[key], fb[key]));
}

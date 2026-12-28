import type { Mm, Radians, Ulid } from '@leathercad/core';
import type { CornerRadii, Path, Vec2 } from '@leathercad/geometry';

import type { LayerRole } from './layerRole.js';
import type { Orientation, PaperName } from './paper.js';

export type FeatureId = Ulid;
export type PartId = Ulid;
export type SeamId = Ulid;

/** Existing corner index, or a geometric endpoint of an open line (D17). */
export type SeamAnchor = number | 'start' | 'end';

/** Which holes are sewn, independent of either piece's position on the board. */
export interface SeamSide {
  readonly holeSetId: FeatureId;
  readonly stretch:
    | { readonly kind: 'whole' }
    | { readonly kind: 'between'; readonly fromAnchor: SeamAnchor; readonly toAnchor: SeamAnchor }
    | { readonly kind: 'from'; readonly anchor: SeamAnchor; readonly toward: 'next' | 'previous' };
}

/**
 * Which paired holes carry an alignment mark (9.13), counted from the first
 * pair as at the bench: the first and last pair, or every `n`th pair — pairs
 * n, 2n, 3n…, as the board numbers every fifth while a seam is shown.
 */
export type SeamMarks = { readonly kind: 'ends' } | { readonly kind: 'every'; readonly n: number };

/**
 * Manufacturing metadata; no geometry is stored here (9.6a). The marks it
 * asks for print (9.13, format 13); where they fall is derived from the holes.
 */
export interface Seam {
  readonly id: SeamId;
  readonly a: SeamSide;
  readonly b: SeamSide;
  /** Absent: no marks, as every seam before format 13. */
  readonly marks?: SeamMarks;
  /** Absent: neither piece is said to be a gusset, as every seam before format 20. */
  readonly gusset?: SeamGusset;
}

/**
 * How a gusset meets the panel it is sewn to (9.1c), which decides the line its
 * leather runs along and so how long it must be (docs/geometry.md §9b):
 *
 * - `turned`: the gusset's edge is turned and lies flat on the panel, so the
 *   two stitch lines are one line and its length is the panel's;
 * - `on-panel`: its cut edge stands on the panel's face, its outside flush with
 *   the panel's cut edge;
 * - `round-panel`: it runs round the panel's cut edge, its inside against it.
 */
export type GussetJoint = 'turned' | 'on-panel' | 'round-panel';

/**
 * That one side of a seam is a gusset, a strip that bends round the other
 * piece (9.1c). Only what the maker said: what length it needs is read from the
 * stitching and the leather each time (`gussetReading`), never stored.
 */
export interface SeamGusset {
  readonly side: 'a' | 'b';
  /** Absent: not said yet. No joint is assumed, because the length depends on it. */
  readonly joint?: GussetJoint;
  /**
   * Which end of its own stretch, as it is walked, moves out or in to make the
   * gusset the length it needs. Absent: it is cut as it is drawn.
   *
   * A derivation, as `CutContour.foldAllowance` is: the outline's `source`
   * stays exactly what the maker drew.
   */
  readonly fit?: 'start' | 'end';
}

/**
 * A parametric primitive.
 *
 * Stored as parameters rather than as a path, because the user edits it by
 * typing 105, not by dragging control points — and because regenerating it
 * means an improved shape constructor improves every existing file. The path
 * itself is produced on evaluation and never persisted.
 *
 * Lives here rather than in `packages/geometry` deliberately: if parametric
 * shapes were geometry types, every algorithm in the engine would need a case
 * for each one. See docs/geometry.md §4.6.
 */
export type ParametricShape =
  | {
      readonly type: 'rect';
      readonly origin: Vec2;
      readonly width: Mm;
      readonly height: Mm;
      readonly radii: CornerRadii;
      /**
       * Turn about the rectangle's own centre. Zero for an unrotated panel.
       *
       * `rect` had no angle until slice 3.7, which made a rotated rectangle as
       * unrepresentable as a non-uniformly scaled arc — and rotating a strap is
       * not an exotic thing to want. `domain-model.md` already gives `ellipse`
       * and `polygon` a rotation and never gives one to `rect`, which reads as
       * an oversight rather than a decision.
       */
      readonly rotation: Radians;
    }
  | { readonly type: 'circle'; readonly centre: Vec2; readonly radius: Mm }
  /**
   * Mirrors `ArcSegment` field for field, including the **sweep** rather than
   * an end angle: an end angle alone does not say which way round the circle
   * the arc travelled, and for a three-point arc that is the whole question.
   */
  | {
      readonly type: 'arc';
      readonly centre: Vec2;
      readonly radius: Mm;
      readonly startAngle: Radians;
      readonly sweepAngle: Radians;
    };

/**
 * What one tooth of an iron cuts (9.26, D25): a slit — a French or Japanese
 * iron's blade, or a diamond chisel's — or a round prong's hole.
 *
 * A slit's `slantDeg` is its long axis's angle to the stitch line,
 * counter-clockwise from the direction of travel: positive is a standard iron
 * (`/` along a line drawn left to right), negative an inverse one (D28).
 * `widthMm` is the blade's thickness across the slit.
 */
export type Tooth =
  | {
      readonly kind: 'slit';
      readonly lengthMm: Mm;
      readonly widthMm: Mm;
      readonly slantDeg: number;
    }
  | { readonly kind: 'round'; readonly diameterMm: Mm };

/**
 * How a derived feature is built from the one it follows.
 *
 * One source, one operation. The chain in this product is two links deep —
 * cut contour, stitch line, holes — so this is a linked list, not a graph, and
 * there is deliberately no array of sources reserved "for later". A genuinely
 * two-input derivation is a new variant, and adding it then costs less than
 * carrying the generality now.
 */
export type Derivation =
  | {
      readonly type: 'offset';
      readonly distanceMm: Mm;
      readonly side: 'inward' | 'outward';
      readonly run: Run;
    }
  | {
      readonly type: 'stitch-holes';
      /**
       * Nominal, from the iron. The **value** is stored rather than a preset
       * id, so a file opens identically on a machine that has never heard of
       * the author's iron library. The achieved spacing is derived.
       */
      readonly pitchMm: Mm;
      readonly mode: 'fit-whole' | 'exact-pitch';
      readonly corners: 'continuous' | 'hole-at-corner';
      readonly startOffsetMm?: Mm;
      readonly endOffsetMm?: Mm;
      /** Cosmetic, so the panel can say "KS Blade 3.85". Never read as geometry. */
      readonly ironLabel?: string;
      /**
       * The shape each tooth of the iron leaves (9.26, D25): values, as the
       * pitch is, never a style's name. Absent means the iron was not said
       * (D26): the board draws the nominal French slit and every file keeps
       * its centre marks.
       */
      readonly tooth?: Tooth;
    }
  | {
      /**
       * A row of punched holes along a marking line (4.14): a belt's
       * adjustment holes, rivets along a strap, lacing, decorative punching.
       *
       * Placed as a hole set is — a hole on each end, the rest evenly between,
       * one on every corner — with that policy fixed rather than offered: it
       * is what a hole set does by default, and nobody has asked for another.
       * Each hole is a circle of `radiusMm`, punched like a hardware hole,
       * which is why the radius is stored and a hole set's iron is not.
       */
      readonly type: 'hole-row';
      /** Nominal, centre to centre. The achieved spacing is derived. */
      readonly pitchMm: Mm;
      /** The record holds a radius, as a hardware hole's does; the panel asks for a diameter. */
      readonly radiusMm: Mm;
    }
  | {
      /**
       * Where the leather is thinned along an edge (9.21, E6): a band inward
       * from an outline's run, `widthMm` wide, through the same run and
       * inset a stitch line takes — so it follows the edge as one does. Its
       * inner edge is that inset; the band is what lies between the two.
       * Printed hatched and never cut. `thicknessLeftMm` is what the skiving
       * leaves at the edge: a fact the maker states, which nothing derives.
       */
      readonly type: 'skive-band';
      readonly widthMm: Mm;
      readonly thicknessLeftMm: Mm;
      readonly run: Run;
    }
  | {
      /**
       * A hardware hole's place, measured from an edge of its piece (9.24a,
       * D10): in from one straight edge of an outline or a cut-out, and along it
       * from its middle or in from the edge at either end of it. `placeFromEdge`
       * says what each number is measured between.
       *
       * Every distance is **into the leather**, away from a cut-out's edge, and
       * may be below zero: past the edge, where a rule says so.
       */
      readonly type: 'from-edge';
      readonly radiusMm: Mm;
      /**
       * The straight side after this anchor, as a run names one (ADR 0010). One
       * that is gone, or straight no longer, fails the hole by name: it is never
       * found again nearby.
       */
      readonly edge: number;
      readonly insetMm: Mm;
      readonly along:
        /** Signed, the way the outline runs. */
        | { readonly from: 'middle'; readonly offsetMm: Mm }
        /** In from the edge this one follows, or the one that follows it. */
        | {
            readonly from: 'side';
            readonly side: 'before' | 'after';
            readonly insetMm: Mm;
          };
    }
  | {
      /**
       * A counterpart that stays matched: the source, reflected and placed.
       *
       * The axis and the glide are the **only** things the counterpart owns —
       * everything about *what* it is comes from its source. Together they
       * express every orientation-reversing isometry, which is why any move or
       * turn of a counterpart can be absorbed back into them and none is ever
       * refused for want of a way to say it ([ADR 0012](../../../docs/adr/0012-mirror-is-a-derivation.md)).
       *
       * The axis is **absolute, in world millimetres, and does not track the
       * source**. An axis that chased the source's bounding box would jump
       * whenever the source's geometry changed, moving the counterpart by
       * twice as much for reasons nobody could see. Fixed, the rule is one
       * sentence: the counterpart is the source reflected in that line.
       */
      readonly type: 'mirror';
      readonly axis: MirrorAxis;
      /**
       * How far along the axis, after reflecting. Signed against `angleRad`.
       *
       * Always 0 for a `fold` axis: a glide would slide one half of a folded
       * piece along the spine relative to the other, which is not what a fold
       * means and not a thing anyone wants.
       */
      readonly glideMm: Mm;
    };

/**
 * Where a counterpart's mirror line comes from — the two meanings the gesture
 * that made it had.
 *
 * `line` is **captured once**: *Mirror ↔ / ↕* measured the selection and froze
 * the result (4.8a). It promises "a counterpart of this piece, here", never
 * "these two stay symmetric forever".
 *
 * `fold` **tracks a fold line** in the same part (4.8b). Move the fold and
 * every counterpart re-mirrors about its new position, which is the symmetry a
 * maker can keep working with — the card slots on one side of a wallet staying
 * the mirror of the other while the wallet's width is still being decided.
 *
 * The `fold` arm is what makes a mirror the first **two-input** derivation:
 * a *derives* edge to its source, and a *references* edge to the fold. See
 * `domain-model.md` §4.2.
 */
export type MirrorAxis =
  | {
      readonly kind: 'line';
      readonly origin: Vec2;
      /** Normalised to `[0, π)`: a line at θ and θ + π is the same line. */
      readonly angleRad: Radians;
    }
  | {
      readonly kind: 'fold';
      /**
       * The fold line this mirror is folded about.
       *
       * **Explicitly chosen, never inferred.** The operation is always
       * `source feature + fold feature → counterpart`; there is no
       * nearest-fold or obvious-fold heuristic, because a mirror about the
       * wrong line is not visibly wrong until the leather is cut.
       */
      readonly foldId: FeatureId;
    };

/**
 * Which part of the source is used.
 *
 * Anchors, not segment indices. `roundedRect` emits a variable number of
 * segments — a zero radius omits the corner arc — so an index-based run would
 * silently move to different edges when a radius changed, and silent wrongness
 * on a pattern about to be cut from leather is the worst failure this can
 * produce. Anchors are defined by the shape's parameters, so a rectangle has
 * four corners whatever its radii.
 */
export type Run =
  | { readonly kind: 'whole' }
  | { readonly kind: 'between'; readonly fromAnchor: number; readonly toAnchor: number };

/**
 * Where one end of a dimension is: a corner of a feature, or a corner of the
 * box it fills on the sheet.
 *
 * A union, so a reference added later — `centre`, for a radius — is a new arm
 * every reader is made to handle.
 */
export type MeasureRef = AnchorRef | ExtentRef;

/**
 * A durable place on the drawing: a feature, and one of its anchors.
 *
 * **Anchors, never points** ([ADR 0010](../../../docs/adr/0010-anchors-address-geometry.md)). A
 * dimension to a free point goes stale without saying so — it keeps naming
 * coordinates the drawing has left behind, and reads as authoritative while
 * being wrong. An anchor is defined by the feature's parameters, so a
 * rectangle has four corners whatever its size, position, rotation or radii.
 */
export interface AnchorRef {
  readonly kind: 'anchor';
  readonly featureId: FeatureId;
  readonly anchor: number;
}

/**
 * A corner of the box a feature's outline fills on the sheet: its least or
 * greatest x, and its least or greatest y (Q15).
 *
 * What a piece's **overall size** is measured between — the 97 × 67 of a
 * panel with rounded corners, which no two places on its outline are apart.
 * Read from the actual outline every evaluation, so it is the leather to cut
 * whatever the outline is: rounded, grown by an allowance, drawn, or turned —
 * a turned piece reads the box it takes on the sheet. Never a corner the
 * edges would meet at if carried on: that point runs away as a rounding nears
 * a half turn, and is not on the leather.
 */
export interface ExtentRef {
  readonly kind: 'extent';
  readonly featureId: FeatureId;
  readonly x: 'min' | 'max';
  readonly y: 'min' | 'max';
}

/** What a linear dimension reads between its two ends. */
export type MeasureKind = 'horizontal' | 'vertical' | 'aligned';

/**
 * Where a feature's geometry comes from.
 *
 * The `offset` and `mirror` cases are the heart of the product — a stitch line
 * is not a copy of the cut line, it is the *relationship* "3.5 mm inside the
 * edge", so changing the outline updates it. `offset` arrived with the
 * derivation graph in slice 4.2, offset analytically by `packages/geometry`'s
 * own Tier 1; `mirror` is slice 4.8. There is no Clipper binding and will not
 * be one ([ADR 0008](../../../docs/adr/0008-no-clipper-binding.md)) — Tier 2
 * is slice 9.11, written here rather than bought.
 *
 * See docs/domain-model.md §4.
 */
export type GeometrySource =
  /** Drawn freehand. The only kind persisted as coordinates. */
  | { readonly kind: 'path'; readonly path: Path }
  | { readonly kind: 'shape'; readonly shape: ParametricShape }
  /** Built from another feature, and rebuilt whenever that one changes. */
  | { readonly kind: 'derived'; readonly sourceId: FeatureId; readonly op: Derivation }
  | MeasureSource;

/**
 * A dimension: two places on the drawing, and how to read between them.
 *
 * **A source, not the absence of one.** A measurement's geometry — its
 * dimension line, its extension lines and the number above them — is computed
 * from exactly these references and this offset, so this *is* where its
 * geometry comes from. Keeping it a `GeometrySource` keeps the model's
 * standing assumption intact — every feature has one — and makes the
 * dependency explicit rather than special.
 *
 * It is the first source naming **two** features, and it names them as
 * *references* rather than derivations: a measurement reads geometry it is not
 * built from. The edge kind arrived in 4.8b for a mirror's fold; this is its
 * second user. See `domain-model.md` §3.7.
 *
 * The **value is never here.** It is read from the model on every evaluation
 * (X6), which is the whole reason a dimension is worth more than a label
 * someone typed once.
 */
export interface MeasureSource {
  readonly kind: 'measurement';
  readonly measure: MeasureKind;
  readonly a: MeasureRef;
  readonly b: MeasureRef;
  /** How far the dimension line sits off the geometry it measures. */
  readonly offsetMm: Mm;
  /** Decimal places shown. The number itself is never rounded in the model. */
  readonly precision: 0 | 1 | 2;
}

/**
 * What a text label is made of.
 *
 * Its geometry — the glyph outlines — is generated from these parameters by
 * the vendored typeface, and never stored: the oldest invariant here, and the
 * reason improving the typesetting improves every existing file.
 *
 * A source rather than fields on the feature, for the reason `HardwareHole`
 * records below: a feature whose position is not in `source` is the one
 * feature that moving, turning, hit-testing and mirroring each need a special
 * case for.
 */
export interface TextSource {
  readonly kind: 'text';
  readonly text: string;
  /** The left end of the baseline, before rotation. */
  readonly at: Vec2;
  readonly sizeMm: Mm;
  /** Counter-clockwise, about `at`. */
  readonly rotationRad: number;
}

/** Everything a feature's geometry can come from. */
export type FeatureSource = GeometrySource | TextSource;

export interface FeatureBase {
  readonly id: FeatureId;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly source: GeometrySource;
  /**
   * The name of what this feature followed, if a delete froze it into drawn
   * geometry (ADR 0009). Kept as a name rather than an id because the feature
   * it names is gone — the panel still has to be able to say "Kept from
   * Outline". Absent on anything that was never frozen.
   */
  readonly frozenFrom?: string;
}

/** The outline actually cut from the leather. */
export interface CutContour extends FeatureBase {
  readonly kind: 'cut-contour';
  /**
   * A part has exactly one outer contour; inner ones are windows, card slots
   * and cut-outs.
   */
  readonly role: 'outer' | 'inner';
  /**
   * The fold this outline is opened at by the fold's allowance (9.1b), on an
   * outer contour drawn in its own part. Absent: it is cut as it is drawn.
   */
  readonly foldAllowance?: AppliedFoldAllowance;
}

/**
 * A fold's allowance, applied to the outline that crosses it (9.1b, E4).
 *
 * A derivation held by the outline itself, because a part has one outer
 * contour (S5) and this is it: `source` stays exactly what the maker drew, and
 * evaluation splits it at the fold and moves one side out. How far is never
 * here. It is read from the pieces' thickness each time (`foldAllowance`), so
 * a thicker inner makes a longer outer with nothing to keep in step.
 */
export interface AppliedFoldAllowance {
  readonly foldId: FeatureId;
  /** Which side of the fold moves out, facing the way the fold was drawn. */
  readonly side: 'left' | 'right';
}

/**
 * What a pocket is for (9.14b): a payment card, whose size is the standard's
 * and not stored, or a size the maker typed — width across the opening,
 * height into the pocket.
 */
export type PocketContent =
  | { readonly kind: 'id-1' }
  | { readonly kind: 'size'; readonly widthMm: Mm; readonly heightMm: Mm };

/**
 * The maker's statement that this stitching makes a pocket for something
 * (9.14b), checked by DR8 on every evaluation. Metadata: it changes nothing
 * drawn, cut or printed, so it keeps the format version (file-format §4.5
 * rule 3). Nothing the rule measures is stored.
 */
export interface PocketRequirement {
  readonly content: PocketContent;
  /**
   * The room the maker leaves beyond the content's size, theirs and never
   * invented: copied from Settings › My tools when set there, else 0.
   * Counted against the width only (D22): it is the leather wrapping the
   * content's faces. Leather thickness and the stitching's pull are not
   * counted otherwise (9.1).
   */
  readonly easeMm: Mm;
  /**
   * Whether the content must go in below the opening. Off, depth is reported
   * and not judged: a card holder lets its cards stand proud (D15).
   */
  readonly fully: boolean;
}

/** Where the thread runs, normally set in 3-4 mm from the edge. */
export interface StitchLine extends FeatureBase {
  readonly kind: 'stitch-line';
  /** Absent: the maker has said nothing about what it holds. */
  readonly holds?: PocketRequirement;
}

/**
 * Two pieces folded together, one round the other (9.1a, E3), said by the
 * maker on a fold of either. Never inferred: the board does not stack pieces.
 */
export interface FoldNesting {
  /** Which layer the fold's own piece is; the other piece is the other one. */
  readonly layer: 'outer' | 'inner';
  /** A piece since deleted is kept, and reported, as a seam's holes are (D2). */
  readonly otherPartId: PartId;
  /** What lies between the two layers, measured flat: notes, or 0 for nothing. */
  readonly betweenMm: Mm;
}

/**
 * A ring or a buckle a fold goes round (9.39, D6), as its maker says it. Values,
 * as a `Fastener`'s are. Metadata: it changes nothing drawn, cut or printed.
 */
export interface FoldHardware {
  readonly name: string;
  /** How wide the leather through it may be: the room between its sides. */
  readonly insideMm: Mm;
  /** How thick its wire or bar is: what the leather turns round. */
  readonly thicknessMm: Mm;
}

/** Where the leather bends rather than being cut. */
export interface FoldLine extends FeatureBase {
  readonly kind: 'fold-line';
  readonly direction: 'mountain' | 'valley';
  /**
   * The layer it folds round, or inside (9.1a): what its allowance is read
   * from (`foldAllowance`). Absent: the maker has not said. Metadata: it
   * changes nothing drawn, cut or printed.
   */
  readonly nesting?: FoldNesting;
  /** The ring or buckle it goes round. Absent: the maker has not said of one. */
  readonly holds?: FoldHardware;
}

/**
 * Where the awl goes.
 *
 * Derived from a stitch line and never persisted as points: the file holds the
 * pitch and the policy, and evaluation recomputes the hundreds of holes.
 */
export interface StitchHoleSet extends FeatureBase {
  readonly kind: 'stitch-hole-set';
}

/**
 * A piece of hardware, as its maker says it (9.3a): their words for it, and
 * the diameter of its widest part — a snap's cap, a rivet's head — which they
 * measured. Values, never the id of an entry in a list, as an iron's pitch is:
 * a file reads the same on a machine that has never seen the maker's list.
 *
 * Drawn on the board and in no export: it is not something to cut.
 */
export interface Fastener {
  readonly name: string;
  /** Never narrower than the hole when it is said (`fastenerCovers`). */
  readonly widthMm: Mm;
}

/**
 * A row of holes punched along a marking line (4.14) — not a stitch line,
 * whose holes are a `StitchHoleSet`.
 *
 * Derived, like a hole set, and never persisted as points: the file holds the
 * pitch and the diameter, and evaluation places the holes. Each is punched at
 * its true size and cut like a hardware hole, so the row's role is `hardware`.
 */
export interface HoleRow extends FeatureBase {
  readonly kind: 'hole-row';
  /** What each hole is for, as a hardware hole's is. Absent: not said. */
  readonly fastener?: Fastener;
}

/** A printed guide — glue areas, alignment, logo placement. Never cut. */
export interface MarkingLine extends FeatureBase {
  readonly kind: 'marking-line';
  readonly purpose: 'glue-area' | 'alignment' | 'logo' | 'skive' | 'other';
}

/**
 * A hole punched for hardware — a rivet, a snap, a screw, an eyelet.
 *
 * **Its geometry lives in `source`, as a `circle` shape.** `docs/domain-model.md`
 * §3.6 sketched it with its own `centre` and `diameterMm`, but that sketch
 * predates `GeometrySource`, and following it would make this the only feature
 * whose position is not in `source` — so `transformFeatures`, `translateFeatures`,
 * hit-testing, rendering and the mirror arriving in 4.8 would each need a case
 * for it. As a circle it inherits all of them, and a place measured from an edge
 * (9.24a) is a `Derivation` that makes the same circle.
 *
 * The record holds the circle's **radius**; the panel asks for a diameter,
 * because that is the number stamped on the punch. One number, one spelling.
 *
 * Kept distinct from an inner `CutContour` because the semantics differ: these
 * are punched rather than cut, and they are reported separately.
 */
/**
 * Free text printed on the template: "fold before stitching", a maker's mark.
 *
 * The only feature whose source is text, and the only one that may hold text —
 * narrowed in both directions, so the compiler refuses a cut contour made of
 * words and a label made of a path.
 *
 * **Text that restates a model value is never a label.** Part captions and
 * measurement values are generated (X6), so they cannot disagree with the
 * model; a label is the user's own words, which is why it is stored.
 */
export interface TextLabel extends Omit<FeatureBase, 'source'> {
  readonly kind: 'text-label';
  readonly source: TextSource;
}

export interface HardwareHole extends FeatureBase {
  readonly kind: 'hardware-hole';
  /**
   * What the hole is *for*. Not what size it is — that is the radius, and it
   * stays independent because this application does not know what hole a
   * given snap needs: the maker does.
   */
  readonly hardwareType: 'rivet' | 'snap' | 'screw' | 'eyelet' | 'stud' | 'other';
  /**
   * The piece of hardware itself (9.3a). Absent: not said. On a counterpart it
   * is never read: its original's is (`hardwareOriginals`).
   */
  readonly fastener?: Fastener;
  /**
   * *Counted with another hole* (9.38): the maker says its hardware goes
   * through a second hole too, and is counted there. Absent: counted here.
   * Nothing is drawn or cut from it; only the list to buy from reads it. On a
   * counterpart it is never read, as `fastener` is not.
   */
  readonly countedElsewhere?: true;
}

/**
 * A dimension on the drawing — an annotation, never cut.
 *
 * Its `source` carries its references (`MeasureSource`), so it is an ordinary
 * feature in an ordinary part: selectable, hideable, lockable, deletable and
 * listed in the parts panel, with none of that built a second time.
 */
export interface Measurement extends Omit<FeatureBase, 'source'> {
  readonly kind: 'measurement';
  readonly source: MeasureSource;
}

export type Feature =
  | CutContour
  | StitchLine
  | StitchHoleSet
  | FoldLine
  | MarkingLine
  | HardwareHole
  | HoleRow
  | TextLabel
  | Measurement;
export type FeatureKind = Feature['kind'];

/** One physical piece of leather to be cut out. */
export interface Part {
  readonly id: PartId;
  readonly name: string;
  readonly quantity: number;
  /**
   * Cut as a mirrored pair (Q21): half the count with the template turned
   * over. Only on an even count; absent for a piece cut alike.
   */
  readonly mirroredPair?: true;
  /**
   * Which way the grain runs (9.22, E5): degrees counter-clockwise from +X in
   * the piece's own frame, which is the board's, in `[0, 180)` — a grain has
   * no head. Absent: not said, and nothing is drawn.
   */
  readonly grainDeg?: number;
  /**
   * How thick the leather is (9.1a, E1): one hide, one thickness, more than
   * zero. Copied from Settings › My tools when the piece is made. Absent: not
   * said — never 0, which would claim leather with no thickness.
   */
  readonly leatherThicknessMm?: Mm;
  readonly features: readonly Feature[];
}

export interface ProjectSettings {
  readonly gridSpacingMm: Mm;
  readonly defaultStitchInsetMm: Mm;
  readonly defaultIronPitchMm: Mm;
  /**
   * The paper this project prints on — **the one place it is decided.**
   *
   * Margins and the verification footer are deliberately *not* here. They are
   * constants in `packages/export`, they are already correct, and changing
   * them has print-accuracy consequences; a setting nobody has asked for is a
   * setting that can be got wrong.
   */
  readonly paper: PaperName;
  readonly orientation: Orientation;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  gridSpacingMm: 1,
  defaultStitchInsetMm: 3.5,
  defaultIronPitchMm: 3.85,
  // What every project printed as before it could be chosen, so a new project
  // and a migrated one start in the same place.
  paper: 'A4',
  orientation: 'portrait',
};

/** A non-printing, infinite construction line in world millimetres (3.10). */
export interface Guide {
  readonly id: Ulid;
  readonly origin: Vec2;
  readonly angleRad: Radians;
}

export interface Project {
  readonly id: Ulid;
  readonly name: string;
  readonly settings: ProjectSettings;
  readonly parts: readonly Part[];
  /** Absent in projects made before guides existed. */
  readonly guides?: readonly Guide[];
  readonly seams?: readonly Seam[];
  /** Warnings the maker weighed and accepted (9.16). Absent: none. */
  readonly acceptedWarnings?: readonly AcceptedWarning[];
}

/** A value as JSON holds it: what an acceptance stores of a warning's cause. */
export type Cause =
  null | boolean | number | string | readonly Cause[] | { readonly [key: string]: Cause };

/**
 * A warning the maker accepted (9.16): which problem, and what it was found
 * from — so it returns when that changes, though its key does not (SF-H6).
 * Metadata: nothing drawn, cut or printed reads it.
 */
export interface AcceptedWarning {
  readonly problemKey: string;
  readonly cause: Cause;
}

/** The layer role a feature kind belongs to. One kind, one role, always. */
export function roleOf(feature: Feature): LayerRole {
  switch (feature.kind) {
    case 'cut-contour':
      return 'cut';
    case 'stitch-line':
      return 'stitch';
    case 'stitch-hole-set':
      return 'stitch-holes';
    case 'fold-line':
      return 'fold';
    case 'marking-line':
      return 'mark';
    case 'hardware-hole':
    case 'hole-row':
      return 'hardware';
    case 'text-label':
    case 'measurement':
      return 'annotation';
  }
}

/**
 * Whether a kind is holes placed along a line, with no drawn form of its own:
 * a stitch hole set, or a row of holes (4.14). Neither can be frozen into drawn
 * geometry, its path is only the line it follows, and it wears no link tick —
 * it is always derived, so one would say nothing.
 */
export function isHolesAlongALine(kind: FeatureKind): boolean {
  return kind === 'stitch-hole-set' || kind === 'hole-row';
}

/**
 * Whether a feature is made to a size, which scaling its piece keeps (Q31):
 * the piece's scale moves where it sits and leaves its size alone.
 *
 * - A **hardware hole** is the punch that makes it, and a 4 mm punch makes a
 *   4 mm hole in any size of piece — drawn by hand or frozen from a
 *   counterpart included.
 * - A **label**'s size is the size its words print at.
 * - A **cut-out typed as a shape** is made for something — a card slot for a
 *   card, a round hole for a snap's post — and its width or radius is the
 *   number it was made to. A cut-out **drawn as a path** has no such number,
 *   so it is drawing and scales with the piece; Convert to path is how a
 *   typed one joins it.
 * - A **logo placement** keeps the size of the stamp it marks. Other marking
 *   purposes scale with the piece's drawing.
 * - Everything else is the piece's own drawing: the outline, stitch and fold
 *   lines. What is **derived** follows what it is built from — a
 *   counterpart its original, stitching its line — and a row of holes or a
 *   hole set keeps its pitch and its hole size in its own parameters, which
 *   no scale touches. A dimension is a reading of the places it names.
 */
export function keepsItsSize(feature: Feature): boolean {
  if (feature.source.kind === 'derived') return false;
  switch (feature.kind) {
    case 'hardware-hole':
    case 'text-label':
      return true;
    case 'cut-contour':
      return feature.role === 'inner' && feature.source.kind === 'shape';
    case 'marking-line':
      return feature.purpose === 'logo';
    case 'stitch-line':
    case 'stitch-hole-set':
    case 'fold-line':
    case 'hole-row':
    case 'measurement':
      return false;
  }
}

/** Every feature in the project, with the part it belongs to. */
export function* eachFeature(project: Project): Generator<{ part: Part; feature: Feature }> {
  for (const part of project.parts) {
    for (const feature of part.features) yield { part, feature };
  }
}

export function findFeature(
  project: Project,
  id: FeatureId,
): { part: Part; feature: Feature } | null {
  for (const entry of eachFeature(project)) {
    if (entry.feature.id === id) return entry;
  }
  return null;
}

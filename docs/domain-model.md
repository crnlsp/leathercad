# Domain Model

**Package:** `packages/domain`
**Status:** Built through Phase 4, closed out in slice 4.13. The phase was designed as one in the
[Phase 4 reconciliation](superpowers/specs/2026-09-15-phase-4-reconciliation-design.md). Each section
says which parts are **built** or **later**; a later part names its roadmap item, which is where its
status lives.
**Last updated:** 2026-10-25

---

## 1. The central idea

A generic vector editor stores *"a black closed path"*. This application stores *"the cut contour of
the outer panel"*, and that difference is the product.

Once geometry carries meaning, four things follow that a vector editor cannot do:

- **Appearance.** A cut line draws solid, a stitch line dashed, a fold line dash-dot. The user never
  picks a stroke style.
- **Behaviour.** A stitch line can be *derived* from a cut contour, because "3.5 mm inside the edge"
  is a meaningful relationship. Two anonymous paths have no such relationship.
- **Export.** A laser-cutting export emits cut contours and hardware holes and drops everything else.
  A template print emits all of it. The user picks an intent, not a set of layers.
- **Validation.** "These stitch holes fall outside their part" is checkable only if the software knows
  which path is a part's edge and which is a hole set.

Everything below serves those four.

## 2. Entity overview

```
Project                                     built
├── settings          grid, default stitch margin, default iron pitch
├── guides[]          origin, angle — non-printing construction lines (3.10)
└── parts[]
     └── Part         name, quantity         built   (a mirrored pair: Q21; grain: 9.22)
          └── features[]
               ├── CutContour                built   (outer, and cut-outs: designed 4.3)
               ├── StitchLine                built   (drawn roots: designed 4.9)
               ├── StitchHoleSet             built
               ├── FoldLine                  built
               ├── MarkingLine               built
               ├── HardwareHole              built
               ├── HoleRow                   built 4.14
               ├── Measurement               designed, 4.10 — an annotation
               └── TextLabel                 designed, 4.11 — an annotation
```

**A part's leather** (9.1a, E1; 9.22): `leatherThicknessMm?`, one thickness for the piece, copied
from *My tools* when it is made and absent when not said; and `grainDeg?`. **Not planned:** a notes field on a part — a text label prints what a note
would say; and iron presets as document data — irons are the maker's, in *My tools*, and a hole set
stores the pitch (§6.2). **Not planned for Phase 4:** a per-part placement transform. A part is
placed by its features' own geometry ([ADR 0012](adr/0012-mirror-is-a-derivation.md)).

## 3. Features

A discriminated union. Every feature has a stable ULID, a name, a visibility flag and a lock flag.

```ts
interface FeatureBase {
  readonly id: FeatureId;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;           // S7: no command changes it until it is unlocked
  readonly frozenFrom?: string;       // 4.2b: set when a delete froze it (ADR 0009)
}

/** Features with geometry of their own: everything except annotations. */
interface GeometricFeature extends FeatureBase {
  readonly source: GeometrySource;    // §4
}
```

**Annotations** are features whose geometry is generated rather than drawn: a measurement and a text
label. They belong to a part and resolve after the geometry they refer to (§3.7, §3.8).

Both **do** have a `GeometrySource` — a label's is its words, a measurement's is its references —
because that is where their geometry genuinely comes from, and because every feature having one is an
assumption the whole domain rests on. An earlier draft described annotations as "features without a
geometry source"; the intent was that they have no *shape of their own*, and the model expresses that
by giving them a source that is not one, rather than by removing the field.

### 3.1 `CutContour` — built

```ts
interface CutContour extends GeometricFeature {
  kind: 'cut-contour';
  role: 'outer' | 'inner';
  foldAllowance?: { foldId: FeatureId; side: 'left' | 'right' };   // outer only (9.1b)
}
```

The outline actually cut from leather. Inner contours are **cut-outs**: card-slot windows, hardware
cut-outs.

- A part has **at most one** outer contour (structural, S5), and **should** have exactly one
  (design rule DR1, `PART_HAS_NO_OUTER_CONTOUR`).
- Outer contours and cut-outs **enclose an area** (structural, S6). Drawing an open path as one is
  refused, not reinterpreted.
- **Winding is not normalised.** Reversing a path would renumber its anchors (§4.6). "Inward" and
  "outward" are resolved against the part's material instead (§4.3).
- An outline **opened at its fold** (`foldAllowance`, 9.1b) is longer there by the fold's allowance:
  see §4.2.

### 3.2 `StitchLine` — built

```ts
interface StitchLine extends GeometricFeature {
  kind: 'stitch-line';
}
```

Where the thread runs. Open or closed.

- **Built:** derived inward from a cut contour, whole or as a partial run between anchors.
- **Built (4.9):** drawn directly on a part, and as the source of a seam-allowance outline.

### 3.3 `StitchHoleSet` — built

```ts
interface StitchHoleSet extends GeometricFeature {
  kind: 'stitch-hole-set';            // source is always `derived` with a `stitch-holes` op
}
```

Always derived from a stitch line. A hand-placed hole set is a different thing and is not in scope.
The parameters live in the op (§4):

```ts
{ type: 'stitch-holes';
  pitchMm: Mm;                        // nominal, from the iron: the value, not a preset id
  mode: 'fit-whole' | 'exact-pitch';
  corners: 'continuous' | 'hole-at-corner';
  startOffsetMm?: Mm; endOffsetMm?: Mm;
  ironLabel?: string;                 // cosmetic, never read as geometry
  tooth?:                             // the iron's tooth, as values (9.26, D25)
    | { kind: 'slit'; lengthMm: Mm; widthMm: Mm; slantDeg: number }
    | { kind: 'round'; diameterMm: Mm } }
```

Evaluates to holes `{ point, tangent, runIndex, ordinal, alongMm }` and a report: the count, the achieved
spacing, and per-run length, count and spacing. **Holes have no ids.** They are addressed by
position, because there is no correct answer to which of the old 84 holes is this one of the new 86.

**The start and end offsets** (Q47) are how far an open line's first and last holes sit in from
its ends, the line's own ends only: a hole stays on every corner between. They are what clears a
square-cornered pocket's end holes off its cut edge, where the inset moves every hole. A closed line
has no ends; one distributed continuously takes the start offset as its phase. The achieved spacing
is measured over what is stitched, between the offsets. When only an open set's end holes break DR2,
`OUTSIDE_PART` (holes) and `HOLE_TOO_CLOSE_TO_EDGE` say so as a fact, `atEnds`, and the app's
advice names the offsets rather than the inset.

**The pitch has a floor, `MIN_PITCH_MM` = 0.5 mm,** shared by the editor's field and evaluation
(5.6). Distribution places `length / pitch` holes, so a pitch nearer zero than any iron makes the
count unbounded. A file that holds one still opens, and the hole set alone fails with
`PARAMETER_INVALID` (`at-least`), naming the floor.

**The tooth** (9.26) is what each tooth of the iron cuts: a slit — its length, the blade's width
across it, and its slant to the stitch line, counter-clockwise from the direction of travel, so
positive is a standard iron (`/` on a line drawn left to right) and negative an inverse one — or a
round prong's diameter. It is stored as values, as the pitch is, never as a style's name: *French*,
*Japanese* and *Round* are styles in My tools that fill it (`toothOfStyle`, sizes from the
[glossary](glossary.md) *Stitch hole*). A set with no tooth is an iron not said (D26): the board
draws F.7's nominal French slit from the pitch, and every file keeps its centre marks. A size
that cuts nothing, or a slit longer than the pitch, is `PARAMETER_INVALID` (`positive`,
`at-most`). `toothOutline(hole, tooth)` is the hole one tooth cuts — a lozenge centred on the
hole, its long axis at the slant to the hole's tangent, or a circle — which SVG and DXF write for
a laser (D27). The holes carry the iron's pitch and tooth, as a row's carry its radius, so a
mirrored set reads its source's iron rather than its own achieved spacing; its tooth stays
**unmirrored** (D28), because the same iron pricks both pieces from their faces. Seams, counts,
the production summary and alignment marks read holes, not teeth.

**Later:** suppressing individual holes, expressed as a list of ordinals on the set (roadmap
*Also later*); checking that two stacked pieces' slits do not cross, which needs layers.

### 3.4 `FoldLine` — built

```ts
interface FoldLine extends GeometricFeature {
  kind: 'fold-line';
  direction: 'mountain' | 'valley';
  nesting?: FoldNesting;              // the piece it folds with; absent when not said (9.1a)
  holds?: FoldHardware;               // the ring or buckle it goes round; absent when none is said (9.39)
}

interface FoldNesting {
  layer: 'outer' | 'inner';           // which of the two layers the fold's own piece is
  otherPartId: PartId;
  betweenMm: Mm;                      // what lies between the two layers, flat: 0, or notes
}

interface FoldHardware {
  name: string;                       // the maker's name for it: "D-ring"
  insideMm: Mm;                       // how wide it is inside, where the leather goes through
  thicknessMm: Mm;                    // its wire, or the bar the leather turns round
}
```

**What a fold goes round** (9.39, D6) makes no hole, so the fold that holds it says it. A mirrored
fold's is its original's, read there and changed there, as a mirrored hole's hardware is (`foldRings`);
one that becomes a fold of its own takes it along (`withOwnHardware`). One crease is one ring: where two
pieces both go round it, one of their folds says it. `leatherAlongFold` reads how wide the leather is
where it folds, for the rule (DR11, §8.6) and for Properties. Off the material, never off the line
drawn, which overshoots the edge or stops short of it:

- **Edge to edge of each stretch of leather the fold is drawn on**, and from the first of them to the
  last: a strap with a slot for the buckle's tongue goes through as wide as the strap. A fold drawn on
  one side of the slot is that side's alone, unless another fold of the piece goes on in the same line
  past the slot, as the watch strap's do: one that goes round nothing, or one mirrored from it
  (`creasesBeside`). Two folds that each say a ring go round two.
- **One crease is one ring, in however many parts it is drawn.** Folds mirrored from one another that lie
  on one crease are said and bought once, at the first of them (`isRepeat`): two halves that meet, two
  either side of a slot or of a hole for the tongue, or a fold laid on itself. On two free arms, with the
  piece's own edge between them, they are two creases and two rings.
- **Leather on both sides of the line.** Along the piece's edge, or a tab's shoulder, nothing turns.
- **Nothing is read** of a fold that is not straight, a piece with no closed outline, or a fold with no
  leather either side. Then nothing is judged, and Properties says *Not measured*.

The allowance (9.1a) does not read the wire: round a ring that both layers go round, it is inside them
both and makes neither longer. Where the ring lies between the two pieces, its thickness is offered
for `betweenMm` and never filled in.

`foldAllowance(project, foldId)` reads how much longer the outer piece must be (9.1a), from the two
pieces' `leatherThicknessMm` and `betweenMm`, by the formula in [geometry.md](geometry.md) §9a. It
is a reading: nothing it says is stored, and no outline moves for it until the maker adds it (9.1b,
§4.2). Where it cannot
read, it says the one thing missing: which piece the fold folds with, a thickness, or a piece since
deleted, which the fold goes on naming as a seam names its lost holes (D2). Nothing is inferred
from how pieces lie on the board, which does not stack them (E3). A copy pasted with its other piece
folds with the pasted one; pasted alone, it goes on naming the original. A fold pasted into the very piece it named says nothing of
another, since a piece does not fold round itself.

Named for its direction on creation ("Fold (valley)"), because both directions draw identically.

### 3.5 `MarkingLine` — built

```ts
interface MarkingLine extends GeometricFeature {
  kind: 'marking-line';
  purpose: 'glue-area' | 'alignment' | 'logo' | 'skive' | 'other';
}
```

Never cut, never stitched. Printed as a light guide and left out of cutting exports.

**A skive band** (9.21, E6) is a marking of purpose `skive` derived from an outline or a cut-out by
the `skive-band` op: a width, the thickness the skiving leaves, and a run — the same run and Tier-1
inset a stitch line takes, so it follows the edge and is refused by the same name (`OFFSET_COLLAPSED`)
where the inset cannot be made, a concave join included until 9.11. Its path is the band's inner
edge; evaluation also hands back the stretch of the edge it runs along (`ResolvedFeature.edge`), and
the band is what lies between. It is drawn and printed hatched in the marking role — ticks from the
inner edge to the nearest point of the edge, at most the theme's `SKIVE_HATCH.stepMm` apart
(`skiveHatch`) — and, being a marking, a cutting export never has it. The thickness left is the
maker's statement, read by 9.1; nothing derives it. A skive drawn by hand stays a plain marking.

### 3.6 `HardwareHole` — built

```ts
interface HardwareHole extends GeometricFeature {
  kind: 'hardware-hole';
  hardwareType: 'rivet' | 'snap' | 'screw' | 'eyelet' | 'stud' | 'other';
  fastener?: Fastener;                // 9.3a; a HoleRow has one too
  countedElsewhere?: true;            // 9.38: its hardware is counted at another hole
}

interface Fastener {
  name: string;                       // the maker's: "Line 24 snap"
  widthMm: Mm;                        // the diameter of its widest part
}
```

**The hole's position and size are its `source`**, as a `circle` shape or as a place from an edge
(below), not fields of its own. Slice
4.7 corrected the earlier sketch: separate `centre` and `diameterMm` fields would have made it the
only feature whose position is not in `source`, so transforms, hit-testing, rendering and mirroring
would each need a case for it. The record holds a radius; the panel and the tool ask for a diameter
and halve it before quantising.

Kept distinct from a cut-out because a hardware hole is punched rather than cut, and is reported
separately.

**The hardware itself** (9.3a) is a name and one width, the wider of cap and post. What it decided:

- **Values, never a list's id.** The maker's own list (9.3b) will fill them in; the file does not need it.
- **On the board, and in no export.** `buildDisplayList` draws the width round each hole as a thin solid
  circle in the hardware colour, at true size at every zoom. It is not a thing to cut or print, so the PDF,
  the SVG and the DXF are the same bytes with it and without it (`fastenerExport.test.ts`). It is not
  counted in a piece's size either.
- **At least as wide as its hole.** `setFastener` throws for a new width narrower than the hole, and a new
  size wider than the hardware is refused; Properties says why first. Scaling a piece keeps both. Scaling
  the hole **by itself** is not refused, and can leave it wider than its hardware, as a file may say.
  Such a hole is still moved, spaced and renamed: only a new width or a new size is held to the rule.
- **A counterpart's is its original's** (ADR 0012), and so is its `hardwareType`: `hardwareOriginals` is
  how everything reads them, so a pair across a fold cannot disagree. Both are changed at the original;
  a counterpart that becomes a hole of its own takes them with it (`withOwnHardware`).
- **A name that was given follows the hardware** (H9): *Rivet 4 mm* becomes *Stud 4 mm* with its type,
  *Rivet 5 mm* with its size, and *Line 24 snap* with its hardware; a row reads *Row of holes (Rivet 9 mm)*.
  Nothing in the model says which names were given, so one is when it is exactly what the command would
  have written, with or without ` mirrored` after it (`hardwareNames.ts`): a counterpart keeps that ending
  when it becomes a hole of its own. So a maker who types *Rivet 4 mm mirrored* on any hole gets a name that
  follows, too. Every other name is the maker's and is never touched — including one an older version left
  behind, such as *Rivet 4 mm* on a snap's hole.

**What its cap hits** (9.23b) is judged by the same rules as its hole, at the width: the stitching, a fold,
another hole or its cap (§8.6, `by: 'cap'`), and an edge it hangs over (`HARDWARE_OVERHANGS`). A hole that
itself hits a thing silences its own cap's for it, and no other's: a row that crosses a fold is said by the
hole on it and by the caps beside, two problems to weigh apart. `hardwareWidths` gives every rule and the board one width for a
hole, a counterpart's from its original.

**The list to buy from** (9.38) is `productionSummary`'s `hardware`, computed and never stored:

- **One line for each name and width.** Two widths under one name are two things to buy. The punch and the
  type do not split a name, because a snap's two halves may take two punches, and neither does what cannot
  be seen: spaces to spare, or how an accent is encoded. A hole that names no hardware is listed by its type
  and its diameter, as before 9.3a.
- **Every piece cut counts**, and every hole of a row once the row says its hardware. Without it a row is a
  row of holes, as a belt's are, and nothing is bought for it.
- **One piece of hardware through two holes counts once** in two cases: a hole and a counterpart that a
  straight fold of their piece lays on each other (`hardwareThrough`), and a hole the maker ticks *Counted
  with another hole* (`countedElsewhere`, `setCountedElsewhere`). Which holes a fold lays on each other is
  read from where they are, hole by hole and only among the shown ones that share an original: of a pair and
  its copy beside it, each copy mirrors its own half, and the two copies still meet. Holes drawn apart say
  nothing by lying where they would meet, nor do two pieces over each other on the board: a guess would
  sometimes be wrong. A counterpart reads its original's tick. A line with every hole ticked stays, with 0 to
  buy.

- **A ring or a buckle is a line too** (9.39): one for each fold that goes round one, by its name, its inside
  width and its wire, with 0 holes. A mirrored fold needs one of its own, unless the two are parts of one
  crease (§3.4). A hidden fold is not counted, as a hidden hole is not. A snap and a ring under one name
  stay two lines.

**A place measured from an edge** (9.24a, D10) is a derivation, so the hole stays 12 mm in as the piece
changes size:

```ts
{ type: 'from-edge'; radiusMm: Mm;
  edge: number;                       // from this corner to the next one (§4.6)
  insetMm: Mm;                        // square to that edge, into the leather
  along:
    | { from: 'middle'; offsetMm: Mm }                         // so far along it from its middle
    | { from: 'side'; side: 'before' | 'after'; insetMm: Mm } } // or so far in from the edge beside it
```

What it decided (`edgePlacement.ts`):

- **A straight edge of an outline or a cut-out**, and nothing else (§4.2). An edge is named by the corner it
  starts at, and never by a segment (S9). *Straight* is the whole stretch between its two corners: a point
  added on it, or a strip a fold's allowance put in it, leaves it straight.
- **A rounding does not move it.** An edge runs between the points its edges would meet at, so its middle
  is its middle with a different rounding at each end, and *20 mm in* from the edge beside it is 20 mm.
- **Into the leather** is inside an outline and outside a cut-out (§4.3), whichever way each was drawn. A
  distance is square to its edge, and may be below zero: past the edge, where DR2 says so.
- **It fails by name, `HOLE_NOT_PLACED`, and is never measured from another edge**: the edge or a corner of
  it is gone, it is not straight, or it is measured from an end where no two straight edges meet.
- **A hole of its own when it has to be**: its outline deleted and the hole kept (§4.5), or the hole copied
  without it, it is a `circle` shape where it was, to move and size as any other.
- **It is kept by hand, too** (9.24b, `document/src/fromEdge.ts`). *Keep from an edge* measures the hole from
  the nearest straight edge of its piece, the outline's or a cut-out's, and *Place freely* makes it a circle
  again. A hidden outline or cut-out is left out, as *Measure* and the guides leave it out: its edges are not on
  the board. A locked one is offered, for it is only kept from changing. Neither command moves the hole, and
  neither does choosing another edge, the middle or a side: the distances are what they are from there. They are
  stored as precisely as the file writes them (`asFiled`) and not on the 0.1 µm grid that typed values are, or
  each choice could move the hole by a step of it.
- **A hole that is moved lands where a free one there would**, whatever is moved with it: by a drag, a nudge,
  *Move by*, a typed place, *Line up*, *Rotate* or *Flip*. Its distances are read off its outline as the move
  leaves it, along the edge it already has. So they stand where the outline goes the same way, and change
  where it stays, or goes another: the mirror of a window goes 6 mm when its fold is dragged 3. It never lets
  go, whether it is past the end of its edge or off the leather, and a move that leaves its outline undrawn is
  refused. A new *size* is the exception: when what the outline is drawn from is scaled, the distances stand
  (§4.7).
- **It says so when it cannot be**: `NO_STRAIGHT_EDGE` where the piece has none with a corner, and
  `PLACED_BY_ORIGINAL` for the mirrored one of a pair, whose place is its original's.

The rules that keep a hole on the leather read a hardware
hole's rim since Q33. Several holes in a row are not this feature: they are a `HoleRow` (§3.6a).

### 3.6a `HoleRow` — built, 4.14

```ts
interface HoleRow extends GeometricFeature {
  kind: 'hole-row';                   // source is always `derived` with a `hole-row` op
}

{ type: 'hole-row'; pitchMm: Mm; radiusMm: Mm }
```

Holes punched along a **marking line**: a belt's adjustment holes, rivets along a strap, lacing,
decorative punching. The canonical hardware task the 4.7 design left out on purpose — five holes at
25 mm is five clicks and five corrections as single holes — because it is a *set* distributed at a
pitch, which is what a hole set already is. So it is built the way a hole set is: derived, its holes
placed by `distributeHoles` and never stored, and gone with its line when the line is deleted (it
has no drawn form to freeze).

What it decided, and why:

- **It follows a marking line, and nothing else** (§4.2). A stitch line's holes are a hole set; an
  outline or a fold would put the holes through the edge or the crease. A marking line is what a
  maker draws to put holes on — straight, bent, an arc, a circle — and it prints, so the row's
  centre line is on the template.
- **Placed as a hole set's defaults are, and only so**: `fit-whole` with a hole on every corner. An
  open line gets a hole on each end and the rest evenly between; a closed one is divided evenly with
  no doubled hole where it closes. *Exactly this pitch* and the corner policy are not offered: nobody
  has asked for them, and a maker who wants five holes 25 mm apart draws a 100 mm line.
- **Each hole is a circle of `radiusMm`**, punched at its true size like a hardware hole, so its role
  is `hardware`: drawn at true size at every zoom, printed at its diameter rather than as a stitch
  hole's 1 mm centre mark, and in the cutting export. The record holds a radius and the panel asks
  for a diameter, as for a hardware hole. The resolved holes carry the radius
  (`StitchHoles.radiusMm`), so a mirrored row — whose op is its mirror — has it too.
- **Starts as 25 mm apart, 4 mm across**: the 4.7 design's five adjustment holes at 25 mm, and the
  Hardware tool's first punch. A hole set's iron would overlap 4 mm holes at 3.85 mm, and a row has
  no setting of its own; one waits until makers say what they reach for.
- **On the leather by its rim** (DR2, as Q33 decided for a hardware hole): `OUTSIDE_PART` and
  `HOLE_TOO_CLOSE_TO_EDGE` read each hole's circle. **DR4 does not apply**: a row is punched, not
  sewn, so there is no iron to match and no seam to close.
- The pitch has the hole set's floor, `MIN_PITCH_MM`, for its reason; a radius that is not positive
  punches nothing and fails with `PARAMETER_INVALID`.

- **Holes that run into each other** (DR3): `HOLES_OVERLAP` warns when neighbouring holes are no
  more than a diameter apart, centre to centre, so they cut as one slot rather than the holes drawn.
  A warning and not a refusal, because a slot punched as a run of holes is a real technique. Only
  neighbours are compared: holes that meet across a tight bend without being neighbours are not
  found.

### 3.7 `Measurement` — linear built 4.10a

```ts
interface Measurement extends Omit<FeatureBase, 'source'> {
  kind: 'measurement';
  source: MeasureSource;
}

interface MeasureSource {
  kind: 'measurement';
  measure: 'horizontal' | 'vertical' | 'aligned';
  a: MeasureRef;
  b: MeasureRef;
  offsetMm: Mm;                       // how far the dimension line sits from the geometry
  precision: 0 | 1 | 2;
}

type MeasureRef =
  | { kind: 'anchor'; featureId: FeatureId; anchor: number }
  // Version 12 (Q15): a corner of the box the feature's outline fills.
  | { kind: 'extent'; featureId: FeatureId; x: 'min' | 'max'; y: 'min' | 'max' };
```

- **An annotation, and an ordinary feature.** Its references live in its `GeometrySource`, because the
  dimension line is computed from exactly them — so selection, visibility, lock, delete, the parts
  panel and the export layer all come for free rather than being built again.
- **The first source naming two features**, and it names them as **references** rather than
  derivations: a measurement reads geometry it is not built from. The edge kind arrived in 4.8b for a
  mirror's fold; this is its second and larger user, and `edgesFrom` carries both.
- **Every end references an anchor.** No segment indices (S9) and no free points, because a dimension
  that silently goes stale is worse than no dimension.
- **A piece's overall size is asked for, not inferred** (Q15, 2026-10-26). A dimension between two
  corners measures between those corners: on a rounded piece a corner is the middle of its rounding,
  so a 97 × 67 panel rounded at 5 mm reads 94.1 between its top corners, and it keeps reading that
  whatever else changes — a dimension never silently starts measuring something else. *Add overall
  size*, on a selected outline, adds its width above it and its height to its left, each between
  `extent` ends: corners of the box its actual outline fills, read from the outline's exact bounds
  on every evaluation. That reads 97 × 67, and so does the band a 3.5 mm seam allowance grows round a
  90 × 60 stitch line. The actual outline rather than where the edges would meet if carried on (the
  *virtual sharp*): it is defined for every outline — drawn, curved, grown, a strap's round end —
  it is the leather to cut, and it never runs off the piece, where the meeting point of two edges
  runs away as a rounding nears a half turn. A turned piece reads the box it takes on the sheet,
  as a horizontal dimension between its corners does. An extent end follows evaluated bounds, so
  it is the least durable reference, and only an outline's own button makes one.
- **The value is generated**, never stored (X6), and shown at `precision`.
- **Drawn like drafting** (4.10b): arrowheads on its ends and its number breaking its line, on the
  board and on paper. Evaluation lays out the paper's number, centred on the line; a number with
  no room between the extension lines is moved past the far arrowhead, in each medium by its own
  width there. The line's marks are sized per medium — constant on screen, true millimetres on
  paper — by `draftDimensionLine`, which the display list and the export scene both call. The
  resolved `path` is still the extension lines and the whole line, for selection and bounds.
- A missing anchor fails the measurement (E4). It never attaches to a neighbouring corner.
- **Never freezable.** Deleting what it measures offers no "keep it": a frozen dimension is a number
  that no longer means anything, which is the stale label this feature exists to replace.
- **Durability.** An anchor on a parametric shape survives every ordinary edit. An anchor on a *drawn
  path* survives move, rotate and scale — a rounding stays round under an uneven one, at its own
  radius, and a corner in use that cannot is refused as below — and since 3.9b **point editing** too: moving, adding or
  removing a point renumbers the path's corners, and the edit renumbers every run and dimension
  attached to them — on the path or on anything derived from it — in the same undoable step. An edit
  that would take an attached corner away (removing its point, splitting its rounding, straightening
  it) is refused with `CORNER_IN_USE` rather than letting the attachment slide to a neighbour. See
  ADR 0010, amended. Rounding a corner (3.9d) keeps it: the corner is now the middle of its
  rounding, which is where a rounded rectangle's corner anchor has always been, and sharpening it
  brings it back to the point.

**Later:** `radial`, and with it `centre` references; angular measurements.

### 3.8 `TextLabel` — built, 4.11b

```ts
interface TextLabel extends Omit<FeatureBase, 'source'> {
  kind: 'text-label';
  source: TextSource;                 // narrowed: only a label holds text, and it holds nothing else
}

type TextSource = {
  kind: 'text';
  text: string;
  at: Vec2;                           // the left end of the baseline, before rotation
  sizeMm: Mm;
  rotationRad: number;
};
```

Free text printed on the template: "fold before stitching", a logo position note.

**The words live in `source`.** This section used to sketch them as fields on the feature; that
predates `GeometrySource`, and §3.6 records the same decision for hardware holes and the reason for
it — a feature whose position is not in `source` is the one feature that moving, turning,
hit-testing and mirroring each need a special case for. As a source, a label inherits all of them,
and its glyph outlines are generated rather than stored, like every other derived geometry.

A label resolves to its laid-out text plus the **box** it occupies, which is what selection and
bounds use. Transforms go through the parameters: moving sets `at`, turning accumulates
`rotationRad`, an even scale sets `sizeMm`, and an uneven one is refused with `TEXT_WOULD_DISTORT`
(X9) — letters do not stretch.

`sizeMm` is the font's em size. Q34's legibility rule (§8.6) reads the printed capital height from
the vendored font's metrics at that size, independently of the words, descenders or rotation.
The warning never resizes or refuses the label.

**Text that restates a model value is never a label.** Part captions ("Card holder — cut 2") and
measurement values are generated from the model, so they cannot disagree with it. All document text
is set in the vendored typeface and sized in millimetres
([ADR 0011](adr/0011-one-vendored-typeface-outlined-on-paper.md)).

## 4. Geometry sources, derivations and the reference graph

**The most important section in the document.**

```ts
type GeometrySource =
  | { kind: 'path'; path: Path }                                        // drawn; the only coordinates stored
  | { kind: 'shape'; shape: ParametricShape }                           // parameters; the path is generated
  | { kind: 'derived'; sourceId: FeatureId; op: Derivation };           // built from one other feature

// A label's words are a source of their own (§3.8), kept out of GeometrySource
// so that only a TextLabel can hold them and a TextLabel can hold nothing else.
type FeatureSource = GeometrySource | TextSource;

type Derivation =
  | { type: 'offset'; distanceMm: Mm; side: 'inward' | 'outward'; run: Run }          // built
  | { type: 'stitch-holes'; pitchMm: Mm; mode: …; corners: …; … }                     // built
  | { type: 'hole-row'; pitchMm: Mm; radiusMm: Mm }                                     // built 4.14
  | { type: 'from-edge'; radiusMm: Mm; edge: number; insetMm: Mm; along: … }          // built 9.24a, §3.6
  | { type: 'mirror'; axis: { origin: Vec2; angleRad: Radians }; glideMm: Mm };       // built 4.8a

type Run =
  | { kind: 'whole' }
  | { kind: 'between'; fromAnchor: number; toAnchor: number };

type ParametricShape =
  | { type: 'rect'; origin: Vec2; width: Mm; height: Mm; radii: CornerRadii; rotation: Radians }
  | { type: 'circle'; centre: Vec2; radius: Mm }
  | { type: 'arc'; centre: Vec2; radius: Mm; startAngle: Radians; sweepAngle: Radians };
```

**One derived source, many ops.** An earlier sketch gave offset, mirror, transform and boolean a
geometry-source kind each. The code has one `derived` kind carrying a typed op, and new derivations
arrive as ops (the stitch derivation design, §2). **One source per derivation.** A genuinely
two-input derivation, such as a boolean, would be a new variant when it is needed.

**Later:** `ellipse` and `polygon` shapes; boolean derivations (roadmap 9.5).

### 4.1 Why parametric shapes live here and not in `geometry`

A rounded rectangle is a *domain* concept: "the user's panel is 105 × 75 with 8 mm corners", edited
by typing 105, not by dragging control points. `packages/geometry` provides `roundedRect(...)` as a
pure constructor; `packages/domain` stores the parameters and calls it. Keeping parameters out of
the geometry engine stops the engine growing a special case per product feature.

### 4.2 The reference graph

Two kinds of edge, in one graph:

- **derives**: the target's geometry is built from the source (every `derived` source);
- **references**: the target points at the source's geometry without being built from it
  (measurement ends).

Its structural invariants hold in memory and on disk. Commands refuse to break them, giving a
reason, and the loader refuses files that break them, naming the feature:

- **S2.** Every edge resolves to an existing feature.
- **S3.** The graph is acyclic, across both kinds of edge.
- **S4.** Every *derives* edge appears in this table:

| Target | Op | Source | Conditions |
|---|---|---|---|
| Stitch line | offset, inward | Cut contour (outer or cut-out) | Whole run or partial run |
| Outer cut contour | offset, outward | Stitch line | Source closed; whole run only — built 4.9 |
| Stitch hole set | stitch holes | Stitch line | |
| Row of holes | hole row | Marking line | — built 4.14 |
| Hardware hole | from an edge | Cut contour (outer or cut-out) | — built 9.24a |
| Skive band (a marking, purpose *skive*) | skive band: offset inward at its width | Cut contour (outer or cut-out) | Whole run or partial run — built 9.21 |
| The same kind | mirror | The same kind | A cut contour keeps its role — built 4.8a |
| Outer cut contour | opened at a fold, by its allowance | Fold line | Both drawn, in the same part; one fold an outline — built 9.1b |
| Outer cut contour | fitted to a seam as its gusset | The seam's two hole sets | Drawn; its stitching derived from it; one seam an outline — built 9.1c |

The last two rows are outlines that are *drawn* and also follow something. The first is recorded beside its
`source` (`foldAllowance`) and not in place of it: the piece keeps its one outer contour (S5) and the
sizes its maker typed. **What it does** (`foldOpening.ts`, [geometry.md](geometry.md) §9a):

- `evaluate` splits the outline at the fold, moves one side out by what `foldAllowance` reads, and
  puts the fold in the middle of what was added. Everything that follows the outline is built from
  the longer one: stitch lines keep their inset, holes are spaced again, a counterpart mirrored about
  the fold lands on the half that moved, and a mirrored piece is longer once.
- **Anchors** keep their corner. One that lies on the fold is at both ends of the strip, so it is
  missing by name (§4.6).
- **It fails by name** (`FOLD_ALLOWANCE_NOT_APPLIED`) where there is no reading, or the fold bends,
  misses the outline, or crosses it on a curve or more than twice. It is never drawn as if it had
  worked.
- **What was drawn past the fold stays where it was drawn**, and says so (DR9). *Add allowance* moves
  whichever side has nothing drawn on it, the right or the top first, and is refused when both have.
- **Edits are to the drawing.** Sizes are typed as drawn. A scale, and an edit to the points of the
  outline or its fold, read places off the board that are not the drawing's, so they are refused
  until the allowance is removed (`FOLD_ALLOWANCE_APPLIED`). A mirroring turns `side` over.
- **Deleting the fold** asks, as for anything that follows it: the outline goes back to the size it
  was drawn, or is kept as long as it is, as a drawn path (*freeze*, §4.5). It is never deleted.

The second is recorded on the seam (§7), which is what says how long the piece must be. **What it
does** (`gussetFit.ts`, [geometry.md](geometry.md) §9b) is the same in every point above, with these
differences:

- `evaluate` reads the length from the project **as it was drawn** (`projectAsDrawn`), then opens the
  outline, or closes it, across the middle of the seam's longest straight part. A gusset whose panel
  is itself fitted is refused, since its length would be read before the panel had its own.
- **It fails by name** (`GUSSET_NOT_FITTED`), with the reason the button gives.
- **What was drawn on the end that moved** says so (`DRAWN_BEYOND_FIT`, DR9). *Fit gusset* moves the
  end with nothing drawn on it, the right or the top first, and is refused when both have something:
  the rings and rivets at a strip's two ends, unless one follows the outline.
- **Edits to the drawing's points, and a scale, are refused** until the fit is removed
  (`GUSSET_FITTED`). A mirroring keeps the same end of the leather moving.
- **Deleting a side of the seam** asks as deleting a fold does. A rectangle kept as long as it is
  stays a rectangle. **A copy without its seam**, duplicated or pasted, is as long as the original
  is: its panel was left behind, or the copied panel does not show a corner the seam is sewn to (§4.6).

A representative card-holder panel:

```
   CutContour (outer)   shape: rect 105 × 75, radii 8
          │ derives: offset inward 3.5 mm
          ▼
   StitchLine
          │ derives: stitch holes, pitch 3.85, fit-whole, hole-at-corner
          ▼
   StitchHoleSet
```

Change the rectangle to 110 × 75 and all three update. That single behaviour is the biggest daily
time-saver in the product.

### 4.3 Both directions matter

A stitch line and its outline are related by one number, the **stitch margin**. Either end can be
the one the maker dimensions:

- **Stitch inset** (the common case): draw the outline, derive the stitch line inward.
- **Seam allowance** (built, 4.9): draw the stitch line ("the pocket opening must be exactly
  95 mm"), derive the outline outward.

Seam allowance is **not a property**. It is a derivation direction. As a number hanging off a
contour it would force one workflow on everyone.

**"Inward" means into the part's material.** For an outer contour the material is inside the path;
for a cut-out it is outside. A stitch line around a card-slot window therefore runs outside the
window. The direction is resolved from the contour's role, not its winding (built, 4.3a).

One project default, `settings.defaultStitchInsetMm`, serves both directions. The panel calls it the
*stitch margin*.

### 4.4 Evaluation — built, with typed failures since 4.12a

```ts
function evaluate(project: Project): ResolvedProject;

type ResolvedFeature =
  | { ok: true;  feature: Feature; role: LayerRole; path: Path; holes?: StitchHoles;
      notes?: readonly Problem[] }    // what resolving gave up: an offset that split (E2)
  | { ok: false; feature: Feature; problem: Problem; location?: ProblemLocation };
```

A failure carries a `Problem` — a code and typed facts, never a sentence (§8.6). `location` is the
geometry the failure is about, which is what the canvas marks so a failed feature does not simply
vanish.

1. **Recursive, not scheduled.** A derived feature resolves its source first. Cycles cannot exist
   (S3). Evaluation keeps a defensive guard, which should be unreachable.
2. **Memoised on object identity.** Immutable updates with structural sharing make an unchanged
   feature the same object between revisions. A derived feature's cache entry also records the
   source path it was built from, because a stitch line can be identical while its outline changed.
3. **Failures are per feature** (E1). One bad number never blanks the canvas. A failed source is
   reported once, at its root (E3), and its dependents fail with `SOURCE_FAILED`.
4. **Nothing is dropped without a diagnostic** (E2). An offset that splits keeps its largest piece
   and reports `OFFSET_SPLIT`, saying how many were left out. Tier 1 offsetting never returns more
   than one piece, so that path is exercised by a unit test of the keep-largest step rather than
   through `evaluate`; it is written now so E2 holds when Tier 2 lands.
5. **Derived geometry is never persisted** (S8). The file stores parameters; evaluation regenerates
   paths on load, so an improved offset silently improves every existing file.
6. **Deterministic.** Same project in, same resolved geometry out.

**"Inward" means toward the material** (D6, built 4.3a). A part's leather is inside its outline and
*outside* every cut-out, so a stitch line inset from a cut-out runs **away** from the hole while the
same inset round the outline runs into it. The domain resolves the direction from the role of what is
being followed and hands geometry a signed distance; geometry keeps knowing only left and right.

> **Known limitation, to be resolved by 4.9.** The direction is read from the **directly followed**
> feature's role, in `applyDerivation`. That is correct for everything representable today, because
> §4.2 requires the source of an inward offset to be a cut contour — so its role is always there to
> read. It does **not** generalise. Seam allowance (4.9) derives an outline *outward from a stitch
> line*, and a stitch line does not have a role: which side of it the leather is on depends on the
> contour at the **root** of its chain, which may be an outline or a cut-out. An allowance grown
> from the stitching round a thumb slot has to run toward the hole, and nothing in the current
> signature can tell it so. 4.9 should resolve material orientation from the derivation's root
> rather than from its immediate source, and `towardsMaterial` is the line to change. Left as it is
> on purpose: guessing at the shape 4.9 needs before 4.9 exists is how a wrong abstraction gets
> frozen in.

Resource limits (PERF-012) are operation refusals, separate from a feature's outcome. Evaluation
checks stored work and aggregate resolved segments/holes, including cache hits and mirrors. An
excessive request throws `ResourceLimitError` before its allocation and returns no partial project,
so an exporter cannot silently omit a refused hole set. No parameter or stored shape is changed.
See [Resource limits](resource-limits.md).

### 4.5 Deleting a feature others depend on — built, 4.2b

[ADR 0009](adr/0009-explicit-resolution-when-deleting-a-source.md). **A delete never changes a feature
the user did not name without first showing them, and never leaves a reference dangling.**

- **Nothing depends on it:** deleted at once, one undo step.
- **Something outside the selection depends on it:** the user is shown every dependent, grouped by
  part and chain, and chooses:
  - **delete them too**;
  - **keep them, frozen**: each direct derived dependent keeps its last geometry as drawn geometry
    and records `frozenFrom` — a hole placed from an edge as a free hole where it was (§3.6). What
    follows one still follows it, by the same corners (§4.6);
  - **cancel**.

  Dependents with no drawn form — references, stitch hole sets and rows of holes — are listed as
  deleted either way.
- **Re-pointing** keeps a relationship while replacing its source: every derived feature can be
  pointed at another compatible source (*Follows*).
- **Parts are removed only by deleting the part.** An emptied part stays, and is reported as
  `EMPTY_PART`.

`planDelete(project, ids)` is the one pure function that answers "what would this delete"; the
dialog reads it and the command enforces it.

*Superseded:* this section previously named "bake" the default, and the M3 implementation
cascades. Both change without telling the user; see the ADR.

### 4.6 Anchors — built, through derivations in 4.4b

[ADR 0010](adr/0010-anchors-address-geometry.md). **A place on a feature is an anchor:
`(featureId, anchor index)`. Nothing addresses geometry by segment index** (S9).

| Feature | Anchors | Stable under |
|---|---|---|
| `rect` shape | Its 4 corners: the middle of each rounding, or the point | Width, height, radius, rotation: always 4, rounded to a circle too |
| Drawn path | Its corners, in order | Moving a point; **not** inserting one. Vertex ids come before slice 3.9 |
| `circle`, `arc` | None | Everything |
| Derived | The source's anchors, mapped by the derivation | Whatever the source is stable under |

A rectangle's anchors come from its parameters (ADR 0010, 2), so it has four whatever its radii:
rounded to half its shorter side, with no straight left between two roundings, each corner is still
the middle of its rounding. Until 2026-10-26 they were read off the path, which lost them there — a
square rounded to a circle had none, and a rounding across a whole side hid the sharp corner after
it and renumbered the rest. A file that resolved before resolves to the same numbers now: where the
path shows all four corners they are still read off it.

How a derivation maps anchors:

- an **offset** maps each source corner to the corner it produced;
- a **mirror** maps each anchor through its transform;
- a **hole set** exposes its stitch line's anchors, and a **row of holes** its marking line's.

The mapping comes from the code that built the geometry, never from searching for the nearest point:
`offsetPathTraced` reports where each input segment and corner ended up, and the domain maps through
that. A corner arc the offset swallowed is a sharp corner rather than a collapse, so its anchor
still has an image.

Anchors live on the **resolved** feature, as distances along its own path, because that is where the
geometry was built. A partial run keeps only the anchors it covers.

**An anchor with no image is missing** (E4): it keeps its index and is `null` — dropping it would
renumber every anchor after it, which is a run silently moving to a different edge — and anything
that names it fails with `ANCHOR_MISSING`.

**An edge is named by the corner it starts at**, and runs to the next (9.24a). What renumbers the corners
renumbers it in the same step, and an edit that would take one of its corners away is refused
(`CORNER_IN_USE`), or put a new corner in the middle of it (`EDGE_IN_USE`), rather than leave a hole at
another edge. A rectangle turned over is walked the same way round as before, so its left edge takes its
right one's number: what is placed from one is given the new number, and is measured from its other end.

**An outline kept as drawn has the corners its path shows**, which can be fewer: a counterpart of a
rectangle has four, and a rounding that uses up a side hides the sharp corner after it. So a freeze (§4.5),
or a copy made without the original, renumbers whatever follows it, matching each corner by where it is
along the path (`frozen.ts`). It cannot be refused, so what names a corner the path does not show is
resolved in the same step, and never moved to another corner:

- a hole placed from an edge, a partial stitch run or a skive band is kept as drawn too, where it is;
- a seam goes, because a file that names a corner its line has not got is refused; one at the end of a line
  that is now open is sewn from that end. The delete dialog lists it, and a copy names it (`unsewn`) in
  what it says it leaves out;
- a dimension stays and says `ANCHOR_MISSING`.

**A number with no corner keeps having none.** An edit that adds corners moves it past the last of them, so
nothing missing comes back on a corner or an edge nobody chose.

### 4.7 Duplicate, flip and mirror — flip built 3.7b; duplicate built 4.3b; mirror built 4.8a

| Operation | Result | Relationship afterwards |
|---|---|---|
| **Duplicate part** | A new part beside the original | None. Derivations inside the part re-point to the copies; derivations to other parts keep pointing there |
| **Copy and paste pieces** (8.8b) | New parts, in any open project, with fresh ids | None, and nothing pointing out. References among the copied pieces re-point to the copies; one out of them is resolved when copying, as a delete would: a feature following a piece left behind is frozen to its geometry, a mirrored hole set follows the copy's own frozen line, a dimension to another piece is dropped. Seams come when both hole sets do, but for one sewn to a corner the copy does not show (§4.6) |
| **Copy and paste features** (8.8b-4) | New features in the selected piece, in any open project; *Duplicate* puts them in their own piece, on their originals | None, resolved as pieces are: a derived feature comes with its source or frozen to its geometry; holes without their line are dropped; a fold mirror copied with its original but not its fold mirrors about the line the fold is on, as deleting the fold would leave it. An outline stands for its piece, so a copy of features never holds one |
| **Flip** | The selected geometry, reflected in place; a piece's outline takes the whole piece with it | None |
| **Mirror** | A new feature or part, reflected | Linked ([ADR 0012](adr/0012-mirror-is-a-derivation.md)) |

- A mirror keeps kind and role. Mirroring a part mirrors every feature in it, so the counterpart's
  hole count equals the original's by construction.
- **Gestures on derived features are never silently ignored** (X3). A mirror-derived feature moves
  and rotates through its axis and glide, and refuses to scale. A hole kept from an edge moves through
  its distances (§3.6). An offset-derived feature or a hole set refuses to move on its own ("it
  follows its outline").
- **Flip is built** (3.7b, [design](superpowers/specs/2026-09-16-reflections-design.md)).
  `transformShape` reflects a rectangle by re-expressing it about its centre: a mirror flips one of
  its own axes to restore handedness and the corner radii travel with it, so a mirrored panel lands
  on the other side of the axis, the same way up, with its rounded corners swapped **across** the
  axis rather than diagonally opposite. Judged against transforming the evaluated path, which is the
  comparison the old round-trip test could not make.
- **A piece's outline stands for the piece** (Q28). Flipping it flips everything in its part — cut-outs,
  hardware holes, folds, markings, counterparts, labels — about the outline's centre, and the derived stitch
  lines and holes follow; a piece picked by its heading flips the same way. Flipping the outline alone
  once left the slots of an asymmetric piece where they were: a wrong pattern, with nothing to say so.
  Anything in the part that is locked refuses the whole flip. Any other feature still flips alone.
- **Moving and turning follow the same rule** (Q30): dragging an outline, turning it with Rotate, or
  typing its X, Y or Turn takes the whole piece, hidden features included, and a dragged piece never
  snaps to its own slots. Rotate takes a part picked by its heading as its piece. A typed corner
  reshapes the outline alone — a reshape is not a move. One helper, `pieceScope`, answers
  what every gesture moves.
- **A typed width or height keeps what is centred on the piece centred** (9.31), in Properties and on the
  board alike: both are `setShape`, and `keptCentred` is the one rule. Each direction by itself, and only
  where the outline's sides moved:
  - What had its middle on the outline's middle, within a storage quantum, has it on the new one: a fold,
    a divider, a cut-out, a hardware hole, a label, the line a row of holes follows. It is put on the new
    middle, not moved by half the difference, so rounding never builds up.
  - A drawn line that ran from edge to edge is stretched to the new edges, as Scale stretches it. What
    keeps its size under Scale, or was typed as a shape, is centred instead.
  - Everything else keeps its stored numbers. What is derived follows what it is built from.

  One step of undo, and no change to the file. As under Scale, a locked feature that would have to move
  refuses the whole size, and the field says which it is (`resizeRefusal`); one that would stay refuses nothing. A **turned** outline slides as it widens, because it turns about its own
  middle, so there both directions are followed. **Limit:** two holes placed evenly either side of the
  middle are not centred, neither being on it, and stay where they are; so do the halves of a fold drawn either
  side of a slot. Scale the piece instead, or draw the second as the first's mirror across the fold.
- **Scaling follows it too, and keeps what is made to a size** (Q31). Scaling an outline, or a part
  picked by its heading, scales the whole piece about the outline's centre, hidden features
  included, refused whole as any gesture is (`scaleRefusal`, lock first). Positions scale; sizes
  made for something do not. `keepsItsSize` decides, and what it keeps is only moved — its centre
  taken where the scale sends it, and turned over in place if the scale turns the piece over:

  | Kind | Under a piece's scale | Why |
  |---|---|---|
  | Hardware hole | Keeps its diameter; one placed from an edge keeps its distances too | A 4 mm punch makes a 4 mm hole; a drawn or frozen one too |
  | Text label | Keeps its text size; its box's centre moves | It prints at the size it was set |
  | Marking with purpose *logo* | Keeps its size; its centre moves | It locates a stamp of a fixed size |
  | Cut-out typed as a shape (rectangle, circle) | Keeps its width, height, corners or radius | Made for something — a card slot for an 86 × 54 card, a hole for a snap's post |
  | Cut-out drawn as a path | Scales | It has no size of its own to keep; *Convert to path* is how a typed one joins it |
  | Outline, stitch line drawn by hand, fold line, other marking line | Scales, a rounded corner keeping its radius when one way is stretched more | The piece's own drawing; a rounding is made to a size, as a rectangle's is |
  | Stitch line, hole set, allowance (derived) | Re-derive from the scaled outline | The margin and the iron's pitch are parameters no scale touches |
  | Row of holes | Re-derives along its scaled line, at the same pitch and diameter | Its line is drawing; its holes are a punch and a spacing |
  | Counterpart | Follows its original, its axis carried by the scale | It owns only its placement |
  | Dimension | Re-reads its ends | It has no geometry of its own |

  So a round hole stays round under a stretch, and a label is not refused as it would be stretched
  alone. What stretching still refuses is what the piece's own drawing cannot take: a turned outline
  would shear (`WOULD_SHEAR`), a round outline would become an ellipse, and turning a piece over by
  scaling it through itself reads its labels backwards. Anything else selected scales alone, as it
  always has — a rivet hole picked by itself grows. A typed width is no scale: see the rule above.
  A captured or fold-tracked mirror across a diagonal also refuses a stretch when carrying its axis
  would need a shear (`MIRROR_WOULD_SCALE`). Scale the whole piece evenly instead. Refusal checks the
  same carried reflection that the command stores, so the source can never move while its captured
  axis silently stays behind.
- **A gesture part of the selection refuses is refused whole** (Q30), as a lock already was, and
  `transformRefusal` says why, lock first. It used to move what it could: a piece stretched with its
  rivets selected left them behind.
- **A label refuses to be mirrored**, with `TEXT_WOULD_READ_BACKWARDS`: a mirror is a similarity, so
  without refusing it the words would come out rotated rather than reflected. In a flipped piece it
  goes to its mirrored place instead: its text box onto the mirror of its box, turned rather than
  mirrored, so it still reads forwards and a label along an edge still faces out.
- **A counterpart owns its placement and nothing else** (built 4.8a,
  [design](superpowers/specs/2026-09-17-mirror-design.md)). The axis and glide are its own; the path,
  the holes, the anchors, the kind and the role all come from its original. A gesture the placement
  can absorb is absorbed — moved alone the axis takes it, moved *with* its source the axis travels
  too, so a pair drags rigidly instead of sliding apart — and a gesture it cannot is refused with a
  reason. Since a glide reflection composed with any isometry is another glide reflection, the only
  thing that can fail is a scale, which is `MIRROR_WOULD_SCALE`.
- **The axis is absolute and does not track the source.** One that chased the source's bounding box
  would jump whenever the geometry changed, moving the counterpart by twice as much for reasons
  nobody could see. Fixed, the rule is one sentence — the counterpart is the original reflected in
  that line — which is also why moving the original moves the counterpart the *opposite* way. The
  panel says so rather than letting it be discovered.
- **A mirror axis is one of two things** (4.8b). `{ kind: 'line' }` is captured once and frozen;
  `{ kind: 'fold', foldId }` **tracks a fold line**, so moving the fold re-mirrors everything folded
  about it. The second makes a mirror the **first two-input derivation**: a *derives* edge to its
  source and a *references* edge to the fold, both walked by S2 and S3. It is not a constraint
  system — one derivation reads one referenced line at evaluation, nothing is bidirectional, and
  moving a counterpart does not move the fold.
- **A fold-tracked counterpart cannot be dragged.** It is placed by its fold, and the refusal names
  the fold and the source. This is the general rule's first instance: **dragging a derived, linked
  result must not silently break or half-alter the relationship.** Absorbing the drag would slide
  one half of a folded piece along its spine; detaching from the fold would break the link the maker
  asked for (X3). Deleting the fold is the deliberate way out, and it offers to **freeze the axis** —
  capturing the line the fold was on, so the counterpart keeps its shape and its source. Deleting the
  source in the same step leaves nothing to mirror, so the counterpart is then frozen as drawn
  geometry like any direct dependent. One function decides both what the delete dialog offers and
  what the command does (4.13).
- **An outline cannot be mirrored across a fold into its own part** (S5): a piece of leather has one
  edge, and completing a contour from half of one needs a boolean union this project has
  deliberately not bought ([ADR 0008](adr/0008-no-clipper-binding.md)). Refused before the gesture,
  with a message naming both real alternatives — draw the whole outline, or mirror the part to make
  a second piece. Fold symmetry is for what is **inside** a piece: slots, stitching, hardware.
- **`Part.quantity` must never stand in for a mirrored pair.** It means "cut this many of this
  shape", and a left and a right are two *different* shapes — cutting two of one would give the maker
  two left gussets. A mirrored part is a separate part with `quantity: 1` — or, when one template
  is cut both ways, the same part marked `mirroredPair` (Q21, even quantities only): half are cut
  with the template turned over, and every caption says so (`turnedOver`). The flag, never the
  count, says it is a pair.
- **A piece's grain is the piece's, not a feature's** (9.22, E5). `Part.grainDeg`, in degrees in the
  piece's own frame folded onto `[0, 180)`, absent when not said. `grainMark` places its arrow at the
  outline's centre of area (`PathOps.centreOfArea`), or, when that is off the leather — a U, or a
  cut-out over the middle — at the middle of the widest stretch of leather at that height. Where the
  centre is on the leather but too near an edge for the arrow to be read, as on a curved strip, it moves
  to the middle of the leather across it (9.31). Where a
  fold runs along the arrow there, each would hide the other, so it sits in the middle of the wider
  side of the fold instead. Where a hardware hole or a row's hole is punched on it, or stitching that
  does not follow an edge crosses it (a pocket's divider), it slides along
  the grain to the middle of the longest stretch clear of them, and stays where it was
  if none is (9.31). It is drawn in the marking role and never cut. A gesture that turns, flips or stretches the whole piece
  turns its grain the way it turns the outline, and the sheet plan's quarter turn turns the arrow's
  paths with the rest of the piece.
- **`Mirror ↔` and `Mirror ↕` are a placement, not a symmetry constraint.** They capture an axis from
  the selection's world-aligned bounding box **at the moment they are used**, and that axis then stays
  where it was put. So changing the original afterwards changes the gap between the pair, and growing
  it far enough makes the two **overlap**. That is intentional and is pinned by a test: an axis that
  tracked the original would be less predictable, not more, because it would move whenever the
  geometry did. What these two gestures promise is "a counterpart of this piece, here" — never "these
  two stay symmetric forever". **Persistent symmetry is mirror-across-fold (4.8b)**, where the axis is
  a fold line the maker drew and can see, rather than a measurement of a shape that keeps changing.
- **Anchors map by doing nothing.** The image path's vertices are the source's reflected in the same
  order, so the arc-length parameterisation is identical and an anchor at *s* is still at *s*; none
  goes missing, because a reflection loses nothing (ADR 0010).
- **A mirrored hole set gets its holes from its source's**, not from redistributing along the
  mirrored line. Two panels sewn together must have the same hole count, and a reflection cannot
  produce a different one — which is why `evaluate` has a second place that produces a `holes` field
  and deliberately so.

### 4.8 Converting a shape to a drawn path — built 3.12

X9 refuses a transform a shape's parameters cannot say — a circle squashed, an arc stretched, a
turned rectangle sheared. *Edit as path* is the way past it that the maker asks for:
`convertToPath(id)` replaces a `shape` source with a `path` source holding exactly `pathForShape`'s
output. Nothing is drawn differently, and nothing is detached (X3):

- the feature keeps its id, name, kind and role, so every derivation and reference to it stays;
- the path is the one evaluation already built, so its corners are the same corners — a rectangle's
  four anchors keep their indices (§4.6), and a dimension to one reads the same number;
- except where a rounding uses up a side: a rectangle rounded to a circle or a strap, or across a
  whole side, still has four corners (§4.6), but the drawn path has only those its path shows. Each
  corner is followed to the drawn corner at the same distance along the same path and renumbered,
  and a run, dimension or hole placed from an edge on one the path does not show refuses the
  conversion (`CORNER_IN_USE`), as a point edit that takes a corner away does;
- every dependent resolves exactly as it did, holes and failures alike.

What goes is the parameters: the panel offers points rather than a radius or a width, and the
feature now transforms as drawn geometry does (`geometry.md` §4.2 rule 2). So a squashed circle is
made of cubics, which an offset follows through arcs fitted to them (9.19, `geometry.md` §6.2): a
stitch line round a converted, squashed circle is within 0.005 mm of the true inset, and one deeper
than the oval's tightest bend reports `OFFSET_COLLAPSED`.

Offered for `circle`, `arc` and `rect`, whatever the feature. Refused, with the reason under the
button (`convertToPathRefusal`): a locked feature (S7); a hardware hole (`HOLE_STAYS_ROUND`), because
a punch is round and the panel sizes it by diameter — an oval opening is a cut-out; and anything
that is not a shape (`NOT_A_SHAPE`); and a corner in use that the drawn path would not have
(`CORNER_IN_USE`). One undo step (`convert-to-path`) brings the shape back. No
format change: a drawn path was already stored, exactly (`file-format.md` §3.2).

Unlike a **freeze** (§4.5), which a delete offers for a derived feature whose source is going, this
is asked for, on a root, and the feature keeps everything that follows it.

## 5. Layer roles — built

Fixed by the domain, not managed by the user. Each feature kind maps to exactly one role, and the
role drives three tables.

| Role | Feature kinds | Screen style | Export layer | In cut export? |
|---|---|---|---|---|
| `cut` | `CutContour` | solid | `cut` | yes |
| `stitch` | `StitchLine` | dashed, blue | `stitch` | no |
| `stitch-holes` | `StitchHoleSet` | dots on screen; true-size marks on paper | `stitch-holes` | optional |
| `fold` | `FoldLine` | dash-dot, green | `fold` | no |
| `mark` | `MarkingLine` | solid, light grey | `mark` | no |
| `hardware` | `HardwareHole`, `HoleRow` | circle at true size, purple | `hardware` | yes |
| `annotation` | `Measurement`, `TextLabel` | grey, thin | `annotation` | no |

Export presets are role sets (built, 6.4; [printing §10](printing.md)): **template print** (everything), **laser or CNC cut** (`cut` and
`hardware`, plus `stitch-holes` if lasered), **stitch guide** (`stitch` and `stitch-holes`).

Users toggle individual features' visibility; they never manage a layer stack.

## 6. Stitch hole distribution — the craft detail

The geometry layer distributes points along a path ([geometry.md](geometry.md) §9). The domain
decides *what the runs are*.

### 6.1 Corner policy — built

- **`continuous`** treats the whole path as one run. Right for shapes made of generous radii.
- **`hole-at-corner`** splits the line at every anchor and distributes each run independently, so a
  hole lands exactly on every corner. The shared hole where two runs meet is emitted once. Each run
  reports its own spacing, and its own count: every hole on it, the corner holes at both its ends
  included — what a maker counts along that edge (U.17). A corner hole is on two runs, so the runs
  of a set add up to its count plus one per shared corner: the sample's outer reads 24 · 51 · 24 ·
  51 round 146 holes.

**Later:** a configurable corner-angle threshold, and a radius-aware policy that flows round a large
radius but puts a hole on a tight one. It should become the default once real projects show where
the threshold belongs.

### 6.2 Iron presets

Application configuration, not document data: the **pitch value** is what a hole set stores, so a
file opens identically on a machine that has never heard of the author's irons. SPI is shown as a
hint; the model never stores inches.

### 6.3 What the report must surface

- Hole count per run and in total.
- Achieved spacing per run and overall, beside the nominal pitch.
- **Two levels of deviation** (DR4). Info above 5 %: the seam is visibly uneven. Warning above 25 %:
  holes crowd and can tear out between each other. Both are advice; the geometry is exactly what was
  asked for.
- Total stitch line length, for estimating thread (roughly 4–5 × the seam length; roadmap 9.12
  settles the formula, which printing.md §12 gives as 4×).

## 7. Assembly and seams — built, 9.6a–b, marks 9.13

A seam is an explicit relationship between two stitch hole sets, including mirrored sets and two
stretches of the same piece. It lives in the optional project-level `seams` array. Nothing is
inferred from where pieces sit on the board.

```ts
interface Seam {
  readonly id: SeamId;
  readonly a: SeamSide;
  readonly b: SeamSide;
  readonly marks?: SeamMarks;          // 9.13, format 13
  readonly gusset?: SeamGusset;        // 9.1c, format 20
}
interface SeamGusset {
  readonly side: 'a' | 'b';
  readonly joint?: 'turned' | 'on-panel' | 'round-panel';
  readonly fit?: 'start' | 'end';
}
type SeamMarks = { readonly kind: 'ends' } | { readonly kind: 'every'; readonly n: number };
type SeamAnchor = number | 'start' | 'end';
interface SeamSide {
  readonly holeSetId: FeatureId;
  readonly stretch:
    | { readonly kind: 'whole' }
    | { readonly kind: 'between'; readonly fromAnchor: SeamAnchor; readonly toAnchor: SeamAnchor }
    | { readonly kind: 'from'; readonly anchor: SeamAnchor; readonly toward: 'next' | 'previous' };
}
```

A `between` stretch walks from its first anchor to its second along the line; the same anchor
twice names a whole closed loop, counted once. A `from` stretch takes its partner's length in the
chosen direction. At least one side must define a length (`between` or `whole`). The stretch
belongs to the seam, not `Run`.
`resolveSeam` returns the length and holes of each stretch, ordered from its first hole with each
hole's travelled distance. It reads the distributor's `StitchHole.alongMm`, never a projection of
the hole onto geometry. Shared corner holes belong to both adjoining stretches and are punched
once. Distances and resolved stretches are derived, never stored.

A side naming a different feature kind and a pair with no fixed length are refused by commands
and the loader. An out-of-range anchor refuses rather than re-targeting a neighbouring corner;
an anchor evaluation has swallowed is still missing. A missing or failed hole set is an outcome,
`SEAM_SIDE_MISSING`, and a following stretch longer than its available line is
`SEAM_RUNS_OFF_THE_LINE`. A seam whose two sides walk the same holes of one hole set is
`SEAM_JOINS_ITSELF`, listed rather than refused, so a file holding one still opens and an edit
never bounces on it; and one with no hole on either side is `SEAM_PAIRS_NO_HOLES`, never a match
of 0 and 0. Missing sides deliberately load: 1.6 preserves the unknown seam metadata
but may delete its source. Seams kept format 12 (file-format §4.5 rule 3, approved D2); their marks
print, and arrived with format 13.

`addSeam` adds, `setSeam` edits and `removeSeam` unsews a relationship in one undo step. Editing
preserves unknown metadata at every level. `planDelete` lists seams through their hole-set
references; deleting a source requires the same explicit resolution as feature dependents.
Deleting either hole set removes the seam, and undo restores both. Freezing an outline's stitch
line keeps the seam when both hole sets survive, and the corners it is sewn between (§4.6). Duplicating or mirroring a piece keeps existing
seams and creates none: a copy has no sewn partner until the maker declares one.

Point edits and conversion to drawn paths renumber seam anchors through the existing corner
mapping, including anchors on derived hole sets. Taking an attached corner away refuses the edit.
Unchanged seams reuse their resolution while both hole sets, paths, holes and anchors are
identical; changes to either side re-evaluate it. Problem identity includes the seam id.

**Alignment marks (9.13).** A seam may ask for marks at its paired holes, counted from the first
pair as the walk counts them: `ends` is the first and the last pair, `every` is pairs *n*, 2*n*,
3*n*… (`markedPairs`). `alignmentMarks(resolved)` gives each mark's piece, hole set, pair, the
hole's centre and a unit normal into the leather — onto the material, then away from the nearer
edge (`materialOf`, `distanceToEdge`). Nothing about a mark is stored but which pairs: it follows
its holes when either piece changes, a seam that does not resolve marks nothing, a hidden hole
set's marks are hidden with it, and unsewing the seam takes them (ADR 0009). A count mismatch
still marks the pairs it has. The tick drawn there is the theme's (`ALIGNMENT_MARK`, 3.5 mm
starting 1 mm from the hole centre) in the `mark` role, on the board, the Sheets view, the PDF,
the SVG and the DXF alike — never a notch in the cut edge, and not the paper's registration
crosses. Marks print, so they bumped the format to 13 (file-format §4.1e). `setSeam` replaces
them with the edit's: an edit without marks unmarks the seam.

**A gusset (9.1c).** `gusset` says that one side is a strip bent round the other piece, and how the two
are joined; neither is guessed from what is drawn. `gussetReading` gives the length along the
stitching that the strip needs, the length it has and the difference, or the one thing it needs first
([geometry.md](geometry.md) §9b). `fit` makes the strip's outline that long (§4.2) and names the end
of its stretch that moves. None of the lengths is stored. `setSeam` keeps what is said, unless the
side it was said of becomes another piece; unsewing takes the fit off, and is refused while the
gusset's outline is locked, whose length it would change.

**Open-line endpoints (D17, approved).** A seam reference is an existing corner index, or
`'start'` / `'end'` for the geometric boundaries of an open stitch line. It follows the current
line boundary through edits, independently of the first and last distributed holes and their
offsets. Endpoint references add no corner slots, and numeric corners keep their existing
indices. Mirrored paths retain their source order, so start and end follow their images.
Closed lines have no endpoint references: commands and the loader refuse them with
`ANCHOR_MISSING`. Rebinding a hole set or changing a derived run cannot invalidate an existing
seam reference; the shared refusal query guards the command and the source picker. Empty open
lines resolve to zero-length stretches with no holes.

**Closed whole stretches (D18, approved).** `whole` walks a closed stitch line once from its
existing path start, including circles with no corner anchors. It adds no corner slots and does
not change `Run`. Whole stretches on open lines are refused as `SEAM_REQUIRES_CLOSED_LINE`.

**Pairing (DR7).** `seamVerdict` pairs holes in walked order and compares their travelled distances
from the first hole. Different counts are an error; otherwise a maximum drift above
`SEAM_DRIFT_LIMIT_MM` (0.5 mm, D4) is a warning. A gusset joined edge to edge runs further than its
panel round a corner, so each of its holes is compared with where its panel's hole puts it. The limit uses the shared length epsilon. Smaller
drift is information shown in Properties and the selection bar, without a Problems row. The
one-based worst pair is null when there are no pairs. Diagnostics carry both pieces, stretches,
counts and lengths, drift and worst pair; navigation frames both pieces. Verdicts and diagnostics
reuse unchanged seam inputs. Renaming a piece refreshes its diagnostic names.

*Sew together…* opens an inline preview transaction in Properties for one or two selected hole
sets. A chooser permits same-piece folds or replacing a missing partner. Cancel, undo, reset or
an outside command abandons the preview; Sew or Save seam commits one step. Edit and Unsew are
available for existing seams, including orphaned seams. Board highlights and paired-hole numbers
are screen feedback only. The manufacturing design, worked examples and checks are in the
[seams spec](superpowers/specs/2026-11-03-seams-and-manufacturing-design.md).

## 8. Invariants and diagnostics

[ADR 0013](adr/0013-invariants-are-enforced-rules-are-reported.md). Everything the feature set keeps
true, in one place. Each entry says what enforces it and the slice it lands in.

### 8.1 Three categories

- **Structural invariants** are never violated. Commands refuse with a reason, through a pure query
  sharing the command's check, and the loader refuses files. They never appear as diagnostics.
- **Evaluation outcomes** are how a feature fails to resolve. Each is typed, and each is a
  diagnostic.
- **Design rules** are legal states that are probably wrong for leather. `validate(resolved)` reports
  them, and never blocks editing.

### 8.2 Structural invariants

| Id | Invariant | Enforced by | Lands in |
|---|---|---|---|
| S1 | Feature and part ids are unique | Loader; id generation | built |
| S2 | Every reference resolves to an existing feature | Commands (ADR 0009); loader | 4.2b; **references** edge 4.8b, measurements 4.10a |
| S3 | The reference graph is acyclic | Commands; loader | built for derivations; **references** built 4.8b, over both edges |
| S4 | Every derivation appears in the compatibility table (§4.2) | Commands; loader | 4.2b |
| S5 | A part has at most one outer contour | Commands; loader | built 4.3a |
| S6 | Outer contours and cut-outs enclose an area | Drawing modes; loader | built 4.3a |
| S7 | A locked feature changes only by being unlocked | Commands | built 4.3b |
| S8 | Derived geometry is never persisted | File format | built |
| S9 | Nothing addresses geometry by segment index | Model types | built for runs; 4.10 |
| S10 | Quantities, distances, pitches and text sizes are positive | Schema; commands | built; extended per slice |
| S11 | A seam names stitching and at least one side defines its length | Seam commands; loader | built 9.6a |

### 8.3 Evaluation outcomes

| Id | Invariant | Lands in |
|---|---|---|
| E1 | Every feature resolves or fails with a typed failure | built, 4.12a |
| E2 | Nothing is silently dropped from what is drawn or printed: not a piece of a split offset, not an unrenderable character | 4.12a for offsets; text 4.11 |
| E3 | A failure is reported once, at its root; dependents report `SOURCE_FAILED` | built, typed 4.12a |
| E4 | A missing anchor fails; it never re-targets | built for runs, 4.12a; through derivations 4.4b; edges 9.24a |

### 8.4 Design rules

| Id | The domain invariant a rule protects |
|---|---|
| DR1 | A part is a piece of leather with one edge |
| DR2 | Everything in a part lies on its material: inside the outline, outside every cut-out |
| DR3 | A cut path is unambiguous |
| DR4 | Stitching is regular enough to sew |
| DR5 | Printed text is legible |
| DR6 | A part disappears only when someone deletes it |
| DR7 | Sewn stretches have paired holes whose travelled distances stay within 0.5 mm |
| DR8 | A pocket holds what the maker says it is for |
| DR9 | What is drawn past a fold with an allowance, or on the end of a gusset that was fitted, is where the changed piece needs it |
| DR10 | A punched hole leaves the stitching and the folds whole, and its hardware lies clear of them |
| DR11 | Leather that goes round a ring or a buckle fits through it |

**Design rules are sampled, not proved** (4.3a). DR2's containment questions — is this line on the
leather, is this cut-out inside the part — are asked at a finite number of points along a path, not
solved. A path that leaves the material and returns between two samples is not reported. This is
deliberate: an exact answer needs path-against-path clipping, which [ADR 0008](adr/0008-no-clipper-binding.md)
declined, and a rule that exists to catch mistakes does not have to certify their absence. What
follows from it: a rule finding nothing is **not** a guarantee, nothing downstream may treat these
rules as a proof of validity, and a cut path or an export must never be gated on one of them. Hole
rules are exact — a hole is a point, and a point is either on the material or not. A point within
a storage quantum of an edge, the outline's or a cut-out's, is on it, and so on the leather (D29,
Q44), as a line's end is (Q2) and a hardware rim (Q33): `isOnMaterial` answers that for every rule,
so a stitch hole on the cut edge is `HOLE_TOO_CLOSE_TO_EDGE` at 0 mm whichever way the piece faces.

### 8.5 Interaction invariants

| Id | Invariant | Lands in |
|---|---|---|
| X1 | No command fails silently: every refusal has a reason, from the same check that refuses | 4.2b onward |
| X2 | No delete changes a feature the user did not name without showing it first | 4.2b |
| X3 | Derived features are never silently detached, converted or ignored | 4.2b, 4.8 |
| X4 | Selection chooses where something goes, never what is created | built 4.3a |
| X5 | Text that can reach paper is set in millimetres, in the vendored typeface, laid out once | built 4.11a |
| X6 | Text that restates a model value is generated, never stored | built 4.10a for dimensions |
| X7 | Every surface that shows a problem reads one diagnostic list | 4.12a |
| X8 | Defaults come from settings, never from constants in a component: the maker's (My tools, U.13) where the app makes something, the project's when no maker's value is passed | built 4.3a; the maker's in U.13 |
| X9 | A transform never silently demotes a shape's representation | built 3.7; explained through the channel 4.12a; the asked-for way past it 3.12 (§4.8) |
| X10 | A refusal keeps the user's work where it can still be corrected | built 4.3a for drawing |

**S7 — what the lock protects** (built 4.3b). Before it, `locked` was a *pick lock* and nothing
else: `hitTest` and `snap` skipped a locked feature and every command still edited and deleted it
(defect D8). That was worse than no lock, because the one thing it did was take the feature off the
canvas — so a locked outline could not be selected in order to be unlocked. The parts panel is the
way back, which is why the two arrived together.

The lock covers **geometry and structure**: moving, transforming, reshaping, renaming,
re-parameterising, re-pointing a derivation, and deleting — directly, as part of a part, or as the
cascade behind someone else's delete. It does **not** cover visibility. Read strictly S7 would
include hiding, but that is the wrong answer on a workbench: you lock the outline so you cannot
nudge it, and you still want to hide it to see what is underneath. Lock protects the piece, not the
view. A locked feature is also still selectable in the parts panel, and its dependents still follow
it — it simply cannot change itself.

Enforced by refusing inside `mapFeature` **by default**, rather than by a check each command
remembers to write. The two commands that may touch a locked feature — hiding it
and unlocking it — set its flag without going through `mapFeature` (8.8). Same reasoning
as 4.3a's draw commit boundary: an invariant every caller has to remember is one that eventually
gets forgotten.

**X10 — a refusal is "not yet", not "gone"** (4.3a). Where a rejected operation has a plausible
correction, the work stays put and the reason is shown beside it; the user decides whether to fix it
or abandon it. Where there is no correction to make, the work goes and the reason still stays.

The case that named the rule: an open polyline in Outline mode. It is genuinely refused — an outline
has to enclose something (S6) — but the correction is one more click, so the run stays live, keeps
its rubber band, and can be extended, closed, backspaced or escaped. Discarding eleven points around
a gusset and leaving a sentence in the status bar is a correct refusal delivered as a punishment. By
contrast the Line tool finishes itself at two points and can never close, so holding its points would
trap the user in a refusal they cannot answer: there the points go and only the reason is kept.

Both halves are the same rule as X1 — the reason always survives — with the user's work added to it.
A tool that cannot say which case it is in should keep the work.

### 8.6 Diagnostics

Built in 4.12a as four separated layers — identity, information, presentation, surfaces. The design
is [the slice spec](superpowers/specs/2026-09-15-diagnostic-channel-design.md); the shapes are:

```ts
type Problem = { code: ProblemCode; facts: ProblemFacts[code] };   // facts, never a sentence

interface Diagnostic {                // a problem found in the design, placed
  problem: Problem;
  severity: 'error' | 'warning' | 'info';
  partId: PartId;
  featureId?: FeatureId;              // absent for a problem with the part itself
  related: readonly FeatureId[];      // a failed source or the other sewn side
  location?: ProblemLocation;         // points, or the geometry the problem is about
}

function diagnose(project: Project): readonly Diagnostic[];   // the one list (X7)
```

The words for a problem are not the domain's: the app puts a code and its facts into the interface's
language, from one catalogue (`renderer/src/problemText.ts`, ADR 0018).

For every listed `outcome` or `rule`, that catalogue returns a `why` (including the occurrence's
facts) and a `fix`; the 9.15 audit requires both. The full message and the shared problem rows use
those same strings. This is interface wording, not another validation rule.

**A problem's identity is `problemKey(problem)`** (Q4): the code, the id of the feature or part it is
about, and, for a code that can occur twice on one subject, an id or parameter name that tells them
apart (`PARAMETER_INVALID` by parameter, `SOURCE_FAILED` by the source it follows, `OUTSIDE_PART` by
holes or line, what a cap hits from what its hole does, and so on). It holds no coordinate, measured value, name or list position, so it
survives moving, resizing, renaming and unrelated edits; the panel keys its rows by it and 9.16
stores it, with the warning's cause, for an accepted warning. Limit: `ANCHOR_MISSING` is told apart by the anchor's index.

**Refusals are problems too**, with the same codes and catalogue, but they are never diagnostics:
they are refused at the gesture or by the loader, so they never exist in a document to be listed.
The audit test (below) holds this table to the registry in both directions, which is why it is a
table and no longer a sentence — the sentence had gone four slices out of date.

| Code | Category | Protects | Refused by |
|---|---|---|---|
| `DUPLICATE_ID` | structural | S1 | Loader; seam commands |
| `SEAM_NOT_A_HOLE_SET` | structural | S11 | Seam commands; loader |
| `SEAM_HAS_NO_LENGTH` | structural | S11 | Seam commands; loader |
| `SEAM_REQUIRES_CLOSED_LINE` | structural | S11 | Seam commands; loader |
| `SOURCE_MISSING` | structural | S2 | Commands; loader |
| `MIRROR_FOLD_MISSING` | structural | S2 | Commands; loader; evaluation |
| `MEASURE_REF_MISSING` | structural | S2 | Commands; loader; evaluation |
| `FOLLOWS_ITSELF` | structural | S3 | Commands; loader |
| `WOULD_LOOP` | structural | S3 | Commands, over both edge kinds |
| `CYCLE` | structural | S3 | Loader |
| `DERIVATION_INCOMPATIBLE` | structural | S4 | Commands; loader |
| `PART_ALREADY_HAS_OUTER` | structural | S5 | Commands; loader |
| `MIRROR_OUTLINE_ACROSS_FOLD` | structural | S5 | Commands |
| `FOLLOWS_ANOTHER_PART` | structural | S4 | Commands; not the loader, so a file from before the rule opens |
| `CONTOUR_NOT_CLOSED` | structural | S6 | Drawing modes; loader |
| `FEATURE_LOCKED` | structural | S7 | Commands |
| `FEATURE_MISSING` | interaction | X1 | Commands |
| `NOT_DERIVED` | interaction | X1 | Commands |
| `NOT_A_DRAWN_PATH` | interaction | X1 | Point-editing commands |
| `NOT_A_SHAPE` | interaction | X1 | *Edit as path* (3.12) |
| `HOLE_STAYS_ROUND` | interaction | X1 | *Edit as path* (3.12) |
| `NO_STRAIGHT_EDGE` | interaction | X1 | *Keep from an edge*; *Follows*, for a hole kept from one (9.24b) |
| `PLACED_BY_ORIGINAL` | interaction | X1 | *Keep from an edge*, on a mirrored hole (9.24b) |
| `FOLD_ALLOWANCE_REFUSED` | interaction | X1 | *Add allowance* (9.1b) |
| `FOLD_ALLOWANCE_APPLIED` | interaction | X1 | Point-editing commands; Scale (9.1b) |
| `GUSSET_FIT_REFUSED` | interaction | X1 | *Fit gusset* (9.1c) |
| `GUSSET_FITTED` | interaction | X1 | Point-editing commands; Scale (9.1c) |
| `POINT_EDIT_DEGENERATE` | interaction | X1 | Point-editing commands |
| `ROUNDING_DOES_NOT_FIT` | interaction | X1 | Point-editing commands |
| `NOT_A_ROUNDED_CORNER` | interaction | X1 | Point-editing commands |
| `FIX_NO_LONGER_APPLIES` | interaction | X1 | A fix offered for a problem (9.17) |
| `CORNER_IN_USE` | interaction | X3 | Point-editing commands |
| `EDGE_IN_USE` | interaction | X3 | Point-editing commands (9.24a) |
| `DERIVED_MOVED_ALONE` | interaction | X3 | Commands |
| `MIRROR_WOULD_SCALE` | interaction | X3 | Commands |
| `MIRROR_PLACED_BY_FOLD` | interaction | X3 | Commands |
| `MIRROR_NO_AXIS` | interaction | X3 | Commands |
| `DIMENSION_NOT_MIRRORED` | interaction | X3 | Commands |
| `MEASURE_NEEDS_ANCHOR` | interaction | X3 | The measure tool |
| `MEASURE_ACROSS_PARTS` | interaction | X3 | Commands; the measure tool |
| `NO_TARGET_PART` | interaction | X4 | Drawing modes |
| `TARGET_SPANS_PARTS` | interaction | X4 | Drawing modes |
| `HARDWARE_NOT_SIZED` | interaction | X1 | The hardware tool |
| `TRANSFORM_FLATTENS` | interaction | X9 | Transform tools |
| `WOULD_BECOME_ELLIPSE` | interaction | X9 | Transform tools |
| `WOULD_SHEAR` | interaction | X9 | Transform tools |
| `TEXT_WOULD_DISTORT` | interaction | X9 | Transform tools |
| `TEXT_WOULD_READ_BACKWARDS` | interaction | X9 | Transform tools |

The diagnostics themselves:

| Code | Severity | Category | Protects | Lands in |
|---|---|---|---|---|
| `PARAMETER_INVALID` | error | outcome | E1 | built 4.12a |
| `OFFSET_COLLAPSED` | error | outcome | E1 | built 4.12a |
| `GEOMETRY_FAILED` | error | outcome | E1 | built 4.12a — the fallback for a geometry throw the domain has no specific check for yet |
| `OFFSET_SPLIT` | warning | outcome | E2 | built 4.12a; unreachable until Tier 2 offsetting |
| `SOURCE_FAILED` | error | outcome | E3 | built 4.12a |
| `SEAM_SIDE_MISSING` | error | outcome | E3 | built 9.6a |
| `SEAM_RUNS_OFF_THE_LINE` | error | outcome | E4 | built 9.6a |
| `SEAM_HOLE_COUNT_MISMATCH` | error | rule | DR7 | built 9.6b |
| `SEAM_HOLES_DRIFT` | warning (above 0.5 mm) | rule | DR7 | built 9.6b |
| `SEAM_JOINS_ITSELF` | error | rule | DR7 | built QA5 — both sides walk the same holes of one hole set, so nothing pairs; a fold sews two other stretches of it |
| `SEAM_PAIRS_NO_HOLES` | error | rule | DR7 | built in 1.8's QA — neither side has a hole on its stretch, so nothing is sewn |
| `FOLD_NOT_STRAIGHT` | error | outcome | E1 | built 4.8b — a mirror can only be folded about a straight line |
| `FOLD_ALLOWANCE_NOT_APPLIED` | error | outcome | E1 | built 9.1b — an outline its fold's allowance cannot open, with the reason |
| `GUSSET_NOT_FITTED` | error | outcome | E1 | built 9.1c — a gusset's outline its seam's length cannot fit, with the reason |
| `ANCHOR_MISSING` | error | outcome | E4 | built 4.12a for runs; through derivations 4.4b |
| `HOLE_NOT_PLACED` | error | outcome | E4 | built 9.24a — a hole placed from an edge that is gone or not straight, with the reason |
| `TEXT_GLYPH_MISSING` | warning | outcome | E2 | built 4.11a for part names; labels 4.11b |
| `CONTOUR_SELF_INTERSECTS` | error | rule | DR3 | built 4.12a |
| `CONTOUR_HAS_NO_AREA` | error (a cut outline no wider than 1e-7 mm on average, twice its area over its length, and not crossing itself) | rule | DR3 | built QA4 — a piece scaled to nothing, or flattened onto a line |
| `OUTSIDE_PART` | error for stitch and hardware holes, warning for lines | rule | DR2 | built 4.3a; a hardware hole by its rim, Q33; a row's holes by theirs, 4.14; a stitch hole whose iron is said by its tooth's outline, Q46 (its clearance stays from the point); `atEnds` when only an open set's end holes, Q47 |
| `HOLE_TOO_CLOSE_TO_EDGE` | warning (under 1.5 mm, from a stitch hole's point or a hardware or row hole's rim) | rule | DR2 | built 4.3a; the rim, Q33; a stitch hole on the edge, at 0 mm, Q44; `atEnds` when only an open set's end holes, Q47 |
| `CUT_OUT_OUTSIDE_PART` | error | rule | DR2 | built 4.3a |
| `HOLES_OVERLAP` | warning (a row's neighbouring holes no more than a diameter apart) | rule | DR3 | built 4.14 |
| `PART_HAS_NO_OUTER_CONTOUR` | error | rule | DR1 | built 4.3a |
| `HOLE_SPACING_UNEVEN` | info (runs differing by above 5 % of the pitch) | rule | DR4 | built 4.12a |
| `HOLE_SPACING_DEVIATION` | warning (above 25 % from the iron) | rule | DR4 | built 4.12a |
| `HOLE_COUNT_TOO_LOW` | warning (under 2 in a set) | rule | DR4 | built 4.12a — counted per set, because with a hole at every corner a short run legitimately contributes one |
| `TEXT_TOO_SMALL_TO_PRINT` | warning (capital height under 1.5 mm, from the vendored font's metrics at the label's em size) | rule | DR5 | built Q34 |
| `EMPTY_PART` | info | rule | DR6 | built 4.12a (parts are kept since 4.2b) |
| `POCKET_TOO_NARROW` | warning (width between stitch lines under the content's width plus the ease) | rule | DR8 | built 9.14b |
| `POCKET_TOO_SHALLOW` | warning (with *Holds it fully*: depth below the opening under the content's height; no ease, D22) | rule | DR8 | built 9.14b |
| `POCKET_NOT_MEASURABLE` | warning (a requirement on stitching with no pocket reading, or held fully with no opening found) | rule | DR8 | built 9.14b |
| `DRAWN_BEYOND_FOLD` | warning (drawn past the fold, on the side its allowance moved out) | rule | DR9 | built 9.1b |
| `DRAWN_BEYOND_FIT` | warning (drawn on the end of a fitted gusset that moved) | rule | DR9 | built 9.1c |
| `HARDWARE_OVER_STITCHING` | warning (a hardware or row hole's rim over a stitch hole, or over the thread between two) | rule | DR10 | built 9.23a; a stitch hole by its point, or its tooth's outline where the iron is said; `by` the hole, or only its cap (9.23b) |
| `HARDWARE_ON_FOLD` | warning (a hardware or row hole's rim over a fold, where it resolves) | rule | DR10 | built 9.23a; `by` the hole, or only its cap (9.23b) |
| `HARDWARE_HOLES_MEET` | warning (two hardware or row holes nearer than their two radii) | rule | DR3 | built 9.23a; said once, on the later; a row's own neighbours are `HOLES_OVERLAP`; `by` the holes, or only a cap on either (9.23b) |
| `HARDWARE_OVERHANGS` | warning (a hole's hardware reaches past an edge its hole is clear of) | rule | DR2 | built 9.23b; says how far, to the storage quantum, with no margin asked; silent where the hole is `OUTSIDE_PART` |
| `STRAP_TOO_WIDE` | warning (the leather along a fold is wider than the ring or buckle the fold goes round) | rule | DR11 | built 9.39; read by `leatherAlongFold` (§3.4); level, to two storage quanta, is not too wide, and no ease is asked; silent where the width cannot be read |

**Retired** from the earlier list, because the states they described are now unrepresentable rather
than reportable: `PART_HAS_MULTIPLE_OUTER` (S5), `CONTOUR_NOT_CLOSED` (S6), `BROKEN_DERIVATION` (S2
for a deleted source, `SOURCE_FAILED` for a failed one). `HOLES_OUTSIDE_PART` became `OUTSIDE_PART`.
`OFFSET_UNSUPPORTED` (4.12a), raised for an offset of a curve, went in 9.19: a curve is offset
through arcs fitted to it, and one it cannot follow — bent tighter than the inset, or met at a corner
the inset would cut an arc against — is `OFFSET_COLLAPSED`, as any shape too small for its inset is.

Since 4.3a the first two exist as **refusal** codes rather than diagnostics — `PART_ALREADY_HAS_OUTER`
and `CONTOUR_NOT_CLOSED` — raised by the command and the loader that refuse them, never listed in the
panel.

`PARTS_OVERLAP_ON_SHEET`, once planned beside seams, is not a diagnostic: since 7.4a the sheet
plan places every piece itself, so two cannot overlap on a sheet.

**Not reported, and known** (the [Smart Features audit](smart-features.md) §7): two stitch holes
whose typed teeth meet (L2) — no rule reads one tooth against its neighbour's, as `HOLES_OVERLAP`
reads a row's holes, and no built-in iron's teeth can meet; and DR8's depth is read to the edge of
the piece the stitching is on (L1) and past a slit (D21's limit), so a pass is an upper bound.
Makers read both in [getting-started](getting-started.md#known-limitations).

**An audit test holds the catalogue to this section** (`problems/audit.test.ts`, 4.12a). It reads
the registry and the repository, so nothing in it depends on another test having run first:

- every invariant a code protects appears in §8's tables, and every invariant in those tables
  either has a code or is on `INVARIANTS_WITHOUT_A_CODE` with a reason it needs none;
- the two tables above match the registry both ways — category and protected invariant included —
  so a code added in code and not in prose fails, and so does the reverse;
- every code is named by a test that is not one of the catalogue's own, with the two unreachable
  ones exempted by name and by reason.

## 9. Templates

**Built (9.7, D5):** no library of its own. *Save piece as template…* saves the selected pieces as
an ordinary template, a project tagged `piece`, lifted by copy and paste's `copyPieces`, so nothing
in it points outside it; *Insert pieces from template…* pastes the pieces ticked from any template,
the maker's or built in, through `pastePieces`: new ids, internal references re-pointed as
duplicating re-points them (§4.7), seams between them kept, one undo step. A copy, with no live
link to the template. Copy and paste (8.8b) carries pieces the same way between open projects;
and a template to start a project from (9.18) is a whole project opened untitled, as the sample
is. `.lcpart` stays reserved (file-format §8).

**Exploring:** parameterised templates, whose named parameters (`cardWidth`, `stitchMargin`) are read
by shapes and derivations instead of literals. A named value that several shapes read is one step
from a solver's variable (§4, product-spec.md §6), so this waits until the library shows what makers
reuse.

**Not planned:** a template instance that live-updates when the library template changes.

## 10. What the MVP builds

| Concept | Status | Later |
|---|---|---|
| `CutContour`, `StitchLine`, `StitchHoleSet`, `FoldLine`, `MarkingLine`, `HardwareHole` | Built | |
| `HoleRow`, along a marking line | Built 4.14 | |
| Cut-outs, drawn stitch lines, drawing modes | Built: 4.3a, 4.9 | |
| `Measurement` (horizontal, vertical, aligned) | Built 4.10a | Radial, angular |
| `TextLabel`, generated captions | Built: 4.11a, 4.11b | |
| Sources: `path`, `shape`, `derived` · ops: `offset`, `stitch-holes`, `hole-row` | Built; `hole-row` 4.14 | |
| Op: `mirror`, by axis and across a fold | Built: 4.8a, 4.8b | Boolean (9.5) |
| Reference graph, explicit deletion, re-pointing | Built: 4.2b | References with 4.10 |
| Anchors through derivations | Built: 4.4b | Vertex ids before 3.9 |
| Evaluation with memoisation and per-feature failures | Built; typed 4.12a | |
| Layer roles and export presets | Built | |
| Corner policies `continuous` and `hole-at-corner` | Built | Radius-aware (*Also later*) |
| Validation, the §8.6 catalogue | Built: 4.12a–4.12; text size (Q34), seam pairing (9.6b), pocket requirements (9.14b) | |
| Templates as copies | Built 9.7, through templates and paste | Parameterised: *Exploring* |
| `Seam` and assembly | Model, checks, creation, editing and deletion (9.6a–b); alignment marks (9.13); fixes (9.17) | |
| The iron's tooth, a mirrored pair | Built: 9.26, Q21 | |
| Material thickness compensation | A fold's allowance as a reading (9.1a), applied to the outline (9.1b); a gusset's length along its seam, read and fitted (9.1c). None checked in leather | |
| Hardware library | A hole's hardware, by name and width (9.3a) | The maker's list, 9.3b |

### Stitch dimensions (9.14a)

`pocketSize` derives width between straight side stitch runs and depth from the endpoint chord
for an open U-shaped stitch path, independent of placement and path direction. Bottom corner
turns do not reduce the side width; rounded bottoms are supported. Ambiguous or degenerate
shapes return no measurement. No derived reading is saved. These dimensions describe stitching,
not the actual pocket opening or usable capacity; see the [manufacturing spec §7](superpowers/specs/2026-11-03-seams-and-manufacturing-design.md#7-pockets-that-hold-what-they-must-914).

### What a pocket holds (9.14b)

A `StitchLine` may carry `holds: PocketRequirement` — what the maker says its pocket is for: a
payment card (ID-1, 85.60 × 53.98 mm, `ID1_CARD`) or a typed width and height, an `easeMm`, and
`fully`. It is the maker's statement, stored as metadata on the stitching that makes the pocket;
DR8 checks it on every evaluation and stores nothing it finds.

- `POCKET_TOO_NARROW` when `pocketSize`'s width is under the content's width plus the ease.
- With `fully`, `POCKET_TOO_SHALLOW` when `pocketOpening`'s depth is under the content's height. The
  ease is not counted there (D22): it is the leather wrapping the content's faces, which costs
  width. Without `fully`, depth is not judged (D15).
- `POCKET_NOT_MEASURABLE` when there is a requirement and no reading to check it against: the
  stitching has no `pocketSize`, or, held fully, no opening is found. A requirement is never
  passed silently.

**The opening** (`pocketOpening`) is read from the leather, not assumed at the stitch ends:
from each stitch end, straight out of the pocket and square to the endpoint chord, to the part's
outline, and the lower of the two. It gives the depth below the opening and the opening's rise
above the stitch ends, so Properties can say what a reading measured to (Q49). The card holder's is 3 mm above its stitch ends, so 44.3487 mm
below it; the bifold's 4 mm, so 57 mm. A thumb scoop between the sides does not lower it; one that
reaches over a side does. Cut-outs are not read, so a pocket entered through a slit cut into the
piece reads its depth to the outer edge and overstates it (D21's limit). A stitch end off the
outline, or an outline that is not closed, finds none. Ease is the maker's (*Settings › My tools*, or typed), copied into each new
requirement and 0 when none is set; leather thickness is not counted.

## 11. Where the model is going

The model's share of [product-roadmap.md](product-roadmap.md): what its next layers need, and the
decisions still open. No schema is fixed here before its slice.

- **Between pieces (9.6).** §7's `Seam` is the first relationship that is not inside a part. Format
  12 is retained (approved D2); seams on open lines can name their endpoints (approved D17).
- **What the maker wants (9.14).** A requirement — "this pocket holds an ID-1 card" — is the maker's
  statement, stored as metadata on what it is about and checked by a design rule on every
  evaluation; nothing the rule computes is stored. Built in 9.14b on the open stitch line that
  forms the pocket, with the maker's ease, which starts not set, as the leather's thickness does
  (U.13). A general requirements engine is not planned.
- **Accepting a warning (9.16) — built.** Kept in the project as `acceptedWarnings`: each a
  problem's key (Q4) and what it was found from — DR8's requirement and ease, DR7's two sides'
  pitch and stretch, a punched hole's stored source and that of what it hits (9.23a), with the
  hardware's width where its cap is what hits (9.23b), a ring's inside width with what the leather
  along the fold is drawn from (9.39), otherwise the
  stored sources of its subject and of the piece's cut outlines, with all that these are read from: a
  mirrored piece's original, a fold mirrored about, what a fold's allowance or a gusset's fit is read
  from — never a measured fact (invariant 4), never words (ADR 0018). Each piece's points compare up
  to a translation of its own, and a mirror between two pieces up to both, so moving any piece keeps
  an acceptance and moving something on one does not (`domain/src/sameCause.ts`). **Turning** one
  does not keep it: a piece turned has its accepted warnings said again, as in 1.7 and 1.8, and
  turning a mirrored piece's original does that for the mirrored piece too.
  `diagnose` marks a warning `accepted` while both match, numbers to the storage quantum; it is
  listed and not counted (`countBySeverity`, `badgesOf`). Only a warning: an error is never
  accepted, whatever the file says (`domain/src/accepted.ts`).
- **Fixes (9.17).** A fix is an ordinary command made from a diagnostic, previewed through the
  store's `preview` and `rollback`, and applied as one undo step — never without the maker.
  Built in `document` (`fixes.ts`), so the domain goes on reporting facts (§8.6). One is offered
  only when it is the single plainly safe change and the evaluator shows it clears its problem and
  adds no warning or error. A fix whose problem has gone, or whose pattern changed since it was
  offered, is refused with `FIX_NO_LONGER_APPLIES` (X1).
- **Thickness (9.1).** It belongs to the part (E1), and a fold says what it folds round (§3.4), so its
  allowance is read (9.1a) and opens the outline as a derivation (9.1b, §4.2). A gusset's length is
  read along its seam and fitted the same way (9.1c). None of the three is checked in leather. A skive band's thickness left is not read at a fold yet.
- **Pieces placed as they are stacked** (*Exploring*). Each part placed where it sits in the
  assembled good, still flat, would let holes through several layers and hardware across them be
  checked. It would be the first per-part placement the model holds (§2), so it is weighed only
  after seams.

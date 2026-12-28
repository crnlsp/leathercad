# Geometry Engine

**Package:** `packages/geometry`
**Status:** Implemented in 1.0. Where the code and this document disagree, one of them is a bug:
fix it in the same change.
**Last updated:** 2026-11-13

---

## 1. Contract

`packages/geometry` is **pure**. It contains no state, no I/O, no randomness, no time, and — most
importantly — **no concept of a pixel, a screen, a colour, or a file format**. Every function takes
plain data and returns plain data.

It may import only `packages/core` (ids, result types, epsilons, assertions).

This is not stylistic. It is what makes the engine testable in milliseconds, property-testable at
scale, runnable from the CLI and CI, and swappable for a WASM implementation later.

**Units: every scalar is millimetres. Every angle is radians. The Y axis points up.**

## 2. Coordinate system

**Y-up, X-right, angles counter-clockwise from +X.**

This matches CAD convention, DXF, and PDF — the two output formats where precision matters most.
Canvas2D and SVG are Y-down, so the flip lives in exactly two places: the Canvas2D backend and the
SVG writer. Both have a regression test asserting that a point at y = +10 renders *above* one at
y = 0.

Do not add a second flip anywhere else. If something looks upside down, the bug is in one of those
two files.

## 3. Numeric strategy

The single largest source of subtle bugs in geometry code. Handled centrally.

### 3.1 The working range

Documents span 0.1 mm to 2 000 mm. IEEE-754 doubles carry ~15–16 significant decimal digits, so at
2 000 mm the absolute resolution is about 1e-13 mm. There is enormous headroom; the risk is not
precision loss but *inconsistent comparison*.

### 3.2 Epsilons

One module, `core/epsilon.ts`. Nothing defines its own, and an ESLint rule refuses a literal written
as `1e-9` anywhere outside `packages/core` and the tests. The few that are not tolerances — the arc
error coefficient, a finite-difference step, the smallest scale factor, a pick band — say so in the
disable comment where they stand.

```ts
export const EPS_POINT  = 1e-7;    // mm — two points are the same point
export const EPS_PARAM  = 1e-9;    // dimensionless — t along a segment
export const EPS_ANGLE  = 1e-9;    // radians
export const EPS_AREA   = 1e-12;   // mm²
export const EPS_LENGTH = 1e-7;    // mm — a segment shorter than this is degenerate
export const EPS_RATIO  = 1e-9;    // dimensionless — a matrix entry, a cosine, a count before rounding

export function approxEq(a: number, b: number, eps = EPS_POINT): boolean;
export function approxZero(a: number, eps = EPS_POINT): boolean;
```

`EPS_POINT` at 1e-7 mm (0.1 nanometre) sits far above floating-point noise and far below any
meaningful leather dimension, which is the property an epsilon needs.

Pick the one whose **unit** fits the quantity, not the one with the right value: a radius checked
against `EPS_ANGLE`, or a crossing judged in `t` while the ray that resolves it moves in
millimetres, is how Q38's bugs happened. The polynomial solvers' tolerances live there too
(`EPS_COEFFICIENT`, `EPS_NEWTON_SLOPE`, and three `EPS_REL_` values), and are the module's only
relative ones: rounding in a root grows with the coefficients it came from.

**Rule: no `===`, `<`, or `>` on floating-point quantities that could be equal.** Ordering
comparisons where equality is impossible are fine. An ESLint rule flags float equality in
`geometry` and `domain`.

### 3.3 Input quantisation

Every coordinate that enters the model from the user — typed, clicked, or snapped — is quantised to
a **1e-4 mm (0.1 µm) grid** before being stored:

```ts
export function quantise(v: number): number {
  return Math.round(v * 1e4) / 1e4;
}
```

This does three useful things at once:

1. Makes coincidence robust: two endpoints the user snapped together are *bitwise* equal, not
   "equal within epsilon".
2. Makes serialisation stable, so saving an untouched file produces a byte-identical result and
   `.lcp` files diff cleanly in git.
3. Aligns with Clipper2's integer coordinate space (§6), where 1 integer unit = 1e-4 mm gives a
   ±214 000 mm range in `int32` and effectively unlimited range in `int64`.

One thing stored is not on the grid: the distances of a hole kept from an edge, where they were **measured**
and not typed (9.24b). On an edge at an angle the grid would move the hole by up to a step each time what it is
measured from is chosen, so they keep the six decimals a file writes (`asFiled` in `core/src/quantise.ts`).

Quantisation applies to *source* geometry only. Intermediate computation runs at full double
precision.

### 3.4 Guards

Every public entry point rejects `NaN` and `Infinity` rather than propagating them. A single `NaN`
in a control point silently blanks the canvas and produces an unopenable file; catching it at the
boundary turns a mystery into a message.

## 4. Primitives

### 4.1 Points and vectors

```ts
export type Vec2 = { readonly x: number; readonly y: number };
```

A plain object, not a class. V8 optimises these well, they serialise directly to JSON, and they
carry no prototype into the file format. Treated as immutable by convention; not frozen, because
`Object.freeze` is slow in hot paths.

Operations are free functions: `add`, `sub`, `scale`, `dot`, `cross`, `len`, `lenSq`, `normalise`,
`perp`, `rotate`, `lerp`, `dist`, `distSq`, `angleOf`.

Prefer `lenSq`/`distSq` in comparisons — avoiding the square root is both faster and more accurate.

### 4.2 Transforms

```ts
export type Mat2x3 = {
  readonly a: number; readonly b: number;   // | a c e |
  readonly c: number; readonly d: number;   // | b d f |
  readonly e: number; readonly f: number;   // | 0 0 1 |
};
```

Constructors: `identity`, `translate`, `rotate`, `scale`, `mirrorAbout(line)`, `compose`, `invert`.

Property test: `apply(invert(m), apply(m, p)) ≈ p` for all invertible `m`.

**Non-uniform scaling and arcs.** A circular arc under a non-uniform scale becomes an *elliptical*
arc, which the `Segment` union cannot represent. Two rules resolve this:

1. **Parametric shapes are resized through their parameters, not by transforming their geometry.**
   Stretching a 105 × 75 rounded rectangle changes `w` and `h` in the domain record and regenerates
   the path. The corner radii stay circular, which is what the user wants — nobody wants their 8 mm
   corners to become ellipses because they widened the panel.
2. **Free-form paths under a non-uniform scale convert their arcs to cubics** first, then transform.
   Cubics are closed under affine transformation, so the result is exact for the cubics and within
   the arc-to-cubic approximation error (< 1e-4 mm with the standard four-segment subdivision) for
   the arcs.

`transformPath` therefore inspects the matrix: if it is a similarity transform (uniform scale,
rotation, translation, mirror), arcs stay arcs; otherwise they are converted. This decision is made
in one place and must not be duplicated by callers.

### 4.3 Segments

A discriminated union — three cases, deliberately not more:

```ts
export type Segment =
  | { kind: 'line';  a: Vec2; b: Vec2 }
  | { kind: 'arc';   centre: Vec2; radius: number;
                     startAngle: number; sweepAngle: number }
  | { kind: 'cubic'; p0: Vec2; p1: Vec2; p2: Vec2; p3: Vec2 };
```

Decisions embedded here:

- **Arcs use centre parameterisation**, not SVG's endpoint parameterisation. Centre form makes
  every arc computation — point-at-angle, tangent, length, intersection, offset — direct. Endpoint
  form is converted on import and export only.
- **The sweep is one signed angle**, not a start/end pair plus a direction flag. With `endAngle`
  and `ccw` you cannot distinguish a zero-length arc from a full circle when the two angles are
  equal, and every consumer has to normalise before it can do anything. A signed `sweepAngle` says
  direction and extent in one number, makes `reverse` a sign flip, and makes "is this angle on the
  arc" a subtraction with no special cases.
- **Quadratic Béziers are converted to cubics on ingest.** A fourth case would double the surface
  area of every algorithm in exchange for nothing; the cubic representation of a quadratic is exact.
- **Ellipses and elliptical arcs are represented as cubics**, not as a fourth segment kind. Exact
  circular arcs are worth a dedicated case because they are everywhere in leatherwork (every
  radiused corner); general ellipses are rare enough that a cubic approximation within 1e-4 mm is
  the right trade.

Every segment supports the same interface, which is what keeps the algorithms uniform:

```ts
pointAt(seg, t): Vec2;          // t in [0,1], NOT arc-length parameterised
tangentAt(seg, t): Vec2;
length(seg): number;
bbox(seg): Rect;                // exact, see §4.5
split(seg, t): [Segment, Segment];
reverse(seg): Segment;
transform(seg, m): Segment;
```

**`tangentAt` at a cusp.** A cubic's derivative vanishes wherever control points coincide — at
`t = 0` when `p0 === p1`, at `t = 1` when `p2 === p3`, both routine in offset output — and at any
`t` where the curve doubles back. The curve still has a direction there, so `tangentAt` falls back
to the second derivative and then to the chord. Getting the fallback's sign wrong is invisible to a
unit-length check and leaves the tangent 180° out, which `offset` turns into a join bridged the
wrong way round.

**The sign comes from the first derivative wherever it is not exactly zero.** A derivative too short
for `EPS_POINT` to normalise is too short to trust for its *length*, not its *direction*, so the
fallback is turned to agree with it. Only where the derivative is exactly zero is there nothing to
read, and there `tangentAt` returns the **outgoing** direction — the way a traveller faces just after
`t` — except at `t = 1`, where there is no "just after" and the incoming direction is the only one.

It is not decided by how close `t` is to an end. An earlier fix did that with a band of `EPS_PARAM`,
but near a stationary end the derivative drops under `EPS_POINT` at `1 − t ≈ 1e-7 / (6 |p2 − p1|)`,
which is past `EPS_PARAM` for any control leg shorter than about 17 mm — so every `t` in between
came back reversed. A band sized to fit would just be the same mistake with a different number.

The consequence, which is a genuine limit rather than an implementation gap: `tangentAt` is **not**
antisymmetric under `reverse` at an interior cusp. Reversal swaps the incoming and outgoing
directions, which are already exact negations of each other, so the same vector comes back both
ways. No single-valued tangent can be both defined and antisymmetric there, and offsetting and
stitch distribution need it defined. Property tests asserting the flip must exclude interior cusps —
the endpoints are safe, because doubling back needs both branches and an endpoint has only one.

### 4.4 Paths

```ts
export type Path = {
  readonly segments: readonly Segment[];
  readonly closed: boolean;
};
```

**Invariant:** consecutive segments share endpoints within `EPS_POINT`, and if `closed`, the last
segment's end coincides with the first segment's start.

Storing endpoints explicitly on every segment is redundant — a command-list form would not — but it
makes every algorithm simpler: any segment can be examined, split, offset, or reversed without
walking the path to find where it starts. The redundancy is checked by `validatePath()`, which runs
in tests and on file load, never in hot paths.

Path operations: `length`, `bbox`, `reverse`, `transform`, `isClosed`, `area` (signed, closed paths
only), `winding`, `containsPoint`, `subpathBetween(d0, d1)`.

### 4.5 Bounding boxes must be exact

The bounding box of a cubic is **not** the bounding box of its control points. Using the control
hull produces print pages larger than needed and misaligned "fit to content".

Exact bbox: solve `dx/dt = 0` and `dy/dt = 0` (quadratics in `t`), keep roots in `[0,1]`, and take
the extremes of the endpoints plus those roots. For arcs, include the axis crossings (0, π/2, π,
3π/2) that fall inside the angular sweep. This is twenty lines and it matters.

### 4.6 Shapes are constructors, not types

There is no `Rectangle` type in `packages/geometry`. There are **constructors that return `Path`**:

```ts
shapes.line(a, b): Path;
shapes.polyline(points, closed): Path;
shapes.rect(origin, w, h): Path;
shapes.roundedRect(origin, w, h, radii: CornerRadii): Path;   // four independent radii
shapes.circle(centre, r): Path;
shapes.ellipse(centre, rx, ry, rotation): Path;
shapes.arcThroughPoints(a, b, c): Path;
shapes.regularPolygon(centre, r, n, rotation): Path;
```

The *parametric record* ("this part is a 105 × 75 rounded rectangle with 8 mm corners") lives in
`packages/domain`, not here. If parametric shapes were geometry types, every algorithm would need a
case for each one, and the engine would grow a special case per product feature. Keeping geometry
generic and parameters semantic is what stops that.

Rounded rectangles with per-corner radii are the workhorse of leathercraft, so `roundedRect`
deserves care: it must shrink radii whose corners would overlap on a side, handle zero radii by
emitting no arc, and produce line-arc-line-arc-… in a consistent winding.

```ts
shapes.fittedRadii(radii, w, h): CornerRadii;                 // the radii roundedRect draws
shapes.cornerRoom(w, h, radii, corners): CornerRoom;          // the most `corners` take, and why
shapes.cornerNeeds(radii): CornerNeeds;                        // the least w and h they are drawn in
```

`fittedRadii` is that shrink, exported so nothing else has to restate it: when two corners sharing a
side ask for more than its length, **every** corner scales by the one factor that fits the tightest
side, keeping an asymmetric design asymmetric. `cornerRoom` is its inverse question — the largest
radius the named corners can be set to together, the others kept, that is drawn as asked — with
the side that limits it and whether its two corners share it ("half the height"). The app refuses
a typed corner by it (U.14), so a radius that would never be drawn is never stored; a file that
already holds one still opens and draws as it always did. `cornerNeeds` asks the same of the
rectangle: the least width and height — on each pair of sides, the longer sum of the two corners
sharing one — in which every radius is drawn as asked, so a typed width or height that would
shrink them is refused too. Both property-tested against `fittedRadii` and `roundedRect`.

### 4.7 Editing a drawn path's points (3.9b)

```ts
movePathVertex(p, index, to): PathEdit | null;
insertPathVertex(p, segmentIndex, t): (PathEdit & { inserted: number }) | null;
removePathVertex(p, index): PathEdit | null;

interface PathEdit { path: Path; vertexMap: (number | null)[]; segmentMap: (number | null)[] }
```

Point `i` is where segment `i` starts, as `vertices` numbers them. Moving a point carries both
segments that meet there: a line's end moves, an arc keeps its **sweep** and is re-hung between its
new ends (`arcFromChord`), and a cubic's handle moves with the point. Inserting splits a segment
where it already runs, so the outline does not change. Removing joins the two sides at the point
with one straight side, and at an end of an open path drops the end side. Each returns `null`
rather than a degenerate path: too few points left (three closed, two open), a side of no length,
or a whole-circle arc with no second end.

Two more reshape a corner rather than moving a point (3.9d):

```ts
roundPathVertex(p, index, radiusMm): PathEdit | null;   // sharp corner → tangent arc
sharpenPathArc(p, segmentIndex): PathEdit | null;       // rounding → the corner its sides meet at
```

Rounding shortens the two straight sides meeting at the point by `r·tan(θ/2)` (θ the turn) and joins
them with an arc of radius `r` and sweep θ — a rounded rectangle's corner, at any angle, and one the
stitch-line offset handles. It needs a corner between two straight sides and a radius that leaves
both some length. Sharpening extends the sides either side of an arc to where they meet, and needs
sides that meet ahead of both (a stadium's parallel sides never do). The two are inverses.

The maps say which old point and segment became which new one — `null` for one that is gone, or a
segment that was split or merged. A reshaped corner is reported separately (`reshaped`), because a
point became a segment or a segment a point, which the maps alone cannot say. They are what lets the domain follow a corner through an edit
(ADR 0010), so they come from the op that made the edit, never from looking for the nearest point.

## 5. Flattening and arc length

### 5.1 Flattening

Every hard operation reduces to flattening. It must be deterministic — the same input must always
produce the same polyline — because golden tests and file round-trips depend on it.

```ts
flatten(path: Path, toleranceMm: number): Vec2[][];   // one array per subpath
```

Adaptive subdivision by **flatness**: recursively split a cubic until the maximum distance from the
curve to the chord falls below the tolerance, using the standard control-point deviation bound.
Arcs subdivide by the sagitta formula: for tolerance `ε` on radius `r`, the maximum step angle is
`2·acos(1 − ε/r)`.

Tolerances:

| Use | Tolerance |
|---|---|
| Screen rendering | 0.05 mm (below one screen pixel at any usable zoom) |
| Export and print | 0.005 mm (600 dpi is 42 µm, so this is invisible) |
| Offsetting | 0.005 mm |
| Hit testing | derived from the 10 px pick radius via the viewport |

**Arc to cubic is not free.** PDF has no arc primitive, so every arc in an exported pattern is
converted to Béziers. With the standard `4/3·tan(θ/4)` handle, the maximum radial error is
`≈ 1.81e-5 · radius · θ⁶` (measured, accurate to 0.5% across 10°–90°). A fixed quarter-turn
subdivision therefore leaves 0.027 mm of error at a 100 mm radius — five times the export budget.
`toCubics` derives its step from the tolerance instead; because the error goes as θ⁶, one extra
split takes that same arc to 0.0004 mm. The coefficient lives in `geometry/tolerance.ts` with a
test that guards it against drift.

Recursion depth is capped (32) with an assertion, so a degenerate curve cannot hang the app.

### 5.2 Arc-length parameterisation

Stitch hole placement needs "give me the point 3.85 mm further along this path", which the natural
parameter `t` cannot answer — `t` is not proportional to distance on a cubic.

Build a lookup table per path: flatten at the working tolerance, accumulate chord lengths, and
binary-search it. Refine with one or two Newton steps against the true derivative for accuracy
better than the flattening tolerance.

```ts
class PathMeasure {
  constructor(path: Path, toleranceMm: number);
  totalLength(): number;
  pointAtDistance(d: number): Vec2;
  tangentAtDistance(d: number): Vec2;
  normalAtDistance(d: number): Vec2;
  distanceAtParam(segIndex: number, t: number): number;
}
```

Cache `PathMeasure` per resolved path in the evaluation layer; building it is the expensive part,
querying it is not.

Property tests: total length is invariant under rigid transform and under reversal; the sum of
sub-lengths equals the whole; `pointAtDistance(0)` is the start and `pointAtDistance(L)` is the end.

## 6. Offsetting

**The hardest algorithm in the project, and the one users will exercise constantly** — every derived
stitch line is an offset.

### 6.1 Why not naive per-segment offsetting

Offsetting each segment individually and joining them works on a convex shape and fails on the first
real wallet. At concave corners the offset segments overshoot and cross, producing self-intersecting
loops that must be detected and removed. Getting that pruning right in the general case is a
research-grade problem.

### 6.2 The approach: two tiers behind one interface

```ts
export function offsetPath(
  path: Path,
  distanceMm: number,          // signed: + is left of direction, - is right
  opts: {
    join: 'round' | 'miter' | 'bevel';
    miterLimit?: number;       // default 4
    toleranceMm?: number;      // default 0.005
  },
): Path[];                     // may return 0, 1, or many paths
```

The signature returns `Path[]`, not `Path`, because offsetting genuinely can produce nothing (the
shape collapsed) or several disjoint pieces (a narrow waist pinched apart). Callers must handle all
three; the domain layer turns "zero results" into a validation error rather than a crash.

**Tier 1 — analytic, exact.** When the offset does not self-intersect, offset analytically — and a
cubic through arcs fitted to it, below: a line becomes a parallel line, an arc becomes a concentric arc
with radius `r ± d`. Arcs stay arcs, so a rounded rectangle's stitch line is still a rounded
rectangle. Detect self-intersection afterwards; if any is found, fall through to Tier 2.

**Tier 2 — flatten and clip, robust.** Flatten to a polygon at 0.005 mm, offset with **Clipper2**,
and return the result as a polyline `Path`. Clipper2 handles the self-intersection removal, which is
precisely the part that is hard to get right.

**Tier 1 was built first, against the original plan.** The intent was Tier 2 first, on the grounds
that it is correct in all cases. It was attempted in slice 1.9 and abandoned: `clipper2-js` — the
only pure-JavaScript Clipper2 binding, and the only one that does not force an async WebAssembly
init through this pure layer — returns a wrong round-join offset. A 100 mm square offset outward by
10 mm comes back with an area of 12000 mm² where the true value is 14314 mm², which is below even a
bevel join's 14200 mm², so no join setting explains it. `ArcTolerance` has no effect at all.

`clipper2-wasm`, the faithful build, cannot run here at all: the renderer's CSP is `script-src
'self'` with no `'wasm-unsafe-eval'`, so Chromium refuses to compile any WebAssembly in it. See
ADR 0008 for both investigations and the numbers behind them.

**Tier 2 will be written here, not bought.** After two rejected bindings the decision is to stop
shopping: it is slice 9.11, alongside boolean operations, which share the same hard part. Nothing
before it needs it — Tier 1 handles outlines of lines and arcs including concave corners, which is
every shape the drawing tools produce that a leatherworker actually cuts. Only an offset that
folds over itself is refused, with a validation error naming the shape rather than a wrong answer.

Tier 1 needs no dependency and produces better output anyway — arcs stay arcs.

**Tier 1's scope: paths of lines, arcs and cubics, open or closed, concave corners included.** Each
corner is judged on its own turn — where the offsets lean apart the gap is bridged with an arc, and
where they overlap they are trimmed to their intersection. An open path's ends simply end: a stitch
line along three sides of a pocket is an open offset, and it is the most common seam in leatherwork.

**A cubic is offset through arcs fitted to it (9.19).** The offset of a cubic is not a cubic, but the
offset of an arc is an arc, so `fitArcs` (`ops/fitArcs.ts`) replaces each cubic, for the offset only,
with lines and arcs that are tangent-continuous and within `EXPORT_TOLERANCE_MM` of it, and the
offset of those is exact. **The stitch line is within 0.005 mm of the true offset**; the outline
keeps its cubics. A circle squashed after 3.12, or a curve a later import or editor makes, is
stitched this way.

- **The fit.** Each piece of the cubic is matched by a biarc — two arcs from one end to the other,
  leaving and arriving along the cubic's own direction and meeting tangent to each other, with equal
  tangent lengths. Where it strays from the curve the piece is halved by parameter and each half
  fitted again; a biarc's error goes as the cube of its length, so few halvings are needed. An
  80 × 40 mm oval takes 88 arcs.
- **Checked both ways.** The deviation is the furthest a point of the cubic lies from the arcs —
  exact, since the distance to an arc is — and the furthest a point of the arcs lies from the
  cubic, projected by Newton's method from where on the cubic it should be. A projection lands on
  the curve, so it can only overstate. One way alone misses a biarc that overshoots a cusp and
  comes back. Both are sampled and every local peak of the samples refined, because at a cusp the
  curve slows to a stop and its tip falls between even parameters. A piece is accepted at half the
  tolerance, as headroom for what the refinement still misses; the property tests hold the whole of
  it at far higher density.
- **Shared directions.** Each fitted piece carries the direction it starts and ends in, the same
  value as its neighbour's, and is offset along the normals there. Consecutive offsets therefore
  meet exactly, and the joins inside a cubic are never corners. An arc flatter than about 440 m
  (`STRAIGHT_RADIUS_MM`, where its ends could no longer be placed exactly from its centre) is
  stored as its chord, and the deviation check measures that like any other error.
- **Refused where it bends too tightly.** Where the cubic bends on a radius at or below the offset
  distance, on the side the offset goes, its true offset folds over itself, and arcs fitted to it
  would make a smooth line that looks right and is not. The fit reports the sharpest bend it saw to
  each side, read from the cubic's curvature at the points it checked, and the offset returns
  nothing: `OFFSET_COLLAPSED`. An 80 × 40 mm oval turns on about 20 mm at its ends, so a 25 mm inset
  is refused and a 15 mm one is not.
- **The limit: a reversal shorter than the tolerance.** A cubic that turns back through a cusp for
  less than the tolerance — 1.7 µm right, then 359 mm left, along one line — is fitted within the
  tolerance as a set of points, but its brief reversal is below what the arcs can see, so the stitch
  line keeps to one side of the long run where, for those micrometres, the curve's left is the
  other. No drawing tool makes such a curve, and the outline itself is unchanged at that scale.

It rejects, rather than guesses at:

- **a curve bent tighter than the offset**, as above;
- **overlaps where either side is an arc**, which the line-line intersection this tier uses cannot
  solve — an arc fitted to a cubic included. So a curve meeting a straight side at a corner can be
  stitched outside it, where the corner is bridged, but not inside, where it would be trimmed: the
  same limit as the scooped pocket's tips, which waits for 9.11 (D8 of the 1.7 plan);
- **a result that self-intersects.** This replaced an input convexity test in slice 4.2a. Asking
  whether the input was convex refused an ordinary thumb scoop for what concavity *could* do
  elsewhere; asking whether the output folded over itself answers the question actually being asked.
  *Pruning* those loops — computing the correct remaining outline — is still Tier 2's job.

There is no tolerance parameter. For lines and arcs nothing is approximated: a line offsets to a
parallel line and an arc to a concentric one with radius `r ∓ d`; corners are either tangent already,
bridged with an exact arc, or trimmed at an exact intersection. A cubic's fit uses the export
tolerance, 0.005 mm, fixed by D7 of the 1.7 plan rather than offered as an option nobody sets.

A corner arc consumed by the offset is a **corner, not a collapse** — it is dropped, and its
neighbours are trimmed to where they meet. Offsetting a rounded rectangle outward and back must
return the sharp rectangle it started as, and insetting a 3 mm corner by 3.5 mm must give a sharp
one. That second case used to abandon the whole path, which meant roughly half of realistic wallet
panels could not be given a stitch line at all. Only a segment cut past its own end means the ring
has closed over itself.

A partial run is extracted by arc length before offsetting. Boundary fragments shorter than
`EPS_LENGTH` are omitted by `subPath`, so reconstructing an exact corner does not leave a
floating-point remnant with no tangent. Real fragments are compared in millimetres, not in their
segment parameter; this preserves small pieces of long segments.

### 6.3 If robust offsetting is ever built here

Rules kept from the rejected integration work, because they will apply to our own implementation
just as they did to a library's:

- Work in integers at the quantisation scale — **1 unit = 1e-4 mm**. Conversion is exact for
  coordinates that have already been quantised (CLAUDE.md invariant 8), so the round trip introduces
  no error of its own.
- `offsetPathTraced` returns the same pieces plus **where each input segment and corner ended up**,
  which is what anchors on derived geometry are built from (ADR 0010, slice 4.4b). The
  correspondence comes from the joining code, because that is the only place it exists.
- Whatever computes it, the entry point stays `offsetPath`, returning `Path[]`. Callers already
  handle zero, one and several results, so a better implementation is a drop-in.
- Arc tolerance for round joins comes from our flatten tolerance. Never a library's default, and
  never a constant chosen because it looked reasonable.
- **A correct bounding box proves nothing.** Every wrong result from the rejected binding had the
  right bounds and the wrong area, because a self-intersecting ring loses area to the shoelace sum
  while still spanning the same extent. Test the area.

### 6.4 Offset direction

Signed distance is defined relative to path direction: positive is to the **left** of travel.
"Inward" and "outward" are domain concepts. The domain does **not** normalise winding — reversing a
path would renumber its anchors — so it resolves them against the part's material and converts
them into a sign ([domain-model](domain-model.md) §3.1, §4.3). Geometry stays direction-based and
agnostic.

## 7. Intersections

```ts
intersectSegments(a: Segment, b: Segment): Intersection[];   // { point, tA, tB }
intersectPaths(a: Path, b: Path): Intersection[];
selfIntersections(p: Path): Intersection[];
```

Analytic for line/line, line/arc, and arc/arc — these are the common cases and they are exact.
Anything involving a cubic uses flatten-and-refine: find candidate crossings on the flattened
polylines, then polish each with Newton iteration on the true parametric forms to converge below
`EPS_POINT`. Each chord carries the parameters of its ends (`flattenedParameters`), so Newton starts
from where the chords crossed: guessed from a chord's index it started millimetres out, and some
crossings were lost (#424). The limit is a sliver: where a line clips a curve twice and
cuts off less than `EXPORT_TOLERANCE_MM`, the chords may miss both. So may two curves, and there each
strays by that much. Measured on random pairs that cross at more than 6° (2026-12-23): between smooth
curves 10 to 100 mm across, none lost in about 17,000; at 3 mm, 38 in 5,600, all but 3 of them slivers;
and at a cusp, where a cubic doubles back in almost no length, 7 in 15,000 at 30 to 100 mm that were
not slivers. A line that got 0.02 mm clear of the cubic on both sides lost one crossing in about
29,500, running along the inflection of a curve 0.2 mm long.

Edge cases that need explicit tests: collinear overlapping segments (infinitely many intersections
— return the overlap endpoints), tangent circles (one intersection, numerically fragile), endpoints
touching exactly, and near-parallel lines where the determinant approaches zero.

`intersectPaths` tests only the segment pairs whose boxes overlap to `EPS_POINT`, found by sweeping
the boxes along x, and keeps the first crossing at a place as visiting every pair in order would: the
same crossings, in the same order. That box test is not as wide as `intersectSegments`' own end
tolerance, so a touch across a gap a hair over `EPS_POINT` is left out, as it always was.

`selfIntersections` had no box test, so its broad phase (PERF-006) grows each segment's box by how
far `intersectSegments` can report a touch outside it: `4√EPS_POINT` — two arcs whose crossings are
under `√EPS_POINT` apart meet at the foot between them, which a small enough arc does not reach —
plus `64 · Number.EPSILON / EPS_ANGLE` of its size, for the rounding of lines crossed down to
`EPS_ANGLE` from parallel, plus, for an arc, `1024 · Number.EPSILON` of the path's scale squared
over its radius. Pairs whose grown boxes miss have no crossing; the rest are tested in the order
every pair was, and each crossing is checked against those kept near it. So the result is the
same, crossing for crossing and in the same order, and a traced outline meets each segment with
the few beside it. A path with a coordinate that is not finite tests every pair, as before, and so
does one of fewer than `EVERY_PAIR_BELOW` (20) segments, where that is cheaper than the sweep.

A side of no length — `isDegenerate`: no longer than `EPS_LENGTH`, as a repeated vertex in an
imported polygon is — joins its neighbours rather than parting them. `selfIntersections` counts
neighbours among the segments that have a length and never tests one that has none, so a repeated
vertex is not a crossing, and Tier 1 offsetting drops it as it drops a consumed arc, giving the
offset the path without it has, with the side's corner where its neighbours meet (QA4). Both keep
the input's segment indices, which anchors address; nothing is removed from what is stored.

`intersectSegments(a, b)` and `intersectSegments(b, a)` must agree. Line/line is solved in one
canonical argument order so they are the same arithmetic, and two collinear segments whose ends are
less than `EPS_POINT` apart touch at one point — a gap measured in millimetres, never as a parameter,
which would make the answer depend on the segments' lengths.

Intersections feed snapping, trimming, and self-intersection detection in offsetting.

## 8. Boolean operations

Post-MVP as a *feature*, and its hard part is robust offsetting's, so the API is defined now:

```ts
booleanOp(a: Path[], b: Path[], op: 'union' | 'difference' | 'intersection' | 'xor'): Path[];
```

Written here, together with Tier 2 offsetting (roadmap 9.5 and 9.11): both find and remove the loops
an operation creates, and no Clipper binding is used ([ADR 0008](adr/0008-no-clipper-binding.md)).
The fill rule is **non-zero winding**, matching SVG's and PDF's default so that on-screen, exported,
and computed results agree.

Property test: `area(A ∪ B) + area(A ∩ B) ≈ area(A) + area(B)`.

## 9. Point distribution — the stitch hole primitive

Geometry provides the mathematics; the craft policy lives in `domain`.

```ts
export function distributeAlongPath(
  measure: PathMeasure,
  opts: {
    mode: 'exact-pitch' | 'fit-whole';
    pitchMm: number;
    startOffsetMm?: number;
    endOffsetMm?: number;
    closed: boolean;
  },
): {
  points: readonly { distance: Mm; point: Vec2; tangent: Vec2 }[];
  actualPitch: Mm;
};
```

The achieved pitch comes back with the points rather than being left for the caller to infer.
Under `fit-whole` it is the only way to know what was actually achieved, and recomputing it from
consecutive distances would be a second implementation of the same arithmetic.

- **`exact-pitch`** — step by exactly `pitchMm` from the start; whatever remains at the end is left
  over. Correct for an open run where the user cares about matching a specific iron exactly.
- **`fit-whole`** — compute `n = round(usableLength / pitchMm)`, then use
  `actualPitch = usableLength / n`. Correct for closed contours, where a leftover gap would be
  visible and wrong. Report `actualPitch` so the domain layer can warn if it deviates from nominal
  by more than a few percent.

For a closed path, the last hole must not coincide with the first — `n` intervals produce `n` holes,
not `n + 1`. `startOffsetMm` shifts the phase of the first hole; `endOffsetMm` has no meaning on a
closed path and is rejected rather than ignored.

Two roundings are pinned by tests rather than left to chance. A run shorter than half a pitch would
round to zero intervals, so `n` is clamped to one and gets a hole at each end — which also keeps the
division safe. A run of exactly two and a half pitches is a tie, and rounds up.

Corner handling is *not* here. It is a domain policy that works by splitting the path at corner
vertices and calling this function once per run. See [domain-model.md](domain-model.md) §6.

## 9a. A fold's allowance

How much longer the outer of two layers must be than the inner to fold half a turn round it and lie
flat (9.1a, E2). It is a formula rather than a path operation, so it lives in `domain`
(`foldAllowanceMm`).

```
allowance = π · (t_o/2 + t_i/2 + s)
```

*t_o* and *t_i* are the outer and inner layers' thicknesses, and *s* is what lies between them: 0 for
a slim wallet, or a stack of notes in the pocket between the outer and the lining. It is measured flat, with
the work open: a stack folded with the wallet is twice as thick, and is counted once. What lies inside the
inner layer, such as cards in its pockets, moves both layers alike and does not count. A layer bends about its neutral axis,
taken at half its thickness. The two axes round one bend are concentric half circles
`t_o/2 + t_i/2 + s` apart, so their lengths differ by π times that. The radius of the bend cancels
out, so the maker is never asked for it. The property test checks the formula against the measured
lengths of those two arcs, at any radius.

What lies between is taken to lie all along the fold's half turn, as notes do. A ring between the two pieces
(9.39) does not: its wire, *d* thick, is only at the nose, and the outer runs straight to it from either leg.
With the inner folded flat, an outer pulled taut over the wire needs less than the `π·d` that `s = d` adds, by
about `(π/2 − 1)·d + (π − 2)·t` for two layers *t* thick: one wire's thickness, where the wire is two or three
times as thick as the leather. With 4 mm of wire and 1.5 mm of leather, 12.6 mm is added where 8.6 would do.
That is for wire about twice as thick as the leather, or more. Round a thinner one the legs come in at a slant,
and it runs high: measured as the taut path itself, the excess is 1.5 wires where the two are alike, and 1.9
for 1 mm of wire in 2 mm of leather, where the formula says 2.85. It is the side to be wrong on, since an outer
too long sits loose and one too short does not meet. The button that offers it says so.

It gives the figures makers publish:

| Figure | Layers | Between | Allowance |
|---|---|---|---|
| [EasyPatt's bifold](https://easypatt.com/leather-wallet-patterns/bifold-wallet/): the outer 3 mm longer | 1.2 and 0.8 mm | 0 | 3.14 mm |
| [A pattern calculator](https://superglobalcalculator.com/calculators/leatherworking/wallet-pattern/): π × thickness a fold | two alike, *t* | 0 | π·*t* |
| [Makers' threads](https://leatherworker.net/forum/topic/59043-bifold-wallets-sizing-the-outermost-layer/): about 15 mm to close full of notes | 1.2 and 0.8 mm | 3.8 mm | 15.1 mm |

The first two leave nothing to choose. The third gives no thicknesses, so it shows only that a
plausible stack of notes accounts for it.

**What it leaves out:** compression at the bend, the stitching's pull, a fold of less than half a
turn, and leather thinned at the fold. It has not been checked in leather yet: the check is in the
[print-verification log](print-verification-log.md#a-folds-allowance--91a), and one that disagrees by
more than 0.5 mm on an empty bifold sends the formula back to be revisited, not tuned to fit.

### Opening an outline by it (9.1b)

`openAcross(path, { through, towards }, distanceMm)` cuts a closed outline along a straight line,
moves the side `towards` points to that way by `distanceMm`, and closes the gap with two straight
edges square to the line. It knows nothing of folds or leather: the distance is its caller's.

- The outline's extent square to the line grows by exactly `distanceMm`, and its area by `distanceMm`
  times its width along the line. Neither half changes shape.
- An edge crossed square on stays one straight edge. A slanted one becomes three: its two halves and
  the strip's side between them.
- It answers where the outline was parted, in distance along the original, so an anchor beyond a
  parting can be carried (`partedAt`).

What has no one answer is refused by name: `not-crossed` (the line misses the outline, touches it, or
runs along an edge), `curve-crossed` (a crossed edge is an arc or a cubic), and `crossed-again` (more
than two crossings, as across the notch of a U).

`domain` calls it with a fold and its reading (`foldOpening.ts`) and puts the fold **in the middle of
the strip**, half the allowance from where it was drawn. The strip is the leather that goes round the
bend, so each half's stitching is half the allowance further from the crease than the inner piece's,
and the two pair hole for hole. A counterpart mirrored about the fold lands on the half that moved,
the allowance counted once.

## 9b. A gusset's length along its seam

How long a gusset must be to be sewn round a panel (9.1c). As §9a it is a formula, so it lives in
`domain` (`gusset.ts`), over two operations here. **It has not been checked in leather or on paper**:
the procedure and an empty table are in the
[print-verification log](print-verification-log.md#a-gussets-length-along-its-seam--91c).

**What is measured.** Each side's length is measured along its **stitch line**, between the two
places its seam names, and never along the cut edge. The two pieces are held together hole by hole
there, so it is the only line whose length they share.

**The construction.** The panel lies flat. The gusset is a straight strip, stitched parallel to its
long edge, and bent round the panel. It bends about its middle, as §9a's layers do, so the strip's
flat length is the length of the line its middle follows. That line keeps one distance, *d*, outside
the panel's stitch line, and where the panel turns by an angle, a line *d* further out is longer by
*d* times it:

```
needed = L + θ · d
```

*L* is the panel's length along its stitch line. *θ* is all the turning it does there, in radians: a
corner turned outward counts for it and a hollow against it. *d* depends on how the two are joined:

| Joint | The strip | *d* |
|---|---|---|
| **Edge turned out** (`turned`) | A flange of it lies flat on the panel, its stitch line on the panel's | 0 |
| **On the panel's face** (`on-panel`) | Its cut edge stands on the panel, or its edge is turned in, and its outside is flush with the panel's cut edge | *m* − *t*/2 |
| **Round the cut edge** (`round-panel`) | Its inside lies against the panel's cut edge | *m* + *t*/2 |

*m* is the panel's stitch margin and *t* the gusset's thickness. The three differ by whole
millimetres on an ordinary bag and nothing drawn tells them apart, so the maker is asked, as §9a asks
what is nested, and there is no length until it is said.

- **A straight seam needs nothing.** *θ* is 0, and so is the difference, whatever the joint.
- **With the edge turned out, no thickness enters.** One stitch line lies on the other. The flange
  stretches round a corner and the wall inside it is eased, and neither changes the stitch line. The
  same holds for a strip sewn on its fold line, inside out, and then turned, within half its thickness
  a radian.
- **With the edge turned in, the wall governs.** It runs round outside the stitching, where a cut edge
  standing on the face runs, so its length is that joint's. On the bag of the
  [template audit](template-audit.md#bag-with-a-gusset--931) that is 513.31 mm against 503.10: a strip
  cut to the stitch line would be 10.2 mm short. The app's words send an edge turned in to `on-panel`
  (QA, 2026-12-24).
- **The panel's thickness never enters.** The panel is flat, so its thickness moves the strip across
  the seam and not along it: it changes, at most, how *wide* the gusset must be.

By hand, for a panel 160 × 120 mm with 20 mm bottom corners, stitched 3 mm in down one side, along the
bottom and up the other, and a 1.6 mm gusset: *L* is 100 + 120 + 100 mm and two quarter circles of
17 mm, 373.41 mm, and *θ* is π. Turned, the gusset needs 373.41 mm; on the face, 2.2π more, 380.32 mm;
round the edge, 3.8π more, 385.35 mm. The property test does not use the formula: it lays the strip's
middle out from the panel's cut edge with `offsetPath`, and measures it.

**Against what makers publish.** These were read as excerpts in search results on 2026-12-23; the
pages themselves could not be opened, so each is worth reading again.

| Source | What it says | Here |
|---|---|---|
| A [leatherworker.net thread](https://leatherworker.net/forum/topic/59149-how-to-find-gusset-length-on-bag) on gusset length | Measure the stitch line, not the cut line | The same, and it is all there is with the edge turned |
| The same thread: a 30 × 20 cm bag with square corners takes a 70 cm gusset | Length plus twice the height | *L* along the cut edge with no margin, 688 mm at a 3 mm one; square corners are only for a turned edge |
| [RA Workshop](https://raworkshop.squarespace.com/leatherwork/banded-gusset-bag), a banded gusset bag | The band is sized from the stitch line; a layer laid round the cut edge is a few millimetres longer | `turned`, and `round-panel`: 11.9 mm above, over two corners |
| A second [leatherworker.net thread](https://leatherworker.net/forum/topic/131922-gusset-length) | Measure the curves on the stitch line, and cut a little long | The same; what is over is for what is left out below |

None gives thickness and margin beside a length, so they agree with which line is measured and that
the outside is longer, and prove no figure.

**What it leaves out.** Compression and stretch round the bend, the stitching's pull, and the turn of a
flange. Edge to edge, a seam's two sides are then of different lengths, while holes are spaced evenly
along each: round a corner they do not meet one for one, and DR7 goes on saying by how much.

**What has no answer is refused by name.** For the two edge-to-edge joints: a sharp corner on the
panel (a strip on its edge can be bent, folded or cut there, and each is another length), a corner
tighter than the strip can turn, stitching on the gusset that is not straight, a panel whose margin
nothing says, and a panel's stitching with a cubic in it, whose turning is not read.

### Making the strip that long

`turning(path)` gives a path's total turn, its turn up to any distance along it, and its sharpest
bends. `closeAcross(path, { through, towards }, distanceMm)` is the inverse of `openAcross` (§9a): it
takes out the band of that width past the line, and moves the rest back over it. Every corner outside
the band keeps its shape, and closing what was opened gives the outline back. Besides `openAcross`'s
refusals it has two: `too-short`, where the band holds a corner or an end, and `not-square`, where an
edge crosses it at a slant, so the two cuts would not meet.

`domain` opens or closes the gusset's outline across the middle of its seam's longest straight part
(`gussetFit.ts`), so no curve or end is reshaped, and the stitching and holes are built again from it.

## 10. Separation from rendering

Restating the boundary, because it is the one most likely to erode:

| `geometry` knows about | `geometry` must never know about |
|---|---|
| millimetres, radians | pixels, DPI, device pixel ratio |
| `Vec2`, `Segment`, `Path`, `Mat2x3` | colour, stroke width, dash patterns, opacity |
| lengths, areas, angles, intersections | canvas contexts, the DOM, SVG, PDF |
| tolerances | zoom level, viewport, screen size |

The renderer's job is to take a `Path`, apply the viewport transform, apply a style resolved from
the feature's layer role, and emit backend calls. It never modifies geometry; it never rounds
coordinates to pixels before transforming them.

A concrete consequence to hold onto: **hit testing happens in millimetres.** The 10-pixel pick
radius is converted to a millimetre tolerance through the viewport, and then every distance
comparison is a geometry-package call in mm. Testing in screen space would make hit results depend
on zoom in ways that are impossible to unit-test.

## 11. Module layout

```
packages/geometry/src/
├── index.ts                 # public API surface — the only entry point
├── vec2.ts
├── mat2x3.ts
├── glide.ts                 # glide reflections: a mirror and a slide along it
├── rect.ts                  # axis-aligned bounding boxes
├── polynomial.ts            # the root finding the curves need
├── tolerance.ts             # the export and screen tolerances, and arc steps for one
├── shapes.ts                # Path constructors
├── segment/
│   ├── index.ts             # the union + dispatch
│   ├── types.ts
│   ├── line.ts
│   ├── arc.ts
│   └── cubic.ts
├── path/
│   ├── index.ts
│   ├── path.ts              # construction, invariants, validation
│   ├── measure.ts           # arc length, points along a path
│   ├── area.ts              # signed area, winding
│   ├── flatten.ts
│   └── contains.ts
└── ops/
    ├── offset.ts
    ├── fitArcs.ts           # lines and arcs within a tolerance of a cubic, for offsetting (§6.2)
    ├── intersect.ts
    ├── distribute.ts
    ├── subPath.ts
    ├── openAcross.ts        # an outline opened along a line (§9a)
    ├── closeAcross.ts       # a band taken out of an outline (§9b)
    ├── turning.ts           # how far a path has turned, and how tightly (§9b)
    └── editPath.ts          # a drawn path's points (§4.7)
```

Not built yet: booleans (roadmap 9.5) and robust offsetting (9.11), which will settle where trimming
lives.

Tests are co-located (`vec2.test.ts` beside `vec2.ts`), with golden fixtures under
`packages/geometry/__golden__/`.

## 12. Definition of done for any geometry function

Enforced by the `geometry-review` skill and by code review:

1. Public entry points guard against `NaN` and `Infinity`.
2. Degenerate inputs are handled explicitly and documented: zero-length segments, duplicate
   consecutive points, empty paths, zero-radius arcs, all-coincident cubic control points.
3. No float equality; epsilons come from `core/epsilon.ts`.
4. At least one **property test**, not only examples. See [testing.md](testing.md) §3 for the
   catalogue of properties that apply.
5. Deterministic: the same input always produces bitwise-identical output.
6. No import from outside `packages/core` and `packages/geometry`.
7. If it changes existing golden output, the diff is reviewed deliberately and the reason is
   recorded in the commit message.

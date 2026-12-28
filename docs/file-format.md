# File Format

**Package:** `packages/persist`
**Extension:** `.lcp` (LeatherCAD Project)
**MIME type:** `application/vnd.leathercad.project`
**Status:** Implemented in 1.0. Where the code and this document disagree, one of them is a bug:
fix it in the same change.
**Last updated:** 2026-09-26

---

## 1. Container: a ZIP archive

A `.lcp` file is a ZIP archive, in the tradition of `.docx`, `.kra`, and `.sketch`.

```
project.lcp
├── mimetype               stored UNCOMPRESSED, first entry — "application/vnd.leathercad.project"
├── manifest.json          format version and provenance; readable without parsing the document
├── document.json          the project itself
├── thumbnail.png          512 px preview for file managers and the recent-files list
└── assets/
    └── <sha256>.<ext>     content-addressed binaries (tracing images, imported reference art)
```

### Why not a single JSON file

A bare `.json` is simpler for about two weeks. Then tracing images arrive and have to be
base64-encoded into the document, which inflates the file by a third and makes it unreadable. The
ZIP costs roughly thirty lines with `fflate` and solves that permanently, plus it gives a thumbnail
for free.

### Why not a binary format

JSON is human-inspectable, diffs cleanly in git, is trivially versioned, and can be read directly by
tests and by Claude Code. The usual argument for binary is size, and it does not apply here because
**derived geometry is never stored** (§3.3) — a complex bag project is tens of kilobytes of JSON, not
megabytes.

The `mimetype` entry stored uncompressed as the first archive member is the ODF convention: it lets
`file(1)` and desktop environments identify the format from the first few hundred bytes without
unzipping.

An entry read is held to the CRC-32 the archive gives for it, and a file that fails is refused as
damaged (QA3): one changed byte in a compressed entry can inflate, and parse, as a piece of another
width.

Every entry carries the same fixed timestamp, 1980-01-01 00:00, the earliest a ZIP date can hold:
the real save time is in the manifest (§2), and a fixed one keeps an unchanged document
byte-identical. A ZIP date is local wall time with no zone, so that date is built from local fields
when the file is saved, and the bytes are the same in every time zone. A fixed UTC instant instead
fell to 1979 west of Greenwich, where saving failed (#347). It is container metadata: the loader
ignores it, and changing it needed no format version. Files saved before the fix may carry another
hour, and they open as before.

## 2. `manifest.json`

Deliberately tiny, and readable without touching `document.json`, so that a version check is cheap
and cannot fail on a document the current build does not understand.

```json
{
  "formatVersion": 1,
  "application": "LeatherCAD",
  "applicationVersion": "0.4.2",
  "createdUtc": "2026-09-03T14:22:10.000Z",
  "modifiedUtc": "2026-09-03T16:01:44.000Z",
  "assets": [
    { "path": "assets/9f2a…c1.png", "sha256": "9f2a…c1", "bytes": 184320, "role": "trace-image" }
  ]
}
```

`formatVersion` is a **single integer**, incremented on every breaking change. Not semver — semver
invites arguments about whether a change is minor, and the migration runner only cares about
ordering.

## 3. `document.json`

### 3.1 Shape

Format version 10, as the writer emits it (key order shown for reading; the writer sorts keys):

```jsonc
{
  "id": "01JBQ8…",
  "name": "Bifold Wallet",
  "settings": { "gridSpacingMm": 1, "defaultStitchInsetMm": 3.5, "defaultIronPitchMm": 3.85,
                "paper": "A4", "orientation": "portrait" },
  "guides": [
    { "id": "01JBQG…", "origin": { "x": 12, "y": 30 }, "angleRad": 0 }
  ],
  "parts": [
    {
      "id": "01JBQ9…",
      "name": "Outer panel",
      "quantity": 1,
      "features": [
        {
          "id": "01JBQA…", "kind": "cut-contour", "role": "outer", "name": "Outline",
          "visible": true, "locked": false,
          "source": { "kind": "shape",
                      "shape": { "type": "rect", "origin": { "x": 0, "y": 0 },
                                 "width": 190, "height": 95, "rotation": 0,
                                 "radii": { "topLeft": 8, "topRight": 8,
                                            "bottomLeft": 8, "bottomRight": 8 } } }
        },
        {
          "id": "01JBQB…", "kind": "stitch-line", "name": "Stitch line",
          "visible": true, "locked": false,
          "source": { "kind": "derived", "sourceId": "01JBQA…",
                      "op": { "type": "offset", "distanceMm": 3.5, "side": "inward",
                              "run": { "kind": "whole" } } }
        },
        {
          "id": "01JBQC…", "kind": "stitch-hole-set", "name": "Stitch holes",
          "visible": true, "locked": false,
          "source": { "kind": "derived", "sourceId": "01JBQB…",
                      "op": { "type": "stitch-holes", "pitchMm": 3.85, "mode": "fit-whole",
                              "corners": "hole-at-corner", "ironLabel": "KS Blade 3.85 mm" } }
        },
        {
          "id": "01JBQD…", "kind": "text-label", "name": "Zszyć przed klejeniem",
          "visible": true, "locked": false,
          "source": { "kind": "text", "text": "Zszyć przed klejeniem",
                      "at": { "x": 12, "y": 30 }, "sizeMm": 3, "rotationRad": 0 }
        }
      ]
    }
  ]
}
```

**Added in Phase 4** ([reconciliation](superpowers/specs/2026-09-15-phase-4-reconciliation-design.md)
§6), each with its own version bump and a committed fixture: `frozenFrom` on features (4.2b, format
version 4), the `text-label` kind and its `text` source (4.11b, format version 5), the `mirror` op
(4.8a, format version 6), the **fold-tracking mirror axis** (4.8b, format version 7 — the first
migration that rewrites data rather than passing it through), and the `measurement` kind with its
`measurement` source of two anchor references (4.10a, format version 8). The paper a project prints
on followed in 5.5, as version 9 (§4.1a). Construction guides followed in 3.10, as version 10
(§4.1b). Materials and a per-part placement transform are not in the format.

A **fold-tracked mirror** stores *which fold*, never where that fold happens to be — the first
**references** edge in the format. Move the fold in a later session and the counterpart moves with
it.

A **mirror** stores an axis and a glide — where the fold is and how far the counterpart slides
along it — and not one coordinate of the reflected shape. The counterpart is recomputed from its
original on load, which is what makes editing the original in a later session still move it.

A label stores **what was typed, where it sits and how big it prints** — never its glyph outlines.
Those are regenerated from the vendored typeface on load, so improving the typesetting improves
every file that already exists.

Note what that wallet panel *does not* contain: a single coordinate of the stitch line, and not one
of its ~120 hole positions. Three parameter blocks regenerate all of it.

### 3.2 Conventions

- **Units.** Every number is millimetres unless the key ends in `Rad`, `Deg`, `Percent`, or is
  explicitly dimensionless. No unit strings inside the document — the format is mm, always.
- **Y-up**, matching the model. Exporters flip; the file does not.
- **Ids** are ULIDs: lexicographically sortable, timestamp-prefixed, no coordination needed.
- **Numbers** are written with at most 6 decimal places. Combined with the 1e-4 mm input
  quantisation ([geometry.md](geometry.md) §3.3), this makes saving an unmodified file
  byte-identical and makes `.lcp` diffs readable.
- **Except a stored path's segments and construction guides, which are written exactly** (JavaScript's shortest round-trip
  form, so the same doubles come back).
  - A path, drawn or frozen, is geometry rather than a typed parameter, and it stores an arc as a
    centre, a radius and two angles.
  - Rounded to six decimals, an arc came back a few micrometres off the line beside it, and a
    millionth of a radian off tangent. The stitch-line offset read that as a concave corner at an
    arc and refused it, so a frozen rounded rectangle's stitch line built before a save and failed
    after one (found in slice 3.9a).
  - An unchanged document still saves byte-identically. Older builds read the longer numbers as
    they read any number, so this changes no format version.
- **Key order is stable** — serialise through an explicit writer, never `JSON.stringify` of an
  arbitrarily-ordered object. Stable ordering is what makes git diffs and round-trip tests useful.
- **No `undefined`.** Optional fields are either present or absent, never `null` as a placeholder.

### 3.2a Seams — optional manufacturing metadata (9.6a–b)

`seams?: Seam[]` is project-level, beside `guides` and `parts`. Each seam stores its id and two
sides: a hole-set id and a stretch between anchors, from an anchor for the other side’s length,
or `whole` for a closed line (approved D18;
[domain model §7](domain-model.md#7-assembly-and-seams--built-96ab-marks-913)). No hole distances, resolved stretches, counts or geometry are stored. Unknown fields on seams, sides and stretches
are preserved like every other object (§4.3). A stretch reference is a non-negative corner index
or `'start'` / `'end'` for an open line's geometric boundaries. Endpoint references do not
renumber existing corners or store any derived position (approved D17).

Format 12 was retained by the approved decision D2 (§4.5 rule 3): seams change no drawing or print
output. A seam's alignment marks do, and arrived with format 13 (§4.1e). A regression test uses the exact released 1.6.0 schema to prove preservation through open,
edit and save. A seam whose hole set was removed in 1.6 loads unchanged and reports
`SEAM_SIDE_MISSING`; wrong feature kinds, two length-following sides, duplicate ids and
out-of-range anchors, endpoints on closed lines and whole stretches on open lines are refused.
Seam ids share the feature/guide namespace.

### 3.2b What a pocket holds — optional metadata (9.14b)

A stitch line may carry `holds`, the maker's statement of what its pocket is for:
`{ "content": { "kind": "id-1" } | { "kind": "size", "widthMm", "heightMm" }, "easeMm", "fully" }`.
A payment card's size is the standard's and is not stored. Ease is a non-negative length, a typed
size positive. Only the design rule DR8 reads it; the clear width, the depth below the opening and
the verdict are recomputed on every evaluation and never stored. Nothing it says is drawn, cut or
printed, so format 13 is kept (§4.5 rule 3), and the released 1.6 schema carries it through open,
edit and save with its unknown fields (`pockets.test.ts`).

### 3.2c Accepted warnings — optional metadata (9.16)

`acceptedWarnings?: { problemKey, cause }[]` is project-level. `problemKey` is the domain's identity
of a problem (domain model §8); `cause` is plain JSON of what the warning was found from — a
pocket's requirement, a seam's two sides' pitch and stretch, or else the stored sources of the
problem's subject and of its piece's cut outlines, and of all that these are read from. A feature on
another piece names it (`piece`); a hole whose cap is what hits holds how wide its hardware is
(`widthMm`, 9.23b), and a fold too wide for its ring how wide that is inside (`insideMm`, 9.39); an outline opened at a fold holds what its `allowance` is read
from, and one fitted to a seam what its `fit` is. Every value in it is one the project itself stores:
never a measured value (§3.3, invariant 4), never a name. A path's `segments` are held as one text,
each kind and its numbers in order (`line 0,0 100,0 line ~ 100,50`, `~` standing for where the last
one ended), written exactly: a large outline is held again by every warning accepted on its piece,
and as objects a hundred of them were more values than a file may hold. 1.7 and 1.8 wrote the
objects, which are still read, in a file they saved past what one opens with too
([resource limits](resource-limits.md)); they open a file holding the text, and say its warning once
more. Each piece's points are compared up to a translation of its own, so a moved piece keeps its
acceptance. 1.7 and 1.8 held only what was on the subject's own piece, with no allowance or fit:
such an entry still matches where there is nothing else to hold, and otherwise its warning is said
once more. Nothing is drawn, cut or printed from it, so the format version is kept (§4.5 rule 3),
and the released 1.6 schema carries it through open, edit and save (`accepted.test.ts`). An entry
whose cause no longer matches is kept, not pruned, and simply marks nothing — until accepting one more would take them past their
[limit](resource-limits.md), when those that mark nothing go first.

### 3.2d A hole counted with another — optional metadata (9.38)

A `hardware-hole` may carry `"countedElsewhere": true`: the maker's word that its hardware also goes
through a second hole, and is counted there, as one snap through a flap and a body is. Absent, the hole is
counted itself; no other value is valid. Which hole is the other is not stored, because the app does not
need it and would have to keep it true. Only the list to buy from reads the tick, so format 21 is kept
(§4.5 rule 3), and the released 1.6 schema carries it through open, edit and save (`fastener.test.ts`). A
counterpart's own is never read: its original's is, as its `fastener` is (§4.1m).

### 3.2e What a fold goes round — optional metadata (9.39)

A `fold-line` may carry `"holds": { "name": "D-ring", "insideMm": 25, "thicknessMm": 4 }`: the ring or
buckle it goes round, by the maker's name for it, its inside width and its wire. The name is held to what a
`fastener`'s is and both sizes to what its width is (§4.1m), so whatever opens can be edited. Absent, the fold
goes round nothing. Only the list to buy from and one warning read it: nothing is drawn, cut or printed from
it, so format 22 is kept (§4.5 rule 3), and the released 1.6 schema carries it through open, edit and save
(`foldHardware.test.ts`). A counterpart's own is never read: its original's is. How wide the leather is there
is never stored.

### 3.3 What is never stored

| Never stored | Because |
|---|---|
| Derived paths (offsets, mirrors, booleans) | Recomputed on load; storing them locks in algorithm bugs and bloats files |
| Stitch hole positions | Same — a wallet has hundreds; three parameters describe them |
| Flattened polylines of curves | Flattening is a rendering and export concern with a tolerance |
| Bounding boxes, lengths, areas | Cheap to recompute; guaranteed stale if stored |
| Selection, active tool, zoom, pan | Session state, not document state |
| Window size, theme, recent files | Application preferences — see §6 |

The last two rows matter for a subtle reason: if the viewport were in the document, panning would
mark the file dirty, and every save would produce a diff. Session state stays out.

## 4. Versioning and migration

### 4.1 The runner

The shape of it, as it stood at version 4; the chain itself, to version 15 today, is
`packages/persist/src/migrations/index.ts`.

```ts
const CURRENT_FORMAT_VERSION = 4;

type Migration = { from: number; to: number; migrate(doc: unknown): unknown };

const migrations: Migration[] = [
  { from: 1, to: 2, migrate: v1_to_v2 },   // derived features
  { from: 2, to: 3, migrate: v2_to_v3 },   // hardware holes
  { from: 3, to: 4, migrate: v3_to_v4 },   // frozen features
];

function loadDocument(raw: unknown, fileVersion: number): Project {
  if (fileVersion > CURRENT_FORMAT_VERSION) throw new NewerFormatError(fileVersion);
  let doc = raw;
  for (const m of migrations.filter(m => m.from >= fileVersion)) doc = m.migrate(doc);
  return ProjectSchema.parse(doc);        // zod — validate only after migrating
}
```

### 4.1a Version 9 — the paper a project prints on

`settings.paper` and `settings.orientation` (slice 5.5). Before them there was nowhere to store the
choice, so `exportPdf` fell back to `DEFAULT_PAGE_SETUP` and **every project ever saved printed A4
portrait**.

So `v8_to_v9` writes exactly that — `"A4"` and `"portrait"` — and the reason is not that they are
sensible defaults. A migration may describe what a document *already meant*; it may not decide
something new on the user's behalf. Anything else would change what comes out of the printer for a
file someone may already have cut a pattern from. `fixture.test.ts` asserts it across the **whole
corpus**, v1 through v8, not just the most recent file.

**The name is stored, not the dimensions.** A stored `210 × 297` would be a second definition of A4,
free to drift from the one in `packages/domain/src/paper.ts`. That module is also why the paper
vocabulary lives in the domain at all: `ProjectSettings` has to name it, and `domain` cannot import
`packages/export`.

**Margins and the verification strip are deliberately not stored.** They are constants in
`packages/export`, they are already correct, and changing them has print-accuracy consequences — a
setting nobody has asked for is a setting that can be got wrong.

### 4.1b Version 10 — construction guides

The optional project-level `guides` array holds `{ id, origin: { x, y }, angleRad }`. An absent
array means no guides. Guides are infinite, non-printing construction lines, separate from a
part's printed marking lines. Coordinates follow the ordinary millimetre range and input
quantisation; angles are finite radians, counter-clockwise from +X. Guide ids are unique and do
not collide with feature ids.

The v9→v10 migration is an identity: older projects had no guides, and none are invented on open.
The version increases because guides change what the board draws (§4.5 rule 2), even though
export output is unchanged. Guide parameters are written exactly so saving does not tilt a
vertical guide or change a diagonal snap. The loose schema preserves unknown fields on a guide
and its origin, and in-place edits preserve them too.

### 4.1c Version 11 — a row of holes

A feature of kind `hole-row`, always `derived` from a marking line with the op
`{ "type": "hole-row", "pitchMm": 25, "radiusMm": 2 }` (roadmap 4.14,
[domain-model.md](domain-model.md) §3.6a). The pitch and the radius are stored; the holes are not
(§3.3), so a row's five holes are placed again on every load. Both numbers are checked for range by
evaluation, which names the row, rather than by the schema, as a hole set's pitch is.

The v10→v11 migration is an identity: no older project has a row. The version increases because a
row is cut and printed (§4.5 rule 2): an older build would not know the kind, and refuses the file
rather than opening it without the holes. `fixtures/format/v11.lcp` holds a belt end with its row.

### 4.1d Version 12 — a piece's overall size

A dimension's end may be `{ "kind": "extent", "featureId": "…", "x": "min" | "max", "y": "min" |
"max" }`: a corner of the box the named feature's outline fills (Q15,
[domain-model.md](domain-model.md) §3.7). Which corner is stored; where it is, and so the size, is
read from the outline on every load (§3.3).

The v11→v12 migration is an identity: every older dimension is between anchors, which are
unchanged. The version increases because an older build would not know the end and would refuse
the dimension. `fixtures/format/v12.lcp` adds a belt end's overall width and height to v11's.

### 4.1e Version 13 — alignment marks

A seam may carry `marks`: `{ "kind": "ends" }` for its first and last paired holes, or
`{ "kind": "every", "n": 6 }` for pairs 6, 12, 18… (9.13, [domain-model.md](domain-model.md) §7).
`n` is a whole number of at least 1, checked by the schema. Which pairs are stored; where the marks
fall, and which way they point, are read from the holes on every load (§3.3).

The v12→v13 migration is an identity: no older seam has marks, and none are invented on open. The
version increases because marks print (§4.5 rule 2): a 1.6 build would carry the field through as
unknown data and print the pattern without them. So a file saved from here on was format 13 until §4.1f, and 1.6
refuses it with its *update LeatherCAD* sentence. `fixtures/format/v13.lcp` sews the v12 pocket's new
hole set to the panel's with a mark at every fifth pair.

### 4.1f Version 14 — the iron's tooth

A stitch-holes op may carry `tooth`: `{ "kind": "slit", "lengthMm": 1.925, "widthMm": 0.4,
"slantDeg": 45 }` or `{ "kind": "round", "diameterMm": 1.2 }` (9.26, D25,
[domain-model.md](domain-model.md) §3.3). Values, never a style's name or a preset id. The schema
refuses a size that is not more than zero and a slant that is not a finite number; a slit longer
than the pitch loads and is evaluation's to name (`PARAMETER_INVALID`, `at-most`). Unknown fields
on a tooth are kept (§4.3). The outline a laser cuts is drawn from it on every export, never
stored (§3.3).

The v13→v14 migration is an identity: no older hole set has a tooth, and none is invented on open
(D26). The version increases because SVG and DXF cut it (§4.5 rule 2): a format-13 build would
carry the field through as unknown data and cut 1 mm centre marks. So a file saved from here on
was format 14 until §4.1g, and an older build refuses it with its *update LeatherCAD* sentence.
`fixtures/format/v14.lcp` gives the v13 panel's hole set an inverse Japanese slit and the pocket's
a round prong.

### 4.1g Version 15 — a piece cut as a mirrored pair

A part may carry `"mirroredPair": true` (Q21, seams spec §11): half its `quantity` is cut with the
template turned over. Present only when true, and only on an even quantity — the schema refuses
`false`, any other value, and an odd count with the flag. Which pieces are turned over, and the
caption that says so (*Pocket — cut 2, turn the template over for the second*), are worded on every
print, never stored (§3.3), and the file holds no words for them.

The v14→v15 migration is an identity: no older piece is a mirrored pair, and none is made one on
open. The version increases because the caption prints (§4.5 rule 2): a format-14 build would
carry the flag through as unknown data and print *cut 2*, and a maker would cut two lefts. So every
file saved from here on was format 15 (16 from §4.1h), which an older build refuses with its *update LeatherCAD*
sentence. `fixtures/format/v15.lcp` makes the v14 pocket, cut twice, a mirrored pair.

### 4.1h Version 16 — a piece's grain

A part may carry `"grainDeg"` (9.22): which way the leather's grain runs, in degrees
counter-clockwise from +X in the piece's own frame, which is the board's. A grain has no head, so it
is stored folded onto `[0, 180)`; the schema refuses anything outside it, and anything not a number.
Absent means the grain is not said, and nothing is drawn. Where the arrow goes on the piece and how
long it is are worked out on every evaluation, never stored (§3.3). A gesture that turns or flips a
whole piece turns its grain with it.

The v15→v16 migration is an identity: no older piece says its grain, and none is given one on open.
The version increases because the arrow prints (§4.5 rule 2): a format-15 build would carry the
angle through as unknown data and print no arrow, and a maker would cut across the grain. So every
file saved from here on is format 16, which an older build refuses with its *update LeatherCAD*
sentence. `fixtures/format/v16.lcp` gives the v15 panel a grain of 90°, up the piece.

### 4.1i Version 17 — a skive band

A derived feature's `op` may be `"skive-band"` (9.21): `widthMm`, how far in from the edge the
leather is thinned; `thicknessLeftMm`, what the skiving leaves; and a `run`, as an offset's. Its
feature is a marking line of purpose `"skive"` following a cut contour. The band's inner edge and
its hatching are drawn on every evaluation, never stored (§3.3). A width or a thickness that is not
more than zero is named by evaluation, as a row's sizes are.

The v16→v17 migration is an identity: a skive drawn by hand stays a drawn marking, and none becomes a
band on open. The version increases because the band prints (§4.5 rule 2): a format-16 build would
not know the op and refuse the file rather than print it without its band. `fixtures/format/v17.lcp`
skives the v16 panel 8 mm in along one short side, to 0.6 mm.

### 4.1j Version 18 — a piece's thickness, and what a fold folds round

A part may carry `"leatherThicknessMm"` (9.1a, E1), more than zero: one thickness for the piece.
Absent means not said. A fold line may carry `"nesting"`: `{ "layer": "outer" | "inner",
"otherPartId", "betweenMm" }`, which of the two layers its own piece is, the piece it folds with, and
what lies between them, 0 or more ([domain-model.md](domain-model.md) §3.4). The allowance read from
these is never stored (§3.3). A fold naming a piece the file does not hold opens, and says so.

**The v17→v18 migration rewrites data.** Until version 18 each fold said its own
`materialThicknessMm`, and nothing read it. The migration takes it off every fold and gives the piece
the folds' thickness where they agree. Where they do not, the piece keeps the **largest**, since an
outer cut too long can be trimmed, and `loadProject` returns a note naming the piece, what its folds
said and what was kept (`LoadedProject.notes`), which the app words and shows on open. The file saved
next holds one thickness, so it is said once. A fold that said nothing disagrees with nobody. Version
17 allowed a thickness of 0, which is read as not said; what version 17 would have refused is still
refused.

The version increases because a field moved: a format-17 build would look for the thickness on the
fold, and write files with it there. `fixtures/format/v18.lcp` gives the v17 shell 1.2 mm leather,
folded round the 0.8 mm panel with 3 mm between; `fixtures/format/v17-fold-thickness.lcp`, saved by
the version 17 writer, has folds that agree, disagree, and say nothing.

### 4.1k Version 19 — an outline opened at its fold

An outer cut contour may carry `"foldAllowance"`: `{ "foldId", "side": "left" | "right" }` (9.1b, E4).
The outline is opened at that fold, a fold line drawn in the same part, and the side named, facing the
way the fold was drawn, moves out. `source` stays the outline as it was drawn. **How far is not in the
file**, nor is the path it makes (§3.3): both are read on open, from the thickness and nesting of
§4.1j. So a corrected formula changes what a file draws and not the file.

A file whose outline names a missing feature, one that is not a drawn fold of its own part, or an
outline that is itself derived is refused. One whose fold cannot be read, or does not cross the
outline, opens, and the outline says so.

The v18→v19 migration changes nothing: no older outline says it is opened, and none becomes longer on
open, whatever its fold reads. The version increases because the field changes what is cut (§4.5
rule 2): a format-18 build would keep the field, not know it, and cut the piece short.
`fixtures/format/v19.lcp` opens the v18 shell at its fold.

### 4.1l Version 20 — a gusset fitted to its seam

A seam may carry `"gusset"`: `{ "side": "a" | "b", "joint"?, "fit"? }` (9.1c). `side` is the strip,
sewn round the piece on the other side. `joint` is how the two are joined: `"turned"`, `"on-panel"` or
`"round-panel"`; absent, it is not said yet. `fit`, `"start"` or `"end"`, says that the strip's outline
is made the length the seam needs, and which end of its stretch moves; absent, it is cut as drawn. **No
length is in the file** (§3.3): what the strip needs is read on open, from the two pieces' stitching
and the strip's thickness ([geometry.md](geometry.md) §9b). So a corrected formula changes what a file
draws and not the file.

A side, joint or end that is not one of these is refused. A seam whose gusset cannot be read or fitted
opens, and the outline says so.

The v19→v20 migration changes nothing: no older seam says it has a gusset, and no piece changes length
on open. The version increases because `fit` changes what is cut (§4.5 rule 2): a format-19 build would
keep the field, not know it, and cut the strip as it was drawn. `fixtures/format/v20.lcp` adds to v19 a
front with round corners and a 360 mm strip fitted round it.

### 4.1m Version 21 — a hole knows its hardware

A `hardware-hole` or a `hole-row` may carry `"fastener"`: `{ "name": "Line 24 snap", "widthMm": 14.3 }`
(9.3a), the hardware it is for and the diameter of its widest part; on a row, every hole's. Absent, it is
not said. **They are values, never the id of an entry in anybody's list** (§3.3, as an iron's pitch is), so
the file opens the same on a machine that has never heard of that snap. `hardwareType` gains `"stud"`.

A fastener is refused, on open and on save, when its name has nothing to read — empty, blank, or only
control and bidirectional characters — or when its width is not above zero once stored to 0.0001 mm, or is
over 100 000 mm (§5). That is just what `setFastener` refuses, by one rule both read (`isHardwareName`,
`isHardwareWidth`), so whatever opens can be edited. A width narrower than its hole opens:
the command refuses to make one, and the file is not where to argue about it. A field it does not know
inside `fastener` is kept (§4.3). A counterpart's own `fastener` and `hardwareType` are not read — they
are its original's ([domain-model.md](domain-model.md) §3.6). So an older file whose mirrored pair had two
types, which 1.8 let a maker set, now reads the original's for both: nothing in it is rewritten, but its
production summary can count them differently.

The v20→v21 migration changes nothing: no older hole says what it is for, and no name is changed on open.
The version increases because of `"stud"`, which a format-20 build cannot read, and because that build
would keep a `fastener` without knowing it and show a hole without its hardware.
`fixtures/format/v21.lcp` adds to v20 a clasp with a snap mirrored across a fold and a stud, and a row
of 9 mm rivets.

### 4.1n Version 22 — a hole placed from an edge

A `hardware-hole` may be derived from an outline or a cut-out by a `from-edge` op (9.24a):

```json
{ "type": "from-edge", "radiusMm": 2, "edge": 0, "insetMm": 12,
  "along": { "from": "middle", "offsetMm": 0 } }
```

or, for the way along, `{ "from": "side", "side": "after", "insetMm": 20 }`. `edge` is the corner the edge
starts at, `insetMm` is square to it into the leather, and `side` is which end it is measured from, `before`
or `after` the way the outline runs ([domain-model.md](domain-model.md) §3.6). **Where that puts the hole is
never stored** (§3.3). A distance may be below zero, as far as any coordinate; a size may not. A file is
refused, on open and on save, for an `edge` that is no whole number from zero up, a `from` or a `side` it does
not know, and a derivation the table has no row for (domain-model §4.2). An edge its outline does not have
opens: the drawing says so, as it does of a run's corner.

The v21→v22 migration changes nothing: every older hole is where it was put. The version increases because
a format-21 build cannot read the op, and refuses the whole file. `fixtures/format/v22.lcp` adds to v21 a
flap with a snap in the middle of its rounded end, one in from two edges, and a rivet beside a cut-out.

### 4.2 The rules

1. **Version 1 and a working runner ship with the first save implementation**, before any release.
   Retrofitting migrations after real user files exist is the kind of pain that is entirely
   avoidable by spending an hour now. (Risk R10 in [architecture.md](architecture.md).)
2. **A shipped migration is immutable.** Never edit one; if it was wrong, write another after it.
3. **Never delete a migration.** The chain must reach back to version 1 forever.
4. **Every version bump commits a fixture.** `fixtures/format/v1.lcp` is a real file from the v1
   writer and is **never regenerated** — rewriting it would delete the only proof that an old file
   still opens. Only the current version's fixture is regenerated, with
   `UPDATE_FIXTURES=1 pnpm test packages/persist`. `fixtures/format/v<N>.lcp`, a real file saved by that
   version, with a test that opens it and asserts the resulting document. That corpus is the only
   thing that proves the chain still works, and it costs one file per bump.
5. **Migrations run on raw JSON**, before zod validation. Validating first would reject old files by
   definition.
6. **A newer file is refused, not guessed at.** Opening `formatVersion` above `CURRENT` shows "This
   file was made with a newer version" rather than silently dropping the fields it does not
   recognise.

### 4.3 Unknown-field preservation

Within a known version, unknown properties on known objects are **preserved** through a load/save
cycle rather than dropped. This means a file touched by a newer minor build is not quietly damaged
by an older one. It is cheap to implement in the deserialiser, and it removes a whole category of
data-loss bug reports.

**How (5.2):** every object in `ProjectSchema` is a zod 4 `looseObject`. An unknown key stays on the
object it was found on, the app carries it untouched, and `stableJson` writes it back, so an
unedited round trip is byte-identical.
- **The guarantee.** Unknown data is **never silently discarded** by opening, by saving, or by an
  ordinary in-place edit, one that changes an object and keeps it. Every command copies the project,
  its settings, parts and features when it changes them. It also copies a feature's source, shape
  and derivation when it moves, turns, scales, retypes or re-parameterises them.
- **The exception.** Unknown fields are not carried over when an edit **replaces** an object with a
  new one of a different kind, or **recomputes** a geometric primitive. Two edits do that:
  - **freezing** a derived feature into drawn geometry replaces its derived source with a path;
  - **moving or transforming a drawn path** recomputes the path and its segments. The source that
    holds the path is kept.

  Unknown fields on the replaced object go with it, because this build cannot tell whether a field
  it has never seen still describes the new object. The feature, and every object the edit kept,
  keep theirs. Both edits are pinned by tests (`apps/desktop/src/renderer/src/unknownFields.test.ts`)
  so that the exception is documented rather than implied.
- **Numbers** in unknown fields are written to six decimals, like every number in the file.
- **The manifest** describes the writer and is written fresh on every save, so it is not preserved.
- **Security.** zod neither keeps nor honours a `__proto__` key, and known keys are validated
  exactly as before.
- **Why not the `_ext` bag first sketched here.** The behaviour is identical, including under edits.
  The bag would need a tree walk in each direction and an `_ext` field on every domain type, and
  nothing in the domain would read it. See
  [the design](superpowers/specs/2026-09-23-unknown-field-preservation-design.md).

### 4.4 Migrations are not the only forward-compatibility tool

Because derived geometry is recomputed rather than stored, many changes that would be breaking in
another format are free here. Improving the offset algorithm, changing the flattening tolerance, or
fixing a corner-policy bug all improve existing files with **no migration at all** — the parameters
did not change, only their interpretation. This is a real, ongoing dividend of §3.3.

### 4.5 The compatibility policy for 1.x

*Accepted at the 1.0 boundary review (2026-09-23).* Until then each rule was followed in practice,
but nothing stated what a release promises.

1. **Backward, always.** Every file any released version wrote opens in every later version.
   Migrations are immutable (invariant 9), and the corpus (§4.2 rule 4) proves each one.
2. **A change to what is drawn, cut or printed bumps `formatVersion`.** An older build refuses the
   newer file with a sentence that tells the maker to update. It never opens a file whose meaning it
   would silently get wrong. A new optional geometric parameter is exactly that case: an older build
   would ignore it and cut the wrong thing.
3. **A metadata-only addition keeps the version.** That means a note, a colour, or a display hint:
   nothing that changes what is drawn, cut or printed. An older build opens the file and carries the
   field through open, edit and save (§4.3). This is the case §4.3 exists for. Under rule 2 alone it
   would never arise.
4. **Unknown data is never silently discarded during load, save, or an ordinary in-place edit**
   (§4.3). Two things are not preserved, and both are documented:
   - the manifest, which describes its writer and is rewritten on every save;
   - the unknown fields of an object an edit replaces or recomputes: a frozen feature's old source,
     and a moved path and its segments.

No supported-version window is needed. Rule 1 makes compatibility unbounded backwards, and rule 2
keeps forward compatibility safe by refusing rather than guessing.

## 5. Validation on load

`zod` schemas mirror the domain types and run at the load boundary — the one place untrusted data
enters the system.

After the schema, the **reference graph** is checked (`domain-model.md` §8.2, S1–S4): a feature
following one that does not exist, a loop, a derivation the compatibility table does not allow, or a
repeated id refuses the file, naming the feature. A file can satisfy the schema and break the graph,
and everything past the loader assumes a sound graph
([ADR 0009](adr/0009-explicit-resolution-when-deleting-a-source.md)).

- Parse failures produce a **path-qualified message** (`parts[2].features[0].source.distanceMm:
  expected number, got string`), not "invalid file".
- A part's structure is checked the same way (S5, S6): a part with two outlines, or an outline that
  encloses nothing, refuses the file. Only hand-editing or a bug can make such a file.
- Numeric sanity: reject `NaN`, `Infinity`, and coordinates outside ±100 000 mm —
  `COORDINATE_LIMIT_MM` in `packages/core/src/quantise.ts`, which every number field and the typed
  size chips refuse past too, so the app never holds a value its file would refuse.

**Principle: recover where recovery is unambiguous; refuse where it is not.** A user's project file
is hours of their work.

Every refusal says why as a fact, `InvalidProjectFileError.refusal` — not an archive, not a
project, an entry missing or not JSON, the schema broken at a path, or the design's reference
graph (with its `problems`) — which the app words (ADR 0018). The error's message says the same in
English for a log and a test, and is never shown.

Operational work limits are checked separately from the schemas: ZIP expansion and JSON/project
counts are bounded before expensive preparation, with a typed `ResourceLimitError` rather than a
partially opened project. Schema-valid files beyond the capacity limits are refused without
changing their bytes. The rationale, compatibility implications and recovery behavior are in
[Resource limits](resource-limits.md).

## 6. What lives outside the file

Application preferences go in `$XDG_CONFIG_HOME/leathercad/` (falling back to `~/.config/`):

```
~/.config/leathercad/
├── preferences.json      the frame as the maker left it, My tools, and the recent projects (8.2, 8.7, U.13)
├── printers.json         per-printer calibration factors — see printing.md §8
└── templates/            the maker's templates, saved pieces among them (8.14, 9.7)
    ├── *.lcp
    └── templates.json
```

`preferences.json` (8.2) and `printers.json` (7.5) exist so far. The first is written by the main process alone, atomically,
and read once at start-up. A quit waits for a change still being written — one made as the window
closes, such as the open tabs — and logs one that fails, the file before it still whole:

```json
{
  "version": 2,
  "legendOpen": true,
  "selectionBar": true,
  "smartGuides": true,
  "toolRailCollapsed": false,
  "partsFolded": false,
  "propertiesFolded": false,
  "language": "system",
  "lengthUnit": "mm",
  "leatherAreaUnit": "dm2",
  "newProjectPaper": "A4",
  "newProjectOrientation": "portrait",
  "irons": [{ "id": "ks-3.85", "name": "KS Blade 3.85 mm", "pitchMm": 3.85 }],
  "defaultIronId": "ks-3.85",
  "stitchMarginMm": 3.5,
  "leatherThicknessMm": null,
  "pocketEaseMm": null,
  "keyBindings": { "save": [{ "code": "F5" }] },
  "exportRoles": ["cut", "hardware"],
  "lastPrinter": "Workshop_LaserJet",
  "recentFiles": ["/home/maker/Patterns/Wallet.lcp"],
  "session": { "projects": ["/home/maker/Patterns/Wallet.lcp"], "active": "/home/maker/Patterns/Wallet.lcp" }
}
```

`exportRoles` is the layer roles an SVG or DXF export last kept (6.4), by the domain's role names;
`null` is every role, and an empty list is a choice too. The export dialog names the intent from
them, so no intent is stored. It is the app's, never the project's: a `.lcp` records no export.
`lastPrinter` is the printer a job was last sent to, by the system's name for it, and `null` before
one is. It is this computer's, so no `.lcp` holds it either.

Unlike a project, **nothing in it is worth refusing to start over**: a damaged file, a wrong type
or an unknown field falls back field by field to the defaults, and a newer version's extra fields
are ignored. `recentFiles` holds at most ten absolute `.lcp` paths, most recent first, and only
paths the maker chose in the app's own dialogs — a recent project is granted because it is on
this list, so the list is never a way to reach any other file (`PathGrants`, 8.6b). A project that
has gone is taken off the list when it is chosen. `session` is the tabs open when the app last
closed (8.12), in the strip's order, and the index of the one in front: each a project's `path`, a
`kept` copy's name, or both, with its `view` and its `camera` (centre in millimetres, zoom in
percent). A start opens them again, the files still on disk. By the same rule it holds only paths
chosen in the app's dialogs, at most thirty of them; tabs with a kept copy are not counted, since
nothing else holds their work. A kept copy is unsaved work written as the window
closed with *Keep unsaved projects* on: an ordinary `.lcp` named for its tab in `unsaved/` beside
this file, let go at the next start once nothing names it. A start that opens one goes on naming it
until newer work of that tab is on disk, a recovery copy or a save, so a crash soon after loses
nothing (QA3). One that is damaged is told, with where it is, and renamed `.corrupt`, which nothing
deletes. One that could not be read, or that this build cannot open — a newer version's, or one past
its [limits](resource-limits.md) — is told, left as it is, and named in `session` still, with its
project, so the next start tries again. With `session` itself lost — this file damaged — every copy
in `unsaved/` is opened again and none let go, and the file says nothing of a session until one is
kept; if `unsaved/` cannot be looked in either, that is told, and none is kept until it can be. A
closing window whose session cannot be written asks about the work instead. **Nothing is deleted or
written over on the strength of a failed read:** this file, `printers.json` and
`templates/templates.json`, when there and not readable, are neither written nor moved, and are read
again before each change. Until then a change to the settings lasts for the session at most, which
the maker is told, and is not kept in place of what the file says once it can be read; one to a
printer or a template is refused; and the tabs open then are kept beside those the file lists, never
instead of them. A damaged file is set aside as `preferences.json.corrupt` (or
`printers.json.corrupt`, …) before the first write. `seen` beside a kept copy is
its project file's modification time as the app last knew it:
if the file has moved on by the next start, the maker is told. `pinnedFiles` are the recent projects
pinned to the top of the list, in the order pinned, kept by *Clear list*. The maker's project
templates (8.14) are ordinary `.lcp` files in `templates/` beside this file, each named as the
maker named it; the ones that ship are inside the app. `templates/templates.json` keeps what the
app knows about each template beyond its file, by its id (`builtin:<id>` or `mine:<name>`): the
maker's `description` and `tags` (pieces saved as a template, 9.7, are tagged `piece`), whether it is `pinned`, and `usedAt`, when a project was last made
from it. A damaged one is read as empty, and set aside before it is written. `templateSort` and
`templateShow` here are how the picker was last ordered and filtered. The rail's collapse applies to a wide window
only; below 1280 px it collapses by itself, and opening it there lasts the session. `partsFolded`
and `propertiesFolded` are the panels the maker folded to their strips (U.5), where the window has
room to dock them: a narrow window folds a panel by itself and never writes either, and focus mode
is the session's alone. `language` is
the interface's: `system` to follow the operating system, or the tag of a language the app supports
([ADR 0018](adr/0018-interface-language.md)); one this version does not support follows the system.

The file's `version` is 2 (U.10). On a window with room, the canvas legend opens with names; a
window 1024 px wide or narrower, or shorter than 720 px, folds it to its chip for the session and
never writes this. Version 1 wrote `legendOpen: false` out whenever any other preference changed,
so a stored `false` cannot be told from the default it used to be: a version 1 file is reset to the
new default once, and version 2 records the maker's real choice from then on.

`selectionBar` (U.17) is Settings › Appearance's switch for the bar under the selected piece — its
stitching and the next step. On by default; off, the bar is not drawn and its key (F6 unless
moved) does nothing. A file written before U.17 has no such field, and the bar is on: the version
stays 2, as for `keyBindings`.

**Units and paper** (9.32). `lengthUnit` (`mm` or `in`) and `leatherAreaUnit` (`dm2` or `ft2`) are what
the app shows, and neither is ever in a `.lcp`: a project is millimetres, and one opened by two
makers shows each their own. `newProjectPaper` and `newProjectOrientation` are copied into a new
project — a blank one, an imported SVG's, one from a template that ships — which then keeps its own
(§3); a project from the maker's own template keeps that template's. They are taken from the system once: a **first run** — no
`preferences.json`, and no log from an earlier start — whose first system language is `en-US` or
`en-CA` starts in inches, square feet and on Letter, and writes that at once. Anywhere else, and in a
file from before 9.32 or a damaged one, they are `mm`, `dm2`, `A4` and `portrait`, so updating
changes no one's units.

**The first piece** (9.42). `firstPiece` is how far a new maker's checklist has got: `shown`, `done` (how
many of its five steps, 0 to 5, always taken in order), `path` (the piece's project, once saved) and `askAfter`
(the day after which the maker is asked about the sample, `YYYY-MM-DD` by this computer: the day
the print measured true, or they last said *Not yet*). A first run, as above, starts it
shown. In a file from before it, or with any of it damaged, it is hidden with nothing done.

**My tools** (U.13) are the maker's irons and starting values, in this file rather than a library
of their own. `irons` is a list in the maker's order, each with an `id`, a `name` and a `pitchMm`;
an iron without a name, a positive pitch or an id of its own is dropped, and the rest kept. A file
written before My tools has no `irons`, and starts from the irons the Iron menu offered then; a list
the maker emptied stays empty. `defaultIronId` is always one of `irons`, the first when it names
none, and `null` only with none. `stitchMarginMm` is a positive length (3.5 when not); and
`leatherThicknessMm` is a positive length or `null`, which is the default — a thickness is a
measurement of the maker's leather, and none is invented. `pocketEaseMm` (9.14b) is the same: a
positive length or `null`, copied into a new pocket requirement as its ease, which is 0 when none
is set. `hardware` (9.3b) is the maker's snaps, rivets and screws, each with an `id`, a `name`, a `type` (a
hardware hole's, `other` when it is not one), and a `holeMm` and a `widthMm` that are positive lengths or `null`,
not said yet. An entry without a name or an id of its own is dropped; a size that is no length, or a hole its
hardware would fall through, becomes `null`. A file from before it starts from a few common ones, and a list the
maker emptied stays empty. `lastHardwareId` is what the Hardware tool places next: one of them, or `null` for just
a hole. **Nothing here reaches evaluation**: the
app passes these values to the command that makes a stitch line, a hole set, a seam allowance or a
piece, and that stores its own copy (a hole set its pitch and the iron's name, a piece its thickness), so a project
evaluates the same on a machine with other tools. A project's own `settings.defaultStitchInsetMm`
and `defaultIronPitchMm` are what a command takes when no maker's value is passed — a headless
caller, or a maker with no irons.

**The maker's keys** (U.12) are `keyBindings`: only the commands changed in Settings › Keyboard
shortcuts, by the app's command id (`save`, `tool.rectangle`, `arc`), each with the keys it has in
place of its defaults — one to four, each a `code` (`KeyboardEvent.code`, a letter as `KeyA` for the
key that types *a* wherever the layout puts it) with `mod` (Ctrl, ⌘ on macOS), `shift` and `alt`
when held, or a `char` with `mod`, as some defaults are. A command left out keeps its defaults, so
a new default reaches every maker who never moved that key; a key changed back to its default is
not stored. A command this version does not know or lets no one change (Esc, Enter, a text field's
own keys, the menu key; Quit on macOS, the app menu's own ⌘Q), a key that is not one — Esc, Tab,
Enter, a modifier alone, a bare arrow, a digit, `.` or `,` with nothing held (the board types
sizes with them) — and a change that gives a key another command in the same place already hears
are dropped, the later of two first; the rest is kept. A file written before U.12 has no
`keyBindings` and every default. The version stays 2: a new field with a default is not a change of meaning.

New problem-navigation defaults (9.15) yield to saved custom bindings. If F8 or Shift+F8 was
already assigned, its existing owner is kept and the conflicting new command (`nextProblem` or
`previousProblem`) is stored with `[]`, meaning unassigned. Only commands explicitly opting into
this upgrade behavior accept an empty override; other empty arrays still fall back as before.
Settings shows *Not assigned* and lets the maker choose a key or reset it with the usual clash
check. Older versions ignore these unknown command IDs; the preferences version remains 2.

**The interface's language never reaches a project.** A `.lcp` holds no words chosen by it — problem
sentences, undo labels and panel text are the app's, worded as they are shown — so a project reads
the same in every language. What the maker typed, names included, is theirs and is kept as typed.

**`printers.json`** (7.5) holds each calibrated printer's scale correction, by its CUPS queue name:

```json
{ "version": 1, "corrections": { "Brother_HL_L2442DW": { "x": 1.00503, "y": 0.99875 } } }
```

`x` is across the paper and `y` along it ([printing.md](printing.md) §8.2). Only the main process
reads or writes it, atomically, and a correction counts as stored once it is on disk. A correction
scales every sheet sent to its printer, so one that is not two numbers within ±2 % of 1 is dropped
rather than guessed at. A file that is damaged or cannot be read is no correction, which the Print
Preview says; while such a file is set aside beside this one, as `printers.json.corrupt`, a printer
not listed may have had one, which is said too, and one measured since that needs none is listed as
`{ "x": 1, "y": 1 }`. It describes the maker's printer, never their pattern, so nothing of it reaches a `.lcp`.

What the app writes about *itself* is state, not configuration, and goes in
`$XDG_STATE_HOME/leathercad/` (falling back to `~/.local/state/`), per
[ADR 0015](adr/0015-local-logs-and-crash-dumps.md):

```
~/.local/state/leathercad/
├── logs/main.log         one megabyte, then main.old.log; nothing is uploaded
├── crashes/              native crash minidumps, kept locally
└── recovery/             crash-recovery copies, one per session (§7)
```

On Windows and macOS the same tree lives in the app's user-data folder (`stateDirectory()`).

The split is by lifetime and portability: **a `.lcp` sent to another leatherworker must open
identically on their machine**. Anything that would change what they see belongs in the file;
anything that reflects *their* setup — their printer's calibration, their theme, their window
size — belongs in preferences.

## 7. Autosave and recovery

*As built in 5.3b.* See [the crash-recovery design](superpowers/specs/2026-09-23-crash-recovery-design.md).

- **What and when.** While a tab's project has unsaved changes, it is written as an ordinary
  `.lcp` at most once a minute — every such tab, in front or not (8.13). It is never written in the
  middle of a drag, and never again until it changes.
- **Where.** `stateDirectory()/recovery/<pid>-<start>-<tab>.lcp`: one file per tab of a session,
  the tab's ULID naming it, never beside the project, and never under a project's name. Two
  sessions never touch each other's file. 1.5 wrote one per session,
  `<pid>-<start>.lcp`; such a copy is still found and offered.
- **How.** Every write goes through a temporary file and a `rename()` over the target. `rename`
  within a filesystem is atomic, so a crash mid-write leaves the previous copy whole. **The same
  applies to normal saves**: never write in place over the user's project. The data is flushed
  (`fsync`) before the rename and the folder after it (not on Windows, which cannot and need not),
  so a power cut cannot leave the new name on an empty file; a symbolic link is written through to
  its target, and the file keeps its permission bits (Q35). A save writes the document from before
  a drag still under way, never the drag's preview (Q36). And it never writes a file its own loader
  would refuse (QA2): `saveProject` checks the document as written — after JSON has made an
  infinity `null` and rounded to six decimals — exactly as `loadProject` does, and throws an
  `UnsavableProjectError` instead, so the file on disk stays as it was and the tab stays unsaved.
- **Made off the window's thread.** A save's, a copy's or a kept copy's bytes are made in a worker
  (PERF-009), from the document as it was when the save was asked for, which the worker is sent a
  copy of. The worker answers in the order it was asked, so writes still reach the main process in
  that order; a copy whose tab was saved, reloaded or closed while it was made is not written; and a
  window that cannot start the worker makes the bytes itself, so a save is never lost to it.
- **One after another, and never blindly.** A tab's saves run in turn, so the newest lands last
  (QA3). A file is open in one tab: *Save as…* over one another tab holds is refused, and so is
  *Rename…* onto its name, even when that file has gone from the disk (R19). A rename waits for
  the saves being written, and a save for the renames before it; and a project with no name takes its
  file's only once that file is written. The main
  process remembers each project file's modification time as the app last read or wrote it, and
  writes nothing over a file that has moved on since; the maker is asked, *Save as…*, *Replace it* or
  *Cancel*. A file marked read-only is refused.
- **On startup.** One LeatherCAD runs at a time (8.11), so a copy that is not this session's belongs
  to one that did not end cleanly, whatever program has its process number now (QA3). Each that loads is offered, newest first, one after another, each into a tab of its
  own.
  - *Recover* opens it **untitled and unsaved**, so it can never be saved over the file it came
    from.
  - *Not now* keeps it until the next clean exit.
  - A copy that is damaged is renamed `.corrupt`: never offered again and never deleted. The maker is
    told once, with where it is, after the offers. One that cannot be renamed is told again at the
    next start.
  - A copy that could not be read, or that a newer version wrote, is told and left as it is, for the
    next start to try again. One this build has no room for ([resource-limits.md](resource-limits.md))
    is left too. The copies behind any of them are still offered.
- **When it cannot be written** — a full disk, a folder it may not write to — the status bar says so
  once and until a copy lands again, not at each minute or after each save. The last whole copy stays
  as it was.
- **Cleanup.** A tab's copy is deleted when its project is clean again (saved or reloaded), when
  the tab is closed, and at a clean exit. A renderer crash keeps it through the quit that follows,
  and so does a window whose whole interface failed to draw (QA2): its renderer lives on, blank but
  for a notice, so the window tells the main process (`windowFailed`), writes each tab's latest
  work as it unmounts, and nothing of that session is deleted at quit.
  - **The invariant:** saving never leaves a stale copy that a later start would offer as newer
    unsaved work.
  - This session's writes, clears and take-overs run in the order they were asked, so a save that
    lands while a copy is being written clears it once the write is done, and *Recover* lets the old
    copy go only once the tab's own copy is written.
  - A clean exit waits for all of them, then deletes; a write that lands after it removes itself.

## 8. Companion formats

- **`.lcpart`** — reserved, not built. It was to be a single saved part for a user library; D5
  (the 1.7 plan) made that library the maker's templates instead, so a saved piece is an ordinary
  `.lcp` tagged `piece` (9.7, [domain-model.md](domain-model.md) §9).
- **`.lcp.json`** — an *export* option that writes the document as plain, pretty-printed JSON with
  no container. Not the native format, but worth having: it makes projects diffable in git, which
  open-source users and anyone version-controlling their patterns will want. Read support too, so
  the round trip is complete.

## 9. Tests this format needs

Detailed in [testing.md](testing.md); listed here so the format's obligations are visible in one
place.

1. **Round trip.** `parse(serialise(doc))` deep-equals `doc`, as a property test over generated
   documents, not just examples.
2. **Byte stability.** Serialising the same document twice produces identical bytes; loading and
   re-saving an untouched file produces identical bytes.
3. **Derived-geometry equivalence.** Evaluating a document, saving, loading, and re-evaluating
   produces geometry identical within `EPS_POINT`. This is what proves §3.3 is safe.
4. **Migration chain.** Every `fixtures/format/v<N>.lcp` opens and produces the expected document.
5. **Rejection.** A file with `formatVersion` above current is refused with the right error.
6. **Corruption.** Truncated ZIP, any byte changed, missing `document.json`, malformed JSON, wrong mimetype — each
   produces a specific, actionable error rather than a crash.
7. **Unknown-field preservation.** A document with extra properties survives a load/save cycle,
   byte for byte, at any object in it. It also survives the commands that copy the objects they
   edit (`unknownFields.test.ts` in `persist` and `apps/desktop`).
8. **Referential integrity.** A dangling reference or a cycle is refused with an
   `InvalidProjectFileError` naming the feature, never loaded half-broken and never a crash.

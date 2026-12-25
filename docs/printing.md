# Export and Printing

**Package:** `packages/export` (`packages/print` is reserved, not created)
**Status:** Implemented in 1.0. Where the code and this document disagree, one of them is a bug:
fix it in the same change.
**Last updated:** 2026-10-27

---

## 1. The requirement

A line the user drew as 100.0 mm must measure 100.0 mm on paper, verified with a steel rule.

Everything in this document exists to make that true and, just as importantly, to make it
*checkable* — because the failure mode is silent. A pattern printed at 97 % looks completely normal
until leather has been cut from it.

Accuracy budget:

| Stage | Budget | How it is enforced |
|---|---|---|
| Model → export scene | 0 mm | Exact; no transform applied |
| Curve flattening | ≤ 0.005 mm | Tolerance constant, asserted in tests |
| mm → PDF points | ≤ 1e-9 mm | Exact rational factor, double precision |
| PDF → paper | printer-dependent | Verification gauge + calibration correction (§8) |

The first three are the software's responsibility and are tested automatically. The fourth is the
printer's, and the job of the software is to make any error *visible* rather than to hide it.

## 2. The one rule: never print through the browser

`window.print()`, CSS `@page`, and the Chromium print dialog all sit between the model and the paper
and all of them can scale. "Fit to printable area" is on by default in most print paths and will
silently shrink output by 3–6 % to accommodate the printer's unprintable margin. That single default
is the most likely way this project fails.

**The application generates print-ready PDFs itself, as vector content, with exact coordinates.** It
then shows that file in its own Print Preview and hands the same bytes to the system print queue
with scaling explicitly disabled (§13). Where it cannot, it saves the file for the user to print
from a viewer at "Actual size".

A viewer is not a safe last step even at "Actual size". On Linux the scaling is decided by the
job's `print-scaling` option, and a job without one is fitted into the printer's margins by CUPS
itself (ADR 0019).

This is also why the choice of Electron over Tauri is not a printing decision: the webview is never
in the print path.

## 3. Pipeline

```
  ResolvedProject
        │  buildExportScene(project, options)
        ▼
  ExportScene            styled geometry in mm, page-independent, Y-up
        │
        ├──────────────────────────────────────────────┐
        │  paginate(scene, pageSetup)                  │  (no pagination)
        ▼                                              ▼
  Page[]                                         single-surface export
        │                                              │
        ├──▶ PdfWriter    ──▶ tiled PDF                ├──▶ SvgWriter ──▶ .svg   (6.2)
        └──▶ Canvas2D     ──▶ the Sheets view          └──▶ DxfWriter ──▶ .dxf   (6.5)
```

Two properties this buys, and they are the reason for the shape:

- **The print preview and the printed PDF call the same `paginate()`.** They cannot disagree about
  page count, tile placement, or overlap, because a disagreement would be a bug in one function
  rather than a mismatch between two implementations. Built (7.4a–7.4c) as one derived `SheetPlan`:
  the PDF writes it, and the app's sheet count, Parts labels and **Sheets view** read it. Everything
  a sheet prints besides its pieces — the verification strip, a tiled sheet's joins, crosses, edge
  arrows and clip — is one description, `sheetInk`, which the writer prints and the Sheets view
  draws. See [Design and Sheets](superpowers/specs/2026-09-24-sheets-workflow-design.md).
- **All writers consume the same `ExportScene`.** SVG, PDF, and DXF cannot drift apart in what they
  include or where they place it.

`packages/export` imports nothing from `editor` or `ui`, nor will `packages/print` if it is ever
created, so the whole pipeline runs headless — from tests, and from the CLI.

## 4. `ExportScene`

```ts
interface ExportScene {                // built (slice 6.1); text built in 4.11a
  projectName: string;
  parts: ExportPart[];                 // the paginator places whole parts (slice 7.1)
}

interface ExportPart {
  id: PartId;
  name: string;                        // the caption, generated: "Card holder — cut 2"
  quantity: number;
  paths: ExportPath[];                 // stitch holes included, as true-size circles
  texts: ExportText[];                 // built 4.11a: the part's caption
  boundsMm: Rect;                      // in the part's own coordinates
}

interface ExportPath {
  role: LayerRole;
  path: Path;
  style: PrintStyle;
}

// Laid out once by packages/typography and written as filled glyph outlines.
// No font is embedded in any export (ADR 0011).
interface ExportText {                 // built 4.11a
  role: LayerRole;
  source: string;                      // the string itself, for tests and diagnostics
  glyphs: readonly Path[];             // filled outlines, in millimetres
  sizeMm: Mm;
}

interface PrintStyle {
  widthMm: Mm;                         // TRUE millimetres, not screen pixels
  dashMm: readonly number[];           // empty is solid
  grey: number;                        // 0 is black, 1 is white; printed templates are black
}
```

Two things worth stating explicitly:

**Stroke widths are true millimetres here**, unlike on screen where construction lines are
screen-constant. A cut line printed at 0.2 mm is 0.2 mm on paper at any zoom. The default set:
cut 0.25 mm, stitch 0.15 mm dashed 2-2, fold 0.15 mm dash-dot, mark 0.10 mm, annotation 0.10 mm.
They come from the role table in `packages/render/src/theme/`, which the canvas reads too: **the dash
rhythm on screen is the one on paper**, in true millimetres, and an audit test in `packages/export`
fails if the two ever differ (F.4).

**Which items are included is an export preset**, resolved from layer roles
([domain-model.md](domain-model.md) §5) — "template print", "laser cut", "stitch guide". The user
chooses an intent; the preset chooses the roles.

Built (6.4) for the SVG and the DXF: a preset is a row of `EXPORT_PRESETS`
(`packages/export/src/presets.ts`), a list of the domain's roles — *template print* every role,
*laser cut* the cutting roles (`cut`, `hardware`: `isCutting`), *stitch guide* `stitch` and
`stitch-holes`. **The filter is in the scene**: `buildExportScene(resolved, name, roles)` keeps the
items and words of those roles, drops a part with nothing of them left, and sets each part's box and
caption from what remains, so the PDF, the SVG and the DXF cannot disagree about what a preset
holds and no writer filters. A part's caption is an `annotation` word, so a laser cut has none. The
default is every role: the scene as it was. The **PDF is not given a preset**: its scene is the
sheet plan's, which the Sheets view and the Print Preview read too, and a paper that shows
something other than the PDF's whole pattern would be two answers to "what will be printed". A
paper stitch guide is a decision for when someone asks.

**Overlapping cut outlines are an export advisory** (Q43). Before saving an SVG or DXF with the
`cut` role, the dialog names pieces whose visible, resolved outer outlines intersect, touch, or
contain each other at their board positions. This includes custom mixes and *Template print*,
since those files can also be sent to a cutter. Hidden, failed and missing outlines are excluded;
locking does not exclude an outline. The check uses outer contours rather than material regions,
so intentional nesting inside a cut-out also warns. *Export anyway* saves the original geometry;
the maker can instead cancel and move the pieces apart. It is not a design diagnostic: paper
templates may overlap, and PDF and Sheets continue to use their own layout.

**A dimension prints as drafting draws it** (4.10b): its extension lines, its line broken where the
number sits — the number centred on the line, reading along it — and a filled arrowhead on each end,
its tip on the extension line. The arrowhead is 2.5 × 0.85 mm, ISO 129-1's three to one, and the
break is the number's width and 1 mm either side: true millimetres, from `DIMENSION_MARKS` in
`packages/render/src/theme/`. When the arrowheads and the number do not both fit between the
extension lines, the arrowheads turn outside, pointing in; when the number and its clearance do not
fit either, the line is drawn whole and the number goes past the arrowhead at the far end, 1 mm
clear of it — decided from the number's real width, as the board decides from its own. The arrowheads are the one filled shape
in an export's pattern (`ExportPath.filled`): filled in the PDF and the SVG, and outlined in a DXF,
whose lines have no fill. The print test measures a dimension between its extension lines, since
its line is no longer one stroke.

**A seam's alignment marks print in the marking layer** (9.13). Each is a 3.5 mm tick square to
the stitch line at a chosen paired hole, starting 1 mm in from the hole's centre so the 1 mm hole
marker stays readable, pointing into the leather: in the `mark` role's line, 0.10 mm, its dash
rhythm 1–1.5 mm, so the tick is a dash, a gap and a dash with both ends inked. Both pieces of the
seam carry it at the same pair. The scene adds the ticks beside each part's own ink
(`alignmentMarks` in the domain, `alignmentTick` and `ALIGNMENT_MARK` in `render`), so the board,
the Sheets view, the PDF, the SVG and the DXF draw the same marks, and a preset without `mark` — a
laser cut — has none. They are never a notch in the cut edge, which would be a flaw where the
edge is burnished, and are not the registration crosses of §7, which join sheets of paper.

**A piece's caption says its size** (9.37): "Card pocket — cut 2 · 95 × 60 mm", the width and height it is cut
at, in millimetres whatever the maker reads on screen, to a tenth. They are the outline's, allowance and
all (`pieceSize`), and a rectangle's are along its own sides however it is turned. A drawn outline whose
straight sides are all square to each other is read along them too, the way nearest to how it lies, so a
turned rectangle converted to a path keeps its numbers; any other is read as it lies. A mirrored piece reads
the size of the piece it mirrors, however either is turned. A piece narrower than those words
keeps its name alone: a caption past a piece's edge takes room on the sheet (Q12), and a size must never
cost one. A laser cut has no captions, and so no sizes.

**Text on paper is outlines, not a font.** Every string printed — part captions, measurement values,
text labels, the verification strip's words — is laid out once in millimetres and written as
filled glyph paths from the vendored typeface. Nothing then depends on a viewer's or a cutter
program's font handling. It also retires pdf-lib's standard Helvetica, which cannot encode Polish
letters such as `ł` and `ę`: with it, exporting a part named "Przegroda główna" throws. The on-screen
canvas draws the same layout with the font itself. See
[ADR 0011](adr/0011-one-vendored-typeface-outlined-on-paper.md).

## 5. Pagination

Pure, fully unit-testable, no I/O. The highest-value function in the print package.

```ts
interface PageSetup {
  paper: PaperSize;                       // named or custom
  orientation: 'portrait' | 'landscape';
  marginsMm: { top: number; right: number; bottom: number; left: number };
  overlapMm: number;                      // default 10
  mode: 'tiled' | 'fit-single-page';
  registration: RegistrationOptions;
}
// A printer's scale correction is not part of the page setup: it belongs to the printer, and
// only Print applies it, as an option of the PDF writer (§8.2).

function paginate(scene: ExportScene, setup: PageSetup): Page[];

interface Page {
  row: number; column: number;            // 1-based
  label: string;                          // "R1C2"
  paperSizeMm: { w: number; h: number };
  contentRectMm: Rect;                    // region of the scene this page shows
  originOnPaperMm: Vec2;                  // where contentRect's origin sits on the sheet
  neighbours: { top: boolean; right: boolean; bottom: boolean; left: boolean };
}
```

Pagination counts the chosen layout's sheets, including assembly maps, before allocating any tile
grid (PERF-012). A plan beyond the work limit is refused whole, never clipped or scaled; an
alternate paper beyond it is unavailable in the picker. See [Resource limits](resource-limits.md).

### 5.1 Paper sizes

Stored in mm; converted to points only in the PDF writer.

| Name | mm | Points (× 72/25.4) |
|---|---|---|
| A5 | 148 × 210 | 419.528 × 595.276 |
| A4 | 210 × 297 | 595.276 × 841.890 |
| A3 | 297 × 420 | 841.890 × 1190.551 |
| A2 | 420 × 594 | 1190.551 × 1683.780 |
| Letter | 215.9 × 279.4 | 612 × 792 |
| Legal | 215.9 × 355.6 | 612 × 1008 |
| Tabloid | 279.4 × 431.8 | 792 × 1224 |

Plus user-defined custom sizes, which matter for roll printers and A4+ formats.

**What 1.0 offers** (slice 6.4a): A5, A4, A3, Letter and Legal, portrait or landscape, chosen in the
header beside *Export PDF* and stored in the project (`ProjectSettings.paper`, `.orientation`). The
header's paper button, Sheets, Print and the export dialog all edit that one setting (U.29, U.30). A2,
Tabloid and custom sizes are later.

### 5.2 Tile grid

Content area per page:

```
contentW = paperW − marginLeft − marginRight
contentH = paperH − marginTop − marginBottom
```

Adjacent tiles overlap by `overlapMm`, so the step between tile origins is `contentW − overlapMm`.
For a drawing of width `W`:

```
columns = max(1, ceil( (W − overlapMm) / (contentW − overlapMm) ))
rows    = max(1, ceil( (H − overlapMm) / (contentH − overlapMm) ))
```

The grid then covers `(columns − 1) × step + contentW`, which is generally wider than the drawing.
**Centre the grid on the drawing** so the leftover is split evenly rather than dumped on the right
and bottom edges. Users notice.

Worked example — a 400 × 300 mm bag pattern on A4 portrait, 10 mm margins, 10 mm overlap:

```
contentW = 210 − 20 = 190      step = 180
contentH = 297 − 20 = 277      step = 267
columns  = ceil((400 − 10)/180) = ceil(2.167) = 3
rows     = ceil((300 − 10)/267) = ceil(1.086) = 2
→ 6 pages
```

Rotating to landscape gives `contentW = 277`, `contentH = 190`, hence 2 columns × 2 rows = 4 pages.
The export dialog should compute both and say so, because saving two sheets on every print matters
to people who print a lot of patterns.

### 5.3 Margins and the unprintable area

Almost no consumer printer prints to the paper edge; 4–6 mm of unprintable border is typical.
Content placed there is silently clipped.

- Default margins **10 mm**, comfortably outside any consumer printer's dead zone.
- Warn below 5 mm: "Most printers cannot print within 5 mm of the paper edge. Content here may be
  cut off."
- Never auto-shrink content to fit the printable area. That is exactly the behaviour this whole
  design exists to prevent. If content does not fit, add a page.

### 5.4 `fit-single-page`

For small patterns — a card holder fits on one A4 — skip tiling entirely. This mode still refuses to
scale: if the drawing does not fit at 1:1, it reports that and offers a larger paper size or tiled
mode. It never silently shrinks.

### 5.5 Packing whole parts (7.8)

A part that fits the printable area is printed whole, never tiled. `paginate` packs those parts
before any tiled one:

- **Each part goes to the first sheet with room for it**, at the free place highest up and then
  furthest left (MaxRects, bottom-left rule). A small part fills the room beside a tall one, or
  room left on an earlier sheet. The shelf packer before it filled rows left to right and never
  went back, so a row was as tall as its tallest part and a sheet once left was never revisited.
- **Four orders are tried** — tallest, largest, widest and longest side first — and the one
  needing fewest sheets is kept, tallest first on a tie. The same parts always give the same sheets.
- **Parts are 6 mm apart** (8 mm before 7.8): room to cut each one out, not more paper.
- **A part prints as drawn unless turning saves paper.** The layout is made twice — as drawn, and
  letting a part turn a quarter counter-clockwise where as drawn it would need a sheet of its own
  or be taped — and the turned one is kept only when it needs fewer sheets, or as many with fewer
  taped. A part too large either way is taped, as drawn.
  - The turn is exact: (x, y) becomes (−y, x), by a matrix with no rounding in it. No scale.
  - The part's words turn with it. Its name reads up its left side, from the sheet's right edge,
    as drafting reads a turned dimension, so the cut-out template is the same shape either way.
  - The Sheets panel says *Sheet 1, turned*, since the board shows the part as drawn
    (Design's Parts tree no longer says where a part prints, U.8).
  - This lifts roadmap 7.2's "never turn until the model knows the grain", by decision
    (2026-10-01). A cut-out template carries nothing of the sheet it was printed on, and a taped
    join is the least accurate thing on a sheet. When grain arrives it will be an arrow on the
    part, and an arrow turns with it.

The bifold sample on A4 portrait took five sheets, its outer and lining each taped across two;
turned, it takes two, and nothing is taped. Over 2,000 random projects of 3 to 12 parts up to
260 × 200 mm, against the 62 mm block and the shelf packer: about half the sheets of A4 portrait
and of A4 landscape, and taped sheets down from 8,176 to 630 on A4 portrait. No project needed
more.

## 6. PDF output

Generated with `pdf-lib`. Pure vector; nothing is rasterised.

### 6.1 The unit conversion

PDF's default user space is **1/72 inch per unit**, so:

```ts
const MM_TO_PT = 72 / 25.4;    // 2.834645669291339…
```

Set the MediaBox to the paper size in points, place content at `mm * MM_TO_PT`, and **emit no
scaling transform anywhere**. Then 1:1 is not something the code achieves — it is the definition of
what it wrote. A tile is positioned by adding its offset to the coordinates, not by a transform, and
no Y-flip is needed: PDF is Y-up like the model, so the flip that Canvas2D and SVG require is absent
here. One fewer place to get it wrong.

**One transform is allowed, and only one (7.6b): the print form's quarter turn.** What *Print*
sends has every page upright, because printers take paper upright and CUPS cannot turn a landscape
page onto it without scaling it (§13). A landscape sheet is drawn on its upright page after one
`cm` at the head of the page's content stream:

```
0 1 -1 0 W 0 cm        % (x, y) → (W − y, x), W the paper's width in points
```

A quarter turn counter-clockwise, then across the paper's width. Every coefficient is 0 or ±1 and
the determinant is 1, so nothing is rounded, scaled or mirrored, and the sheet's 10 mm margins land
on the paper's. The sheet's foot — the verification strip — runs up the paper's right edge, and
reads the right way when the paper is turned a quarter clockwise. It is the turn 7.8 gives a part
(§5.5), applied to the whole sheet.

- **Not in *Export PDF*.** A file keeps the sheet as it was chosen, a landscape sheet as a landscape
  page, so a viewer shows it the right way up. Printing the file is a viewer's job and not safe in
  any form (§2): measured through this CUPS, a job without `print-scaling=none` is shrunk to 96 %
  whichever way the page lies.
- **No page `/Rotate`**, in either. It would show the print form the right way up in a viewer, but
  CUPS reads a page by how it is shown: `pdftopdf` keeps `/Rotate 90`, and the page then prints
  exactly as a landscape page does — cut off at 210 mm with scaling off, turned and shrunk to 96 %
  without (§13).
- A portrait sheet is the same in both forms, byte for byte.

**And one scale, only when a maker asked for it (7.5): a printer's calibrated correction.** Print to
a printer that was calibrated (§8.2) puts one more `cm` first on every page, before the turn, so it
acts on the paper's own axes:

```
x 0 0 y  W/2·(1 − x)  H/2·(1 − y)  cm     % about the paper's middle; W, H the paper in points
```

`x` and `y` are within ±2 % of 1, and the writer throws on anything else. Without a correction —
every file, every print to a printer never calibrated — no such `cm` is written and the bytes are
exactly what they were.

### 6.2 Per-page structure

1. MediaBox = exact sheet size in points; in the print form, the paper upright, with a landscape
   sheet turned a quarter on it (§6.1).
2. Translate so the tile's `contentRectMm` origin lands at `originOnPaperMm`.
3. Clip to the content rect **plus the overlap band**, so overlapping content appears on both
   neighbouring pages, which is what makes taping possible.
4. Draw the scene items intersecting that rect. On a tile, a path or glyph contour whose box —
   grown by its stroke's widest reach and a raster allowance — misses the clip is not written
   (`export/src/pdf/reach.ts`, PERF-002). The clip hides it anyway: every page renders
   pixel-for-pixel as it did when each tile carried the whole piece.
5. Draw registration marks (§7) outside the clip.
6. Draw the verification strip (§8.1) at the foot of the printable area: the gauge with the
   instruction to print at 100 % in it, and beside it the project name, the sheet label ("Sheet 2
   of 3", from 7.4a; the word is "sheet" on screen and on paper), `1:1`, the local date (not the
   UTC one) and the application's name. Inside the margins, like everything else printed (7.8, Q17).

### 6.2a Where it is written (PERF-002)

`exportPdf` runs in the app, in a **dedicated Web Worker of the renderer**, never on the main thread
of the window: pdf-lib compresses every content stream in one synchronous `save()`, which took half
a second on the 33-sheet strap with no frame painted and no click answered. The renderer's
`pdfWriter.ts` starts a worker per file (`pdfWorker.ts`, bundled by Vite as the pdf.js worker is,
and served from `app://leathercad` under the page's CSP unchanged: `script-src 'self'` covers
`worker-src`), sends it the sheet plan, the options and the moment to date the file with, and gets
the bytes back transferred, not copied. Cancelling is `terminate()`: closing the Print Preview,
changing the paper or the printer's correction, or closing the export dialog ends the worker
mid-write, and a file for a plan nobody wants is never shown or written. Writing to disk is still
the main process's `writeFileAtomic`, after the bytes exist, so a failed or cancelled export leaves
no file.

The worker runs the same `exportPdf`: the plan crosses by structured clone, and a test writes every
workload from the plan and from its clone and requires the same bytes (`pdfJob.test.ts`). **There is
no fallback to the main thread.** A worker that cannot start in a packaged app is a packaging fault
that the packaged smoke test must see, and a silent fallback would hide it; the export reports it
instead (`file.pdfUnavailable`) and writes nothing. The one-page calibration sheet (7.5) stays on
the main thread, where it takes a few milliseconds.

### 6.3 Document-level metadata

Title, author, creator, and creation date. Set the PDF's `/ViewerPreferences` `/PrintScaling
/None` — Acrobat and several other viewers honour it and will default the print dialog to "Actual
size". It is not universally supported, which is why the printed warning text and the verification
gauge exist as well. Three independent defences against the same failure.

### 6.4 What not to do

- No `Fit` or `FitH` open action that could imply scaling.
- No embedded raster preview of the geometry.
- No reliance on the viewer honouring anything. Assume the user prints from an unknown application
  with unknown defaults; the verification gauge is the backstop.

## 7. Registration and assembly aids

For tiled output, the difference between a usable pattern and a jigsaw puzzle.

**What 1.0 builds (slice 7.2a)**, which differs from the list below where marked:
- **Join lines** replace corner crosshairs and the trim line. There is one down the middle of each
  overlap band a sheet shares with a neighbour, in light grey 6-3 dashes, a rhythm no pattern role
  uses. It is drawn at the same model coordinate on both sheets.
- **Registration crosses** sit on the join lines, at the middle of the window's span and where two
  join lines cross. Being in model coordinates, they land on the same place in the pattern on every
  sheet. The maker cuts one sheet on a join line, lays it over the next, and matches the crosses.
- **The overlap is 10 mm**, with no setting yet.
- **Which sheets it joins** goes in the verification strip, after the sheet's number:
  `Bag · Sheet 3 of 5 · Strap, joins sheets 2 left, 4 right`, or with one neighbour `joins sheet 4
  to the right`. That is what a maker with sheets spread on a table needs; the dashed line and its
  crosses show how. A printed sentence of instructions on every taped sheet did not earn its room,
  and `R1 C2` was a grid reference nobody holding paper needs.
- **Edge arrows (7.2)** at each edge a sheet shares: square to the join, pointing at it, and named
  in ink with the sheet beyond — `Sheet 3` — the number the strip's `joins sheet 3 to the right`
  gives, from the same lookup. An arrow is in the join's grey and solid, 8 mm long with an open
  head, so it is never read as a cut, a stitch or a fold line, and it may cross the pattern as the
  join and its crosses do. Its tip stops 2 mm short of the join on its own sheet's side, so cutting
  on the line leaves it whole, and its neighbour's arrow faces it from the other side: one pair per
  shared edge. It sits 12 mm from the middle of the sheet's span, clear of the cross there. Sizes
  are true millimetres, from `PAPER_FURNITURE.edgeArrow` in `packages/render/src/theme/`; the
  placement is `edgeArrows`, in `packages/export/src/edgeArrows.ts`. Drawn by `sheetInk`, so the
  PDF, the Print Preview and the Sheets view all show them, inside the tile's clip.
- **An assembly sheet (7.2)** for each part taped into a grid — more than one row *and* more than
  one column — just before its tiles: a map of which sheet goes where. A strip, taped along one row
  or one column, gets none: its edge arrows already say how it joins, and a map would waste a
  sheet. The print test's 1 × 2 strap is such a strip, so it still prints on three sheets. Headed
  with the part and its sheets — `Gusset · assembly map of sheets 2–7` — and, in so
  many words, *Not to scale: a map of how the sheets join. Never cut from it.* with the one-line
  way to join them. Below that, each tile's share of the part — from the join on one side to the
  join on the other, or to the edge of its window where it has none — is a cell, the cells meeting
  where the maker cuts, each named with its sheet in its top left corner, over the part's outline
  in the join's grey. It carries the verification strip like every sheet, its line saying
  `Gusset, assembly map of sheets 2–7`. `assemblyDiagram` (`packages/export/src/assembly.ts`) is
  the map's maths; `sheetInk` draws it.
  - **The one reduced drawing on paper, and why that keeps the rule.** The map is drawn smaller by
    one factor, chosen to fill the printable area below its heading. That is not scaling content to
    fit a page (§5.3): the pattern itself is always on its tiles at 1:1, and the map is not the
    pattern but a picture of the sheets — the "thumbnail of the whole pattern with the tile grid
    over it" this section planned — said in words to be not to scale, drawn in grey and black
    lines with no stitch line, hole or caption a maker could cut or punch from.
  - **A sheet of the plan.** The assembly sheet is one of `SheetPlan.sheets` (`Sheet.assembly`),
    added by `planSheets` around `paginate`'s pages, so the sheet count, Parts, the Sheets view, the
    Print Preview and the PDF all count it and number it. A part's own sheets (`PartSheets`) are
    still its tiles, and Parts points to the map: `Sheets 2–7 · map on sheet 1`. Packing does not
    count it: a part is turned or taped exactly as §5.5 decides, and the map follows.
  - **It belongs to its part.** There is no setting, by the rule that the Sheets view has no layout
    controls. In the Print Preview the map is left out with the last of its part's sheets and put
    back with the first of them, and no other part's map moves; it can still be left out on its own
    (`leaveOut`, `apps/desktop/src/renderer/src/printSheets.ts`).
- **Not yet:** tape guides.

The grid follows §5.2 (the step is the printable area less the overlap, and the grid is centred). A
tiled part follows the packed parts on sheets of its own. A tiled part is never turned: it is tiled
only when it fits whole neither way (§5.5).

- **Corner crosshairs** at the exact corners of each page's content rect: 8 mm arms, 0.1 mm stroke,
  drawn in the margin so they do not overlay the pattern.
- **Overlap band** shown as a light hatch with a solid trim line along its inner edge, plus the text
  `overlap 10 mm`. The user trims on the line and butts the pages, or leaves the band and laps them.
- **Tile label** in the top-left margin: `R1C2`, plus `sheet 2 of 6`.
- **Edge arrows** on each side that has a neighbour, labelled with the neighbour's tile id — so a
  user with pages spread on a table knows what joins what. *Built in 7.2, labelled with the
  neighbour's sheet number, as above.*
- **Assembly sheet** as page 1 when there is more than one tile: a thumbnail of the whole pattern
  with the tile grid drawn over it and each cell labelled. Cheap to produce and it removes almost
  all of the confusion of tiled printing. *Built in 7.2, one for each part taped into a grid,
  before its tiles, as above.*
- **Fold/tape guides**: a 5 mm dotted line at the outer edge of the overlap band marking where to
  apply tape without covering pattern lines.

## 8. Scale verification and printer calibration

Two distinct mechanisms, deliberately separated.

### 8.1 Verification — on every page, always

One strip at the foot of the printable area of every sheet, **inside the margins** (7.8):

- A **100 × 5 mm gauge**: a box, ticked every 5 mm along its bottom like a rule.
- Written in it: *"Print at 100 % / Actual size — this box is 100 × 5 mm"*.
- Beside it, right-aligned in two lines, what the sheet is — `Bifold wallet · Sheet 1 of 2`, and
  on a taped sheet which sheets it joins (§7) — and where it came from: `2026-10-01 · 1:1 ·
  LeatherCAD`.
- In the corner, **LeatherCAD's mark**: the card pocket from the app icon, 5 mm tall, filled black
  with its stitch holes open. Drawn from the icon's own numbers (`brandMark.ts`), so nothing parses
  an SVG or embeds an image.

It turns a silent, expensive failure into a five second check. It is not optional and it is not a
preference.

**Why a long box, not a square.** Length is what shows an error. A print at 97 % — the usual
"fit to page" — is 3 mm short across the gauge's 100 mm, where a 25 mm square would be 0.75 mm
out, under two graduations of a steel rule. A scaled print is scaled both ways, so the long side
catches every viewer and driver setting. The short side catches only a print stretched one way by
10 % or more — at 10 mm it was 5 %, and a 50 mm square's 1 % was no better for the error that
really happens one way, a printer's few tenths of a percent, which no square a sheet could carry
shows: that is calibration's job (§8.2), with 200 mm lines. So the gauge is as tall as the two
lines of words beside it, and no taller; thinner would not make the strip thinner.

**What it replaced.** Until 7.8 a 50 mm square, a 100 mm ruler and two lines of instruction took
62 mm at the foot of every sheet — 21 % of A4 portrait, 30 % of A4 landscape — and the footer was
printed 5 mm from the paper edge, inside the margin the code calls unreliable (Q17). The strip
takes 8.5 mm — 5 mm of ink and 3 mm clear above it — and prints nothing in the margins. A4
portrait prints 190 × 268.5 mm, not 190 × 215; A4 landscape 277 × 181.5, not 277 × 128.

**On every sheet a maker can choose, whole.**
- `verificationLayout` in `packages/export/src/paper.ts` is the strip's one layout. The PDF writer
  draws from it, and `contentAreaMm` keeps the pattern at least 3 mm above it.
- The words sit beside the gauge where the sheet has room for the longest of them. On a narrower
  sheet, A5 portrait, they stack above it with the mark, and the strip reserves 7 mm more.

### 8.2 Correction — opt-in, per printer, a last resort

Some printers are genuinely, measurably off — laser printers commonly differ by a few tenths of a
percent, and often **differ between the two axes**, because the paper-feed direction and the
scanning direction have independent error sources.

**As built in 7.5.** A step of the Print Preview (§13), under the printer chosen there —
*Calibrate this printer…*, or *Calibrate again…* and *Remove correction* for one already
calibrated:

1. *Print calibration page* sends one page to that printer, on the project's paper, upright, with
   the job every print gets: a horizontal line across the paper and a vertical line along it, each
   ticked every 10 mm, longer every 50 mm and at its ends, and labelled with its length
   (`calibrationPage` in `packages/export`). Each line is the longest the paper takes inside its
   10 mm margins in whole centimetres, up to 200 mm: **190 × 200 mm on A4, Letter and Legal**, 200 × 200
   on A3, 120 × 150 on A5 — 200 mm does not fit across a sheet 210 mm wide. The page is
   never corrected, so what is measured is the printer's own error, whatever was stored before.
   While the step is open the preview shows that page, the bytes it sends (U.24g).
2. The maker measures both lines end to end with a steel rule and enters the lengths, quantised
   like every length typed. The fields start empty, and nothing can be saved until both are
   entered (U.24g). The step shows what the correction will do — *scaled +0.50 % across
   the paper and −0.12 % along it* — before it is saved.
3. `scaleCorrection = { x: drawnX / measuredX, y: drawnY / measuredY }` (`correctionFrom` in
   `packages/core`), exactly that division, is stored against the printer's CUPS queue name — the
   name the print job's `-d` takes, `lpstat -e`'s — in `printers.json` in the app's configuration
   directory, beside `preferences.json` (file-format §6). A reading equal to the drawn length
   stores nothing.
4. From then on the Print Preview writes the PDF for that printer with the correction (§6.1): one
   scale on each page's content stream, on the paper's axes, about its middle. The preview shows
   those bytes, as it shows every PDF it sends. Print waits for the chosen printer's correction to
   be known, so a calibrated printer is never sent an uncorrected job.

`x` is across the paper and `y` along it, as it goes through the printer. A landscape sheet lies
turned on its upright page (§6.1), so its own width takes the paper's `y`.

Guard rails, because this feature can also *cause* the problem it solves:

- Default is always `{ x: 1, y: 1 }`, and it writes the PDF byte for byte as before.
- A correction beyond ±2 % on either axis — `CORRECTION_LIMIT`, the edge itself allowed — is refused
  with: "This is almost certainly a print-settings problem, not a printer problem. Check that
  scaling is set to 100 % / Actual size and try again." The wizard says it and will not save; the
  main process refuses one over IPC; `printers.json` drops one on reading; the PDF writer throws on
  one.
- The correction is stored against a printer name and **never travels in the `.lcp` file** — it
  describes the user's hardware, not the pattern.
- **Only Print applies it.** *Export PDF* writes a file, which has no printer, and the preview's
  *Save PDF…* is offered only where the app cannot print — so with no printer chosen, and no
  correction. The Sheets view draws the sheets uncorrected.
- A sheet printed with a correction says so where it says `1:1` otherwise:
  `2026-10-28 · corrected for its printer: x 1.0050, y 0.9988 · LeatherCAD`. It no longer says
  1:1, because in its own units it is not: its gauge is 100.5 mm in a viewer, and measures 100 mm
  only from the printer it was corrected for. The gauge's own words stay — on that printer's
  paper, the box is 100 × 5 mm.
- A `printers.json` that is damaged, or that the disk will not give up, is no correction and never a
  crash, but it is said: the Print Preview tells the maker, for a printer whose correction is not
  known, that the print is not corrected. It is read again each time a printer is chosen, never
  written over on the strength of a failed read ([file-format.md](file-format.md) §6), and once set
  aside, a printer's correction stays not known until it is calibrated again. The store writes
  atomically, and a correction counts as stored only once it is on disk.

**Not measured on paper yet.** The tests prove the PDF carries exactly the correction and the
calibration page exactly its lengths; no printer has been calibrated with it and measured
(`print-verification-log.md`).

## 9. Physical verification ritual

Automated tests prove the PDF contains the right numbers. They cannot prove the paper does. Every
release, and at the end of every slice that touches export or printing:

1. Open `fixtures/projects/print-test.lcp` — a panel with a 100.0 mm dimension and a stitch line all
   round, a card pocket with a thumb scoop stitched on three sides, and a 275 mm strap tiled over two
   sheets.
2. Print it from the app: **Print**, then *Print 3 sheets* in its preview (§13). Where the app
   cannot print (Windows), *Save PDF…* there, and print from the system's PDF viewer at 100 %,
   actual size.
3. Measure with a **steel rule** (not a tape), and record the readings, following the procedure in
   `docs/print-verification-log.md`.

Holes are measured across a whole straight run — 25 holes, 24 gaps — rather than between two,
because a per-hole error of 0.05 mm is invisible individually and obvious across a span. The span
is the run's own achieved spacing times its gaps: on the panel's straight bottom run, 24 × 3.875 =
93.0 mm. The nominal pitch is the wrong number (glossary: *pitch* and *spacing*), and so is the
property panel's *Spacing*, which averages every run in the hole set.

`e2e/print-verification.spec.ts` makes the same measurements on the exported PDF, rasterised by
poppler, and `e2e/packaged/packaged.spec.ts` repeats them against the packaged app on each
platform. `e2e/print-preview.spec.ts` checks that what the Print Preview sends to `lp` is that
same PDF, measured the same way, with scaling off (§13). What none of them can reach is the
printer and the paper.

## 10. SVG export (6.2)

*Export SVG…*, in the menu beside *Export PDF*; `packages/export/src/svg/writer.ts`. For a laser
cutter, a plotter or a vector editor.

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="275mm" height="81.608mm" viewBox="0 0 275 81.608">
<title>LeatherCAD print test</title>
<g id="cut" fill="none" stroke="#1d2126" stroke-width="0.25" stroke-linecap="round" stroke-linejoin="round">
<path d="M 0 73.572 L 100 73.572 L 100 13.572 A 10 10 0 0 0 90 3.572 … Z"/>
</g>
<g id="stitch" … stroke-dasharray="2 2">…</g>
<g id="stitch-holes" …><circle cx="96.5" cy="70.072" r="0.5"/>…</g>
<g id="annotation" …><path d="…" fill="#8a5a2b" stroke="none"/></g>
</svg>
```

**What is in it, and where.** The scene the PDF is written from, so exactly what the PDF prints:
a hidden feature, a feature that failed to build and a part with only words are not in it
(`buildExportScene` decides, and the writers add no filter of their own). It is placed **as the
maker arranged it on the board**, each part's geometry in model coordinates — not as the sheets
pack it. Pagination, tiling, the verification strip and the registration marks are the paper's; a
laser wants the arrangement the maker made. So pieces that overlap on the board overlap in the
file: the print test lays its panel, pocket and strap on top of one another at the origin, and its
SVG does too. Each part's caption, which the scene sets above it, is in the file, on the
annotation layer.

**The page** is the box of everything drawn: curves and glyphs by their exact bounds, never their
control points, and no margin. Its left edge is `x = 0` and its top edge `y = 0`, wherever the
drawing was on the board (`SvgExportResult.boundsMm` says where). A stroke on the very edge is half
outside the page, which a cutter that follows the centre-line does not mind.

Rules that make the file actually 1:1 rather than merely nominally so:

- `width`/`height` carry **explicit `mm` units**, and the `viewBox` is `0 0` and the same two
  numbers, so one user unit equals one millimetre. Importers that respect physical units then get
  correct dimensions with no configuration.
- **No `transform`, anywhere.** Coordinates are literal millimetres.
- SVG is Y-down, so the writer flips: the drawing's top edge becomes the page's top. That is
  `modelToFile` in `svg/writer.ts`, the only place a Y is turned over in the file, applied by the
  geometry layer's own transform so an arc's sweep reverses with it; the sweep flag reads the
  reversed sweep and needs no flip of its own. A file has no viewport, so it is not
  `worldToScreen`. A test asserts a point at model y = +10 lands above one at y = 0, and another
  that a counter-clockwise arc stays counter-clockwise.
- **Numbers to the model's quantum**: four decimals of a millimetre (0.1 µm), written without
  trailing zeros (`100`, not `100.0000`). A coordinate that is not a number stops the export; it is
  never written.
- Plain `\n` line ends and UTF-8 on every platform, with an XML declaration and a `<title>` of the
  project's name, escaped, and with what XML cannot hold left out.

**Layers.** One `<g>` for each layer role, with the domain's role name as its `id` — `cut`,
`stitch`, `stitch-holes`, `fold`, `mark`, `hardware`, `annotation` — in that order and only for roles
with something in them. The DXF's layers have the same names. A stroke is its role's **true width in
millimetres** and a dash its **true rhythm**, from the one role table the canvas and the PDF read,
with the same round caps and joins the PDF draws.

*Colour is the canvas's*, not the PDF's black. A paper template is black and told apart by line
style, because it is photocopied; a file is read by software that sorts a drawing by colour — a
laser's layers — as well as by group, so each role has the colour it has on the canvas. Stitch lines
and their holes share the canvas's blue, so a laser operator separates those two by group.

**What is a circle, an arc, a curve.**

- A **stitch hole whose iron is said** (9.26, D27) is the outline its tooth cuts, in the
  `stitch-holes` group: a slit as a closed four-point `<path>`, a lozenge as long as the tooth and
  as wide as its blade, leaning at its slant; a round prong as a `<circle>` of its diameter. The
  scene draws it (`buildExportScene(…, 'outlines')`, `toothOutline`), and the writer only
  translates. **The PDF keeps the centre marks** — a hand maker pricks with the iron itself — so
  paper is unchanged and byte-identical for the same project.
- A **stitch hole whose iron was not said** (D26) is a `<circle>`, stroked and unfilled like the
  PDF's, at the 1 mm size the scene gives a hole marker, in the `stitch-holes` group.
- Any path that is one whole turn of an arc is a `<circle>`: a hardware hole is one, and so is each
  hole of a row of holes (4.14), at its true diameter in the `hardware` group — a row is punched,
  not pricked, so it has no marker size.
- **Arcs stay arcs** (`A`), and **cubics stay cubics** (`C`): nothing is flattened. An arc is cut
  into pieces of at most a quarter turn. SVG writes an arc by its endpoints and radius, and the
  reader works the centre out from them; for a half turn that is as sensitive as a square root at
  zero, and rounding an endpoint by 0.1 µm moves the far side of a 12.5 mm radius — a strap's
  rounded end — by up to 0.035 mm. Within a quarter turn rounding moves the arc by no more than it
  moved the endpoint. A property test finds the failure in a few runs if the rule is lifted.
- **Words are outlines**: one filled `<path>` for a string, all its contours in `d`, non-zero fill, in
  the `annotation` group. No `<text>`, no font, in this file or any other (ADR 0011).

**Nothing to export.** A scene that draws nothing has no size to give a page, so `exportSvg`
throws a `RangeError`, and the interface greys the item and says why.

**Tests.** `svg/writer.test.ts` parses the output back by hand — no SVG library — and checks the
frame, the flip, the groups and their styles, curves, numbers and title, and that the groups hold
what the plan puts on paper. Two properties over random lines, arcs (half and whole turns among
them) and cubics: the file's curves are the model's, flipped and moved, to within 0.5 µm, read
back through the SVG specification's own endpoint-to-centre conversion; and everything is inside
the page the file declares. `e2e/vector-export.spec.ts` exports the print test through the app and
measures the file: the panel 100.0 mm, its 25 holes 3.875 mm apart, the strap 275.0 mm, and the
dimension under the panel. Rendered by librsvg at 254 dpi (2026-10-07), the print test came out
2750 × 817 px: 275 × 81.6 mm, the right way up, its arcs bulging the right way.

**One export dialog** (U.30). Every file is made through it: *Export PDF* and Ctrl+E open it on
PDF, the menu beside the button on SVG or DXF. The format can be changed there; the Print Preview's
*Save PDF…* is not an export of a choice, and saves the bytes it shows without it. Switching the
format keeps the layers and the paper chosen. *Export…* has the focus, so the common export is one Enter. On PDF it holds the
project's paper (the control of §5.1) and no layers: paper gets every role. It stays open until a
file is written; a cancelled save changes nothing, a failed one is said in it, and while a PDF is
being written its choices are disabled and closing it ends the writer (§6.2a). A PDF that no app on
the computer opens is still written: the status bar says both. For every format it names the
pieces that will not be there — a hidden one, usually — as Print does, and it says when a PDF's sheet
is the scale check alone. A save dialog starts in the folder the project's file is in, on the
project's name, with a dash for what no file name may hold (`shared/fileNames.ts`).

**What it asks of an SVG or a DXF** (6.4): the three intents as radio buttons, each with a line saying what it holds; the layers — the
domain's roles, `construction` aside, which no feature has — as checkboxes, ticked as the intent
says and adjustable from there (*Laser cut*, then *Stitch holes* is the "plus stitch holes if
lasered" of the domain model, and says under it that each is cut as its iron's tooth, and that a
hole set with no tooth set is a 1 mm circle marking the centre — `STITCH_HOLE_MARKER_DIAMETER_MM` —
since a cutter would cut it at that size; a mix that is no intent says *Your own mix of layers*); and a line
that **reports the page** the file will have, from `drawingBoundsOf` — the box of what the chosen
layers draw, which §10 already defines, so a laser cut's page is the cut outline's box and not the
captions' — or says there is nothing to export and greys *Export…*. It reports and does not
compute: the roles are the preset's or the maker's, the scene is the one `exportSvg` and
`exportDxf` read, and the size is that scene's own. Focus starts on *Export…*, so Enter
exports as chosen (U.27's rule for a dialog that destroys nothing); Shift+Tab reaches the
layers and the intents, whose arrows move through them, and Esc leaves without writing.

**Bounds.** The page is the whole drawing's box, as the maker arranged it on the board, of the
layers chosen, and the dialog says its size. Exporting only some parts, or a window of the board,
is not offered: the docs describe a file as the board's arrangement (§10), nothing asks for a
part's own file, and a part chosen out of an arrangement is a different drawing from the one the
maker laid out. It is the one place to extend if someone asks, and the scene is where it goes.
Nor does the dialog say which paper a file would fit: an SVG and a DXF have no paper, and
`paperOptionsFitting` stays the Paper button's answer for the PDF.

**Remembered.** The roles last kept are an application preference (`exportRoles` in
`preferences.json`, [file format §6](file-format.md)), shared by both formats, and never in the
`.lcp`. The dialog names the intent from them, so a mix of the maker's own comes back as it was.

**Tests.** `presets.test.ts` holds the table to the domain's roles and `isCutting`; the
properties — over every subset of roles, a scene holds only those roles and every item of them
unchanged, a part's box is the box of what it holds, and a part with none of them is dropped; and
the documented case, a laser cut with cut and hardware items and no stitch-line or annotation
item, in the scene and in what the SVG and DXF write. `e2e/export-dialog.spec.ts` exports the
print test with *Laser cut* as an SVG and as a DXF and reads one layer, `cut`, back; adds a layer
to a preset and finds it at the next start; and uses the dialog by keyboard, with an axe scan of it.

## 11. DXF export (6.5)

*Export DXF…*, in the menu beside *Export PDF*; `packages/export/src/dxf/writer.ts`. For laser and
CNC programs. It draws what the SVG draws (§10) — the scene the PDF is written from, as the maker
arranged the board — in a different dialect.

**The dialect is R12 (`AC1009`).** The first draft of this section said R12 had `LWPOLYLINE` and
`$INSUNITS`; it has neither. `LWPOLYLINE` is R14's, and `$INSUNITS` and `$MEASUREMENT` came with
R2000 (the DXF reference lists them without a release; ezdxf, which writes strictly to the
specification, drops both from an R12 file). The choice was between R12 with those two header
variables added, and a minimal `AC1015` file:

- **R12 is the lowest common denominator, and it is small.** A valid R12 file needs only an
  `ENTITIES` section; every CAM and laser program reads it; LightBurn writes it itself, because some
  programs read nothing newer. An R2000 file wants a handle on every entity, subclass markers, a
  block record table and an objects section, and a strict reader refuses a file that has any of them
  wrong. A file that is right for LibreCAD and wrong for AutoCAD is worse than R12's plainness.
- **What R12 lacks, the writer does without.** No `LWPOLYLINE`: a curve is a `POLYLINE` with
  `VERTEX`es and a `SEQEND`. No spline: a cubic is flattened to 0.005 mm, the export tolerance. An
  R2000 variant with true splines is for later.
- **Units are the one thing R12 cannot say**, and a pattern that arrives 25.4 times too big is how
  that fails. So `$INSUNITS = 4` (millimetres) and `$MEASUREMENT = 1` (metric) are written as extra
  header variables. A header is a list of named variables, and a reader skips a name it does not
  know (vDraw's log reads *Unknown header variable $TITLE ignored*); QCAD's dxflib hands every one it finds to its
  host without looking at the version; LightBurn's *Auto-detect units* reads `$INSUNITS`. A reader
  that insists on R2000 for them will use its own unit setting — and the maker chooses millimetres
  there. That residual is why the interface says *millimetres* where the file is offered, and it is
  checked only for the readers named here.

**What is in it.**

- A line is a `LINE`, an arc an `ARC`, a whole circle a `CIRCLE`; none is flattened. DXF arcs run
  counter-clockwise from the start angle to the end angle, so a clockwise arc is written from its
  far end, and angles are degrees from 0 up to 360, to six decimals. A sliver of an arc is left
  out, and a sweep a hair short of a whole turn is a `CIRCLE`, because written to six decimals the
  two have the same start and end, which a reader draws as a whole circle.
- A **stitch hole is a `CIRCLE`** at the 1 mm size the scene gives it, not a `POINT`: laser software
  ignores points. A hole whose iron is said is its tooth's outline instead (9.26): a slit as its
  four `LINE`s, a round prong as a `CIRCLE` of its diameter. (The first draft offered either by an option; nothing asks for the option, and
  6.4 did not add it.) A hardware hole, a row's hole at its true diameter on the `hardware` layer (4.14), or any
  whole turn of an arc, is one too.
- **Cubics are `POLYLINE`s**: consecutive cubics are one open polyline, and a closed loop of cubics
  alone is one closed polyline, closed by its flag with no repeated vertex. A line beside a curve
  stays a `LINE`.
- **Words are outlines**: each contour of each letter a closed `POLYLINE`, on the `annotation`
  layer with the dimensions. No `TEXT` and no text style, so no font (ADR 0011).
- **Layers are the layer roles**, named as the domain names them and as the SVG names its groups —
  `cut`, `stitch`, `stitch-holes`, `fold`, `mark`, `hardware`, `annotation` — plus layer 0, and only
  roles with something in them. Each has a colour index of its own, because laser software maps a
  DXF's colours to its layers (cut black, stitch blue, holes cyan, folds green, marks grey,
  hardware magenta, annotation orange), and a linetype: `CONTINUOUS`, or for a dashed role a
  `LTYPE` of the role table's **true rhythm in millimetres** (`stitch` 2 on, 2 off).
- **Y is up, as the model is**: nothing is flipped. The drawing is moved so its lower left corner
  is the origin, as the SVG's page is, and `$EXTMIN`/`$EXTMAX` give its extents.
- **Lengths are written to four decimals** (`100.0000`), the model's quantum; a line a
  ten-thousandth of a millimetre long has no length in the file and is left out. A coordinate that
  is not a number stops the export.
- **CR LF line ends and ASCII**, on every platform, as AutoCAD writes it. There is no project name
  in the file; R12 has nowhere for one that every code page reads.

**Tests.** `dxf/writer.test.ts` reads the file back tag by tag, by hand: the sections, the header's
units and extents, the tables, each entity kind, the layers against the SVG's groups, and the same
two properties as the SVG — over random lines, arcs and cubics, the file's curves are the model's
moved, within 0.5 µm for lines and arcs and 0.0055 mm (the tolerance and a few quanta) for
cubics — plus mutation checks that a swapped arc, or a unit written wrongly, fails. The end-to-end
test exports the print test through the app and measures the DXF with a reader of its own:
the panel foot 100.0 mm, 25 holes 3.875 mm apart, the strap 275.0 mm, in R12, millimetres and
metric. LibreOffice Draw 26.2's DXF importer, an independent reader, opened the print test and
the bifold sample (2026-10-07): every entity, the layers' colours, the arcs the right way round and
the pieces where the maker put them. It rescales a drawing to its page and closes every arc with a
chord — it does that to a DXF holding one `ARC` too — so it checks the structure and not the units.

**Not yet:** LightBurn, or a laser, has not opened one: that is the maintainer's check, and the one
that tests the units. Presets, layers and the bounds are the SVG's (6.4, §10): the same dialog,
the same scene, so a DXF of a preset holds the layers an SVG of it does.

## 12. Other formats

- **PNG at a stated DPI** — for forum posts and messaging. Must burn the scale bar into the image
  and must never be presented as a printable pattern.
- **Hole and thread report (CSV / Markdown)** — per part: contour length, stitch line length, hole
  count, achieved pitch, estimated thread length at 4× seam length. Trivial to generate from data
  the evaluator already produces, and genuinely useful before starting a project. Planned as
  roadmap 9.12, the cutting and stitching list, which also settles the thread formula: the domain
  model says 4–5×.
- **G-code** — out of scope. Users with laser cutters have their own CAM and want DXF or SVG.

## 13. Printing from the app (7.6, 7.6b)

**Print → LeatherCAD's Print Preview → the printer.** The decision and what was measured are in
[ADR 0019](adr/0019-print-from-the-app.md).

**One PDF.** *Print* (the window's primary action, Ctrl+P) writes the PDF from the same
`SheetPlan` as *Export PDF*, in the print form: every page upright, a landscape sheet turned a
quarter on it (§6.1). The preview draws **that file** with pdf.js, so the sheets shown are the bytes
sent, not a second drawing. Only its view of a landscape page is turned back, a quarter clockwise,
so the sheet reads as the Sheets view shows it. `lp` then receives those bytes on its standard
input. The preview lists the design's problems first — the Problems drawer's list, in its order —
and prints with them all the same (R-06). Its choices are only those that cannot change the size
of what prints:

| Choice | What it does |
|---|---|
| Printer | One `lpstat -e` lists. Print starts on the one a job was last sent to from this computer (`lastPrinter` in `preferences.json`), or on the system default when that one is gone |
| Paper, orientation | The project's own page setup, in the one control the paper field and Sheets have too (`ProjectPaper`, U.29): `setPageSetup`, one undo step, and the PDF is written again |
| Which sheets | Ticked in the sheet list, which says what is on each, and counted beside the paper (*5 of 6 sheets*); sent as `-P`, so CUPS leaves the rest out of the same file |
| Copies | 1–99, `-n` |
| Calibration (7.5) | The chosen printer's correction, *Calibrate this printer…* and *Remove correction* (§8.2): measured on paper, never typed as a percentage |

Scale is shown as *100 % · locked*, the one wording wherever the paper is set: there is no fit,
shrink or percentage anywhere. Every job is:

```bash
lp -d <printer> -t <project> -n <copies> -P <sheets> \
   -o media=<paper> -o print-scaling=none -o fit-to-page=false \
   -o print-color-mode=monochrome                                      # the PDF on stdin
```

`print-scaling=none` is the IPP attribute CUPS 2.x and cups-filters' `pdftopdf` honour. Without it,
libcupsfilters defaults to `auto`, which fits the page into the printable area: 96 % on an A4 laser
with 4.23 mm margins. `fit-to-page=false` covers older CUPS. `print-color-mode=monochrome` tells a
colour printer to use black ink only, as the PDF draws in greys; a printer without the attribute ignores it. Printers and their paper sizes come
from `lpstat -e`, `lpstat -d` and `lpoptions -p <printer> -l`. These only read: the app never
changes a printer's settings. A printer that lists its paper and lacks the chosen size is not
sent the job. The main process checks every job (`apps/desktop/src/main/printing.ts`): the printer
must be one CUPS lists now, offering the paper when it lists its sizes, and nothing runs through a
shell.

The preview says what the app can and cannot promise. It sends the job with scaling off — *✓ No
scaling* — but a driver or a printer could still scale, so it asks for the gauge to be measured
(§8.1). That measurement, recorded in `print-verification-log.md`, is the only claim of 1:1.

**Never send `orientation-requested` or `landscape`.** Through `pdftopdf` either one turns the page
*and* fits it into the margins, even with `print-scaling=none`.

**Landscape is sent upright (7.6b).** CUPS cannot turn a landscape page onto upright paper without
scaling it, so the PDF does the turning: a landscape sheet goes to `lp` on an upright page, turned a
quarter inside it, with exactly the job a portrait sheet gets. The print test on A4 landscape, run
through the installed `pdftopdf` and then `pdftoraster` with an A4 PPD (4.23 mm margins), the
raster decoded and measured (libcupsfilters 2.2.1, 300 dpi):

| The page sent | With the job's options | Without `print-scaling=none` |
|---|---|---|
| Landscape, 297 × 210 mm (until 7.6b) | Not turned: laid on the upright sheet, the 275 mm strap cut off at 210 mm | Turned, and shrunk: gauge 96.2 mm |
| Upright, 210 × 297 mm, with `/Rotate 90` | `pdftopdf` keeps the `/Rotate`: the same raster as the landscape page, cut off at 210 mm | The same: 96.2 mm |
| **Upright, the sheet turned inside it (the print form)** | **Upright, whole, gauge 100.25 mm of ink — 100 mm and its 0.2 mm line** | Shrunk like any page: 96.2 mm |

So the print form carries no `/Rotate`, and the job no orientation. *Export PDF* keeps the
landscape page (§6.1): through CUPS no form prints a file whole and true without the job's options,
and only the landscape page reads the right way up in a viewer. `e2e/print-preview.spec.ts` sends
the print test on A4 landscape and measures what `lp` received, and what `pdftopdf` makes of it.

**Where the app does not print, it saves.** The same preview's last step is *Save PDF…*, with the
reminder to print at *Actual size (100 %), never Fit or Shrink*. It saves the bytes shown, the
print form, so a viewer shows a landscape sheet sideways on its upright page — as it will come out
of the printer:

- **Windows** — no CUPS; no transport chosen yet (SumatraPDF is the candidate, ADR 0019).
- **The Flatpak** — its runtime has libcups and `lpr`, but no `lp`, `lpstat` or `lpoptions`. The
  app finds no `lpstat`, so it saves.
- **No CUPS scheduler running**, or no printer set up.

**macOS** runs the Linux path against Apple's CUPS, whose `cgpdftopdf` is not open source. It
counts as unverified until a gauge printed there is in the log.

*Export PDF* stays, for a file to keep or send. Its tooltip says how to print one from another
application.

## 14. Automated tests

Full strategy in [testing.md](testing.md) §6; the obligations specific to this pipeline:

| Test | Asserts |
|---|---|
| PDF written in a worker | The long strap exports without a frame gap over 200 ms (it was over 500 ms on the main thread); closing the preview or changing the paper mid-write ends the writer before it answers; a writer that cannot start is reported and leaves no file (`e2e/pdf-worker.spec.ts`); the plan cloned to the worker writes the same bytes (`pdfJob.test.ts`) |
| PDF dimension round trip | Export, rasterise with poppler's `pdftoppm` at 254 dpi, and measure the square, the ruler and the pattern in pixels, within a pixel (0.1 mm) |
| MediaBox exactness | A4 page MediaBox equals 595.276 × 841.890 pt within 0.001 pt |
| No scaling transform | The content stream contains no `cm` operator at all in a file, and in the print form exactly one on each landscape sheet, first: `0 1 -1 0 W 0`, determinant 1, unit columns — and before it, only for a calibrated printer, the correction's (`writer.test.ts`) |
| The print form | Every page of every paper and orientation upright, unrotated and as many as the plan's sheets; a portrait sheet byte for byte the file's; on every paper's landscape sheet, turned back, a 100 mm line and the gauge measure true through poppler (`writer.test.ts`) |
| Tiling coverage | For a 400 × 300 mm scene on A4, exactly 6 pages; the union of content rects covers the bounds with no gap; every adjacent pair overlaps by exactly 10 mm |
| Tiling edge cases | Drawing smaller than one page → 1 page; exactly one page wide; overlap ≥ content width rejected; zero-size scene handled |
| Grid centring | Leftover space is split evenly between the first and last tile |
| SVG units | The export, read back by hand: `width`/`height` in `mm`, `viewBox="0 0 W H"` in the same numbers, no `transform` anywhere (`svg/writer.test.ts`) |
| Y-axis orientation | A point at model y = +10 exports above one at y = 0, in both SVG and PDF |
| Stroke widths | Exported widths are the specified true millimetres, not screen widths |
| Preview equals print | `paginate()` output used by the preview is deep-equal to the one used by the PDF writer for the same setup |
| Calibration correction | A 1.005 correction produces geometry 0.5 % larger through poppler, and a 1.03 correction is rejected, by `correctionFrom` and by the writer. Properties: the correction is exactly drawn ÷ measured; the ±2 % guard holds at its edge; on paper every length is the drawn one times its paper axis's factor, a landscape sheet's width taking `y`; a printer's ratio times its correction gives the drawn length back; `{1, 1}` writes the same bytes on every paper and orientation, in both forms (`core/calibration.test.ts`, `writer.test.ts`) |
| The calibration page | On every paper, one horizontal and one vertical line in whole centimetres up to 200 mm, the longest the margins allow, ticked every 10 mm, all its ink inside the margins; printed on one upright page with no `cm`, its lines measure their lengths through poppler (`calibrationPage.test.ts`, `writer.test.ts`) |
| The strip of a corrected sheet | Says `corrected for its printer: x …, y …` in place of `1:1`, fits beside the gauge on every paper, and is the uncorrected strip for `{1, 1}` (`sheetInk.test.ts`) |
| Calibrating through the app | The page goes to the fake `lp` alone, uncorrected, with the job's options; a reading 3 % short is refused with §8.2's sentence; a correction is stored in `printers.json` and the next print's gauge measures 100 mm times it; removing it empties the file (`e2e/calibration.spec.ts`). `printers.json` refused once by the disk is read again; damaged or unreadable, the preview says the print is not corrected, and nothing is written over it (`e2e/calibration.spec.ts`, `printerCorrections.test.ts`); a failed write keeps the one before |
| Export round trip | Random lines, arcs and cubics exported to SVG and DXF and read back by hand are the model's curves, moved (and flipped, for SVG), within 0.5 µm — within 0.0055 mm for a flattened cubic; everything is inside the declared page (`svg/writer.test.ts`, `dxf/writer.test.ts`). The print test exported through the app measures 100.0 mm, 25 holes 3.875 mm apart and 275.0 mm in both files (`e2e/vector-export.spec.ts`) |
| DXF dialect and units | R12 with `$INSUNITS = 4` and `$MEASUREMENT = 1`; a counter-clockwise arc keeps its angles and a clockwise one is written from its far end; every layer is a role's name; a dash is its true millimetre rhythm; `\r\n` and ASCII only (`dxf/writer.test.ts`) |
| Layer presets | A laser-cut export contains cut and hardware items and no stitch-line or annotation items, in the scene, the SVG and the DXF (`presets.test.ts`, `e2e/export-dialog.spec.ts`) |
| The print job | `lp`'s arguments for any paper, copies and sheets ask for `print-scaling=none` and `fit-to-page=false` and nothing else that scales, and for `print-color-mode=monochrome`; a printer CUPS does not list, a paper it lists its sizes without, or a job no one could have chosen, never reaches `lp` (`printing.test.ts`) |
| Preview equals what is sent | Print previews the print test, and what the fake `lp` receives measures true like an exported PDF; where `pdftopdf` is installed, it measures true after that filter too, with the job's options (`e2e/print-preview.spec.ts`) |
| Landscape, sent upright | Print sends the print test on A4 landscape with the portrait job's options; `lp` receives one upright, unrotated A4 page that, turned back, measures true — gauge, panel, holes, and the strap whole at 275 mm — before and after `pdftopdf` (`e2e/print-preview.spec.ts`) |

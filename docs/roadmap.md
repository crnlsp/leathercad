# Roadmap

**Released:** v1.7.2 (2026-12-09) · **Next:** 1.8 — Depth and polish · **Last updated:** 2026-12-09

What comes next, and everything known that is not done yet. What already shipped is in
[`CHANGELOG.md`](../CHANGELOG.md). The full record of how 1.0 was built — every slice from 0.1 to
8.6, with what each found — is kept in [`history/roadmap-to-1.0.md`](history/roadmap-to-1.0.md),
what shipped in 1.1.0 to 1.2.0 in [`history/roadmap-1.1-and-1.2.md`](history/roadmap-1.1-and-1.2.md),
what shipped in 1.3.0 in [`history/roadmap-1.3.md`](history/roadmap-1.3.md), what shipped in
1.3.5 in [`history/roadmap-1.3.5.md`](history/roadmap-1.3.5.md), what shipped in 1.5 in
[`history/roadmap-1.5.md`](history/roadmap-1.5.md), what shipped in 1.6 in
[`history/roadmap-1.6.md`](history/roadmap-1.6.md), and what shipped in 1.7 in
[`history/roadmap-1.7.md`](history/roadmap-1.7.md). Where the work after 1.7 is
heading, and why in that order, is drawn in [`product-roadmap.md`](product-roadmap.md): this file
holds the items themselves, their status and their order.

---

## How to read this

- **Every item has a number** — a slice (`3.9`, `6.2`) or a finding (`Q1`). The numbers are stable:
  `/slice 3.9` always means the same thing, and slice numbers continue the ones in the 1.0 record.
- **A slice is a vertical piece of work** that ends with the app running, tests green, and
  something a person can see. How one is planned, built and landed is in
  [`CONTRIBUTING.md`](../CONTRIBUTING.md).
- **Marks:** ☐ planned · ◐ in progress · ✅ done. A done item stays here until its release ships,
  then moves to the record in [`history/`](history/) and is deleted here.
- **A release is its whole section.** Everything under *the next release* ships together, and
  `develop` goes to `main` only when every item in it is ✅. An item that will not make it is moved
  to the release after, or to *Later*, in a change of its own — never left behind by a release
  happening. The *Release gate* check on pull requests into `main` refuses a section with ☐ or ◐
  still in it ([`CONTRIBUTING.md`](../CONTRIBUTING.md#changelog-and-releases)).
- **Scope rule,** carried over from 1.0: an idea that is not needed for everyday use, the
  leathercraft workflow, pattern correctness or print correctness waits for a later release — even
  when it turns up halfway through something else. Write it under *Later* instead.
- **Later is candidate milestones,** each a theme, in the order suggested for work, then *Also
  later*, *Exploring* and *Not planned*. A milestone becomes a release only when it is next, so
  nothing in *Later* is a promise. Items 9.12 to 9.24 and the findings Q33 and Q34 were added on
  2026-10-17 by the product roadmap refresh, whose evidence is in
  [its record](superpowers/specs/2026-10-17-product-direction-audit.md).
- **The UI refinement's slices are `U.1` to `U.20`,** shipped in 1.3.5 and 1.5, and recorded in
  [`history/roadmap-1.5.md`](history/roadmap-1.5.md). Each builds requirements of
  [its spec](superpowers/specs/2026-10-08-ui-refinement-requirements.md), whose ids are `R-01` to
  `R-16` — not the release-engineering items `R1` to `R7` below. U.20, added later, fixes what
  Chromium left at its defaults and cites no `R-` id. Each slice's whole task is in
  [the plan](superpowers/plans/2026-10-08-ui-refinement.md): why it matters to a maker, what the
  code does today, what to find out first, and how to check it is done.

- **1.7's slices** continue the numbers: `3.13` to `3.20` for editing, `U.21` to `U.26` for the
  interface, `R11` to `R18` for release engineering, `PERF-018`, the findings `Q41` to `Q49`, and the
  `9.x` items it takes from *Later*. Each slice's whole task — why, what the code does today, what
  to find out first and how to check it is done — is in [the 1.7 plan](superpowers/plans/2026-11-03-release-1.7.md).

## Where 1.0 left things

| Milestone | Proves | |
|---|---|---|
| **M1** | A 100 mm square, drawn from data, on a zoomable canvas with a mm ruler | ✅ |
| **M2** | Draw a rounded rectangle with snapping, undo and redo it | ✅ |
| **M3** | Change a rectangle's width; its stitch line and holes update live | ✅ |
| **M4** | Save, quit, reopen, and everything is exactly as it was | ✅ |
| **M5** | Print a wallet pattern and measure 100.0 mm with a steel rule | ✅ Measured by the maintainer, and on Linux recorded in [`print-verification-log.md`](print-verification-log.md) (**R1**, 2026-10-09) |

1.0 shipped on Linux, Windows and macOS, unsigned by decision (see [*Collected from makers, and
decided*](#collected-from-makers-and-decided)).

---

## 1.8 — the next release

**Depth and polish**, placed on 2026-12-01 by the maintainer from [two audits of 1.7](superpowers/specs/2026-12-01-1.8-audits.md):
one of where the app feels empty or unfinished, one of its windows and dialogs. Two themes. **Depth**:
the app learns what leather is, and meets a maker who is new, works in inches, or reads another
language. **Polish**: every frame follows one set of rules, and the paper is set in one place.
Planned slice by slice, with each slice's *Find out first*, *Done when* and the decisions still
open, in [the 1.8 plan](superpowers/plans/2026-12-09-release-1.8.md) (2026-12-09); carried by the
`release-1-8` agent. What comes after 1.8 is decided by an audit of 1.8.

### Carried from 1.7

On 2026-11-29 the maintainer moved 1.7's two conditional items here, since neither condition held
at the release candidate, and on 2026-12-01 the two parts of R17's hand checks not done for 1.7.
Those two, 7.6c and 9.11 moved on to *Later* on 2026-12-24: 9.11 to [*Robust
shapes*](#robust-shapes), the rest to [*Also later*](#also-later-each-already-decided-in-principle).

### Depth — leather has thickness

Moved from *Later* whole. A pattern drawn flat comes out short wherever leather wraps or folds
over leather.

- ✅ **9.1 Thickness and wrap compensation** — the gusset problem. The most requested thing in every
  leathercraft forum, and the fold-line model already carries the fields for it. In steps: the length
  a fold needs, as a reading from its thickness and what lies inside it (9.1a); then that length
  applied to the outline, as a derivation (9.1b); then a gusset's length along its seam (9.6), read and
  fitted (9.1c). Thickness belongs to the piece (E1). **Built, and not checked in leather**, by the
  maintainer's decision of 2026-12-24: there is no way to test in leather for this release. The app
  says so beside each figure, and the checks are **R20**, in [*Collected from makers, and
  decided*](#collected-from-makers-and-decided).
- ✅ **9.21 Skive bands** — where to thin the leather: a band derived inward from an edge at a width,
  and printed. Today a marking line whose purpose is *Skive* is drawn by hand; a band follows the
  edge as a stitch line does, a new row in the derivation table ([domain-model](domain-model.md)
  §4.2). The thinner edge is what 9.1 then reads there.
- ✅ **9.22 Grain direction** in the model: an arrow on the part, which turns with it on paper (7.8
  turns parts to save sheets).

**Needs:** 9.6 for gussets.

**Done when:**
- a fold reports the allowance it needs; applied, the outline grows by that, and undo removes it;
- a seam says how long its gusset must be; fitted, the gusset is that long, and undo restores it;
- a bifold cut from such a pattern closes flat, and a bag its gusset fits — physical checks, which no
  release waits for since 2026-12-24 (R20);
- the grain arrow prints, and turns with its piece.

**Not in it:** folding or draping simulation; stretch; anything 3D.

### Depth — the first day, anywhere

- ✅ **9.31 Templates for what makers make** — a long wallet, a watch strap, a belt, a sheath, a passport cover and a bag with a gusset, beside today's four; each audited as the bifold was (8.14b). 9.25 waits for them.
- ✅ **9.32 Inches and Letter** — readings shown in inches when chosen, leather area in square feet, and new projects on the paper a preference sets, from the locale at first run; tool sizes, leather thickness and paper stay in millimetres ([product-spec](product-spec.md) §8).
- ✅ **9.33 Help that leads somewhere** — Help opens the [getting started](getting-started.md) guide, and *Report a problem* opens an issue filled with the version and system; About's link styled as the app's.
- ✅ **Q51 The offered languages, complete** — German, Spanish, French, Polish and Russian translated in full, and Portuguese (Brazil) added; a language is shown as a preview while it is short of 95 %; and the names templates give their pieces stay as written.
- ✅ **Q52 Polyline arcs say how they work** — the hint names the through-point; L, Esc or a second A cancels a pending arc instead of taking the next click.
- ✅ **Q53 "✓ Seam allowance" only when one was added** — today it ticks for an outline cut as drawn.
- ✅ **9.37 Every piece says its size** — the width and height it is cut at, after its name: on the board, quietly
  and in the maker's unit, and on paper in millimetres, where a rule checks it. Zoomed out, and always on paper,
  only where the words are no longer than the piece is wide, so a size never crowds the board or costs a sheet.
  Asked for by the maintainer on 2026-12-25, during QA.

### Polish — one set of frames

In this order: the frame and the select first, which the rest are built from.

- ✅ **U.27 One dialog frame** — a title with ✕, secondary actions left and the main one right, three widths, a height that fits the content, and one rule for default focus: Cancel where the action destroys, the main action elsewhere.
- ✅ **U.28 One select** — every choice is the app's own select, a button and its list in the menus' look, as Sort and Paper are; no native `<select>` is left.
- ✅ **U.29 Paper set in one place** — one paper control for the popover, the Sheets panel and Print, with one wording; Print keeps printer, copies and a status with progress, and shows the PDF it sends beside a list of the sheets, without thumbnails.
- ✅ **U.30 One export dialog** — PDF, SVG and DXF as a choice in one dialog, with the page size and layers; PDF no longer skips it.
- ✅ **U.31 Settings sized to their content** — one size whatever the page, a chosen page that looks chosen, and no repeated headings.
- ✅ **U.32 A shortcut sheet to read** — Help › Keyboard shortcuts opens a searchable sheet grouped by Design, Sheets and editing; rebinding stays in Settings, with short action names.
- ✅ **U.33 Sheets in its own frame** — no tool rail with nothing in it, a panel called *Sheets*, one heading for the paper.
- ✅ **U.34 A start screen that leads with your work** — recent projects with their pieces drawn lead; templates follow; its two actions look alike.
- ✅ **U.35 Small edges** — the template picker's icons labelled, its tab bar and nested scroll mended; Delete's wording in a maker's words; selected text in the theme's colour; the project menu grouped.
- ✅ **U.36 Report a problem from the corner** — a button beside **?** opens one dialog: what happened, what goes with it, shown in full, the files to attach, and *Continue on GitHub* or *Copy report*.

### Qualification — QA by agents, before the release

Added on 2026-12-01 by the maintainer. The last step before `develop` goes to `main`, once every
other 1.8 item is ✅.

- ✅ **R19 QA by agents** — fresh agents, one per area, each check the built app, on a hidden
  screen with throwaway settings and Print never pressed.
  - **Functional paths:** every journey, tool and dialog; save, open, recover; print and export.
  - **Non-functional paths:** speed against the PERF budgets; memory over a long session;
    accessibility (keyboard only, the axe scan, the names a screen reader reads); every offered
    language; large and damaged files; every failure that must not lose work.

  Each agent reports what it found, with evidence. What holds the release is fixed and checked
  again, as 1.7's QA1–QA12 were; the rest moves to a later release in a change of its own. The
  areas and the agents' brief are written with 1.8's plan.

**Not in 1.8:** a light theme, which stays the open decision D11 and would take the next free `U.` number; a curve editor; tracing (9.2); hardware (9.3, 9.23, 9.24).

### Collected from makers, and decided

Rows that hold no release, carried from 1.6's *Release engineering* until a maker's report or a
decision changes them.

| # | What | Plan |
|---|---|---|
| — **R8** | R1's other platforms: no platform but Linux has a full A–H row in [`print-verification-log.md`](print-verification-log.md) | **A level-3 item, collected from makers** (2026-10-31). It was monitored by decision on 2026-10-18: moved out of 1.5 unverified, as it had moved out of 1.3.5's R1 on 2026-10-09. The maintainer measures prints on Arch only, so a row for another platform comes from a maker with that system and a printer, through the print-report form (until the form exists, an issue with the readings A–H): through *Print* on macOS, and on Windows from the default viewer at *Actual size*. Until one arrives the log says neither platform is verified. It never holds a release; to make one wait, the maintainer would have to mark it planned, which is a decision of its own ([`release-checklist.md`](release-checklist.md), *What a failure holds, by level*) |
| — **R10** | U.7's window edited flag is unverified on macOS, the one platform that shows it: it was checked on Linux, where Electron ignores it, and through the test host and a mock of `setDocumentEdited` | **A level-3 item, collected from makers** (2026-10-31). It was monitored by decision on 2026-10-18: moved out of 1.5 unverified, since no Mac is at hand. A maker with a Mac reports it through the print-report form (until the form exists, an issue): check 12 of [`release-checklist.md`](release-checklist.md) on a real Mac, with the packaged dmg: an edit sets the window's edited dot, *Save* clears it. Tick this only then, saying the macOS version and the date — never from Linux, the test host or a mock. Check 13, ⌘A outside a field ([#97](https://github.com/crnlsp/leathercad/issues/97)), fits the same session |
| — **R20** | 9.1's leather checks: no row of [`print-verification-log.md`](print-verification-log.md) says that a fold's allowance (9.1a), the outline opened by it (9.1b) or a gusset's length (9.1c) came out right in leather, or on paper | **Collected from makers** (2026-12-24). It was the maintainer's to cut before 9.1 could be done, and was moved out of 1.8 by decision, since there is no way to test in leather for this release. The formulas and what they assume are in [`geometry.md`](geometry.md) §9a and §9b, with the figures makers publish. A maker with calipers, a printer and an hour follows one of the three procedures in the log and reports its row through the print-report form (until the form exists, an issue with the readings). Until one arrives the app says beside each figure that it is not checked in leather and to try it on scrap first, and nothing says it was verified. It never holds a release. A row that fails sends that formula back to be revisited |
| — | Code signing | **Not done, by decision** (2026-09-24). LeatherCAD is free and open source and signing costs money every year, so installers ship unsigned; [`getting-started.md`](getting-started.md) says how to open them and how to check a download against its build provenance. If it is ever wanted, a certificate comes first: since 2023 its key must live in hardware or a cloud signing service, so a `.pfx` in CI secrets no longer serves. Candidates: SignPath Foundation (free for open source), Azure Trusted Signing (`azureSignOptions` in electron-builder), a Certum open-source certificate. Signing would also give `enableEmbeddedAsarIntegrityValidation` its point ([ADR 0014](adr/0014-electron-builder-and-release-please.md#consequences)) |

**What the QA pass could not test,** kept here until someone does: physical 1:1 prints on real
printers and viewers, including *Actual size* and `/PrintScaling /None` (R1); taping a multi-sheet piece physically; real OS
dialogs (special characters, overwrite prompts, `.PDF` in capitals); crash recovery after a real
process kill; `pnpm test:visual` and `pnpm test:packaged`; HiDPI, Windows and macOS.

---

## Later

Candidate milestones, each a theme, in the order suggested for the work after 1.7. A milestone
becomes a release only when it is next — named, and its items marked, in a change of its own — so
nothing here is a promise, and the order may change as makers say what they need. Why these themes,
why this order, and what depends on what are drawn in [`product-roadmap.md`](product-roadmap.md).

The numbers are Phase 9's from the 1.0 record, continued from 9.12 on 2026-10-17. The gaps are items
that moved: DXF (9.4) into 1.1 as 6.5, Windows and macOS (9.8) into 1.0, and nesting (9.9) to *Not
planned*. *Pieces that fit* and *Problems that explain themselves* moved into 1.7 whole on
2026-11-03, with most of *Start from something* and *Bring patterns in*, 9.11, 7.6c and Q21; 9.11 and 7.6c
went on to 1.8 on 2026-11-29, and both came back on 2026-12-24.

### Start from something

Templates to start from shipped in 1.6 (8.14), which retired 9.18. Copy and paste (8.8b) and the
part library (9.7) are in 1.7. What remains:

- **9.25 Search templates by tag** (added 2026-10-26) — the picker finds a tag today only as words
  in its search, beside the names and descriptions (8.14). Tags become something to search by on
  their own: the tags in use offered as the maker types, a tag chosen narrowing the list to the
  templates that carry it. The built-in categories left the picker in 8.14 for the same reason: a
  tag the maker gave is the filter that means something to them.

### Bring patterns in

SVG import and stitching along curves (9.19, 9.20) are in 1.7. What remains:

- **9.2 Tracing from images** — import a photo or scan, set its scale from a known dimension, trace
  over it. The image is kept in the project's `assets/`, which [file-format](file-format.md) §1
  reserves and nothing writes yet: a format change.

**Needs:** images in the `.lcp`. **Done when:** a scan scaled from a known length reads that length. **Not in it:**
turning an image into lines by itself; straightening a photo taken at an angle; importing PDF or DXF.

### Leather has thickness

Moved into [1.8](#18--the-next-release) whole on 2026-12-01: 9.1, 9.21 and 9.22.

### Hardware that fits

A hardware hole knows its type and diameter, nothing else, and stays where it was put when its piece
changes ([the 4.7 design](superpowers/specs/2026-09-05-fold-mark-hardware-design.md)).

- **9.23 Hardware clearance** — first from the geometry already there: a hardware hole's rim against
  the edge (Q33), against a stitch line and its holes, on a fold, and over another hole. Then, with
  9.3's real sizes, a cap's or a ring's footprint against the same.
- **9.3 Hardware library** — snaps, rivets, D-rings, zips and magnets, with real dimensions. The
  maker's own, as their irons are (*My tools*, U.13), starting from a few common sizes; a placed
  piece of hardware keeps its own dimensions, so a file opens the same on any machine
  ([domain-model](domain-model.md) §6.2).
- **9.24 Hardware placed from an edge** — "12 mm in from that edge", kept as the piece changes: a
  derivation on the same feature, as the 4.7 design records, and so a format version, since it
  changes what is cut ([file-format](file-format.md) §4.5).

**Needs:** Q33 for the rim; 9.3 for footprints. The first half of 9.23 needs only Q33, and can move
earlier.

**Done when:**
- a hole whose rim crosses an edge is an error;
- a rivet over the stitching names the holes it hits;
- a snap placed from an edge stays that far in when the piece is widened.

**Not in it:** a supplier's catalogue shipped with the app; whether a post is long enough for its
layers, which needs layers (*Exploring*).

### Robust shapes

Alongside the others: pure geometry that nothing here waits on, and that *Bring patterns in* gains
most from.

- **9.11 Robust offsetting, written here** (conditional), moved here from 1.8 on 2026-12-24 — only if a
  template or a maker's pattern needs stitching across a concave join. None of 9.31's six templates does,
  the bag included ([template audit](template-audit.md)).
- **9.5 Boolean operations** — built together with 9.11, since both have to
  find and remove the loops an operation creates.

**Done when:** [geometry](geometry.md) §6.3's rules hold — integers at the quantum, `offsetPath`
still the entry point, areas tested rather than bounds; a stitch line follows a thumb scoop; and
`area(A ∪ B) + area(A ∩ B) = area(A) + area(B)` holds as a property. **Not in it:** nesting.

### Found by the post-1.5 stabilization (2026-10-19)

Real, and not fixed in that pass because each needs a decision or a change of its own. None is in a
release until it is moved into one.

- **Q37 Cmd+Q, then *Discard*, closes the window but leaves the app running on macOS** — the quit
  was cancelled by the question, and Discard only closes the window. Unverified: no Mac. Check it
  in the same Mac session as release-checklist check 12.

### Found by the Smart Features audit (2026-11-18)

What [the audit](smart-features.md) found that 1.7 does not take (its Q44–Q49 are in Stage 3).
None is in a release until it is moved into one; [its backlog](superpowers/plans/2026-11-18-smart-features-backlog.md)
gives each task's problem, acceptance and tests, suggests 1.8 for these five, and holds the
decisions, research and smaller items behind them.

- **9.27 A pocket check says what passed, and why** — one domain function DR8 is built on, giving
  each check's state and both numbers; Properties shows a line per check, never "fits".
- **9.28 Selecting the holes shows their stitch line's requirement** — and a button to the stitch
  line (D24's later refinement).
- **9.29 Card templates say what their pockets hold** — *Holds: Payment card*, the maker's ease
  copied in as a template opens (its D30, to decide).
- **9.30 *Use as stitching* for a marking line** — and back, one undo step; the SVG import preview
  says a `stitch` layer does it on the way in.
- **Q50 Teeth that run into each other are said to** — for typed teeth, from the outline Q46 reads
  (its D31, to decide).

### Found by the 1.8 audits (2026-12-01)

What [the two audits](superpowers/specs/2026-12-01-1.8-audits.md) found that 1.8 does not take.
None is in a release until it is moved into one.

- **The grid as a setting** — its spacing and snapping (G11), moved out of U.31 by decision E8.
  Grid snapping is off on purpose and `gridSpacingMm` is drawn nowhere
  (`packages/editor/src/tool.ts`): the grid on screen adapts to zoom, so a spacing setting would
  set something nobody sees. It needs a fixed grid drawn first and reconciled with the adaptive
  one, which is a slice of its own.
- **9.36 Paper for a copy shop** — Tabloid, and A2 to A0 for a plotter or a copy shop's PDF, beside
  today's desktop sizes (`packages/domain/src/paper.ts`). Bag makers tape many sheets; pattern
  sellers ship one large page.
- **Q54 Nudging 200 pieces felt slow** — about 0.7 s for Ctrl+A and two arrows in
  `fixtures/perf/bag-200.lcp`, read through Playwright, not measured. Measured first, as any
  `PERF-` task is ([performance backlog](performance-backlog.md)); real projects hold 3–10 pieces.

### Also later, each already decided in principle

- **CI/CD and shipping.** CI regrouped into rings by the question each answers, support levels per
  operating system, and the channels LeatherCAD ships through (AUR, `.deb`, Microsoft Store). Under
  way task by task, outside any release, in
  [the plan](superpowers/plans/2026-10-31-ci-cd-and-shipping.md).
- **A general curve editor** (Béziers) on top of 3.9. An edge drawn with it can be stitched, since
  9.19, where it meets its neighbours smoothly or the stitching runs outside it.
- **Two checks by hand on a real desktop,** moved here from 1.8 on 2026-12-24 by the maintainer. Neither
  holds 1.8, and until one is done nothing says it was:
  - *R17's check 11:* a `.lcp` double-clicked in Files from the `.deb` or the Flatpak, its icon, and a file
    dragged onto the window (15.12) ([check 11](release-checklist.md#11-opening-a-project-from-the-file-manager),
    five minutes). Scripted on CI, and run in a container for 1.8.
  - *Orca by ear:* the project bar's announcer and U.21's stops
    ([check 17](release-checklist.md#17-orca-by-ear-on-linux), ten minutes). Orca's words were read in a
    container for 1.7 and 1.8, not heard.
- **7.6c Printing from Windows** (conditional), moved here from 1.8 on 2026-12-24 — only with a Windows PC
  and a printer to measure the gauge
  ([design](superpowers/specs/2026-11-03-windows-installer-and-distribution-design.md) §8). Until then
  *Print* saves a PDF there.
- **What 1.8's QA found and left** (R19, 2026-12-24). None is an S1; the one S2 is not new in 1.8 and is in
  *Known limitations*. Each with its evidence in
  [the findings](superpowers/specs/2026-12-24-1.8-qa-findings.md), and in this order:
  - *Every tool from the keyboard* (A3, S2): only a rectangle can be drawn without a pointer.
    The maintainer accepted this for 1.8 (2026-12-25).
  - *A recovery that says everything*: copies that cannot be written (L11), a copy that cannot be read
    kept past the next start (L12), and files left out when many are opened together (L13, L16).
  - *Properties from the keyboard*: where the focus goes after Enter (A4), the zoom buttons it covers
    below 1280 px (A8), and a field's border too faint against the panel (A11).
  - *Said aloud*: undo, redo, deleting and a tool chosen by letter (A5); a cut status message, from the
    keys (F4).
  - *Speed on large boards*: moving one piece rebuilds every piece's print geometry (Q6-3, before 1.8
    too), then skive bands (Q6-2), then fitted gussets and fold allowances (Q6-1, Q6-6).
  - *A curve's length, to its own tolerance*: `cubic.ts`'s `length` can read up to 1.7 nm short on a 2 m curve
    that turns sharply within its last micrometres, because whole and halves agree before either sees the
    turn. Found by the deep property run (seed 962364597, `reverse preserves length`: −103,0 · 2.57e-322,0 ·
    0,0 · 0,0.000213756); 1.7.2 has it too. Pin the case, and refine towards the slow end; not a looser test.
  - *One file, one tab, on every disk*: letter case (R8), links and their like (R10); and recovery copies
    told apart when two apps cannot see each other (R9). And a file *Save as…* made keeps its name through
    Undo and Redo (R13).
  - *Scale without its own pull*: it snaps to the edge it is moving (R6). And a pocket's width read
    where there is no pocket (R7).
  - *Small ones*: J6, J8, J15–J17, QA2-4, L17, L18, QA4-3–QA4-5, T10, A15–A18 and F7.
- **Pieces gliding** between Design and Sheets.
- **A piece punched through with another is not offered its own stitch line** — the bifold's
  lining is offered *Next: Stitch line* though its holes are the outer's (QA U14). It needs a
  "punched through with" relation between pieces, which nothing has yet.
- **Radial, angular, chained and baseline dimensions,** and dimensions between parts.
- **A screen-calibration step,** which would make 1:1 literal on screen too.
- **Draw tools in their role's colour** — still an open question in the UI decisions record.
- **Measuring on the sheets.** U.9 left it out: no tool acts on the Sheets view, so it would be new
  behaviour, not a change of window.
- **A radius-aware corner policy,** and **leaving single holes out**
  ([domain-model](domain-model.md) §3.3, §6.1). Hole shapes moved into 1.7 as 9.26 (2026-11-17).
- **`.lcp.json`,** a project as plain JSON for version control ([file-format](file-format.md) §8).
- **Windows installer options a maker might ask for:** a page to choose the desktop shortcut and
  the `.lcp` association, and a Wine build (`pnpm package:win`) for trying installer changes without
  a Windows PC. Both rejected for now, with their code and reasoning kept in
  [the installer spec](superpowers/specs/2026-11-03-windows-installer-and-distribution-design.md#10-the-deleted-branch-kept-for-later);
  revisit with a request.

### Exploring — neither planned nor rejected

Worth thinking about, and none of it a commitment. Each says what it would wait for.

- **9.10 A constraint solver** — only if real use proves the derivation graph insufficient.
- **Pieces placed as they are stacked.** A wallet is layers glued and then stitched through; placed
  that way, the app could check holes through several layers, hardware across them and the stack's
  thickness. Flat, never folded or 3D. After seams (9.6) show the need.
- **Parameterised templates** ("card slot, width 95 mm"), from 9.7: named parameters read by shapes
  and derivations. After the library, and watched for creeping toward a solver.
- **Laying out pieces on a photographed hide,** by hand — grain, flaws, the best leather where it
  shows. After 9.2 and 9.22. No optimising.
- **A shared pattern library, as files.** A `.lcp` already opens the same anywhere; sharing happens
  outside the app, with no accounts or servers in it.
- **Comparing two versions of a design.** *Save as* serves today.

Recorded from the QA pass (2026-09-24), with no work planned:

| # | What | Severity | Plan |
|---|---|---|---|
| **Q20** | (S6) Hidden parts, label-only parts and parts with a hidden outline are left out of the PDF without a notice | intentional | The Sheets spec's *Not printed* labels |
| **Q22** | (S8) Saving rounds the mirror-line angle to six decimals, so a reopened document differs in memory by ≤ 0.0003 mm per metre | negligible | Recorded in 4.8a; nothing to do |
| **Q23** | (S9) Ink reaches up to half a stroke (0.125 mm) past the printable area, because packing uses geometry bounds | negligible | Nothing unless a printer clips it |
| **Q24** | (S10) Horizontal and vertical dimensions read 0.0 after a 90° rotation; the UI creates only aligned ones | API only | When those kinds reach the UI |

## Not planned

Each with its reason. Reviving one starts with new evidence.

- **Auto-update,** meaning a release installed from inside the app. 8.9 only says one exists.
- **Material, cost or bill-of-materials metadata,** and **a notes field separate from labels.** Not a
  pattern editor's job, and a label prints what a note would say
  ([the 1.0 audit](superpowers/specs/2026-09-23-pre-1.0-product-audit.md) §2.9).
- **3D — a 3D view, folding or draping.** A boundary of the product, not a deferral
  ([product-spec](product-spec.md) §2).
- **An onboarding wizard.** The empty states, the sample and the hints teach where the maker is
  already working.
- **Drag handles for values that are already typed.** A gesture less exact than the field beside it.
- **Stitch appearance simulation.** Cosmetic: a template needs the slit an iron cuts, which F.7
  draws.
- **9.9 Nesting on a hide,** moved here on 2026-10-17. It would need a hide's outline and flaws, its
  grain and boolean operations before it could place one piece well, and a maker laying card
  templates on leather does that better by eye; laser users nest in their own software, from the SVG
  or DXF. What makers ask of it — how much leather a project takes — is 9.12's.
- **Accounts, cloud storage, collaboration or a marketplace inside the app.** It works offline and
  shares by file.
- **An AI assistant for its own sake.** Help comes from rules a maker can read (9.15 to 9.17); if
  more ever comes, it offers the same fixes.
- **General illustration** — carving and tooling artwork. A logo is a marking, drawn or imported
  (9.20).
- **G-code.** Laser and CNC users have their own CAM and want DXF or SVG ([printing](printing.md)
  §12).

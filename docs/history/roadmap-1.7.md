# Roadmap 1.7 — the record

> **Archive.** Everything that shipped in 1.7.0 (2026-12-01), moved here from
> [`docs/roadmap.md`](../roadmap.md) word for word, with what each item found; only its links were
> changed, to reach the files from this folder, and its heading, which said *the next release*. It
> is not updated any more. It carried precision editing (3.13–3.20), copy and paste (8.8b), the
> part library (9.7), seams and pockets (9.6, 9.12–9.14), problems that explain themselves (9.15–9.17,
> Q34), SVG import (9.19, 9.20a–c), the iron's tooth (9.26), the interface (U.21–U.26), the
> installer and release engineering (R11–R18), PERF-018, the findings Q21 and Q41–Q49, the QA fixes
> QA1–QA12 and the main screen (MS.1–MS.7). Its two conditional items, 9.11 and 7.6c, and two of
> R17's hand checks went on to [1.8](roadmap-1.8.md#18--depth-and-polish). R8 and R10, level-3 items
> collected from makers, and the decision not to sign the installers stay in
> [`docs/roadmap.md`](../roadmap.md#collected-from-makers-and-decided).
> The record before it is [`roadmap-1.6.md`](roadmap-1.6.md).

## 1.7 — Design & Construct

**Design & Construct** (working title), named on 2026-11-03. A maker places, copies and lines up
pieces as easily as in a drawing program, at CAD precision; the app checks that the holes of two
pieces sewn together line up, by position and not only by count, and that a pocket holds its card;
patterns come in from SVG files and travel between projects; the window feels like one tool; and
installing, upgrading and printing keep the maker's work and scale. The order, the lanes, the
decisions and every slice's *Find out first* and *Done when* are in [the 1.7 plan](../superpowers/plans/2026-11-03-release-1.7.md); the
designs are its specs, for [smart guides](../superpowers/specs/2026-11-03-smart-guides-design.md),
[seams and pockets](../superpowers/specs/2026-11-03-seams-and-manufacturing-design.md),
[installing on Windows](../superpowers/specs/2026-11-03-windows-installer-and-distribution-design.md)
and [the UX audit](../superpowers/specs/2026-11-03-1.7-ux-audit.md). Each line is one slice and one
pull request, ticked by the pull request that finishes it.

**P1** items are in the release. A **conditional** item is started only when its condition holds;
at the release candidate, one whose condition has not held moves to the release after, or to
*Later*, in a change of its own, as any item that will not make it does: 9.11 and 7.6c went to 1.8.

### Stage 1 — Foundation ([plan](../superpowers/plans/2026-11-03-release-1.7.md#stage-1--foundation))

- ✅ **R11 1.6's printing, measured on paper** — arrowheads, hole rows, taped grids and calibration: every check passed on paper on Linux ([log](../print-verification-log.md#16s-printing--checks-i-to-m-r11)).
- ✅ **PERF-018 Packaged baselines** — startup, idle, memory and a two-hour soak on the packaged app, and 1.7's workloads: on Linux; Windows and macOS only on shared runners ([record](../performance-backlog.md#17-baseline-perf-018)).
- ✅ **U.21 The UX baseline** — every screen inspected on Linux, keyboard-only and through the accessibility tree a screen reader reads; the [register](../superpowers/specs/2026-11-03-1.7-ux-audit.md) complete, X19–X39 added. Orca's own speech, Windows and macOS wait for the candidate (R17).
- ✅ **R13 The Windows installer, installed in CI** — install, upgrade from 1.6.0 and uninstall, with the maker's data checked.
- ✅ **Q41 An opened project starts with Select** — every opening route, restored and recovered work included; new blank projects start in Rectangle and tab switches keep the chosen tool.

### Stage 2 — The core editor ([plan](../superpowers/plans/2026-11-03-release-1.7.md#stage-2--the-core-editor))

- ✅ **3.20 One snapping model** — one priority table, sources, hysteresis; the base for smart guides.
- ✅ **3.13 A click on a piece's body selects it** — on its leather, not in a cut-out; a line or a guide within the pick radius still wins; the drag moves the piece whole, the hover halos its outline, and a right-click offers the piece's menu.
- ✅ **U.22 Hover, selected, editing and locked read differently** — a hover's band is twice a selection's width and half its density; a locked line or piece pointed at shows a grey band and a padlock; Edit points' handles mark what is edited, and Parts highlights the row of what a click would take and marks the one being edited.
- ✅ **3.14 Arrow keys nudge, Ctrl+A selects every piece** — on the focused board: 1 mm, 10 mm with Shift, 0.1 mm with Alt, each rebindable; a press or a held key is one undo step; a locked piece says why; a field, the Parts tree, a menu and the tabs keep their arrows.
- ✅ **3.15 Typed position and Move by** — Properties › Arrange says where the selection's left and bottom edges are and takes a place or a distance, with sums and units; one undo step each; a locked piece says why.
- ✅ **3.16 Smart guides while moving** — a piece dragged by its body lines its edges and centre up with other pieces' and with guides, exact to the storage quantum; Ctrl suspends; one undo step.
- ✅ **3.18 Placing inside a piece** — a rivet, a hole or a fold dragged inside a piece lines up with that piece's centre, its straight edges and its other holes' centres, exact to the storage quantum; the line says *Centre*, or *Centre of its extent* where the piece is not mirrored about it; Ctrl suspends; one undo step.
- ✅ **3.17 Live distances and clearance** — a move shows how far it went beside the pointer and in the status bar; a feature moved inside a piece, its four gaps to the real outline; a hole, its rim clearance by the rule's own function, warning exactly where Problems lists it after the drop; a kept drag or nudge is said through a live region.
- ✅ **3.19 Equal spacing** (P1) — a piece, or a cut-out inside one, dragged between two neighbours snaps to equal gaps, or repeats the gap of the pair beside it; both gaps are drawn and labelled with the one number, measured between exact extents and only from straight sides; exact to the storage quantum; Ctrl suspends; one undo step.
- ✅ **8.8b Copy and paste whole pieces, across tabs** — Ctrl+C and Ctrl+V on the board, or the right-click menu (Paste alone on empty board); under the pointer, or clear of the drawing; new ids, every reference re-pointed, none dangling, seams between them kept; a mirrored piece without its original pastes as drawn geometry, said when copying; one undo step.
- ✅ **8.8b Ctrl+D duplicates.** — Ctrl+D (⌘D on macOS, rebindable) does what the menu's Duplicate does, on the board: one piece, one undo step.
- ✅ **8.8b Step and repeat** (P1) — Ctrl+D right after a duplicate that was then moved repeats that move on the new copy; forgotten by any other command, undo or redo.
- ✅ **8.8b Copy features into another piece** (P1) — frozen when their source stays behind; Ctrl+D steps them, card slots down a lining.

### Stage 3 — Leathercraft intelligence ([plan](../superpowers/plans/2026-11-03-release-1.7.md#stage-3--leathercraft-intelligence))

- ✅ **Q34 Printed text too small to read** — `TEXT_TOO_SMALL_TO_PRINT` warns below 1.5 mm capital height, measured from the vendored font; explained in Problems and Properties, with threshold and whole-piece scaling properties.
- ✅ **9.15 Every problem explained** — all listed codes have a reason and correction, held by an audit test; rebindable F8 / Shift+F8 and Previous / Next buttons select and frame each problem.
- ✅ **9.6a Seams, modelled** — fixed and partial hole runs, corner and open-line endpoint references, arc-length distances, persistence, deletion and undo; missing sides remain reportable.
- ✅ **9.6b Seams, checked and made** — *Sew together*, count and drift, the selection bar's third line.
- ✅ **8.14b The built-in templates, checked as leatherwork** — matching card-holder seams, cut in leather with its holes lining up; fold-linked rivets; a bifold whose pockets fit and whose lining is cut to match ([audit](../template-audit.md)).
- ✅ **9.17 Fixes offered with a problem** (P1) — a drifting seam's drawn stitching shortened or lengthened until its holes pair, and stitching too near an edge moved in to clear it; previewed while pointed at, one undo step, refused when out of date.
- ✅ **9.16 Accepting a warning** (P1) — *Accept* on a warning in Properties, never on an error; listed as accepted and not counted on Print, until what it was found from changes — a pocket's requirement or ease, a seam's irons and stretches, otherwise the stored parameters it was found from, wherever the piece sits; *Un-accept*; one undo step each; no format change.
- ✅ **9.14a A pocket's clear size** (P1) — width between stitch lines and stitch depth for an open U of stitching, in Properties and the selection bar: the card holder 99.0 × 41.35 mm, the bifold 89.0 mm across.
- ✅ **9.14b A pocket that holds what it must** (P1) — a payment card or a typed size, the maker's ease from My tools, `POCKET_TOO_NARROW` and, held fully, `POCKET_TOO_SHALLOW` from the opening on the outline: an ID-1 card with 4 mm ease flags the bifold and not the card holder.
- ✅ **9.12 The production summary** (P1) — with nothing selected, Properties lists the pieces to cut, holes to punch, hardware, thread (an estimate, its rule shown) and net leather, and *Copy* puts the same words on the clipboard: the card holder 3 to cut, 184 holes, no hardware, about 1.3 m of thread and 173 cm².
- ✅ **9.13 Alignment marks on mating edges** (P1) — prints: format 13; marks at a seam's first and last or every *n*th pair on both pieces, on the board, Sheets, PDF, SVG and DXF. On paper on Linux, every reading under 1 mm ([log](../print-verification-log.md#alignment-marks--913)).
- ✅ **Q21 Cut two, one turned over** (P1) — prints: format 15; a piece cut as a mirrored pair says to turn the template over on paper, *1 + 1 mirrored* in Parts and the summary. On paper on Linux, every reading under 1 mm ([log](../print-verification-log.md#a-mirrored-pairs-caption--q21)).
- ✅ **Q43 A laser export names pieces that overlap on the board** (P1).
- ✅ **9.26 The iron's tooth: French, Japanese or round holes** (P1) — the hole set knows its iron's tooth; the board draws it, SVG and DXF cut it true, paper unchanged; format 14.
- ✅ **Q45 A mirrored hardware hole is checked** — the key fob's second rivet, judged by its rim like the first.
- ✅ **Q44 A hole on the cut edge, one verdict** — the same problem whichever way the piece faces (D29).
- ✅ **Q46 A tooth through the edge is off the leather** (P1) — a hole set's iron read as SVG and DXF cut it.
- ✅ **Q47 End holes moved in** (P1) — *Start offset* and *End offset* in Properties move an open run's end holes in, a hole kept on every corner; the edge problem's advice names them.
- ✅ **Q48 Stitched sides say which side is open** (P1) — *Open at the top* and its three siblings on a rectangle square to the board; the board numbers the corners while a corner field has focus.
- ✅ **Q49 Holds says what it measured to** (P1) — *Holds* names the piece whose edge the depth was read to and its rise above the stitch ends, says "no ease", and stays, to be cleared, while its line fails.

### Stage 4 — Geometry and interoperability ([plan](../superpowers/plans/2026-11-03-release-1.7.md#stage-4--geometry-and-interoperability))

- ✅ **9.19 Curves that can be stitched** (P1) — arcs fitted to each cubic, for the offset only: a squashed circle's stitch line within 0.005 mm of the true inset; a curve bent tighter than the inset, or trimmed against a side at a corner (D8), refused as `OFFSET_COLLAPSED`.
- ✅ **ADR 0023 SVG read by the platform's parser** (P1) — no XML dependency; the trust boundary written down: bytes bounded, entities checked before parsing (a 200 kB file froze Chromium's parser for 12.5 s), the parsed document never adopted, a plain tree into a headless `packages/import`.
- ✅ **9.20a SVG import: units and paths** (P1) — headless plain-tree conversion, physical units and confirmed pixel density, all path commands, primitives, groups and transforms; Y flipped once.
- ✅ **9.20b SVG import: roles and preview** (P1) — closed paths cut and nested by containment (outline, cut-out, a piece in the window), open ones markings, layers named `cut`, `stitch` or `fold` deciding over the shape; rows of small circles reported as likely holes, not imported; a preview of the pieces, their size, the scale and what was left out; *Import* one undo step, into the open project or a new one.
- ✅ **9.20c SVG import: untrusted files** (P1) — text, images, clones, embedded content, scripts, filters, clips and masks listed as left out by kind, never run or fetched; bytes bounded at 32 MiB, entities checked before parsing (external, parameter, recursive or expanding past 32 MiB refused: the 50,000-reference file froze Electron's parser 7.9 s), the sorting into pieces bounded; the hostile corpus refused or reduced, against the shipped parser.
- ✅ **9.7 The part library, through templates** (P1) — *Save piece as template…* on a piece's right-click: only the selected pieces, as Copy takes them, into the maker's templates tagged `piece`; *Insert pieces from template…* in the Project menu: the picker ticks a template's pieces, the maker's or built in, and inserts them through 8.8b's paste — new ids, references re-pointed, seams kept, one undo step.

### Stage 5 — The interface and distribution ([plan](../superpowers/plans/2026-11-03-release-1.7.md#stage-5--the-interface-and-distribution))

- ✅ **U.23 The start screen opens on the templates** — a blank project, the primary card with Ctrl+N on it, then up to seven templates drawn as the picker draws them; *All templates…* and *Open…* beside the heading; each recent project with the date it was saved; a project opened from the screen leaves the focus on its board (X10, X20).
- ✅ **U.24a Project tabs, refined** — a tab is as wide as its name, to 200 px, and no narrower than 128 so crowded names stay whole while the strip scrolls; the *All tabs* list opens inside the window (X27, X28).
- ✅ **U.24b The template picker and its management, refined** — an imported file is read first: one that is not a project is refused in the picker with the reason, a project is listed under its own name and chosen; *Show* and *Sort* stay quiet until the maker has templates of their own; *Edit pattern* and *Edit description and tags…*, the form beside the drawing (X11, X29, X31).
- ✅ **U.24c Guides and Arrange, refined** — a level guide shows only its y, an upright one only its x; a press in the rulers' corner is the tool's, never a guide; Arrange as one row of icons per axis; selected outlines read as pieces (X7, X8, X9).
- ✅ **U.24d Parts, Properties and the selection bar, refined** — a new piece beside a namesake is "Panel 2"; *Fit* keeps the drawing out of the open legend's corner; the selection bar goes over or beside the selection rather than cover the next piece; the corner radius fields are named for a screen reader (X32, X33, X35, X40).
- ✅ **U.24e Problems, refined** — the drawer's handle reads "Problems 1 error"; Previous and Next share its line, so at the minimum window a problem and the piece it names are both in view (X22, X23).
- ✅ **U.24f The export dialogs, refined** — re-inspected at 860 × 600 and 1440 × 900 for SVG and DXF (PDF has no dialog): names, Tab order, axe, the live page size and Q43's overlap warning held; `e2e/export-dialog-sizes.spec.ts` keeps them (X39).
- ✅ **U.24g Print Preview, Sheets and calibration, refined** — after *Print* the focus stays in the dialog and Escape closes it; calibration shows its own page, starts with empty readings and has one way out; a sheet's labels wrap inside their sheet (X19, X24, X25, X36).
- ✅ **U.24h Save, recovery and notices, refined** — an unreadable or damaged file, a missing one, a full or read-only disk are each said in the interface's words, in its language; the delete dialog says *frozen* throughout; *Save* and *Recover* are primary, as *Save all* is (X26, X30).
- ✅ **U.25 The visual system and accessibility** — no window key acts behind a dialog that lost its focus, and Escape still closes it; the board says what is selected; a shrinking window keeps the selection in view; Settings grows with the window; a scrolling dialog keeps its buttons at its foot; one focus ring and one tick colour for *it worked*; the status bar counts pieces as Parts does (X19, X21, X34, X37).
- ✅ **U.26 Languages, ready** (P1) — production Polish/German/Russian/French/Spanish, English fallback and non-blocking coverage; PR #87 reconciled and credited. [Verification and review limits](../localization-verification.md).
- ✅ **R14 Windows pins, the installer's description, and an icon for `.lcp` files** — the app sets the installer's AppUserModelID; the installer says what the app is; a project file shows its own document icon on Windows, macOS, the `.deb` and the Flatpak; the Windows installer job asserts the icon, the description and the shortcuts' id.
- ✅ **R12 The assisted Windows installer** — asks for whom (only me by default, no administrator) and where; one install per account, no folder that holds anything but LeatherCAD, upgrades in place; CI refuses an unsafe folder and a second scope, and keeps the maker's data through upgrade and uninstall.
- ✅ **B5 Microsoft Store readiness** (P1) — an MSIX whose templates survive reinstalling; the listing itself is the maintainer's.

### Stage 6 — Qualification ([plan](../superpowers/plans/2026-11-03-release-1.7.md#stage-6--qualification))

- ✅ **R15 Pixels and axe for every screen 1.7 adds** — every screen has a baseline and an axe scan; six baselines and two scans added.
- ✅ **R16 Manufacturing workflows, end to end** — card holder, bifold, a multi-piece bag, a seam, a reused and an imported piece; E2E and paper. The six journeys run, each checking geometry and measuring its PDF; the card holder printed through *Print* on Linux, cut and stitched on 2026-11-30: its holes line up on every seam and a payment card fits ([log](../print-verification-log.md#a-card-holder-from-blank--r16)).
- ✅ **R17 Full regression and packaged qualification**, on every platform there is — the suite against the packaged app on Linux, Windows and macOS CI, and the checklist's paper by hand on Linux on 2026-11-30: the test pages through *Print*, the wallet with its iron, and the strap with no stutter. Check 11 on the desktop and Orca by ear went to 1.8 ([record](../superpowers/plans/2026-11-03-release-1.7.md#r17-full-regression-and-packaged-qualification--m)).
- ✅ **R18 Release documentation** — README media, getting started, keys, formats, known limitations.

### Stage 7 — QA fixes

Two QA passes over the release candidate's code found 30 issues, three of them losing work
([findings](../superpowers/specs/2026-11-21-1.7-qa-findings.md)). Wave 1 is QA1, QA2, QA4 and QA5;
then QA3 (after QA1), QA6–QA8; then QA9–QA11; then QA12, the maintainer's decisions on U9, U11
and U14.

- ✅ **QA1 Typed values within limits** — one bound from the file format and a finite check in every number field, scientific notation read, control characters kept out of names (F1, F2, F6, F8, F9).
- ✅ **QA2 Never lose work when something fails** — the window survives a failing panel, a crash neither skips the unsaved question nor deletes the recovery copy, and Save refuses to write a file it could not reopen (F1, F2).
- ✅ **QA3 SVG import refuses what it cannot take** — a drawing past `COORDINATE_LIMIT_MM`, or one whose pieces a project could not name or print, is refused in the dialog with *Import* off; a refused import leaves the selection as it was (F2, F3, F7).
- ✅ **QA4 Degenerate outlines reported truly** — a repeated vertex is not a self-crossing; a zero-size piece is a problem (F4, F5).
- ✅ **QA5 Sewing two pieces starts right** — *Sew together* never pairs a hole set with itself: one selected starts its second side on another piece, and a seam whose sides are the same holes is `SEAM_JOINS_ITSELF`, an error; Shift/Ctrl-click (⌘ on macOS) in Parts adds to or removes from the selection (U1, U3).
- ✅ **QA6 Stitching and pocket feedback** — an open run starts clear of the edge, one reason for the seam allowance, the pocket check says "fits" once, problem wording (U2, U6, U7, U15).
- ✅ **QA7 A new project starts focused** — Ctrl+N focuses the new board; one name and key cap for a new project (U4, U20).
- ✅ **QA8 Board labels say what they mean** — a caption reads "86 holes · pitch 3.85 mm"; a drawn size reads as Properties writes it, "83.33 × 60 mm", while dragging, on the chips and in Properties; pieces laid on one another share one stack of captions above them all (U5, U16, U17).
- ✅ **QA9 Screen-reader names** — the eye button's state, the *Cut* field's name, the template dialog's role (U8, U10, U19).
- ✅ **QA10 Templates confirm and show** — a notice after *Save as template*; *Insert pieces*' checklist in view (U12, U13).
- ✅ **QA11 Panels at 1440 and 860** — rows that do not wrap; a folded panel's chip that does not look on (U18, U21).
- ✅ **QA12 One position editor; Escape leaves an idle drawing tool** — the maintainer's decisions on U9 and U11 (U14 moved to Later).

### Stage 8 — The main screen ([plan](../superpowers/plans/2026-11-23-main-screen.md))

Three rows with one job each. Decided on 2026-11-23
([spec](../superpowers/specs/2026-11-23-main-screen-design.md)), and taken into 1.7 on 2026-11-29.

- ✅ **MS.1 Print earns its green** — green only when there is nothing to fix; a status, never a menu, in its second half.
- ✅ **MS.2 Row 1 holds the document** — Undo and Redo beside the project tabs; no Save button, Ctrl+S and the tab's dot instead.
- ✅ **MS.3 Settings into ☰, Help into the corner** — Settings… in the project menu with Ctrl+, and the update mark; Help and Keyboard shortcuts at the status bar's right, on the start screen too.
- ✅ **MS.4 Design and Sheets as tabs; Paper as a field** — icon and word, underlined when selected; "Paper 2 × A4 landscape ▾".
- ✅ **MS.5 Row 3: the tool, and Draw as by workshop step** — the rail's head names the tool; Cut · Stitch · Mark, each choice with its line; the hint in the status bar.
- ✅ **MS.6 The panels' titles and the status bar** — the selection leads beside the drawing; the status bar says what is happening now.
- ✅ **MS.7 Narrow windows, pixels and the record** — a fixed give-way order down to 860 px, in English and German; baselines, README media and docs.

# Product roadmap

**What this is:** where LeatherCAD is going, in what order, and what each step depends on — drawn.
What LeatherCAD is and is not is [`product-spec.md`](product-spec.md); each item's scope, status and
slices are [`roadmap.md`](roadmap.md). This page owns neither: it owns the direction.
**Released:** v1.8.1 · **Next:** 1.9 — Hardware that fits, [its items](roadmap.md#19--the-next-release) · **Last updated:** 2026-12-26

---

## 1. Where this is going

**LeatherCAD should become the tool a leatherworker reaches for to design anything made of
leather.** It is 2D, exact to the millimetre, and it knows what every line is — an edge to cut, a
seam to stitch, a fold, a rivet. Someone who has never used design software makes a stitched,
printable piece on the first day; a maker who has used it for years keeps finding a faster way.

What it is for, in the order a maker meets each problem:

| The maker's problem | Today | Where it is going |
|---|---|---|
| **Starting** — a blank page is the hardest part | A blank project, or one of ten built-in templates | Reuse your own good parts |
| **Drawing exactly** — real millimetres, typed | Lines, arcs, rectangles, circles, points; sizes typed on the board; guides | Curves that can still be stitched |
| **Knowing it will go together** — before the leather is cut | Each piece checked on its own | Pieces checked against each other, and against what they must hold |
| **Understanding what is wrong** | Every problem listed, named and shown | Each says why it matters, and offers a fix to preview and undo |
| **Making it** — a template that measures true | 1:1 PDF, printing calibrated to its printer, SVG and DXF | The thread and leather a project takes |

The third and fourth rows are the difference between LeatherCAD and a drawing program: a pattern
that understands its own construction (§4). It grows in layers, each made of rules a maker can read
and that give the same answer every time — never a black box, never a change the maker did not
choose. The boundaries — no 3D, no general CAD or illustration, no constraint solver, no cloud —
are [`product-spec.md`](product-spec.md) §2's.

## 2. Status legend

```mermaid
flowchart LR
  built["Built"]:::built ~~~ progress["In progress"]:::progress ~~~ committed["Committed"]:::committed ~~~ candidate["Candidate"]:::candidate ~~~ exploring["Exploring"]:::exploring
  classDef built fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#b26a00,color:#1a1a1a
  classDef committed fill:#1565c0,stroke:#0d47a1,color:#ffffff
  classDef candidate fill:#e3f2fd,stroke:#1565c0,color:#0d3c78
  classDef exploring fill:#f5f5f5,stroke:#757575,color:#333333,stroke-dasharray: 5 4
```

| Status | Means | Written in |
|---|---|---|
| **Built** | Released, or merged and checked | [`CHANGELOG.md`](../CHANGELOG.md), [`history/`](history/) |
| **In progress** | The release being built, once one is named | [`roadmap.md`](roadmap.md), *the next release* |
| **Committed** | The release after it, once one is named | [`roadmap.md`](roadmap.md) |
| **Candidate** | A milestone in *Later*, with a theme and a place in the order. Not a promise: it becomes a release only when it is next | [`roadmap.md`](roadmap.md#later) |
| **Exploring** | Worth thinking about; neither planned nor rejected | [`roadmap.md`](roadmap.md#exploring--neither-planned-nor-rejected) |
| **Not planned** | Decided against, with a reason | [`roadmap.md`](roadmap.md#not-planned), [`product-spec.md`](product-spec.md) §2 |

Colour is never the only sign: a box that is not a candidate says *built*, *in progress*, *exploring*
or its release, an exploring box has a dashed outline too, and the roadmap says the same in words.

## 3. The product map

The areas of the product, on the left, and what each one serves in the north star, on the right.
The map's colours are not statuses: what each area has and gets next is in the table below it.

```mermaid
flowchart LR
  start["Start<br/>a first piece on day one"]:::area
  reuse["Reuse and bring in<br/>your parts, your old patterns"]:::area
  draw["Draw<br/>exact millimetres, typed"]:::area
  construct["Construct<br/>pieces, stitching, folds, hardware"]:::area
  check["Check<br/>what is wrong, and why"]:::area
  produce["Produce<br/>print, export, what to buy"]:::area
  easy["Easy on the first day,<br/>deep after years"]:::aim
  craft["Leathercraft first,<br/>and 2D"]:::aim
  knows["Understands<br/>what it draws"]:::aim
  truth["A template that<br/>measures true"]:::aim
  start --> easy
  reuse --> easy
  draw --> craft
  draw --> truth
  construct --> craft
  construct --> knows
  check --> knows
  check --> easy
  produce --> truth
  classDef area fill:#fff8e1,stroke:#8d6e63,color:#3e2723
  classDef aim fill:#5d4037,stroke:#3e2723,color:#ffffff
```

| Area | What it gives the maker | The next step |
|---|---|---|
| **Start** | A first stitched piece in the first session, without a wizard: ten templates to start from (8.14, 9.31), the empty panels say what to do, Help leads to the guide, and lengths read in inches when chosen (9.32–9.33) | Finding a template by its tag (9.25) |
| **Draw** | Exact geometry, typed — sizes on the board, sums and units in any field, guides, and dimensions drawn like drafting; every tool worked from the keyboard too (U.37) | A curve editor |
| **Construct** | Lines that know what they are: stitching follows its edge, holes follow the iron, a mirror follows its original; leather has thickness, a skive and a grain (9.1, 9.21, 9.22) | Hardware at its real size, placed from an edge (9.3, 9.24, 1.9) |
| **Check** | One list of what is wrong, reachable from the board, Print and the export | A pocket check that says what passed, and why (9.27) |
| **Produce** | A template that measures true, printed from the app — calibrated to its printer — or exported, with the paper set in one place (U.29, U.30) | Paper for a copy shop (9.36) |
| **Reuse and bring in** | A file that opens the same on any machine | Tracing from a scan (9.2) |
| **Underneath all of it** | 1:1 measured on paper (Linux; the other platforms are R8), files that always open, nothing sent anywhere unless asked, every word translatable | A measured print on Windows and macOS, from makers (R8) |

## 4. How LeatherCAD learns about leather

The differentiator is built in layers. Each layer is something the model knows, and each makes new
checks possible; help sits on top of all of them.

```mermaid
flowchart BT
  l1["What each line is<br/>edge, stitch line, fold, hole · built"]:::built
  l2["How pieces go together<br/>seams, alignment marks · 9.6, 9.13 · built"]:::built
  l3["What the leather does<br/>thickness, skiving, grain · 9.1, 9.21, 9.22 · built"]:::built
  l4["What the maker wants<br/>a pocket that holds a card · 9.14 · built"]:::built
  help["Help, on every layer<br/>why it matters, a fix to preview · 9.15 to 9.17 · built"]:::built
  stack["Pieces placed as stacked<br/>exploring"]:::exploring
  l1 --> l2 --> l3 --> l4 --> help
  l2 -.-> stack
  classDef built fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#b26a00,color:#1a1a1a
  classDef candidate fill:#e3f2fd,stroke:#1565c0,color:#0d3c78
  classDef exploring fill:#f5f5f5,stroke:#757575,color:#333333,stroke-dasharray: 5 4
```

Not every question can be answered from a flat outline, however clever the rule. What each one
needs:

| The maker asks | From the outline alone? | What else it needs | Where |
|---|---|---|---|
| Are the stitch holes too close to an edge? | Yes — built (`HOLE_TOO_CLOSE_TO_EDGE`) | — | Built |
| Does a hardware hole clear the edge, the stitching, a fold? | Yes, measured by the hole's rim — built (Q33, 9.23a) | — | Built |
| Do two mating seams have the same holes, lined up? | No: nothing says which edges are sewn together | A seam | 9.6, 9.13 |
| Will a card go in this pocket? | Partly: the clear size inside the stitching is geometry | What it must hold; ease, which grows with thickness | 9.14, then 9.1 |
| Will these banknotes go in? | As the card, with the note's size typed | The same | 9.14 |
| Does a snap's cap clear the edge, the stitching, a fold? | No: the cap is wider than its hole | The hardware's real size, typed on the hole (9.3a) | Built (9.23b) |
| Will this tab go through its ring? | No: the ring is on no piece | The ring's inside width, said on the fold that goes round it (9.39) | Built (9.39) |
| Is a post long enough for its layers? | No | The layers it passes through, and their thickness | *Exploring* |
| Does a gusset run the length of the panel it wraps? | The lengths, once the edges are paired | A seam; then the correction for thickness | 9.6, 9.1 |
| Does the design still do its job after a change? | Yes, once stated: every rule runs on every change, and nothing it finds is stored | Requirements; a way to accept a warning that is meant | 9.14, 9.16 |
| Is the printed text big enough to read? | Yes | Nothing new | Q34 |

## 5. The road

```mermaid
flowchart TB
  fit["Pieces that fit<br/>seams match, pockets hold · built"]:::built
  explain["Problems that explain themselves<br/>why it matters, a fix to preview · built"]:::built
  start["Start from something<br/>copy and paste, a library · built"]:::built
  bring["Bring patterns in<br/>SVG import built; tracing later"]:::built
  thick["Leather has thickness<br/>folds, gussets, skiving, grain · built"]:::built
  hw["Hardware that fits<br/>real sizes, clearance, placed from an edge · 1.9"]:::progress
  geo["Robust shapes<br/>offsetting, booleans · alongside"]:::candidate
  fit --> explain --> start --> bring --> thick --> hw
  geo -.-> bring
  classDef built fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#b26a00,color:#1a1a1a
  classDef committed fill:#1565c0,stroke:#0d47a1,color:#ffffff
  classDef candidate fill:#e3f2fd,stroke:#1565c0,color:#0d3c78
```

No dates: a candidate gets its version when it becomes the next release. 1.7 built the first four
milestones, with the precision editing they needed, the interface work and the installer
([its record](history/roadmap-1.7.md)); 1.8 built *Leather has thickness*, with what a new maker
meets on the first day and one set of frames for the window ([its record](history/roadmap-1.8.md)).
**1.9 takes *Hardware that fits*** ([its items](roadmap.md#19--the-next-release), from
[an audit of hardware](superpowers/specs/2026-12-25-1.9-hardware-audit.md)). Each milestone's items, needs, *Done when* and *Not in it* are in
[`roadmap.md`](roadmap.md#later); the table says what each is for.

| Milestone | For the maker | Main items | Needs first |
|---|---|---|---|
| [Pieces that fit](history/roadmap-1.7.md#17--design--construct) · built | Mating seams have the same holes, lined up; a pocket says whether the card goes in; the thread and leather are known before buying | 9.6, 9.12, 9.13, 9.14 | Nothing unbuilt |
| [Problems that explain themselves](history/roadmap-1.7.md#17--design--construct) · built | Every problem says why it matters; a warning that is meant can be accepted; a safe fix is one click, previewed and undoable | 9.15, Q34, 9.16, 9.17 | Q4; seams for the fix most worth having |
| [Start from something](roadmap.md#start-from-something) | A new project starts from a worked one; good parts travel between projects | 9.18, 8.8b, 9.7, 9.25 | Built mechanisms (8.3, 4.3b) |
| [Bring patterns in](roadmap.md#bring-patterns-in) | An Inkscape or Illustrator pattern comes in at the right size; a scan sits under the board at true scale | 9.19, 9.20, 9.2 | 9.19; an ADR for the parser; images in the `.lcp` |
| [Leather has thickness](history/roadmap-1.8.md#depth--leather-has-thickness) · built | A fold or a gusset gets the length its leather needs; skiving and grain print | 9.1, 9.21, 9.22 | Seams; where thickness lives |
| [Hardware that fits](roadmap.md#19--the-next-release) · 1.9 | Hardware placed at its real size, from an edge, and checked against everything near it | 9.23, 9.3, 9.24 | Q33 |
| [Robust shapes](roadmap.md#robust-shapes) · *alongside* | Any outline can be stitched, a thumb scoop included; shapes added and cut from each other | 9.11, 9.5 | Nothing — pure geometry |

**Why this order.** *Pieces that fit* comes first because a hole-count mismatch is the most
expensive mistake software can catch and nothing it needs is missing — the 1.0 audit called it "the
one physically important check still missing". *Problems that explain themselves* follows, so that
seam mismatches arrive with a fix. Templates come third: they need nothing and could go first if the
first day weighs more than the first cut (§7). Import waits for curves that can be stitched; thickness
waits for seams, because a gusset is a seam; hardware sizes wait for the clearance rules that use
them.

## 6. What depends on what

Two small maps, because they answer two questions. First: what the checks are built on.

```mermaid
flowchart LR
  q4["Q4 · problems keep<br/>their identity · built"]:::built
  q33["Q33 · hardware measured<br/>by its rim · built"]:::built
  s96["9.6 Seams · built"]:::built
  t912["9.12 Thread and the<br/>cutting list · built"]:::built
  m913["9.13 Alignment marks · built"]:::built
  p914["9.14 Pocket fit · built"]:::built
  a916["9.16 Accepting<br/>a warning · built"]:::built
  f917["9.17 Fixes · built"]:::built
  w91["9.1 Thickness<br/>and wrap"]:::candidate
  h923["9.23 Hardware<br/>clearance"]:::candidate
  h93["9.3 Hardware library"]:::candidate
  stack["Pieces placed<br/>as stacked"]:::exploring
  q4 --> a916
  s96 --> t912
  s96 --> m913
  s96 -->|"match the counts"| f917
  s96 -->|"gusset length"| w91
  w91 -.->|"thread from thickness"| t912
  w91 -.->|"ease from thickness"| p914
  q33 --> h923
  h93 -.->|"footprints"| h923
  s96 -.-> stack
  h93 -.->|"post length"| stack
  classDef built fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#b26a00,color:#1a1a1a
  classDef candidate fill:#e3f2fd,stroke:#1565c0,color:#0d3c78
  classDef exploring fill:#f5f5f5,stroke:#757575,color:#333333,stroke-dasharray: 5 4
```

- **Seams are the hinge.** Thread per seam, alignment marks, the fix that matches counts and a
  gusset's length all read a seam; nothing else unlocks as much.
- **Q4 before acceptance.** A warning the maker accepted has to find its problem again after an
  edit, which a problem's key does since Q4 (2026-10-27).
- **Q33 before hardware rules.** Every clearance rule starts from the rim, which the edge rules
  have read since Q33 (2026-10-25).
- A dotted line is a refinement, not a block: thread can be estimated before thickness is known, and
  pocket fit works with an ease the maker types.

Second: what drawing, importing and reusing are built on.

```mermaid
flowchart LR
  c919["9.19 Curves that<br/>can be stitched · built"]:::built
  adr["ADR 0023: the platform<br/>parses SVG · built"]:::built
  i920["9.20 SVG import · built"]:::built
  editor["A curve editor<br/>also later"]:::candidate
  t92["9.2 Tracing — first,<br/>images in the .lcp"]:::candidate
  o911["9.11 Robust offsetting"]:::candidate
  b95["9.5 Booleans"]:::candidate
  sample["The sample, opened<br/>untitled · built"]:::built
  t918["8.14 Templates · built"]:::built
  dup["Duplicate re-points<br/>derivations · built"]:::built
  p88["8.8b Copy and paste · built"]:::built
  l97["9.7 Part library,<br/>through templates · built"]:::built
  param["Parameterised<br/>templates"]:::exploring
  g922["9.22 Grain"]:::candidate
  hide["Pieces laid<br/>on a hide"]:::exploring
  c919 --> i920
  adr --> i920
  c919 --> editor
  o911 --> b95
  o911 -.->|"any outline"| i920
  sample --> t918
  dup --> p88 --> l97
  l97 -.-> param
  t92 -.-> hide
  g922 -.-> hide
  classDef built fill:#2e7d32,stroke:#1b5e20,color:#ffffff
  classDef progress fill:#f9a825,stroke:#b26a00,color:#1a1a1a
  classDef candidate fill:#e3f2fd,stroke:#1565c0,color:#0d3c78
  classDef exploring fill:#f5f5f5,stroke:#757575,color:#333333,stroke-dasharray: 5 4
```

- **A curve that cannot be stitched is not much use in a leather pattern.** Analytic offsetting
  refuses cubics ([`geometry.md`](geometry.md) §6.2), and both SVG import and a curve editor bring
  them — so 9.19 comes before either.
- **A new dependency is a decision.** SVG import needed an XML parser; 1.7 uses the platform's own
  (`DOMParser`, decided 2026-11-03), so no dependency, and ADR 0023 records the trust boundary.
- **Tracing is a format change.** The `.lcp` reserves `assets/` for images
  ([`file-format.md`](file-format.md) §1), and nothing writes it yet.
- **Reuse grows from what exists.** The sample already opens untitled, and duplicating a piece
  already re-points its derivations; templates and copy and paste extend both.

## 7. Decisions this direction needs

Each has a recommended answer, which the work takes unless the maintainer decides otherwise.

| # | Question | Recommended |
|---|---|---|
| 1 | The order of the candidate milestones | **Decided 2026-11-03:** 1.7 takes the first four together, seams on its critical path. 9.18 shipped as 8.14 |
| 2 | Nesting (9.9) moved to *Not planned* | Confirm. The question makers ask of it, how much leather a project takes, is 9.12's |
| 3 | The constraint solver (9.10) moved to *Exploring* | Confirm. It was already conditional on evidence |
| 4 | Q33 added to 1.6 | Confirm. A shipped rule misses a hole that breaks the edge: pattern correctness, the scope rule's own words |
| 5 | Does a seam change the format version? | Not alone: it changes nothing drawn, cut or printed ([`file-format.md`](file-format.md) §4.5, rule 3), and 1.7 loads and reports a seam whose hole set has gone. The slice that prints alignment marks bumps it (rule 2). **Decided** 2026-11-03 (1.7 plan D2) |
| 6 | Where a requirement attaches, and its ease | To the open stitch line that forms the pocket. The ease is the maker's, not set until they set it, as with thickness (U.13). Depth is reported, and judged only when the maker asks the pocket to hold it fully (1.7 plan D15) |
| 7 | Where a fix is proposed | In `document`, as an ordinary command made from a diagnostic. The domain keeps reporting facts, and the app words the offer (ADR 0018) |
| 8 | The thread formula | From the spacing and the seam's thickness where both are known; otherwise 4× the seam, said to be an estimate |
| 9 | Where thickness lives | Decided in 9.1's first slice; a fold holds it today |
| 10 | How a seam's holes are compared | By distance along each line, walked from the first hole of each side, never by count alone; a seam may join part of a run (1.7 plan D1, D3) |
| 11 | The drift a seam may have | 0.5 mm. **Decided** 2026-11-03 (1.7 plan D4) |
| 12 | The part library | Templates, not a second store: *Save piece as template* and *Insert piece from…*. **Decided** 2026-11-03 (1.7 plan D5) |
| 13 | A light window theme | **Open** (2026-11-03, still on 2026-12-01): one design today, a dark shell round a light board. 1.7 shipped without a light shell, and 1.8 does not take one; taken, it becomes the next free `U.` slice (1.7 plan D11) |

## 8. Evidence, and its limits

This direction rests on the repository — the 1.0 audit, the roadmap's findings, the domain model,
the code — and on how leather goods are made. Evidence from makers outside the project is thin: the
issue tracker holds no request from one yet, and the one outside contribution is a translation. The
app sends nothing home, by design ([`SECURITY.md`](../SECURITY.md)), so what makers need arrives
only when they say it. The order of the candidates is therefore a judgement to revisit: each
milestone's first slice should be one a maker can try and report on. What makers say against other
apps is a second source, in
[the 2026-12-27 record](superpowers/specs/2026-12-27-competitor-complaints.md). The audit behind this
page, with the state of every idea and each discrepancy found, is
[the 2026-10-17 record](superpowers/specs/2026-10-17-product-direction-audit.md).

## 9. Where to read more

| To find | Read |
|---|---|
| What LeatherCAD is, its principles and its boundaries | [`product-spec.md`](product-spec.md) — §2 the boundaries, §4 the principles, §9 the direction |
| Each item: scope, status, release, verification | [`roadmap.md`](roadmap.md) |
| The model, seams, diagnostics and the model's open decisions | [`domain-model.md`](domain-model.md) — §7, §8, §11 |
| The layers, and where a new package goes | [`architecture.md`](architecture.md) |
| Offsetting, curves and booleans | [`geometry.md`](geometry.md) |
| Print accuracy and export formats | [`printing.md`](printing.md) |
| What a file stores, and how versions change | [`file-format.md`](file-format.md) |
| The words, from *pitch* to *alignment mark* | [`glossary.md`](glossary.md) |
| Why a decision was made | [`adr/`](adr/) — 0008 (no Clipper), 0013 (rules are reported), 0018 (words) |
| What shipped, slice by slice | [`CHANGELOG.md`](../CHANGELOG.md), [`history/`](history/) |
| How 1.0's scope was set, the precedent for this page | [the pre-1.0 product audit](superpowers/specs/2026-09-23-pre-1.0-product-audit.md) |

**How this page is kept.** It changes when a milestone's order, theme or needs change, when one
becomes the next release — its section in `roadmap.md` takes a version, and this page shows it as
committed — and when an idea moves between *Exploring*, a candidate and *Not planned*. It never
records a slice's progress: that is `roadmap.md`'s, and copying it here would only let the two
disagree.

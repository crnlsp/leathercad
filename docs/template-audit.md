# Built-in template audit — 8.14b

Audited against `develop` at `58e3b7f` using the real evaluator and isolated Electron sessions.
Recipes in `templates.test.ts` and `sampleProject.test.ts` build the shipping files through document
commands. File format 12, existing migrations and the print/export pipeline are unchanged.

## Construction status

The software checks below do **not** by themselves establish that a pattern goes together; the leather check below does, for the card holder only.
The maintainer approved the revised card-holder design (D19) on 2026-11-10 and settled the bifold's
maker questions from
[the manufacturing spec §8](superpowers/specs/2026-11-03-seams-and-manufacturing-design.md#8-questions-for-a-maker-814b)
as D20 on 2026-11-11. On 2026-11-11 the maintainer cut the card holder in leather and its holes
lined up on all three seams; that is [logged](print-verification-log.md#built-in-template-construction--814b),
and 8.14b is done. The bifold, key fob and coaster were not made in leather.

## Card holder — matching derived stitching approved

The outer remains 105 × 70 mm with 4 mm corners, stitching inset 3 mm and 86 holes. The pocket
remains 105 mm wide and cut twice. The approved design changes its height from 45 to **47.3487 mm** and
its top corner radii from square to **3 mm**; the bottom radii remain 4 mm. Its stitching is a
3 mm inward offset between outline corners 2 and 1, following the left, bottom and right sides.

The original plan's 44.39 mm estimate assumed the old drawn line's endpoints. A partial offset
ends at its selected contour corners: a square top corner puts its endpoint on the cut edge.
Rounding the top corners to the inset radius puts the endpoint 3 mm below the opening, without
changing existing derivation semantics. The revised height gives eleven gaps of the outer's achieved side spacing (3.7394586 mm).
The exact height is 47.3486465 mm; rounding **up** to the storage quantum keeps the last outer
hole inside the declared stretch. Nearest rounding would exclude that hole. D19's design approval
does not establish the result of sewing it in a particular leather.

| Declared seam | Pocket and outer counts | Maximum paired drift |
|---|---|---|
| Left | 12 = 12 | less than 0.00006 mm |
| Bottom | 27 = 27 | within `EPS_LENGTH` |
| Right | 12 = 12 | less than 0.00006 mm |

All three seams are explicit metadata; moving pieces on the board infers nothing. One pocket
pattern is cut twice. The evaluator reports no problems. Resizing the pocket outline moves its
stitching; tests also cover save/load and all declared seam verdicts.

The previous mismatched pattern is preserved unchanged as
[`card-holder-1.6.lcp`](../fixtures/regressions/card-holder-1.6.lcp), so 9.6's mismatch and endpoint
regressions keep testing the original 0.61 mm side drift and 0.43 mm bottom drift.

## Card sizes and the taller pocket — research and test target

The maker reviewed the first paper proposal and requested a slightly higher pocket. The previous
43.6092 mm cut height provided 40.6092 mm of nominal depth (75.2% of a payment card). The revised
47.3487 mm height provides **44.3487 mm** from the bottom stitch line to the straight opening:
**82.2% coverage and 9.6313 mm exposed** for a landscape payment card. Cut height divided by card
height would overstate coverage: the bottom 3 mm is the stitch allowance.

Card sizes checked on 2026-11-10, width × height in landscape. These are finished dimensions,
not print bleed dimensions; business-card conventions vary within regions.

| Card / market | Typical size, mm | Exposed above revised opening, mm | Source |
|---|---|---|---|
| Payment / ID-1, worldwide | 85.60 × 53.98 | 9.63 | [Entrust card-printer manual](https://www.entrust.com/sites/default/files/documentation/userguides/528060-001a_sigma_ds1_ds2_ds3_ug.pdf), [ISO/IEC 7810](https://www.iso.org/standard/70483.html) |
| Business, much of EU / UK | 85 × 55 | 10.65 | [AzePrint regional guide](https://www.azeprint.com/print-packaging-guide/business-card-sizes-around-the-world.html) |
| Business, US / Canada | 88.9 × 50.8 | 6.45 | [MOO US sizes](https://www.moo.com/us/business-cards/moo-size?product_id=101) |
| Business, Japan | 91 × 55 | 10.65 | [Raksul business-card printing](https://raksul.com/print/businesscard/) |
| Business, mainland China / Taiwan | 90 × 54 | 9.65 | [Howdy Creative regional guide](https://howdy-creative.co/en/business-card-size-en/) |
| Business, Australia / New Zealand | 90 × 55 | 10.65 | [Cardzilla Australian artwork specification](https://www.cardzilla.com.au/files/media/Artwork%20Guidelines%20-%20Business%20Cards.pdf), [Howdy Creative](https://howdy-creative.co/en/business-card-size-en/) |
| Business, Russia / CIS convention | 90 × 50 | 5.65 | [AzePrint regional guide](https://www.azeprint.com/print-packaging-guide/business-card-sizes-around-the-world.html) |

No reliable universal leathercraft coverage percentage was found in the consulted sources.
**80–84% for an ID-1 card is our design target for this revision, not an industry standard.** It
increases the covered area while keeping roughly 10 mm available to pinch. Shorter US business
cards expose only 6.45 mm, so test those if they are part of the intended carry. The 99 mm between
side stitch lines leaves 13.4 mm of total flat clearance for ID-1 and 8 mm for the widest listed
91 mm card. Those are geometric allowances, not a predicted grip or capacity.

Maker guidance is construction-specific. [MAKESUPPLY's minimalist-wallet build](https://projects.makesupply.co/templates/make-a-simple-minimalist-wallet-free-pdf-pattern/)
uses medium to medium-firm vegetable-tanned leather around 1.2–1.4 mm; [Rocky Mountain's horizontal
card-wallet pattern](https://www.rmleathersupply.com/products/rm-003-horizontal-card-snap-wallet-digital-pattern)
calls for 0.8–1.2 mm in a different construction. [MAKESUPPLY's three-pocket design](https://makest.shop/products/3-pocket-card-holder-no-1-template-set)
explicitly notes that capacity changes with use, leather type and thickness. These examples support
matching the material to the pattern and testing the intended load; they do not validate this one.
For our first sample, use the intended leather, record its thickness and firmness, finish the open
edges before assembly, and keep glue out of the card cavity. Check insertion, pinch access and
retention with one card and with the intended load, then repeat after insertion/removal cycles.
The open pocket has no positive closure: extra depth alone cannot guarantee against cards falling out.

### Review resources

- `fixtures/projects/card-holder.lcp`: revised pattern, one outer and a pocket cut twice.
- `fixtures/projects/card-fit-check.lcp`: six representative card cutouts, built through commands
  in `cardFitCheck.test.ts`. The marking line on each shows the revised pocket opening when the
  card bottom is seated at the bottom stitch line. It is a guide, not another cut.
- Open each project and **Export PDF** for the ordinary vector, 1:1 output with its 100 × 5 mm
  gauge. For a paper mock-up, cut the patterns and card blanks, align the bottom and side edges,
  and tape outside the stitch lines. Compare visible card height and pinch access. Paper cannot
  reproduce leather thickness, friction, stiffness or break-in; use real cards in the sewn sample.

## Bifold wallet — pocket widened, lining cut to match (D20)

The maintainer settled both §8 questions on 2026-11-11, choosing the common construction over a
new one:

- **Card pockets: stitched 3 mm in, as the outer is.** The 4 mm inset left 87.0 mm between stitch
  lines, 1.4 mm of room for an 85.60 mm card before the leather's thickness and the stitching's
  pull. The pocket stays 95 × 60 mm; its stitching now leaves **89.0 mm**, 3.4 mm of room. Sides
  53.00 mm · 15 holes · 3.786 mm; bottom 89.00 mm · 24 holes · 3.870 mm. A geometric allowance,
  not a promise of fit in a given leather.
- **Lining: cut to the outer's outline** (200 × 95 mm, 5 mm corners), glued while folded, trimmed
  flush, then punched with the outer. Cut 2 mm smaller, the outer's 3 mm stitching fell 1 mm from
  the lining's edge, under the 1.5 mm the edge rule asks; now it is 3 mm from both. Folding makes
  the inner layer overhang slightly at the edges; trimming flush removes it. The template's
  description says so.

The thumb-scoop pocket's U stitching remains drawn: it stops 4 mm under the square opening, which
the current corner-to-corner partial offset cannot. Deriving it needs an explicit run-end trim
feature, not a hidden change of shape. No seams are declared: the lining has no hole set of its
own and the template is punched as a stack. The lining slot's fold mirror is unchanged.

## Key fob — fold-linked rivet holes

The 140 × 26 mm strap, fold at x = 70 mm and 4 mm rivet holes at x = 14 and x = 126 mm keep their
geometry. The second hole is now a counterpart of the first across the named fold. Property tests
move both the source hole and the fold and check the counterpart follows. There is one rivet
through two layers; hardware summary counting remains 9.12's work.

## Coaster

The 100 mm rounded square and its 4 mm inset stitching were already derived and clean. Its file
and dimensions are unchanged; it participates in the same clean-load, save and PDF-export checks.

## Related fixes

- A partial path beginning at a corner could retain a floating-point remnant with no usable
  tangent. Offsetting that remnant incorrectly collapsed a valid pocket. `subPath` now checks
  boundary fragment **lengths**, using `EPS_LENGTH`, rather than applying a millimetre epsilon to
  a dimensionless parameter. Regression and property tests retain genuine short fragments.
- Properties now exposes a derived stitch line's whole/partial run and its durable corner indices.
  The existing derivation refusal prevents closing a line whose seams reference its open ends;
  the control displays that reason and leaves the document/history unchanged.

## Physical check to record

Recorded on 2026-11-11 for the card holder: holes line up on all three seams. The procedure, for
a fuller record or another template:

1. Export the approved card-holder template through the
   app and print at actual size. Check scale using the established
   [print-verification procedure](print-verification-log.md).
2. Cut one outer and two pockets in the chosen leather. Record thickness, iron pitch and any
   trimming or skiving. Align the pockets' bottom and side edges on opposite faces of the outer.
3. Confirm 12 pairs on each side and 27 along the bottom align before sewing; sew the piece and
   record the outcome, including whether a card fits as intended.
4. Add the dated construction result to the verification log. A software PDF export is not a
   physical pass.

## A maker's bifold, audited — SF-M

Not a built-in template: a maker's own bifold, audited the same way on 2026-11-22 from its 1:1
PDF (five A4 pages: A, B, C + LC, P, T-A + T-B). Every dimension below was read from the PDF's
vector paths (points × 25.4 / 72), not from a rendering. The pattern is rebuilt, with the fixes in
§3.1, as [`bifold-audit.lcp`](../fixtures/projects/bifold-audit.lcp) by the recipe in
[`bifold-audit.test.ts`](../tests/smart-features/src/scenarios/bifold-audit.test.ts), whose
scenarios SF-M1–M7 hold it to the requirements in §1. Section numbers below are this audit's own.

### 1. Requirements

| # | Requirement | Checked by |
|---|---|---|
| R1 | A bifold: one outer folded once | Fold line at the middle of A (136 mm) and of B (130 mm) |
| R2 | Card pockets take a payment card, ISO/IEC 7810 ID-1, 85.60 × 53.98 mm | DR8 *Holds › Credit card*, 2 mm ease, standing proud — SF-M1, SF-M4 |
| R3 | The safety pocket takes a folded *dowód rejestracyjny*, 105 × 73 mm ([Dz.U. 2022 poz. 989](https://eli.gov.pl/eli/DU/2022/989/ogl/pol/pdf)) | DR8 *Holds › Another size* 73 × 105, 2 mm ease, **fully** — SF-M1, SF-M5 |
| R3a | Nice to have: the *dowód* in its plastic A7 sleeve, 80 × 115 mm | Same rule, the sleeve's size — SF-M6 |
| R4 | The outer and the shorter divider sew together hole for hole | DR7, two declared half-seams — SF-M3 |
| R5 | Excellent quality: nothing a knife, iron or needle cannot do cleanly | §3 |

### 2. What the PDF draws

| Part | Cut, mm | Qty | Stitching (3 mm in unless said) |
|---|---|---|---|
| A Outer | 272 × 96, R6 | 1 | All round except 42 mm across the spine on the bottom edge |
| B Divider | 260 × 96, R6, notch 24 × 4 on the bill edge at the spine | 1 | Both ends and the bottom, open 30 mm across the spine; bill edge open |
| C Document pocket | 112 × 90, R6 on the outer bottom corner, notch 24 × 5 on the spine edge | 2, mirrored | End and top; the bottom is caught by the body seam |
| LC Notch facing | 12 × 90, same notch | 2, mirrored | — |
| P Card pocket, back/middle | 96 × 52, top 4 mm turned under → 48 | 3 | Bottom and spine side (the end is the body seam) |
| P Card pocket, front | 96 × 52, R6 outer bottom corner | 2, mirrored | End, bottom, spine side |
| T-A / T-B Facings | 272 × 16 / 260 × 16, goat 0.3–0.4 mm | 1 + 1 | Caught by A's top stitching and C's top stitching |

Closed size 136 × 96 mm. Layout on B: C at 0–112 and 148–260, a 36 mm spine.

### 3. Findings

**Verdict: the sizing is right and the construction is sound; it is not yet "excellent" because of
two drawing defects and five gaps a maker has to guess.** Fix §3.1 and fill §3.2, and it is.

#### 3.1 Defects in the drawing

1. **The document pocket's thumb notch (C and LC) is drawn with its curve turned back on itself.**
   Both cubics have control points outside the notch, so each end of the notch leaves the edge
   *backwards*: 1.64 mm back along the edge and 0.48 mm in, a needle-thin tooth at each end that
   no knife or punch cuts cleanly (visible as hooks on page 3). B's and T-B's notches are drawn
   correctly. *Fixed in the project*: the same bell as B's, leaving and rejoining the edge along it.
2. **B's end seam stops 6 mm short of the bill opening.** It ends where the corner's curve begins,
   so the mouth corner of the bill compartment — the most-pulled point of a bifold — is held
   by nothing for its last 6 mm. A's stitching goes round that corner. *Fixed*: both pieces'
   half-seams now run round the corner and end 3 mm under the opening, and pair (54 holes each).

#### 3.2 Gaps a maker has to guess

1. **Leather and thickness** are given only for T-A/T-B. Every other piece is unspecified, yet
   the ends of the wallet stack A + B + C + three P (+ T-A at the top). Suggested: A 1.0–1.2 mm,
   B and C 0.6–0.8 mm, P 0.6–0.7 mm skived at the 4 mm turn, LC 0.4 mm.
2. **Assembly order** is not written, and one order ruins the safety pocket: if the card pockets
   are sewn through B, their spine-side stitching (93 mm from the end) closes the document pocket
   at 93 mm, and the *dowód* (105) no longer goes in. Order: P onto C (through C only) → T-B onto
   B → C onto B (top stitching) → T-A onto A, sew A's bill-opening line → A onto B (the two
   half-seams, through every layer).
3. **Card pocket placement** is not given: five identical-height pockets must be staggered or all
   but the front are hidden. Proposed in the project, marked on C: front at the bottom, middle
   14 mm up, back 28 mm up. Each card then shows 9 mm, at 48–57, 62–71 and 76–85 mm; the highest
   stays under C's top stitching (87 mm). Which half carries three pockets is also unsaid (3 + 2).
4. **No stitch pitch and no holes**, so nothing shows that A (272) and B (260) can be sewn hole
   for hole. They can: their half-seams are the same 202.42 mm; the project gives both a 3.85 mm
   iron and declares the two seams.
5. **Unlabelled line**: C carries a second dash style 2 mm inside the notch that the legend does
   not name. Left out of the project; say whether it is stitching.

#### 3.3 Judgment calls, kept as drawn

- **A is 12 mm longer than B.** Round the spine the difference is π × the distance between the two
  layers' centres. With A 1.2 and B 0.8 mm that is 3.1 mm empty, 6.3 mm with about 1 mm of notes,
  and 12 mm only with about 2.8 mm (25–30 notes) between them. With fewer, the open wallet will
  hump at the spine. Make a mock-up in the real leathers; if it humps, 6–8 mm is the likely
  figure. Keep A's spine gap equal to B's plus the difference, so the half-seams stay paired.
- **The bottom edge is open across the spine** (42 mm on A, 30 on B). Notes cannot fall out (the
  shortest PLN note is 120 mm), but a receipt can. A common choice for a bifold; it is
  the maker's.
- **B's bill-edge notch is 4 mm deep.** Notes sit 14 mm or more under the opening, so it is
  mostly for looks; 6–8 mm makes it a real thumb notch.
- **The 4 mm turned top on the card pockets** is a premium finish; skive it, or it doubles the
  thickness under every side stitch.

#### 3.4 Fit, measured

| | Room, between stitch centres | Content | Spare |
|---|---|---|---|
| Card pocket, across | 90.0 mm | 85.60 + 2 ease | 2.4 mm (4.4 without ease): snug, typical |
| Card pocket, depth to bottom stitch | 45.0 mm | 53.98 | stands 9.0 mm proud — enough to pinch |
| Document pocket, across the opening | 84.0 mm | 73 + 2 ease | 9 mm |
| Document pocket, depth below the opening | 109.0 mm | 105 | 4 mm; at the notch 104, so 1 mm of *dowód* shows in it to pull |
| … in an A7 sleeve, 80 × 115 | 84 × 109 | 82 × 115 | goes in across; stands 6 mm proud (11 at the notch) |
| Bill compartment | 254 × 93 mm | EUR ≤ 160 × 82, PLN ≤ 150 × 75 | flat, fully in |
| Half-seam, A against B | 202.42 / 202.42 mm | 54 / 54 holes at 3.85 | drift 0 |

R1–R4 are met; R3 fully, R3a across but not fully in, as the maker allowed.

### 4. What the LeatherCAD project holds

Every piece above, with the two fixes in §3.1, the proposed card-pocket marks, the facing lines
on A and B (16 mm), C's place on B, fold lines on A and B and the turn line on P. The two
half-seams carry holes and are declared seams; the pockets carry stitch lines with what they
hold, so DR8 judges them, and no holes of their own: they are punched through the stack, as the
PDF intends. The project opens with no problems (SF-M1).

### 5. What the audit found in LeatherCAD

Two limits, recorded with the others in
[Smart Features §7](smart-features.md#limits-the-model-reads-correctly-what-it-has): a cut outline
that turns back on itself without crossing is not reported (**L4**), and a turned-under edge is not
read as a pocket's opening (**L5**, SF-M7).

### 6. Still to do in leather

Nothing here is a physical pass. Print the project at 100 % and check its gauge
([print verification](print-verification-log.md)), make a paper mock-up for the A/B difference
(§3.3), then cut, sew and record the result there.

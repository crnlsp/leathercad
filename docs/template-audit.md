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

## Long wallet — 9.31

The maintainer settled the construction on 2026-12-22, before it was drawn. **It has not been made in
leather.** Everything below is geometry and arithmetic; whether it closes, holds and wears as meant
is for a sewn sample.

### What it is

It opens like a book: closed 186 × 97.5 mm, open 186 × 195, folded once along its long side. Notes and
cards go in from the fold side. Both halves are the same.

| Piece | Cut, mm | Qty | Leather | Stitching |
|---|---|---|---|---|
| Outer, 5 mm corners | 186 × 195 | 1 | 1.4 mm | All round, 3 mm in, 192 holes |
| Inside panel, the note pocket | 186 × 87.0614 | 2 | 0.8 mm | Sewn edge and both ends, 90 holes |
| Front card pocket | 186 × 44.8255 | 2 | 0.8 mm | Sewn edge and both ends, 68 holes; divider, 10 |
| Back card pocket | 186 × 44.8255 | 2 | 0.8 mm | Bottom, 46 holes; divider, 4 |

The iron is 3.85 mm and the inset 3 mm, as in the other templates. The grain runs along the 186 mm side of
every piece, so the openings lie along it. Published long-wallet patterns ask for
[1.4–1.8 mm outside and 1.0–1.2 mm inside](https://www.rmleathersupply.com/products/ds-056-the-tide-wallet-digital-pattern);
this takes the thin end outside and goes under it inside, for an edge 3.8 mm thick where all four
layers meet.

### The choices

| # | Chosen | Instead of | Why |
|---|---|---|---|
| 1 | Two separate inside panels | One panel across the fold | One would need the fold's allowance applied (9.1b) |
| 2 | Eight cards, two rows a half | Twelve | A third row is two more pieces, and 0.8 mm more at the ends |
| 3 | Deep enough for the tallest euro notes | About 91 mm closed | The first series' €100, €200 and €500 are 82 mm tall and still legal tender |
| 4 | Stitched right round the outer | Stopped each side of the fold | One thread, and the outer stays a rectangle. The stitches at the fold hold only the outer, and take wear |
| 5 | No closure | A strap and snap | A strap's length depends on what the wallet holds |
| 6 | The maker's paper and orientation | Portrait, brought by the template | 9.32's rule, unchanged |
| 7 | Room at the fold for about 20 notes | About 10 | See the sum below |

### What it holds

- **Notes:** a pocket in each half, 180 mm between its end stitching and 84.06 mm deep. The largest checked:
  €500 [160 × 82 mm](https://www.oenb.at/en/the-euro/cash-management/banknotes.html), ¥10,000
  [160 × 76](https://www.boj.or.jp/en/note_tfjgs/note/valid/issue.htm), $
  [156 × 66](https://www.moneyfactory.com/faq/), 500 zł
  [150 × 75](https://nbp.pl/en/coins-and-banknotes/banknotes-issued/500-zl) and £50
  [146 × 77](https://en.wikipedia.org/wiki/Bank_of_England_%C2%A350_note). The €500 goes in whole
  with 2.06 mm to spare in depth; SF-I6 holds it to that. These sizes, the thicknesses below and the
  leather figures above were read on 2026-12-22 from search results quoting the pages, not from the
  pages themselves, which could not be opened.
- **Cards:** eight ID-1 cards, 85.60 × 53.98 mm. Each column has 90 mm from the end stitching to the divider,
  4.4 mm more than a card. Each card shows 12.15 mm to pinch. The back row sits 15 mm higher, and
  its cards end 15 mm under the panel's opening.

### The fold, without an applied allowance

No inside piece crosses the fold, so no layer nests in another there and 9.1a has nothing to read. What has
to be right is the strip of bare outer between the two panels: 195 − 2 × 87.0614 = **20.88 mm**.
Closed, it goes half a turn round everything inside, bending at the middle of its thickness:

```
strip needed = π · (contents + outer) / 2

inside leather   2 halves × 3 layers × 0.8 mm           4.80 mm
cards            2 halves × 2 overlapping × 0.76 mm     3.04 mm
notes            20 × 0.12 mm                           2.40 mm
contents                                               10.24 mm

π · (10.24 + 1.4) / 2 = 18.28 mm, and there is 20.88
```

The 0.12 mm is the [OeNB's figure](https://www.oenb.at/en/the-euro/cash-management/banknotes.html) for every
euro note; a dollar is [0.0043 in](https://www.moneyfactory.com/faq/), 0.11 mm. The 0.76 mm is ID-1's
nominal thickness ([ISO/IEC 7810](https://www.iso.org/standard/70483.html)). The 2.6 mm to spare is for notes
that are creased, not new. The sum takes the inside at its thickest all the way to the fold, though the
pockets end 38 mm short of it, and leaves out glue, stitching, embossed cards and the leather's
stiffness. **Closing on 20 notes and 8 cards is a calculation, not a leather test.**

### Why 195 mm

The maintainer was offered about 2 mm more than the 192 mm first proposed. A panel's holes pair with the
outer's only if its ends are a whole number of the outer's end spacings long, so its height comes in steps:

| Outer | End gaps, spacing | Panel, 21 gaps | Note pocket | Strip |
|---|---|---|---|---|
| 192 | 48 × 3.857 mm | 87.43 | 84.43 | 17.14, too short for 20 notes |
| 193.5 | 48 × 3.888 | 88.09 | 85.09 | 17.33, too short |
| 194 | 49 × 3.819 | 86.63 | 83.63, under the 84 asked | 20.74 |
| **195** | **49 × 3.840** | **87.06** | **84.06** | **20.88** |

The pocket is ten of the same gaps. Both heights are rounded **up** to the storage quantum, as the
card holder's is, so the last outer hole is inside each seam.

| Declared seam | Holes | Drift |
|---|---|---|
| Panel to outer: left end, edge, right end | 22 = 22 · 48 = 48 · 22 = 22 | under 0.01 mm |
| Front pocket to outer: left end, edge, right end | 11 = 11 · 48 = 48 · 11 = 11 | under 0.01 mm |

### Making it

1. Finish the openings of the panels and pockets: they cannot be reached once sewn. Skive the back pocket's
   bottom edge, 8 mm wide to 0.5 mm, so it leaves no ridge under the front one.
2. Glue the back pocket to the panel with its bottom on the line printed there, 15 mm up, and sew the bottom.
3. Glue the front pocket on, its edge to the panel's. Punch the dividers through every layer and sew them
   as one line: the back pocket's four holes carry on from the front's ten at the same 3.75 mm.
4. Glue each panel to a half of the outer, its open edge toward the fold. Punch the panel's ends through
   the back pocket's too, and sew once right round.

### Limits to know

- **Nothing here is stitched across a concave join**, so 9.11 is not needed.
- **The dividers are drawn, not derived.** Nothing derives a line from a piece's middle. They stay in the
  middle when a pocket's width is typed, and keep their height when its height is. Every other stitch line
  follows its outline.
- **The back pocket's ends carry no holes.** They are glued, then punched with the panel's. A seam
  cannot be declared from partway along an edge, so nothing checks them.
- **The back pocket's seam to the panel is not declared**, since the panel has no holes of its own there:
  they are punched through. The divider's run from one pocket to the other is held by
  `templates.test.ts`, not by a declared seam.

### Paper

Two sheets with nothing taped, on A4 portrait and on Letter either way. On A4 landscape the outer is
taped from sheets: it is wider than that sheet's printable height either way round.

### Still to do in leather

Follow the [physical check](#physical-check-to-record), then: fit eight cards and 20 notes, close it, and record
whether it lies shut, with each leather's measured thickness. Try a €100 or €200 of the first series if there is one.

## Passport cover — 9.31

The maintainer settled the construction on 2026-12-23, before it was drawn. **It has not been made in
leather.** Everything below is geometry and arithmetic; whether it closes, holds and loads as meant is
for a sewn sample.

### What it is

It opens like a book: closed about 98 × 136 mm, open 200 × 136, folded once down its middle. The
passport's own two covers slip into a sleeve on each side.

| Piece | Cut, mm | Qty | Leather | Stitching |
|---|---|---|---|---|
| Outer, 5 mm corners | 200 × 136 | 1 | 1.2 mm | All round, 3 mm in, 168 holes |
| Sleeve, 5 mm corners on its sewn edge | 60.5089 × 136 | 2 | 0.8 mm | Sewn edge, top and bottom, 63 holes |

The iron is 3.85 mm and the inset 3 mm, as in the other templates. The grain runs along the fold on both
pieces, so the sleeves' openings lie along it. The sewn edge is 2.0 mm thick, so nothing is skived.

### The choices

All four settled by the maintainer on 2026-12-23.

| # | Chosen | Instead of | Why |
|---|---|---|---|
| 1 | No card slots | A card pocket on one sleeve | One more piece, a divider that must be drawn, and about 1.6 mm more to fold round |
| 2 | A passport up to 5 mm thick | 8 mm | An outer about 5 mm longer would leave a thin passport loose |
| 3 | Sleeves 60.51 mm deep | 48.9 mm, easier to load | The shallower one covers 43 of the passport cover's 88 mm, not 55 |
| 4 | Stitched right round the outer | Stopped at the sleeves | One thread, as on the long wallet. The stitches at the fold hold only the outer, and take wear |

### What it holds

- **One passport**, 125 × 88 mm (ISO/IEC 7810 ID-3), which
  [ICAO Doc 9303 part 4](https://www.icao.int/sites/default/files/publications/DocSeries/9303_p4_cons_en.pdf)
  allows to be 0.75 mm larger each way.
- **Along the fold:** 130 mm between stitch lines, 5 mm more than the passport.
- **Across:** closed on a 5 mm passport, 2.87 mm between each cover's edge and the stitching. Each sleeve then
  covers about 55 of the 88 mm.
- **Loading:** slide one cover fully in, bend the leather and the passport back past flat, and slide in the
  other. It does not go in or out with the leather closed.
- Where a passport's photo page is the inside of its cover, a sleeve hides part of it, and the passport has
  to come out to be read.

### The fold, without an applied allowance

Only the outer crosses the fold, so no layer nests in another there and 9.1a has nothing to read. Closed, the
outer goes half a turn round the passport and the two sleeves inside its covers, bending at the middle of
its own thickness. What is left is shared by the two halves:

```
bend = π · (passport + 2 × 0.8 sleeves + 1.2 outer) / 2
room = (200 − bend) / 2 − 3 mm to the stitching − 88 mm of passport
```

| Passport, closed | Bend | Room at each cover's edge | |
|---|---|---|---|
| **5 mm** | **12.25 mm** | **2.87 mm** | what it is made for |
| 7 mm | 15.39 | 1.30 | tight |
| 8 mm | 16.96 | 0.52 | under ICAO's tolerance: it may not close |

**A passport of 48 pages may be tight.** The sum takes the inside at its thickest all the way to the fold and
leaves out glue, stitching and the leather's stiffness. It is a calculation, not a leather test.

### Where the figures come from

**Every outside figure was read on 2026-12-23 from search results quoting a page, not from the page**: none
could be opened. The ISO/IEC 7810 text was not seen.

- **Thickness has no official source.** [A shop's guide](https://stationery.lazada.com.ph/credit-card-vs-passport-size-exact-dimensions-and-organizer-sizing-guide-ph/)
  gives 4–5 mm for 32 pages and 7–8 mm for 48 or 64; a forum post on German passports, about 3 and 5 mm.
  Measure the passport before cutting.
- **Similar covers.** [An Instructables tutorial](https://www.instructables.com/Easy-Leather-Passport-Cover/)
  uses two 60 × 142.5 mm flaps. [The Sail](https://www.rmleathersupply.com/products/ds-038-the-sail-passport-cover-digital-pattern)
  finishes at 145 × 105 mm in 1.6–2.2 mm leather, and [an Etsy pattern](https://www.etsy.com/listing/1471770029/pdf-simple-leather-passport-cover)
  at 135 × 95 mm in 1.2–1.4 mm.
- **Our own judgement, with no source:** the 0.8 mm sleeves, the 5 mm and 2.87 mm of room, and how easily it
  loads.

### Why 60.5089 mm

A sleeve's holes pair with the outer's only if its ends are a whole number of the outer's spacings long. The
outer's long sides have 50 gaps of 3.863 mm; the sleeve takes 14 of them. It is rounded **up** to the storage
quantum, as the card holder's pocket is, so the last outer hole is inside each seam.

| Declared seam | Holes | Drift |
|---|---|---|
| Sleeve to outer: top, sewn edge, bottom | 15 = 15 · 35 = 35 · 15 = 15 | under 0.01 mm |

The seams are declared for one sleeve. The other is the same pattern turned half round, and the outer's holes
are the same turned half round, which `templates.test.ts` checks.

### Making it

1. Finish the sleeves' openings: they cannot be reached once sewn.
2. Glue each sleeve to a half of the outer on its three sewn sides, its opening toward the fold.
3. Punch, then sew once right round.
4. Trim and burnish the edge.

### Limits to know

- **Nothing is stitched across a concave join**, so 9.11 is not needed, and every stitch line follows its
  outline.
- **What a sleeve holds is not stated in the file.** The app would say it truly: 125 mm across, standing proud.
  But a stated pocket carries an ease, which is the maker's own, and how one arrives with a template is not
  decided ([D30](superpowers/plans/2026-11-18-smart-features-backlog.md)). SF-I7 holds the sleeve to a
  passport's cover with 4 mm of ease.

### Paper

Nothing is taped on A4 or Letter, either way round: one sheet of A4, two of Letter.

### Still to do in leather

Follow the [physical check](#physical-check-to-record), then: load a passport of measured thickness, close it,
and record whether it lies shut, how easily it went in and whether it stays.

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

## Watch strap — 9.31

The maintainer settled the construction on 2026-12-23, before it was drawn. **It has not been made in
leather.** Everything below is geometry and arithmetic; whether it bends, holds and wears as meant is
for a sewn sample.

### What it is

A flat, lined strap in two halves, for a watch 20 mm between its lugs and a 16 mm buckle. The top leather
turns round the spring bar at the watch, and round the buckle's bar; the lining covers the turned ends.
Lengths are 120 mm (hole side) and 75 mm (buckle side), each from its turned end.

| Piece | Cut, mm | Qty | Leather | Stitching |
|---|---|---|---|---|
| Hole side, top, round tip | 135 × 20→16 | 1 | 1.2 mm | Out, round the tip and back, 77 holes |
| Hole side, lining | 115 × 20→16 | 1 | 1.0 mm | The same 77 |
| Buckle side, top | 105 × 20→16 | 1 | 1.2 mm | Each long edge, 21 holes |
| Buckle side, lining | 65 × 20→16 | 1 | 1.0 mm | The same 21 and 21 |
| Keeper | 55 × 6 | 2 | 1.0 mm | 2 holes at each end, one over the other |

The iron is 3.0 mm and the inset 2.5 mm. The grain runs along every piece. Left out: padding, the notch
quick-release bars need, a row of stitches across the strap behind the bar, and other sizes. The
buckle and the spring bars are bought.

### The choices

| # | Chosen | Instead of | Why |
|---|---|---|---|
| 1 | 20/16 mm, 120/75 mm long | Another size | One common size. A tapered outline is drawn, so another width means redrawing it |
| 2 | Lined | One layer, about 2 mm | The lining hides the turned ends. One layer is two pieces fewer, and its ends rub the wrist |
| 3 | A 3.0 mm iron | 3.85 mm, as the other templates | Finer, for a 16 mm strap. A maker with only a 3.85 mm iron changes it |
| 4 | A round tip | A blunt point | A half circle a 16 mm punch cuts |
| 5 | Two keepers | The fixed one alone | On the largest wrist 32 mm of strap passes the buckle, and two hold it flat |

### Where the figures come from

**Read elsewhere, all on 2026-12-23 and all from search results quoting the pages, which could not be
opened:**

- wrists of 165–185 mm for a [115–120/75 mm strap](https://garminwatch.blog/watch-strap-length-guide/),
  though brands differ;
- 5 to 8 mm between adjustment holes, and holes 1.5 to 2 mm across;
- spring bars 1.5 and 1.8 mm thick;
- 2.5–3 mm for a finished strap, and
  [1.2 mm tops on 1.0 mm linings](https://www.leatherpatternhouse.com/watch-strap-pattern);
- [about 3.0 mm](https://www.namokimods.com/blogs/namokitimes/behind-the-scenes-handcrafting-a-cordovan-leather-watch-strap)
  between stitches in one maker's build.

**Our own sums or judgment, with no source found:** the tongue's slot (10 × 3 mm), the 15 mm turned
end, the first stitch 7 mm from it, the 55 mm keeper, the 10 mm skive to 0.6 mm, and the wrist range
below.

### What it fits

- **Wrist:** about 160 to 197 mm with a 40 mm watch. The buckle side, the watch and the strap up to the hole
  used go round the wrist, less 2π × 1 mm because the wrist is inside the strap's thickness:
  75 + 40 + (52 to 88) − 6.3.
- **Holes:** seven, 2 mm across, 6 mm apart, the first 32 mm from the tip. The taper ends at 50 mm from
  the watch and the holes start at 52, so all of the strap that goes through the buckle is 16 mm wide.
- **Thickness:** 2.2 mm, and 2.8 mm at a turned end skived to 0.6 mm.

### The turned ends

The leather goes half a turn round the bar, bending at the middle of its thickness:

```
half a turn, 1.8 mm bar    π · (1.8 + 1.2) / 2 = 4.71 mm
half a turn, 1.5 mm bar    π · (1.5 + 1.2) / 2 = 4.24 mm
left to glue flat          15 − 4.71 / 2       = 12.6 mm
```

The [pattern site](https://www.leatherpatternhouse.com/watch-strap-pattern) says 4.3 mm for the 1.5 mm
bar, and that its figures are not confirmed in leather. The fold line is the middle of that half turn, so
the finished end comes about 0.3 mm short of it. No layer nests in another at a fold, so 9.1a has
nothing to read and 9.1b is not needed. The skive starts 5 mm past the fold, where the lining starts
too, so the leather on the bar is whole.

### The keepers

```
the loop    2 · (16 + 1) + 2 · (4 layers, 4.4 + 0.5) + π · 1.0 = 46.9 mm
the strip   47 + 8 to overlap                                  = 55 mm
```

That is the sliding one, with 1 mm across and 0.5 mm up for the strap to move. The fixed one goes round one
layer less, so it needs about 2 mm less: trim its overlap to fit.

### Seams

| Declared seam | Holes | Drift |
|---|---|---|
| Hole side, lining to top | 77 = 77 | under 0.01 mm |
| Buckle side, each edge, lining to top | 21 = 21 · 21 = 21 | under 0.01 mm |
| A keeper's two ends | 2 = 2 | under 0.01 mm |

A lining is 5 mm shorter than its top at each turned end, and its first hole is 2 mm in where the
top's is 7 mm in, so the holes lie one over the other. Every stitch line follows its outline. The holes run evenly
past the two places the taper bends the edge by about 2°: neither is a corner.

### Making it

1. Skive the three turned ends, and the keepers' ends: one on its face and the other on its back.
2. Cut the slot, and punch the stitch holes in both tops from the template: the fixed keeper will cover some.
3. Glue and stitch the sliding keeper closed, and slip it on from the buckle's end: once the buckle is in, it no
   longer passes.
4. Turn each end round its bar, the buckle and its tongue in place, and glue it down. Follow the holes through
   the turned ends with an awl.
5. Put the fixed keeper round the buckle side's top on the lines printed there, with its join on the back and
   room for the hole side to pass, and glue the join.
6. Glue on the linings, 5 mm short of each turned end, over the fixed keeper's join, and trim flush.
7. Follow the tops' holes through the linings with an awl, holding the fixed keeper's front clear, and sew each
   half. Then punch the adjustment holes through both layers.

### Limits to know

- **The buckle fold is drawn as two lines**, one each side of the slot. One line right across does as well: a
  fold may cross a cut-out.
- **The turned ends and the fixed keeper's back carry no holes of their own.** They are glued, then pierced
  through the top's.
- **Scaling the hole side breaks it.** Its skive band and its lining's stitch line lose the corners they run
  between, and Problems says so. Another lug width is a redraw: move the watch end's points in every piece, and
  redraw the folds at the spring bar to the new width.
- **The outlines are drawn, not typed.** Stretching a piece's width scales the buckle end with the watch
  end.
- **The spring bars go in as the ends are glued.** To change one later, it has to slide out sideways.

### Paper

One sheet with nothing taped, on A4 and on Letter, either way round.

### Still to do in leather

Follow the [physical check](#physical-check-to-record), then: fit it to a 20 mm watch and a 16 mm buckle, check that
the bars go in, the tongue swings and reaches every hole, and both keepers take the strap. Record
each leather's measured thickness, the bars' diameter, and the wrists the first and last holes fit.

## Belt — 9.31

The maintainer settled the construction on 2026-12-23, before it was drawn. **It has not been made in
leather.** Everything below is geometry and arithmetic.

### What it is

One layer of leather, turned back round a buckle and held there by two screws, with a loose keeper.
Its tip is round.

| Piece | Cut, mm | Qty | Leather | Holes |
|---|---|---|---|---|
| Strap | 38 × 1175 | 1 | 3.5 mm, skived to 1.8 at the buckle | Five 4 mm, 25 mm apart; four 5 mm for the screws; a 25 × 5 mm slot for the tongue |
| Keeper | 15 × 104 | 1 | 2 mm | Three stitch holes in each end |

The grain runs along both. Not drawn: the buckle, 40 mm inside with one prong; two screw posts of
5 mm, about 6 mm (1/4 in) long; a lining.

**Size 95** is 950 mm from the fold, where the leather turns round the buckle's bar, to the middle hole.
The other holes make it 900 to 1000 mm. The buckle's own depth is not counted: it differs by buckle. The
strap's 1175 mm is 75 turned back + 950 + 150 from the middle hole to the tip.

### The choices

| # | Chosen | Instead of | Why |
|---|---|---|---|
| 1 | Drawn upright, on the maker's paper and orientation | Lying, or landscape brought by the template | Two sheets fewer on portrait, and 9.32's rule unchanged |
| 2 | Two screws at the buckle | Sewn | The buckle can be changed |
| 3 | 38 mm wide, size 95 | Another width or size | For a 40 mm buckle |
| 4 | No stitching round the edge | A line 3 mm in, 620 holes | On one layer it is decoration |
| 5 | A round tip | A pointed one | It is part of the rectangle, so a new length is one typed number |

### The buckle's end

- The slot is centred on the fold. The screw holes are 22 and 54 mm from the fold, and each one's partner
  is its mirror across it, so the pairs meet whatever the bar's thickness.
- The turn round the bar takes π · (5 + 1.8) / 2 = 10.7 mm of leather, for a 5 mm bar and the skived
  thickness. There are 44 mm between the first pair of holes.
- The keeper sits between the screws: 32 mm apart less an 11 mm head leaves 21 mm for its 15.
- The skive runs from the cut end to 15 mm past the fold. The two layers there are 1.8 + 3.5 = 5.3 mm.
- The keeper goes round the strap and the tip, bending at the middle of its thickness:
  2 · (38 + 2 + 2) + 2 · (2 · 3.5 + 1 + 2) = 104 mm, with 2 mm of ease across and 1 mm deep. Its ends meet
  behind the strap, under the turned-back end. **Wrap it round the real belt and trim it before sewing.**

The template's one declared seam sews the keeper's two ends to each other: 3 = 3 holes, drift under 0.01 mm.

### Its hardware

Added by 9.40. The list to buy from reads **Buckle × 1** and **Chicago screw × 2, for 4 holes**.

| What | Says | Where from |
|---|---|---|
| Each screw hole, 5 mm | *Chicago screw*, 11 mm across its widest part | The head and the post in [the table below](#where-the-figures-come-from), as *My hardware* starts with (9.3b) |
| The buckle's fold | *Buckle*, 40 mm inside, on a bar 5 mm thick | The buckle this belt is drawn for. **The 5 mm bar is our own, with no source** |

The five adjustment holes say no hardware: nothing is bought for them.

### Another width

Type the strap's new **Width**: its slot, screws, holes and fold stay in the middle. Wider than 40 mm,
Problems says the strap no longer goes through its buckle (9.40). Then, by hand:

- the two corners at the tip, to half the width, so it stays round. **For a narrower strap, do these first**: a width
  too small for its corners is refused;
- the keeper's **Height**, to twice the width plus 28 mm, by the sum above;
- a buckle to match, said on the fold under **Goes round**.

### Another size

Two steps:

1. Click the strap's **Outline** in Parts and type its new **Height**: 1225 for a size 100.
2. Click **Hole line**, then Shift-click **Middle hole**. Open *Move by*, type the same difference in **Up**,
   50, and press **Move**. For a smaller size, type it with a minus.

**If the second step is forgotten, the app may say nothing**: at 50 mm shorter or 100 mm longer it reports no
problem, because every hole is still on the leather. The two dimensions beside the strap are the check. They are
read from the drawing and print: from the fold to the middle hole, 950.0 as shipped, and from there to the
tip, **150.0 at every size**. Any other figure there means the holes were left behind. *From the edge*
keeps a single hole at its distance from an end, but no derivation does that for a row, so these five
cannot follow the strap's length by themselves.

The dimensions are held by two small marks beside the fold and the middle hole, because an end of a plain line
cannot hold one. They print as faint dashed arrowheads, in the marking role: never cut, never punched, and
in no cutting export.

### Paper

| | A4 portrait | A4 landscape | Letter portrait | Letter landscape |
|---|---|---|---|---|
| Sheets, the keeper's included | 6 | 8 | 6 | 8 |
| Lying on the board, not chosen | 8 | 6 | 8 | 6 |

The strap is one strip of taped sheets: they overlap by 10 mm, and join on a dashed line where the crosses
meet. From size 80 to 115 it takes 5 to 7 sheets in portrait.

**Printing only the ends.** In Print, untick the strap's middle sheets. Mark the two ends on the leather
with the belt's size between the fold and the middle hole, measured with a steel rule. That suits any
size without changing the drawing. At size 95, sheet 1 is the keeper and the last sheet the buckle's end:

| Paper | Keep for the tip | Untick |
|---|---|---|
| A4 portrait | Sheet 2, all five holes | 3–5 |
| A4 landscape | Sheet 2, the middle hole and the two nearer the tip | 3–7 |
| Letter portrait | Sheet 2, all five holes | 3–5 |
| Letter landscape | Sheets 2 and 3: the middle hole is on sheet 3 | 4–7 |

Where a hole is on a sheet left out, it is 25 mm on from the last.

**On A4 portrait the fifth hole, the one nearest the buckle, falls at the join of sheets 2 and 3.** It is in
the overlap, so both sheets print it whole and in the same place: punch from either, once they are taped.

The ends are not a template of their own: each would need an outline closed across the middle of
the belt, which would print and cut as an edge.

### Where the figures come from

Read on 2026-12-23 from search results quoting the pages, not from the pages, which could not be opened.

| Figure | Source |
|---|---|
| Size counted to the middle hole | [size.ly](https://www.size.ly/measure/belt), [Tanner Bates](https://www.tannerbates.co.uk/blogs/knowledge-base/your-perfect-leather-belt-fit-a-simple-guide-to-measuring-belt-size) |
| Five holes 1 in apart, the middle one 6 in from the tip | [Art of Manliness](https://www.artofmanliness.com/skills/how-to/how-to-make-a-leather-belt/) |
| 2 to 3 in turned back | [The Leather Guy](https://theleatherguy.org/blogs/how-to/make-your-own-leather-belt) |
| The keeper between two screws | [Grit](https://www.grit.com/community/crafts/craft-leather-belt-zm0z1809zcoo/), [Weaver](https://weaverleathersupply.com/pages/how-to-attach-a-belt-buckle-to-a-leather-belt) |
| 8 to 9 oz, about 3.5 mm, for a standard belt | [Weaver](https://www.weaverleathersupply.com/blogs/leathercrafting/leather-weights) |
| A 1 in slot punch | [Tandy](https://tandyleather.com/products/craftool-oblong-punches) |
| 5 mm posts, 11 mm heads | [Buckleguy](https://www.buckleguy.com/chicago-screws) |

**Our own, with no source found:** the slot's 5 mm width, the 1.8 mm skive and how far it runs, the 5 mm bar, the
keeper's 15 mm width, and its length, which is the sum above.

### Still to do in leather

Follow the [physical check](#physical-check-to-record), then: fit a buckle, and record whether its tongue
moves freely in the slot, whether the screw holes meet, whether the keeper takes the tip, and each piece's
measured thickness.

## Sheath — 9.31

The choices below were made in drafting, on 2026-12-24, and **are for the maintainer to confirm**. **It has
not been made in leather.** Everything below is geometry and arithmetic; whether it holds a knife is for a
sewn sample.

### What it is

A sheath for a small fixed-blade belt knife: one piece folded along the blade's spine and sewn down its
edge, over a welt. The welt is a strip between the two halves that the edge meets before it can reach the
thread. A folded loop sewn to the back takes the belt. It covers the blade and 45 mm of the handle.

| Piece | Cut, mm | Qty | Leather | Stitching |
|---|---|---|---|---|
| Sheath, drawn grain side up | 108 × 165, folded to 54 | 1 | 3.2 mm (8 oz) | 35 holes down each half; a box of 14 on the back |
| Welt | 13 wide, 165 tall | 1 | 3.2 mm | The same 35 |
| Belt loop | 30 × 144, folded to 72 | 1 | 3.2 mm, skived to 1.6 for 10 mm at each end | A box of 14 at each end |

The leather is vegetable-tanned, which takes a shape wet. The iron is 5 mm and the inset 5 mm. The grain
runs up the sheath and along the loop. The welt's is not said: it is cut from what is left. Both folds
turn the grain out.

**The knife it is drawn round:** a blade 100 mm long, 25 wide and 4 thick at the spine, and an oval handle
28 × 20 mm with no guard wider than itself.

### The choices

| # | Chosen | Instead of | Why |
|---|---|---|---|
| 1 | One piece folded along the spine | Two panels, sewn on both sides | One seam and one welt, and no stitching at the spine |
| 2 | A loop of its own, sewn to the back | A strap cut on the back and turned down | The strap makes the piece about 110 mm taller, more than one Letter sheet, and leaves an inside corner to tear |
| 3 | Held by its fit alone | A strap and snap round the handle | The simplest. **Nothing locks the knife in** |
| 4 | A knife of 100 × 25 × 4 mm, 45 mm of its handle covered | Another knife | A common small size. The outline is drawn, so another knife is a redraw |
| 5 | A welt 13 mm wide, one layer of the same leather | Two layers, or a wedge for a thick handle | One leather for all three pieces |
| 6 | 5 mm holes, 5 mm in | 3.85 mm, as the other templates | A heavy seam: three layers, 9.6 mm |
| 7 | Right-handed | Left-handed | For the left hand, turn the sheath and the welt patterns over |

### Where the figures come from

**Read on 2026-12-24, all from search results quoting the pages, which could not be opened:**

| Figure | Source |
|---|---|
| 8 to 9 oz vegetable-tanned leather, tight round the thickest part of the handle | [GVSU](https://www4.gvsu.edu/triert/cache/articles/ebb1/ebbsheath1.htm) |
| 8 oz is about 3.2 mm | [Leffler](https://www.leffler.com.au/leather-thickness-conversion-chart/), [Oregon Leather](https://issuu.com/oregonleather/docs/leather_craftcatalog-2016/19) |
| A welt about 1/2 in wide, the stitching 1/8 to 3/16 in from the edge | [Leatherworker.net](https://leatherworker.net/forum/topic/77548-does-a-sheath-need-a-safety-lining/) |
| The first and last stitch 4 mm from the welt's ends, and the blade about 1 mm from it | [Bushcraft UK](https://bushcraftuk.com/community/threads/making-a-wetformed-sheath-very-pic-heavy.23049/) |
| 5 to 6 stitches to the inch | [BladeForums](https://bladeforums.com/threads/a-simple-poll-how-many-stiches-per-inch.711717/) |
| With a sewn-on loop, the edge on the left for the right hand | [BladeForums](https://www.bladeforums.com/threads/left-hand-sheath.1309532/), one maker |
| A blade of 101 × 3.1 mm on a 110 mm handle | [Helle Eggen](https://www.publiclands.com/p/helle-eggen-fixed-blade-knife-21ftvuhllggnxxxxxcut/21ftvuhllggnxxxxxcut), as a shop lists it |

The sources differ on how much handle to cover: [two thirds of
it](https://www.grit.com/tools/fashion-a-leather-knife-sheath-zm0z20jfznad/), or [all but three fingers'
width](https://www.grit.com/tools/hand-tools/a-knife-sheath-to-last-zm0z17ndzsar/), both in Grit. **45 mm of a
110 mm handle is less than either.** It leaves 65 mm to hold, and less leather to hold the knife by.

**Our own, with no source found:** the 25 mm blade and the 28 × 20 mm handle, the 45 mm covered, the last
stitch 3 mm from its line's end, the 3.5 mm the welt stops short, the loop's length, its box and its skive.

### What it holds

- **The blade.** From the fold to its edge takes half the spine, a quarter turn round it and its width:
  2 + π/4 · 3.2 + 25 = 29.5 mm of leather. Along the straight of the blade the welt starts further out than that.
  Round a blunt belly, with the tip 20 mm above the foot, the edge comes nearest: **1.75 mm from the welt and
  9.75 mm from the thread**.
- **The welt's width** leaves 8 mm of leather between the edge's side and the thread: 13 − 5.
- **The handle.** From the fold to the welt there are 54 − 13 = 41 mm. Going round a 28 × 20 mm oval takes
  that with about 3 mm left between it and the welt. Wet-moulding takes it up.
- **The belt.** From the box to the loop's fold there are 144/2 − 5 − 15 = 52 mm clear. Round a belt 40 mm
  wide and 4 thick, the two layers meet again 7 mm below it. Under a 45 mm belt they have about 1 mm, so that is
  the most it takes.

### The fold and the welt

The two halves lie 3.2 mm apart, the welt's thickness, and the fold goes half a turn round that, bending at
the middle of its own thickness:

```
half a turn                        π · (3.2 + 3.2) / 2 / 2 = 5.03 mm
from the fold line, each half      5.03 / 2 = 2.51 mm
the welt's end, cut square         5.03 − 3.2 / 2 = 3.4, drawn 3.5 mm from the fold line
```

The hole nearest the fold is 7.4 mm from the fold line, past the bend. **No piece nests in another at a
fold, so 9.1a has nothing to read here**, and 9.1b is not needed.

### Seams

| Declared seam | Holes | Drift |
|---|---|---|
| Front half to the welt | 35 = 35 | under 0.01 mm |
| Back half to the welt | 35 = 35 | under 0.01 mm |
| The loop's lower box to the back | 14 = 14 | under 0.01 mm |
| The loop's upper box to the back | 14 = 14 | under 0.01 mm |

The three stitch lines down the edge follow their own outlines, 5 mm in, and their holes are 5.03 mm apart. The
tests also hold them one over another by place, folded, not only by count. No stitching crosses a concave
corner: the welt's inner edge is concave and has none. So 9.11 is not needed.

### Making it

1. Skive the loop's two ends on the flesh side.
2. Punch the loop's boxes and the one on the back. Groove the back's on the inside, so the thread lies below
   the surface where the handle rubs.
3. Fold the loop round and sew both ends to the back, **before the sheath is folded**: there is no
   reaching it after. Rough the grain first where it is glued.
4. Glue the welt to one half, flush at the edge, its square end 3.5 mm short of the fold line.
5. Damp the fold, fold it grain out, and glue the other half down.
6. Punch the front with the iron, and follow each hole through all 9.6 mm with an awl or a drill, kept
   square.
7. Saddle stitch from the mouth to the foot, with two or three back stitches at each end.
8. Sand the three edges flush and burnish them. Stay clear of the thread.
9. Wet the sheath, push the knife in wrapped in film, press the leather round the handle, and take the knife out
   to let it dry.

### Limits to know

- **Friction is all that holds the knife.** If it falls out when the sheath is turned over and shaken, do
  not wear it: mould it again, or add a strap.
- **Another knife is a redraw.** The outlines are drawn, not typed: move the same points of the sheath and of the
  welt. For a longer blade, move everything above the turn up by as much, in both.
- **A guard wider than the handle does not pass** between the fold and the welt.
- **A small gap stays at the foot**, between the welt's square end and the fold. It lets water out.
- **The boxes are drawn, not derived**, on the back and at the loop's lower end; the upper one mirrors the
  lower across the fold. For a wider belt, type the loop's new **Height**: its fold and its upper box follow.

### Paper

One sheet with nothing taped, on A4 and on Letter, either way round.

### Still to do in leather

Follow the [physical check](#physical-check-to-record), then: put the knife in and out twenty times and look for
cuts on the welt and the thread, turn the sheath over and shake it, and wear it on a 40 mm belt. Record the
knife's blade, spine and handle, and the leather's measured thickness.

## Bag with a gusset — 9.31

The choices below were made in drafting, on 2026-12-24, and **are for the maintainer to confirm**. **It has
not been made in leather**, and neither has the gusset's length it uses (9.1c, [R20](roadmap.md)).
Everything below is geometry and arithmetic; whether it closes is for a sewn sample.

### What it is

A small shoulder bag: a front and a back, and one strip that goes down one side, along the bottom and up the
other between them. The strip's two long edges are folded out and sewn to the panels, so the seam is outside,
where both faces can be reached with two needles. A flap sewn to the back comes over the mouth onto a stud. A ring at each side takes a
strap, which is not drawn.

| Piece | Cut, mm | Qty | Leather | Stitching |
|---|---|---|---|---|
| Front | 230 × 160, bottom corners 40 | 1 | 2.0 mm | 130 holes round three sides |
| Back | The same | 1 | 2.0 mm | The same 130; a row of 53 for the flap |
| Gusset | 72 × 503.10 | 1 | 1.5 mm, its flanges skived to 1.0 | 130 holes down each long edge; two rows of 5 at each end |
| Flap | 210 × 170, tip corners 30 | 1 | 2.0 mm, its sewn end skived to 1.0 for 10 mm | 53 |
| Ring tab | 24 × 60, folded to 30 | 2 | 1.5 mm | Two rows of 5 at each end |

The leather is vegetable-tanned, since the gusset is shaped damp. The iron is 3.85 mm and the inset 4 mm. The
grain runs up the front, the back and the flap, along the gusset and along the tabs. To buy: two 25 mm
D-rings with wire up to 4 mm, one screw stud, and a strap with a hook at each end.

### The choices

| # | Chosen | Instead of | Why |
|---|---|---|---|
| 1 | One strip round three sides | Three strips joined at the corners | No joins, and it suits round corners |
| 2 | The gusset's edges turned **out**, the seam outside | Turned in, or sewn inside out and turned | Both sides of the seam can be reached. Turned in, the wall is pushed outside the stitching and comes 6.3 mm a corner short |
| 3 | 230 × 160 mm, about 58 deep, corners of 40 | Another size | A common small bag; the front, the back and the flap each fit one sheet. The corners are wide so the flange has less to stretch |
| 4 | Panels and flap 2 mm, gusset and tabs 1.5 | One leather | The gusset has to bend at its folds and round the corners |
| 5 | A flap onto a screw stud | A zip, a magnetic snap, a turn lock | No second seam at the mouth, and one hole on each piece |
| 6 | Rings on tabs sewn to the gusset | Rings on the back, or a strap sewn in | The strap pulls in line with the sides, and can be changed |
| 7 | The strap is not drawn | A strap piece | It is a plain strip longer than any sheet, or bought ready |
| 8 | No lining and no pocket | Either | Fewer pieces for a first bag |

### Where the figures come from

**Read on 2026-12-24, all from search results quoting the pages, none of which was opened:**

| Figure | Source |
|---|---|
| A small crossbody bag about 22 × 15 × 7 cm, with a gusset, a flap and ring mounts | [Instructables](https://www.instructables.com/Leather-Crossbody-Bag-1) |
| Bodies of 1.8 to 2 mm | [Barge Bag](https://www.rmleathersupply.com/products/ds-071-the-barge-bag-digital-pattern) and [Binnacle Bag](https://www.rmleathersupply.com/products/ds-085-the-binnacle-bag-digital-pattern), two published patterns |
| Thin the gusset's edge from a line about 1/2 in from it, so it folds and bunches less; wet it, bend it, and turn the edges to 90° | Leatherworker.net, in threads on [gusset corners](https://leatherworker.net/forum/topic/41698-gusset-corners/) and [U-shaped gussets](https://leatherworker.net/forum/topic/86381-u-shape-gusset/); the results did not say which thread said what |
| Hold it round the corners with clips, glued, and take them off as the sewing reaches them | The same |
| Whether the edges go in or out is the maker's: "usually up as the gusset sits into the bag … but it can be done the other way" | The same |
| 1 in rings on tabs sewn and riveted to the side gussets | [Leodis Leather](https://abzala.com/images/pattern/bags/leodis-leather/messenger-bag-leodis-leather/messenger-bag-leodis-leather.pdf) |
| A stud's screw hole 4 mm, 5 at most, its head about 6.5 mm; a hole and a slit in the flap | One maker, and [Shepherd's Arts](https://shepherds-arts.co.uk/products/sam-browne-stud-brass) for the hole and slit |

**Our own, with no source found:** the 1.5 mm gusset, the 8 mm flange and skiving it to 1 mm, the 40 mm
corner, where the rings and the stud sit, the flap's length and its 5 mm to spare, the 6 mm hole and 5 mm
slit, and the grain along the gusset.

### The gusset

*Fit gusset* cut it (9.1c, [geometry](geometry.md) §9b): with its edge turned, the seam's stitch line lies on the
panel's, so the two are one length.

```
the panel's stitch line    2 · (160 − 40) + (230 − 2 · 40) + π · (40 − 4) = 503.10 mm
the gusset                 503.10 mm, at any thickness; 130 = 130 holes, 3.84 mm apart, on both seams
```

**Depth.** The folds are 56 mm apart, and each square bend adds a little beyond them. From the front's inside to the back's:
56 + (2 − π/4) · 1.5 = **57.8 mm**. The strip is 72 mm wide: 56, and 8 for each flange.

**The flange.** The stitching is 4 mm in from its edge, and 3.4 mm clear of the bend. Its hatched band is where to
skive, on the flesh side, and **its inner line is the fold**. It is a skive band and not a fold line because a band
follows the gusset's edge when it is fitted, and a fold line is drawn: one the length of the strip is on both its
ends, and *Fit gusset* refuses that.

**Round the corners the flange has to stretch.** At each one its cut edge goes round a radius of 40 mm where the
stitching goes round 36, so it needs 4 · π/2 = **6.3 mm more than it has**, and the fold, at 32, has 6.3 mm too much. Work it
damp and take the ease up over the whole bend. **Do not snip it:** the cut edge shows, and a snip would run
toward the thread 4 mm in. A larger corner spreads the same ease over more leather. Whether 1 mm leather takes this much is the first thing to try on scrap.

### What it holds

- **Inside:** 212.2 mm wide, 151.1 from the bottom to the mouth and 57.8 deep. The gusset's wall stands 8.9 mm in
  from the panel's cut edge.
- **A paperback of 198 × 129 mm** stands on its long edge, up on the round corners by 11.3 mm, with 10.8 left under the
  mouth.

### The flap and the rings

```
the flap    15 on the back + 65.0 over the mouth + 65 down to the stud = 145.0; its hole is 150 from the sewn end
the ring    30 mm from the tab's end to its fold; half a turn round 4 mm wire takes 4.3
            its wire sits 14 − (14 − 4.3) = 4.3 mm below the mouth
```

- **The 5 mm to spare** are for a full bag and for leather that bends more thickly than drawn. The tip hangs 90 mm below the mouth.
- **The flap is 210 wide,** 1.1 mm a side less than the inside, so the rings and the strap come up beside it.
- **The folded tab with its ring stands 7 mm off the gusset,** and the flanges beside it 7.4.
- **Each ring pulls on two rows of five holes,** through 1.5 mm leather. Nothing here says what they carry.

### Its hardware

Added by 9.40. The list to buy from reads **D-ring × 2** and **Stud × 1, for 2 holes**.

| What | Says | Where from |
|---|---|---|
| The front's hole, 4 mm | *Stud*, 6.5 mm across its head; kept **65 mm from the mouth**, at its middle | The one maker's head size in the table above |
| The flap's hole, 6 mm | *Stud*, 6.5 mm, *Counted with another hole*; drawn **20 mm from the tip**, at its middle, not *From the edge*: its slit is drawn with it | The same stud |
| The tab's fold | *D-ring*, 25 mm inside, wire 4 mm thick | The rings this bag is drawn for. **The 4 mm wire is our own, with no source** |

### Seams

| Declared seam | Holes | Drift |
|---|---|---|
| Gusset to the front, turned, fitted, every tenth pair marked | 130 = 130 | under 0.01 mm |
| Gusset to the back, turned, every tenth pair marked | 130 = 130 | under 0.01 mm |
| Flap to the back | 53 = 53 | under 0.01 mm |
| The two rows of a tab to each end of the gusset, four seams | 5 = 5 | under 0.01 mm |

**Nothing is stitched across a concave join**, so 9.11 is not needed: every stitch line follows a straight edge or the
outside of a round corner.

### When it is changed

| Changed | What happens |
|---|---|
| Width, height or bottom corners of the front **and** back | The gusset follows, and both seams pair. The rings' rows keep their distance from each end. A property test holds it from 150 × 100 to 330 × 260 mm, with corners from 4 to 60 |
| Their width, without the flap's | The flap's seam says its holes do not match. Give the flap as much |
| The front alone | The gusset follows it, and the back's seam says its holes do not match |
| Their height | The stud stays 65 mm from the mouth and the flap's hole 20 from its tip, so they still meet (9.40). The printed *Mouth to the stud's hole* still reads 63.0. A property test holds it over the sizes above |
| The flap's height | Its hole stays 20 mm from the tip, so it comes that much further past the stud, or short of it. **Nothing says that** |
| Any thickness | The gusset's length does not change, and should not: the edge is turned. The depth and the flap's reach do, by a millimetre or two, and **nothing says so** |
| The gusset's width, for another depth | Its flanges and both seams follow. The rings' four seams say their holes do not match, until their rows' start and end offsets are typed again. The flap has to be as much longer, its hole going with its tip, and **nothing says that** |

### Making it

1. Skive the hatched bands on the flesh side: both flanges, and the flap's sewn end.
2. Punch every stitching hole and the flap's hole, with the pieces flat, but not the stud's. Cut the flap's slit from its hole.
3. Fold each tab round its ring, grain out, and sew it to the grain side of the gusset, one at each end, **before the
   gusset goes in**.
4. Sew the flap's end to the grain side of the back.
5. Damp the gusset, fold both edges up toward the grain, bend it to the panel's shape, and let it dry clipped to the front.
6. Glue and clip it to the front, flesh to flesh, the marked holes together. Sew from one mouth to the other. Then the
   back.
7. Bring the flap over the filled bag, and mark the stud through its hole before punching it.
8. Trim the edges flush and burnish them.

### Limits to know

- **The gusset follows the front only.** Give the back the same size.
- **Three things are drawn, not derived:** the flap's hole, its slit and the tab's fold. A typed size keeps
  them on the middle, the hole 20 mm from the tip and the slit on the hole. **Scale does not keep the slit
  there:** at 1.2 times it stands 0.6 mm clear of the hole, so draw it again.
- **The corners are where it can go wrong.** See *The flange*.

### Paper

| Paper | Portrait | Landscape |
|---|---|---|
| A4 | 5 sheets | 6 |
| Letter | 6 | 6 |

Only the gusset is taped, across one join. It stands upright on the board: a taped piece is never turned, and lying
down it would take one sheet more on portrait paper.

### Still to do in leather

Fold and stretch a skived flange round one corner of 40 mm in scrap first. Then follow the
[physical check](#physical-check-to-record) and 9.1c's procedure in the
[print log](print-verification-log.md): sew the gusset without easing, and note where its ends come to at the mouth, the
depth, whether the flap reaches the stud with the bag full, and the leathers' measured thicknesses.

## Key fob — fold-linked rivet holes

The 140 × 26 mm strap, fold at x = 70 mm and 4 mm rivet holes at x = 14 and x = 126 mm keep their
geometry. The second hole is now a counterpart of the first across the named fold. Property tests
move both the source hole and the fold and check the counterpart follows.

Since 9.40 the hole says it is for a **Rivet**, and the list to buy from reads **Rivet × 1, for 2 holes**: one
through two layers. Its *Widest part* is **4 mm, which is the hole drawn and not a rivet's cap.** No source
here says which rivet this 4 mm hole takes: *My hardware* starts its 6, 7 and 9 mm rivets on holes of 2.5 and
3 mm (9.3b). The 4 mm is not a rivet's measured size, so type your rivet's own width. To punch a wider hole,
5 mm say, type *Widest part* first: while it reads 4 mm the hole is refused (*Rivet is 4 mm, and its hole is
no wider*). The ring the strap folds round is not said, as no size is known.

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

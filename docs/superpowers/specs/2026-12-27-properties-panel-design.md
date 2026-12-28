# Properties, and Draw as, redrawn

**Status:** asked for by the maintainer on 2026-12-27: Properties was noisy, its paragraphs went
unread, and *Draw as*'s cream tiles stood out of the app. A first redraw was refused — a value stood
far from its unit, one button was wider than the next, *Flip* looked nothing like *Mirrored copy* —
and this one was approved from pictures of every state before it was built. It changes how R-05 (the
UI refinement's U.6) and MS.5 draw the panel and the row; what they do, and the order of the work,
stay.

## Why

Measured at 1440 × 900 on the bifold wallet, where the panel has 762 px: an outline's Properties was
1386 px tall, a stitch line's 919 and stitch holes' 1181. Every field, reading and button was the same
outlined box, so nothing could be found without reading its label; a refused button printed its reason
under itself; and the selection's name was a heading at the top and a field half-way down.

In English every selection in that project now fits in 762 px. What scrolls is what the maker has
opened or made: a radius for each corner, a seam, a problem to read.

## Two shapes

Everything in the panel is one of two things, and looks like it before a word is read.

**A value stands in a card** (`.cells`): one box, its cells joined by hairlines, two to a row, and one
left alone takes the whole row. Each cell is a small name over its value, with the unit right after the
number and quieter than it.

- **Typed or chosen:** the cell is dark, sunk into the panel.
- **Read:** the cell is level with the panel. A field that cannot be changed — locked, or following
  another — becomes one.
- **Typed, and not taken:** the cell is red, and why hangs below it across the card, as it does below
  the tool row's field. No cell grows and none moves.
- **An action on the values themselves** — *Move*, *Remove hardware*, *Remove fit*, *Keep from an edge* —
  is the card's last row.

**An action is a tile** (`Tiles.tsx`): an icon over a word, every tile of a row the same size, and the
row always full — three to a row, or two, or one across. *Line up*'s eight stand four to a row.

- A tile that has more than one way to go — *Mirror copy*, *Flip* — has a chevron and opens a menu of
  them, each with its icon.
- A tile that cannot act is outlined and dimmed, and is **not** `disabled`: it is pointed at, tabbed to
  and pressed as the others are, and says why in its tooltip, at once on focus or a press. A screen
  reader has the reason as its description all along. X1 holds: no refusal is silent, and none is a
  paragraph.
- Whoever speaks to the app says the word on the tile, so a tile's name always contains it.

What explains rather than answers is a tooltip or a **(?)**. What stays written out is short: a reading
that takes a sentence, a problem, the one line that says what to move instead. A problem is a card too,
its colour down one side, in the size of a note.

A group's heading may end with what the whole group offers: *Move by*, *Copy*. The button stands beside
the heading, not in it, so it is no part of what the heading says.

## What is where

One order, whatever is selected; a group that has nothing to say is not there.

1. **The name**, typed where it stands, with a pencil after it to say so. An outline is titled by its
   piece, since that is what the maker calls it; the outline's own name is under it and is changed in
   Parts. **Under the name, what it follows** — *Follows Outer › Stitch line*, *Mirrors Lining ›
   Cut-out* — which is where it is as well as what it comes from, so it is said once and changed there.
   What follows nothing has its place there. When it is held, *Locked* with *Unlock* beside it.
2. **What it is made of**, and what that came out as.
   - *Corners* is one radius for all four. The button at its end opens one for each, round a drawing of
     the piece; it is open already when they differ.
   - *Hole shape* says *Slit, 45°* and opens to its fields: the iron answers it for most makers.
   - A stitch line's *Length* sits beside its *Edge margin*.
   - A fold's *Length* comes before what it *Goes round* (9.39), so *Remove hardware* is the last row.
3. **Problems**, when it has any.
4. **Result**, for holes: how many, how far apart, and round each side. A green tick stands for
   *Spacing matches the pitch*, which a screen reader hears; when it does not match, the line says by
   how much.
5. **Seams**, for stitch holes: each piece over the stretch of it that is sewn, then how the holes
   meet. While one is being made it comes first, and with two hole sets selected it is all there is.
6. **Room inside**, for a pocket's stitching.
7. **Position.** What follows another line has none: where it is, is not a question to ask here. A hole
   kept from an edge has: its edge and its distances come first, then *Left* and *Bottom*, and the last
   row is *Keep from an edge* or *Place freely*, one button (9.24b). An edge is called by the side of the
   piece it is, or by its corners where it is no one side, which the board then numbers. The edge a field
   measures from is lit on the board while the field has focus or the edge is pointed at in the list.
8. **Piece**, for an outline: how many to cut, a mirrored pair, thickness and grain.
9. **Add**: what can be made from it, each with the mark of the line it makes.
10. **Change**: *Mirror copy*, *Flip*, *Edit as path*, *Sew to…*.
11. **Delete**, at the foot, quiet until it is pointed at.

A piece picked whole, by its name in Parts, has the same groups in the same places: its perimeter and
area, *Position*, *Piece*, and *Flip*, whose two ways are the tiles since there is nothing else to change.

With several selected: *Sew together…* when two hole sets are, *Position*, *Line up*. When none of them
can move, *Position* says why and the eight tiles that would each say it again are not shown.

With nothing selected the panel is about the job: its name, its sheets, four figures, and the cut list
with each piece's shape. The first figure is pieces **to cut**, since Parts counts the same word
differently: a pocket cut twice is one of its *3 pieces* and two to cut. On Sheets the panel is about
the paper, then the piece picked; the reminder to measure after printing is at its foot. With the
Guides tool out it is about the guides, whose places are named *Left* and *Bottom* as every other's are.

## Draw as

Six choices, each a box of its own, 4 px apart, in the three groups the board has — Cut, Stitch, Mark —
16 px apart and named to a screen reader only. The chosen one has the tan outline that marks the tool in
use on the rail. *Draw as* stands before them in plain text, so it is not taken for a choice. The marks
are drawn in the text's colour; only the chosen one has the colour its line has on the board. The
[main-screen design](2026-11-23-main-screen-design.md) says what gives way in a narrow window.

# Roadmap 1.8 — the record

> **Archive.** Everything that shipped in 1.8.0 (2026-12-25), moved here from
> [`docs/roadmap.md`](../roadmap.md) word for word, with what each item found; only its links were
> changed, to reach the files from this folder, and its heading, which said *the next release*. It
> is not updated any more. It carried leather's thickness (9.1a–c, 9.21, 9.22), the first day (9.31–9.33,
> Q51–Q53), a piece's size beside its name (9.37), one set of frames (U.27–U.36) and QA by agents
> (R19). The two desktop checks, 7.6c and 9.11, carried from 1.7, went on to
> [*Later*](../roadmap.md#later), and 9.1's leather checks to
> [R20](../roadmap.md#collected-from-makers-and-decided). What QA found and left is in
> [*Also later*](../roadmap.md#also-later-each-already-decided-in-principle).
> The record before it is [`roadmap-1.7.md`](roadmap-1.7.md).

## 1.8 — depth and polish

**Depth and polish**, placed on 2026-12-01 by the maintainer from [two audits of 1.7](../superpowers/specs/2026-12-01-1.8-audits.md):
one of where the app feels empty or unfinished, one of its windows and dialogs. Two themes. **Depth**:
the app learns what leather is, and meets a maker who is new, works in inches, or reads another
language. **Polish**: every frame follows one set of rules, and the paper is set in one place.
Planned slice by slice, with each slice's *Find out first*, *Done when* and the decisions still
open, in [the 1.8 plan](../superpowers/plans/2026-12-09-release-1.8.md) (2026-12-09); carried by the
`release-1-8` agent. What comes after 1.8 is decided by an audit of 1.8.

### Carried from 1.7

On 2026-11-29 the maintainer moved 1.7's two conditional items here, since neither condition held
at the release candidate, and on 2026-12-01 the two parts of R17's hand checks not done for 1.7.
Those two, 7.6c and 9.11 moved on to *Later* on 2026-12-24: 9.11 to [*Robust
shapes*](../roadmap.md#robust-shapes), the rest to [*Also later*](../roadmap.md#also-later-each-already-decided-in-principle).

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
  decided*](../roadmap.md#collected-from-makers-and-decided).
- ✅ **9.21 Skive bands** — where to thin the leather: a band derived inward from an edge at a width,
  and printed. Today a marking line whose purpose is *Skive* is drawn by hand; a band follows the
  edge as a stitch line does, a new row in the derivation table ([domain-model](../domain-model.md)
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
- ✅ **9.32 Inches and Letter** — readings shown in inches when chosen, leather area in square feet, and new projects on the paper a preference sets, from the locale at first run; tool sizes, leather thickness and paper stay in millimetres ([product-spec](../product-spec.md) §8).
- ✅ **9.33 Help that leads somewhere** — Help opens the [getting started](../getting-started.md) guide, and *Report a problem* opens an issue filled with the version and system; About's link styled as the app's.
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

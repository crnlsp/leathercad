import { ACCENT, GROUND } from './palette.js';

/** `#rrggbb` at an opacity, as `#rrggbbaa` — both screen backends read it. */
export function alpha(hex: string, opacity: number): string {
  return `${hex}${Math.round(opacity * 255)
    .toString(16)
    .padStart(2, '0')}`;
}

/**
 * How the drafting ground is drawn (UI Foundations §8.4, §8.5, §9).
 *
 * **Every pixel here is a CSS pixel**, and every `…PxPerMm` a zoom in CSS
 * pixels per millimetre (`cssPxPerMm`): the screen backends multiply by the
 * display's ratio once, so a line, a glyph or a threshold is the same on a 1×
 * and a 2× display (U.1).
 */
export const CANVAS = {
  /**
   * Three tiers with real contrast steps, each dropping out at the zoom where
   * it would become texture (§9.1). A uniform mesh produced moiré zoomed in and
   * vanished zoomed out. The 1 mm grid from 160 %, the 10 mm from 40 % (R-02).
   */
  grid: [
    { stepMm: 1, colour: GROUND.fine, minPxPerMm: 6 },
    { stepMm: 10, colour: GROUND.major, minPxPerMm: 1.5 },
    { stepMm: 100, colour: GROUND.hundred, minPxPerMm: 0 },
  ],
  axis: GROUND.axis,

  /**
   * Rulers sit on the ground they measure: ink-dim figures, and a tick in the
   * accent that follows the pointer on both (§9.2).
   */
  ruler: {
    background: GROUND.ground,
    edge: GROUND.major,
    tick: GROUND.hundred,
    text: GROUND.inkDim,
    /** The top ruler's height, and the left one's width: "−160" does not fit in 22 px. */
    thicknessPx: 22,
    leftThicknessPx: 34,
  },
  cursorTick: ACCENT.tanInk,

  /**
   * The board's own words (R-01): a piece's caption and a dimension's value,
   * the same size on screen at every zoom — the `canvas-name`, `canvas-meta`
   * and `canvas-value` voices, each 12/16 — and never smaller than `minPx`.
   * Each sits on `haloPx` of the ground, so it reads over the grid, a piece or
   * a line. Paper keeps its own true-size text.
   */
  text: {
    name: { weight: 600, sizePx: 12, lineHeightPx: 16 },
    meta: { weight: 400, sizePx: 12, lineHeightPx: 16 },
    value: { weight: 500, sizePx: 12, lineHeightPx: 16 },
    /**
     * The most SemiBold's letters and figures are wider than Regular's, whose
     * advances are the ones to hand: 'i' by a tenth, a word by 3 to 6 %.
     */
    semiBoldWiderBy: 1.11,
    minPx: 12,
    haloPx: 4,
    halo: GROUND.ground,
  },

  /**
   * A caption: above its piece by `gapPx`, or — once it would run under the
   * ruler — pinned `insetPx` in from the canvas's top-left. Below
   * `detailFromPercent` of true size it says the piece's name, and its size where
   * the piece is as wide as the two (R-01). The size follows `sizeGapPx` on.
   * At any zoom a size or a detail that could not be read whole is left out.
   */
  caption: { gapPx: 4, insetPx: 12, detailFromPercent: 40, sizeGapPx: 8 },

  /**
   * Selection adds, it never replaces (§8.4): a band of the accent beneath the
   * line, so a selected stitch line still looks like a stitch line.
   */
  halo: {
    widthPx: 5,
    selected: alpha(ACCENT.tanInk, 0.45),
    /**
     * What a click would take (U.22): twice as broad and half as dense as a
     * selection, so the two are told apart by width as well as by tone — never
     * by colour alone. A selected piece is warmer inside besides.
     */
    hoverWidthPx: 10,
    hover: alpha(ACCENT.tanInk, 0.22),
    /**
     * Pointed at, but locked, so a click passes over it: the hover's band in
     * the ground's dim ink, not the accent — it is not the maker's to take —
     * with a padlock beside it (`lock`).
     */
    locked: alpha(GROUND.inkDim, 0.25),
  },

  /**
   * The padlock a locked line or piece shows while it is pointed at (U.22): a
   * filled body and a stroked shackle, `gapPx` up and right of its top-right
   * corner, the same size at every zoom.
   */
  lock: {
    widthPx: 9,
    heightPx: 7,
    shackleRadiusPx: 3,
    shackleLegPx: 2,
    strokePx: 1.5,
    gapPx: 4,
    colour: GROUND.inkDim,
  },

  /**
   * The zoom bands (§9.3). Below `overviewBelowPxPerMm` individual holes stop
   * being drawn and a set renders as its stitch line; below
   * `solidDashBelowPxPerMm` every rhythm is drawn solid.
   */
  bands: {
    detailFromPxPerMm: 8,
    overviewBelowPxPerMm: 2,
    solidDashBelowPxPerMm: 0.6,
    /** The zoom assumed when none is given — the audit's working zoom. */
    workingPxPerMm: 4,
  },

  /**
   * A stitch hole is a slit (F.7). In the working band its length may be
   * floored so it stays a slit rather than a speck; its slant never is. A size
   * is a measurement and a slant is the code (decisions §2.4).
   */
  slit: { minLengthPx: 3 },

  seam: { holeRadiusPx: 4, labelGapMm: 2 },

  /** A corner numbered while Stitched sides or Sew together… asks for one (Q48). */
  corner: { dotRadiusPx: 4, labelGapMm: 4 },

  /**
   * The seam allowance: the material between the stitching and the edge grown
   * from it, filled faintly beneath both lines (F.7).
   */
  allowance: alpha(GROUND.ink, 0.12),

  /** A cut-out's inward hatch, §8.1: removal, not boundary. */
  hatch: { colour: alpha(GROUND.ink, 0.18), spacingPx: 6, widthPx: 1 },

  /**
   * A fold's direction: a V for a valley, a Λ for a mountain, upright on
   * screen and centred on the line (F.7).
   */
  foldTick: { widthPx: 8, heightPx: 5, strokePx: 1.25, spacingPx: 96, minLinePx: 24 },

  /**
   * Derived is a state, not a colour (§8.3): two interlocked rings at the
   * path's midpoint, in the role's colour at 60 %, filled with the ground.
   */
  linkTick: { radiusPx: 2.5, apartPx: 3.5, strokePx: 1.25, opacity: 0.6 },

  /** A failure is a glyph with a short leader to its evidence (§8.5). */
  marker: { sizePx: 11, leaderPx: 14 },

  /**
   * The tools' own feedback — rubber bands, previews, live numbers — in the
   * accent's ground value: it is the user's current focus. The selection box
   * is quieter, and the snap glyph must never be mistaken for either.
   */
  overlay: { preview: ACCENT.tanInk, box: GROUND.inkDim, snap: '#b0369c' },

  /**
   * The crosshair the arrow keys move (U.37): in the ink the rulers' ticks and
   * the previews are, on a casing of the ground. In CSS pixels.
   */
  crosshair: {
    colour: ACCENT.tanInk,
    casing: GROUND.ground,
    armPx: 14,
    gapPx: 5,
    widthPx: 2,
    casingPx: 1.5,
  },

  /**
   * The paper reference's visual language only (F.5; the feature is later):
   * corner ticks around the printable area, in the 100 mm grid's value, hidden
   * below 2 px/mm, beneath the geometry and never clipping it.
   */
  paperReference: { colour: GROUND.hundred, minPxPerMm: 2 },
} as const;

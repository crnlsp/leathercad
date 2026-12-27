import type { LayerRole } from '@leathercad/domain';

import { CANVAS } from './canvas.js';

/** How one role is drawn — on screen and on paper, from one row. */
export interface RoleStyle {
  /** On screen, on the drafting ground. */
  readonly colour: string;
  /**
   * The same hue on the dark shell, where a mark names the role in the tree,
   * the rail and the panels (F.6). The canvas's ink would be invisible there;
   * hue identity, not the exact value, is the invariant (decisions §3).
   */
  readonly shell: string;
  /** Screen-constant, in CSS pixels, so a cut line stays a hairline at any zoom. */
  readonly widthPx: number;
  /** On paper, in true millimetres: a 0.25 mm line prints 0.25 mm wide. */
  readonly widthMm: number;
  /** Paper ink, 0 black to 1 white — a template exists to be photocopied. */
  readonly grey: number;
  /**
   * The dash rhythm, in millimetres, **for both media**. Empty is solid.
   *
   * Before F.4 the screen had its own rhythms in pixels, and a marking line
   * was solid on screen and dotted on the pattern (UI Foundations §2). A rhythm
   * is a code: one array, read by the canvas and the exporter alike, drawn at
   * its real size or not at all (`screenDash`).
   */
  readonly dashMm: readonly number[];
}

/**
 * Every line the pattern can contain, defined once (UI Foundations §8).
 *
 * The paper values are the ones that shipped in 6.1 and are verified on paper;
 * the screen took its rhythms from them rather than the other way round. The
 * screen colours are for the light drafting ground (F.5), §8.1's table.
 */
export const ROLE_STYLES: Readonly<Record<LayerRole, RoleStyle>> = {
  // The heaviest line in the drawing, in ink: 1.5 CSS px on screen (R-02),
  // 0.25 mm on paper.
  cut: { colour: '#1d2126', shell: '#e5e8eb', widthPx: 1.5, widthMm: 0.25, grey: 0, dashMm: [] },
  stitch: {
    colour: '#2f6690',
    shell: '#8cb8d9',
    widthPx: 1.25,
    widthMm: 0.15,
    grey: 0,
    dashMm: [2, 2],
  },
  'stitch-holes': {
    colour: '#2f6690',
    shell: '#8cb8d9',
    widthPx: 1.25,
    widthMm: 0.15,
    grey: 0,
    dashMm: [],
  },
  fold: {
    colour: '#2e7d53',
    shell: '#71cb9b',
    widthPx: 1.25,
    widthMm: 0.15,
    grey: 0,
    // The short dash first: a line starts its rhythm at its start, and a fold
    // shorter than the long dash would be drawn solid, as a cut is.
    dashMm: [1.5, 2, 7, 2],
  },
  mark: {
    colour: '#7a7468',
    shell: '#afaba1',
    widthPx: 1,
    widthMm: 0.1,
    grey: 0.45,
    dashMm: [1, 1.5],
  },
  // Violet: out of the amber family, so a rivet can never read as selected.
  hardware: {
    colour: '#5b4ca8',
    shell: '#aca4d6',
    widthPx: 1.5,
    widthMm: 0.2,
    grey: 0,
    dashMm: [],
  },
  // Measurements and labels.
  annotation: {
    colour: '#8a5a2b',
    shell: '#d3a373',
    widthPx: 1,
    widthMm: 0.1,
    grey: 0.35,
    dashMm: [],
  },
  construction: {
    colour: '#b6ad9b',
    shell: '#8e8167',
    widthPx: 1,
    widthMm: 0.1,
    grey: 0.6,
    dashMm: [1, 1],
  },
};
/**
 * A dimension's marks (4.10b): drawn in both media, like a role's line —
 * constant on screen, in CSS pixels, and true millimetres on paper. ISO 129-1's
 * filled arrowhead, three times as long as it is wide, and about as long as
 * the paper's 3 mm figures are tall; on screen, about as long as at true
 * size, and a little fuller, to read beside a 1 px line.
 */
export const DIMENSION_MARKS = {
  arrow: { lengthPx: 10, widthPx: 3.5, lengthMm: 2.5, widthMm: 0.85 },
  /**
   * Between the paper's number and the ends of the line it breaks. On screen
   * the break is the number's halo (`CANVAS.text.haloPx`).
   */
  clearanceMm: 1,
} as const;

/**
 * An alignment mark (9.13): a tick square to the stitch line at a paired hole,
 * into the leather, in the marking role's line — true millimetres on screen and
 * on paper, as a role's dash rhythm is. It starts clear of the 1 mm hole
 * marker, so the awl's centre stays readable, and is a whole dash, gap and
 * dash of the marking rhythm long (1 + 1.5 + 1 mm), so both of its ends are
 * inked in every medium that dashes the role.
 */
export const ALIGNMENT_MARK = { gapMm: 1, lengthMm: 3.5 } as const;

/**
 * A piece's grain arrow (9.22): drawn in the marking role, true millimetres on
 * screen and on paper. 40 mm long where the piece has room, otherwise
 * `ofRoom` of the room either side of it, which keeps it clear of the cut line
 * and of a stitch line a few millimetres inside it. Each side of an open head
 * is a whole dash, gap and dash of the marking rhythm long (1 + 1.5 + 1 mm),
 * drawn from the tip, so both ends of it are inked wherever the role dashes;
 * it opens 30° either side of the shaft.
 */
export const GRAIN_ARROW = { lengthMm: 40, ofRoom: 0.6, headMm: 3.5, headDeg: 30 } as const;

/**
 * The hatching across a skive band (9.21): a tick square to the edge at most
 * `stepMm` apart along the band, in the marking role's line — true
 * millimetres on screen and on paper, so the board shows the band the paper
 * prints. Each tick starts on the band's inner edge, where the rhythm inks it.
 */
export const SKIVE_HATCH = { stepMm: 3 } as const;

/**
 * How wide a hole's hardware is (9.3a): a circle at its true size, in the
 * hardware role's colour and solid as it is, thinner than the hole so the hole
 * is what is read first. On screen only: it is not something to cut, so no
 * export draws it and it has no width on paper.
 */
export const FASTENER_LINE = { widthPx: 1 } as const;

/**
 * The smallest dash or gap, in CSS pixels, that still reads as one.
 * Below it a rhythm is noise, and the line is drawn solid instead.
 */
export const DASH_LEGIBLE_PX = 1.5;

/**
 * The dash to draw at this zoom: **the true pattern, or none** (§2).
 *
 * Never a clamped or stretched pattern. A 2 mm dash drawn as 3 mm to stay
 * visible would make the line claim a spacing it does not have, so when the
 * rhythm is too fine to see, the line goes solid and is told apart by colour
 * and width instead. Sizes may be floored; rhythms never are.
 */
export function screenDash(dashMm: readonly number[], pxPerMm: number): readonly number[] {
  if (dashMm.length === 0) return dashMm;
  // Zoomed far out every rhythm goes solid, however long its segments (§9.3).
  if (pxPerMm < CANVAS.bands.solidDashBelowPxPerMm) return [];
  return Math.min(...dashMm) * pxPerMm >= DASH_LEGIBLE_PX ? dashMm : [];
}

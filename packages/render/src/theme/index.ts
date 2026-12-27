/**
 * The one source of truth for how LeatherCAD looks (UI Foundations §2).
 *
 * CSS custom properties cannot reach a canvas backend, so a palette kept only
 * in the stylesheet drifts from `packages/render` within one slice. Here the
 * palette, the role table and the metric tokens are data: the canvas and SVG
 * backends read them directly, `packages/export` prints from the same role
 * table, and `apps/desktop` projects them onto `:root` for the stylesheet.
 */
export { ACCENT, ACTION, CONFIRM, GROUND, SHELL, STATE } from './palette.js';
export { CANVAS, alpha } from './canvas.js';
export { PAPER_FURNITURE, SHEET } from './sheets.js';
export { NOMINAL_IRON } from './iron.js';
export {
  ALIGNMENT_MARK,
  DASH_LEGIBLE_PX,
  DIMENSION_MARKS,
  FASTENER_LINE,
  GRAIN_ARROW,
  SKIVE_HATCH,
  ROLE_STYLES,
  screenDash,
  type RoleStyle,
} from './roles.js';
export { DENSITY, MOTION_TIMING, type Density } from './tokens.js';
export { cssVariables } from './css.js';

import { approxZero } from '@leathercad/core';
import type { Clearance, MoveReadout } from '@leathercad/editor';

import type { I18n, Translate } from '../../shared/i18n.js';
import { pastBy, reading } from '../../shared/lengths.js';

/**
 * A move's readout in the interface's words (3.17, smart-guides spec §7, §11):
 * how far it went, to the tenth the chips show, and a hole's clearance from
 * the edge, as Problems words a clearance — and, where the clearance is what
 * the rule warns of, the rule's own name, so the warning is never colour alone.
 * A cap that hangs over the edge says so itself (9.23b).
 */

/** "Δx 12.0 mm · Δy −3.0 mm", beside the pointer and in the status bar. */
export function deltaWords(readout: MoveReadout, t: Translate): string {
  return t('move.delta', { x: reading(readout.deltaMm.x, 1), y: reading(readout.deltaMm.y, 1) });
}

/** "1.40 mm from the edge · Too near the edge", or the rule's name alone off the leather. */
export function clearanceWords(clearance: Clearance, t: Translate): string {
  if (clearance.verdict === 'off') return t('problems.OUTSIDE_PART.title');
  const at = reading(clearance.clearanceMm);
  return clearance.verdict === 'too-close'
    ? t('move.tooNear', { clearance: at, rule: t('problems.HOLE_TOO_CLOSE_TO_EDGE.title') })
    : t('move.fromEdge', { clearance: at });
}

/** "Cap 3.55 mm over the edge", or null when no cap is. */
export function overhangWords({ overhangMm }: Clearance, t: Translate): string | null {
  return overhangMm > 0 ? t('move.overhang', { overhang: pastBy(overhangMm) }) : null;
}

/** A gap drawn on the board, to the tenth. */
export const gapWords = (mm: number, { length }: I18n): string => length(reading(mm, 1));

/** What the live region says when a move is kept: "Moved 12.0 mm right and 3.0 mm down; …". */
export function announceMove(readout: MoveReadout, { t, list }: I18n): string {
  const { x, y } = readout.deltaMm;
  const directions = [
    ...(approxZero(x)
      ? []
      : [t(x > 0 ? 'move.right' : 'move.left', { distance: reading(Math.abs(x), 1) })]),
    ...(approxZero(y)
      ? []
      : [t(y > 0 ? 'move.up' : 'move.down', { distance: reading(Math.abs(y), 1) })]),
  ];
  if (directions.length === 0) return t('move.notMoved');
  if (readout.clearance === null) return t('move.moved', { directions: list(directions) });
  const clearance = clearanceWords(readout.clearance, t);
  const overhang = overhangWords(readout.clearance, t);
  return t('move.movedNear', {
    directions: list(directions),
    clearance: overhang === null ? clearance : t('move.withOverhang', { clearance, overhang }),
  });
}

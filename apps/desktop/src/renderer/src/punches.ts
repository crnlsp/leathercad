import type { HardwareHole } from '@leathercad/domain';

/**
 * Hole punch sizes, in millimetres.
 *
 * Application configuration, not document data — the same arrangement as
 * `irons.ts`, and for the same reason: the **value** is what gets persisted on
 * the hole, so a file opens identically on a machine that has never heard of
 * this list.
 *
 * These are deliberately **punch sizes and not hardware**. A list naming
 * "line 24 snap" or "#9 rivet" would imply the application knows what hole
 * each needs, and it does not. The user knows which punch their hardware wants,
 * and this list is just the drawer of punches they already own; what the
 * hardware is, and how wide, they say on the hole (9.3a).
 */
export const PUNCH_SIZES_MM: readonly number[] = [2, 2.5, 3, 3.5, 4, 4.5, 5, 6];

/** What a hole can be for, in the order the tool and Properties offer it. */
export const HARDWARE_TYPES: readonly HardwareHole['hardwareType'][] = [
  'rivet',
  'snap',
  'screw',
  'eyelet',
  'stud',
  'other',
];

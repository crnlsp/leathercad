import { EPS_LENGTH, approxEq, quantise } from '@leathercad/core';
import type { takeHardware } from '@leathercad/document';
import { punchRadius, type PunchedFeature } from '@leathercad/domain';
import type { HardwareOptions } from '@leathercad/editor';
import type { HardwareItem } from '@leathercad/platform';

/**
 * The maker's own snaps, rivets and screws, from Settings › My tools (9.3b).
 *
 * Application configuration, as `irons.ts` is: a hole stores the name and the
 * sizes it was made with, so a file opens the same on a machine that has never
 * heard of this list. A size the maker has not said is `null`, and hardware
 * without both of its sizes punches nothing.
 */
type SizedHardware = HardwareItem & { readonly holeMm: number; readonly widthMm: number };

export function isSized(item: HardwareItem): item is SizedHardware {
  return item.holeMm !== null && item.widthMm !== null;
}

/** What the Hardware tool places: the chosen hardware, or just a hole when none is. */
export function toolHardware(item: HardwareItem | undefined, hole: JustAHole): HardwareOptions {
  if (item === undefined) return hole;
  if (!isSized(item)) return { unsized: item.name };
  return {
    diameterMm: item.holeMm,
    hardwareType: item.type,
    fastener: { name: item.name, widthMm: item.widthMm },
  };
}

/** A hole with no hardware from the list: its punch, and what sort of thing it is for. */
export type JustAHole = Pick<
  Exclude<HardwareOptions, { unsized: string }>,
  'diameterMm' | 'hardwareType'
>;

/** What `takeHardware` makes a hole of. */
export function choiceOf(item: SizedHardware): Parameters<typeof takeHardware>[1] {
  return {
    hardwareType: item.type,
    radiusMm: quantise(item.holeMm / 2),
    fastener: { name: item.name, widthMm: item.widthMm },
  };
}

/** The hardware of the list a hole was made with, if the maker still has it as it was. */
export function hardwareOf(
  items: readonly HardwareItem[],
  hole: PunchedFeature,
): SizedHardware | undefined {
  const { fastener } = hole;
  const radiusMm = punchRadius(hole);
  if (fastener === undefined || radiusMm === null) return undefined;
  return items.filter(isSized).find(
    (item) =>
      item.name === fastener.name &&
      // A row has no type to tell them by.
      (hole.kind !== 'hardware-hole' || item.type === hole.hardwareType) &&
      approxEq(item.widthMm, fastener.widthMm, EPS_LENGTH) &&
      approxEq(quantise(item.holeMm / 2), radiusMm, EPS_LENGTH),
  );
}

/**
 * The list with a hole's hardware kept in it. Hardware of its name still
 * waiting for a size takes the hole's; any other is a new entry, so nothing the
 * maker said is written over. Null when there is nothing whole to keep.
 */
export function withKept(
  items: readonly HardwareItem[],
  hole: PunchedFeature,
  id: string,
): readonly HardwareItem[] | null {
  const { fastener } = hole;
  const radiusMm = punchRadius(hole);
  if (fastener === undefined || radiusMm === null) return null;
  const waiting = items.find((item) => item.name === fastener.name && !isSized(item));
  const kept: HardwareItem = {
    id: waiting?.id ?? id,
    name: fastener.name,
    type: hole.kind === 'hardware-hole' ? hole.hardwareType : (waiting?.type ?? 'rivet'),
    holeMm: quantise(radiusMm * 2),
    widthMm: fastener.widthMm,
  };
  return waiting === undefined
    ? [...items, kept]
    : items.map((item) => (item === waiting ? kept : item));
}

/** The list with one entry changed. */
export function withChange(
  items: readonly HardwareItem[],
  id: string,
  change: Partial<Omit<HardwareItem, 'id'>>,
): readonly HardwareItem[] {
  return items.map((item) => (item.id === id ? { ...item, ...change } : item));
}

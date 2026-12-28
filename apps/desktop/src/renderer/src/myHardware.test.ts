import type { HardwareHole, HoleRow } from '@leathercad/domain';
import { STARTER_HARDWARE, type HardwareItem } from '@leathercad/platform';
import { describe, expect, it } from 'vitest';

import {
  choiceOf,
  hardwareOf,
  isSized,
  toolHardware,
  withChange,
  withKept,
  type JustAHole,
} from './myHardware.js';

const RIVET: HardwareItem = { id: 'r', name: 'Rivet 9 mm', type: 'rivet', holeMm: 3, widthMm: 9 };
const LINE_20: HardwareItem = {
  id: 's',
  name: 'Line 20 snap',
  type: 'snap',
  holeMm: null,
  widthMm: 12.7,
};
const HOLE: JustAHole = { diameterMm: 4, hardwareType: 'rivet' };

const base = { id: 'h', name: 'Hole', visible: true, locked: false } as const;
const hole = (own: Partial<HardwareHole> = {}, radius = 1.5): HardwareHole => ({
  ...base,
  kind: 'hardware-hole',
  hardwareType: 'rivet',
  source: { kind: 'shape', shape: { type: 'circle', centre: { x: 0, y: 0 }, radius } },
  ...own,
});
const row: HoleRow = {
  ...base,
  kind: 'hole-row',
  fastener: { name: 'Rivet 9 mm', widthMm: 9 },
  source: {
    kind: 'derived',
    sourceId: 'mark',
    op: { type: 'hole-row', pitchMm: 25, radiusMm: 1.5 },
  } as HoleRow['source'],
};

describe('the starter hardware (9.3b)', () => {
  it('leaves the hole to the maker for every snap, where the guides do not agree', () => {
    expect(STARTER_HARDWARE.filter((item) => !isSized(item)).map((item) => item.name)).toEqual([
      'Line 20 snap',
      'Line 24 snap',
      'Press stud 12.5 mm',
    ]);
  });
});

describe('what the Hardware tool places', () => {
  it('is the hardware chosen, just a hole when none is, and nothing until it has both sizes', () => {
    expect(toolHardware(RIVET, HOLE)).toEqual({
      diameterMm: 3,
      hardwareType: 'rivet',
      fastener: { name: 'Rivet 9 mm', widthMm: 9 },
    });
    expect(toolHardware(undefined, HOLE)).toBe(HOLE);
    expect(toolHardware(LINE_20, HOLE)).toEqual({ unsized: 'Line 20 snap' });
    expect(toolHardware({ ...RIVET, widthMm: null }, HOLE)).toEqual({ unsized: 'Rivet 9 mm' });
  });
});

describe('a hole and the maker’s list', () => {
  const made = hole({ fastener: { name: 'Rivet 9 mm', widthMm: 9 } });

  it('finds what a hole was made with, by everything it says', () => {
    const items = [LINE_20, RIVET];
    expect(hardwareOf(items, made)).toBe(RIVET);
    expect(hardwareOf(items, row)).toBe(RIVET);
    expect(hardwareOf(items, hole())).toBeUndefined();
    expect(hardwareOf(items, { ...made, hardwareType: 'snap' })).toBeUndefined();
    expect(hardwareOf(items, hole({ fastener: made.fastener! }, 2))).toBeUndefined();
    for (const change of [{ name: 'Mine' }, { widthMm: 10 }, { holeMm: null }]) {
      expect(hardwareOf(withChange(items, 'r', change), made)).toBeUndefined();
    }
  });

  it('keeps a hole’s hardware as a new entry, which the hole is then found by', () => {
    const kept = withKept([LINE_20], made, 'new')!;
    expect(kept).toEqual([LINE_20, { ...RIVET, id: 'new' }]);
    expect(hardwareOf(kept, made)?.id).toBe('new');
    expect(withKept([], row, 'new')).toEqual([{ ...RIVET, id: 'new' }]);
    expect(withKept([], hole(), 'new')).toBeNull();
  });

  it('fills in hardware of that name still waiting for a size, and never writes over one that has both', () => {
    const snap = hole(
      { hardwareType: 'snap', fastener: { name: 'Line 20 snap', widthMm: 12.4 } },
      1.2,
    );
    expect(withKept([LINE_20, RIVET], snap, 'new')).toEqual([
      { ...LINE_20, holeMm: 2.4, widthMm: 12.4 },
      RIVET,
    ]);
    const mine = { ...LINE_20, holeMm: 3 };
    expect(withKept([mine], snap, 'new')).toEqual([
      mine,
      { ...LINE_20, id: 'new', holeMm: 2.4, widthMm: 12.4 },
    ]);
  });

  it('gives a hole its radius, on the storage grid', () => {
    if (!isSized(RIVET)) throw new Error('the rivet has both its sizes');
    expect(choiceOf({ ...RIVET, holeMm: 3.1753 }).radiusMm).toBe(1.5877);
  });
});

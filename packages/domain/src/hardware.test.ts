import { COORDINATE_LIMIT_MM, cleanName, quantise } from '@leathercad/core';
import { PathOps, Shapes } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.js';
import {
  DEFAULT_SETTINGS,
  type Fastener,
  type Feature,
  type FoldHardware,
  type FoldLine,
  type HardwareHole,
  type HoleRow,
  type MirrorAxis,
  type Project,
} from './feature.js';
import {
  fastenerCovers,
  foldRings,
  hardwareOriginals,
  isHardwareName,
  isHardwareWidth,
  isPunched,
  punchRadius,
  withOwnHardware,
  withoutHardware,
} from './hardware.js';
import { punchedBy } from './material.js';
import { productionSummary } from './productionSummary.js';

const LINE_24: Fastener = { name: 'Line 24 snap', widthMm: 14.3 };
const AXIS: MirrorAxis = { kind: 'line', origin: { x: 50, y: 0 }, angleRad: Math.PI / 2 };
const base = { visible: true, locked: false } as const;

function hole(id: string, own: Partial<HardwareHole> = {}): HardwareHole {
  return {
    ...base,
    id,
    name: id,
    kind: 'hardware-hole',
    hardwareType: 'rivet',
    source: { kind: 'shape', shape: { type: 'circle', centre: { x: 20, y: 30 }, radius: 2 } },
    ...own,
  };
}

const mirrorOf = (sourceId: string, axis: MirrorAxis = AXIS) =>
  ({ kind: 'derived', sourceId, op: { type: 'mirror', axis, glideMm: 0 } }) as const;

const row = (id: string, own: Partial<HoleRow> = {}): HoleRow => ({
  ...base,
  id,
  name: id,
  kind: 'hole-row',
  source: { kind: 'derived', sourceId: 'mark', op: { type: 'hole-row', pitchMm: 25, radiusMm: 3 } },
  ...own,
});

const mark: Feature = {
  ...base,
  id: 'mark',
  name: 'mark',
  kind: 'marking-line',
  purpose: 'other',
  source: {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      false,
    ),
  },
};

const outline: Feature = {
  ...base,
  id: 'cut',
  name: 'cut',
  kind: 'cut-contour',
  role: 'outer',
  source: { kind: 'path', path: Shapes.rect({ x: -50, y: -50 }, 300, 200) },
};

const project = (...features: Feature[]): Project => ({
  id: 'p',
  name: 'Test',
  settings: DEFAULT_SETTINGS,
  parts: [{ id: 'part', name: 'Flap', quantity: 1, features }],
});

describe('what hardware a hole is for (9.3a)', () => {
  it('is read from the hole a counterpart mirrors, however many mirrors away', () => {
    const drawn = hole('a', { hardwareType: 'snap', fastener: LINE_24 });
    const pair = hole('b', { source: mirrorOf('a') });
    const third = hole('c', { source: mirrorOf('b') });
    const originalOf = hardwareOriginals(project(third, pair, drawn));
    for (const each of [drawn, pair, third]) expect(originalOf(each)).toBe(drawn);
  });

  it('is not what a counterpart says of itself, so a pair cannot disagree', () => {
    const drawn = hole('a');
    const pair = hole('b', { fastener: LINE_24, hardwareType: 'stud', source: mirrorOf('a') });
    expect(hardwareOriginals(project(drawn, pair))(pair)).toMatchObject({ hardwareType: 'rivet' });
    expect(hardwareOriginals(project(drawn, pair))(pair).fastener).toBeUndefined();
  });

  it('stops at a row itself, not at the line it follows', () => {
    const drawn = row('r', { fastener: LINE_24 });
    const pair = row('s', { source: mirrorOf('r') });
    const originalOf = hardwareOriginals(project(mark, drawn, pair));
    expect(originalOf(drawn)).toBe(drawn);
    expect(originalOf(pair)).toBe(drawn);
  });

  it('answers with the hole itself where its original is gone, or goes round in a loop', () => {
    const lost = hole('b', { source: mirrorOf('gone') });
    expect(hardwareOriginals(project(lost))(lost)).toBe(lost);
    const a = hole('a', { source: mirrorOf('b') });
    const b = hole('b', { source: mirrorOf('a') });
    expect(isPunched(hardwareOriginals(project(a, b))(a))).toBe(true);
  });

  it('a hole made its own takes its original’s hardware, and loses one it only claimed', () => {
    const drawn = hole('a', { hardwareType: 'snap', fastener: LINE_24 });
    const pair = hole('b', { source: mirrorOf('a') });
    expect(withOwnHardware(project(drawn, pair), pair)).toEqual({
      ...pair,
      hardwareType: 'snap',
      fastener: LINE_24,
    });

    const bare = hole('a');
    const claims = hole('b', { fastener: LINE_24, source: mirrorOf('a') });
    expect(withOwnHardware(project(bare, claims), claims)).not.toHaveProperty('fastener');
    // Nothing else has hardware to take.
    expect(withOwnHardware(project(mark), mark)).toBe(mark);
  });

  it('and its original’s tick, or the loss of its own, so the list to buy from stays right (9.38)', () => {
    const ticked = hole('a', { countedElsewhere: true });
    const pair = hole('b', { source: mirrorOf('a') });
    expect(withOwnHardware(project(ticked, pair), pair)).toEqual({
      ...pair,
      countedElsewhere: true,
    });

    const claims = hole('b', { countedElsewhere: true, source: mirrorOf('a') });
    expect(withOwnHardware(project(hole('a'), claims), claims)).not.toHaveProperty(
      'countedElsewhere',
    );
  });

  it('is said by nothing once taken off, and what it is for still is', () => {
    const said = hole('a', { hardwareType: 'snap', fastener: LINE_24, countedElsewhere: true });
    expect(withoutHardware(said)).toEqual(hole('a', { hardwareType: 'snap' }));
    expect(withoutHardware(row('r', { fastener: LINE_24 }))).toEqual(row('r'));
    expect(withoutHardware(mark)).toBe(mark);
  });
});

describe('what a fold goes round (9.39)', () => {
  const ring: FoldHardware = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };
  const fold = (id: string, own: Partial<FoldLine> = {}): FoldLine => ({
    ...base,
    id,
    name: id,
    kind: 'fold-line',
    direction: 'valley',
    source: mark.source,
    ...own,
  });

  it('is read from the fold a counterpart mirrors, and never from the counterpart', () => {
    const drawn = fold('a', { holds: ring });
    const pair = fold('b', { source: mirrorOf('a') });
    const third = fold('c', { source: mirrorOf('b'), holds: { ...ring, name: 'Buckle' } });
    const ringOf = foldRings(project(third, pair, drawn));
    for (const each of [drawn, pair, third]) expect(ringOf(each)).toBe(ring);
    expect(foldRings(project(fold('a'), pair, third))(third)).toBeUndefined();
  });

  it('is nothing else’s: a hole’s fastener and a pocket’s card are not rings', () => {
    const card = { content: { kind: 'id-1' }, easeMm: 4, fully: false } as const;
    const pocket: Feature = { ...mark, id: 'pocket', kind: 'stitch-line', holds: card };
    const ringOf = foldRings(project(mark, pocket, hole('a', { fastener: LINE_24 })));
    expect(ringOf(pocket)).toBeUndefined();
    expect(ringOf(hole('a', { fastener: LINE_24 }))).toBeUndefined();
  });

  it('a mirrored fold made its own takes its original’s, and loses one it only claimed', () => {
    const drawn = fold('a', { holds: ring });
    const pair = fold('b', { source: mirrorOf('a'), direction: 'mountain' });
    expect(withOwnHardware(project(drawn, pair), pair)).toEqual({ ...pair, holds: ring });
    expect(withOwnHardware(project(drawn, pair), drawn)).toBe(drawn);
    const claims = fold('b', { source: mirrorOf('a'), holds: ring });
    expect(withOwnHardware(project(fold('a'), claims), claims)).not.toHaveProperty('holds');
  });

  it('is said by nothing once taken off, and a pocket’s card is not taken with it', () => {
    expect(withoutHardware(fold('a', { holds: ring }))).toEqual(fold('a'));
    const nesting = { layer: 'outer', otherPartId: 'part', betweenMm: 1 } as const;
    expect(withoutHardware(fold('a', { nesting, holds: ring }))).toEqual(fold('a', { nesting }));
    const card = { content: { kind: 'id-1' }, easeMm: 4, fully: false } as const;
    const pocket: Feature = { ...mark, kind: 'stitch-line', holds: card };
    expect(withoutHardware(pocket)).toBe(pocket);
  });
});

describe('how wide a hole is', () => {
  it('is the drawn circle’s, a frozen one’s, or the row’s, and a counterpart has none of its own', () => {
    expect(punchRadius(hole('a'))).toBe(2);
    const path = Shapes.circle({ x: 1, y: 2 }, 2.5);
    expect(punchRadius(hole('a', { source: { kind: 'path', path } }))).toBe(2.5);
    expect(punchRadius(row('r'))).toBe(3);
    expect(punchRadius(hole('b', { source: mirrorOf('a') }))).toBeNull();
  });

  it('is covered by hardware as wide as the hole, whatever diameter was typed', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), (quanta) => {
        // A diameter on the storage grid, halved onto it as the panel stores it.
        const diameterMm = quanta / 10_000;
        const radiusMm = Math.round(quanta / 2) / 10_000;
        expect(fastenerCovers(diameterMm, radiusMm)).toBe(true);
        expect(fastenerCovers(diameterMm + 1, radiusMm)).toBe(true);
        expect(fastenerCovers(diameterMm, radiusMm + 0.0002)).toBe(false);
      }),
    );
  });
});

describe('the holes one feature punches', () => {
  it('are a hole’s circle, a counterpart’s, or every hole of a row, and nothing else’s', () => {
    const resolved = evaluate(
      project(mark, hole('a'), hole('b', { source: mirrorOf('a') }), row('r')),
    ).parts[0]!;
    const by = (id: string) => {
      const entry = resolved.features.find((f) => f.feature.id === id);
      if (entry?.ok !== true) throw new Error(`${id} did not resolve`);
      return punchedBy(entry);
    };
    expect(by('mark')).toEqual([]);
    expect(by('a')).toEqual([{ centre: { x: 20, y: 30 }, radiusMm: 2 }]);
    expect(by('b')).toEqual([
      { centre: { x: expect.closeTo(80, 9), y: expect.closeTo(30, 9) }, radiusMm: 2 },
    ]);
    expect(by('r').map(({ centre }) => centre.x)).toEqual(
      [0, 25, 50, 75, 100].map((x) => expect.closeTo(x, 9)),
    );
  });
});

describe('the list to buy from', () => {
  it('counts a pair across a fold as one piece of its original’s type', () => {
    const fold: Feature = {
      ...base,
      id: 'fold',
      name: 'fold',
      kind: 'fold-line',
      direction: 'valley',
      source: {
        kind: 'path',
        path: PathOps.polyline(
          [
            { x: 60, y: -50 },
            { x: 60, y: 150 },
          ],
          false,
        ),
      },
    };
    // Its type changed after it was mirrored, as 1.8 let one side be.
    const drawn = hole('a', { hardwareType: 'stud' });
    const pair = hole('b', { source: mirrorOf('a', { kind: 'fold', foldId: 'fold' }) });
    expect(productionSummary(evaluate(project(outline, fold, drawn, pair))).hardware).toEqual([
      { name: null, hardwareType: 'stud', diameterMm: 4, holes: 2, pieces: 1 },
    ]);
  });
});

describe('what hardware may say', () => {
  it('is a name with something in it to read', () => {
    for (const name of ['', ' ', '\t\n', '\u0007', ' \u202e\u2066 ']) {
      expect(isHardwareName(name), JSON.stringify(name)).toBe(false);
    }
    for (const name of ['Line 24', ' x ', 'Snap\u0007', 'נט']) {
      expect(isHardwareName(name), name).toBe(true);
    }
  });

  it('and a width that is something once stored, within the limit', () => {
    const { NaN: none, POSITIVE_INFINITY: endless } = Number;
    for (const width of [
      -1,
      0,
      0.000_01,
      0.000_049,
      COORDINATE_LIMIT_MM + 0.000_01,
      none,
      endless,
    ]) {
      expect(isHardwareWidth(width), String(width)).toBe(false);
    }
    for (const width of [0.000_05, 0.0001, 14.3, COORDINATE_LIMIT_MM]) {
      expect(isHardwareWidth(width), String(width)).toBe(true);
    }
  });

  it('and still may once cleaned and quantised, so what is stored can be said again', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), fc.double({ noNaN: true }), (name, width) => {
        fc.pre(isHardwareName(name) || isHardwareWidth(width));
        if (isHardwareName(name)) expect(isHardwareName(cleanName(name))).toBe(true);
        if (isHardwareWidth(width)) expect(isHardwareWidth(quantise(width))).toBe(true);
      }),
    );
  });
});

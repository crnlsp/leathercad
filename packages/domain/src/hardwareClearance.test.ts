import {
  MatOps,
  PathOps,
  decomposeGlide,
  glideMatrix,
  uniformRadii,
  type Mat2x3,
  type Vec2,
} from '@leathercad/geometry';
import { quantise } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { acceptance } from './accepted.js';
import { diagnose } from './diagnose.js';
import { evaluate, type ResolvedFeature, type ResolvedPart } from './evaluate.js';
import {
  DEFAULT_SETTINGS,
  type Derivation,
  type Feature,
  type MirrorAxis,
  type Project,
  type Tooth,
} from './feature.js';
import { hardwareWidths } from './hardware.js';
import { MOST_HOLES_MET, hardwareHits, type HardwareHit } from './hardwareClearance.js';
import { materialOf } from './material.js';
import { problemKey } from './problems/index.js';
import { edgeClearance, validate } from './validate.js';

// ——— Builders ————————————————————————————————————————————————————————————

const base = (id: string) => ({ id, name: id, visible: true, locked: false });
const at = (x: number, y: number): Vec2 => ({ x, y });

const outline = (width = 100, height = 60): Feature => ({
  ...base('outline'),
  kind: 'cut-contour',
  role: 'outer',
  source: {
    kind: 'shape',
    shape: {
      type: 'rect',
      origin: at(0, 0),
      width,
      height,
      radii: uniformRadii(0),
      rotation: 0,
    },
  },
});

/** A stitch line `inset` in from the outline, all round. */
const inset = (mm: number): Feature => ({
  ...base('stitch'),
  kind: 'stitch-line',
  source: {
    kind: 'derived',
    sourceId: 'outline',
    op: { type: 'offset', distanceMm: mm, side: 'inward', run: { kind: 'whole' } },
  },
});

const line = (id: string, kind: 'stitch-line' | 'fold-line' | 'marking-line', ...points: Vec2[]) =>
  ({
    ...base(id),
    kind,
    source: { kind: 'path', path: PathOps.polyline(points, false) },
  }) as Feature;

const holes = (
  op: Partial<Extract<Derivation, { type: 'stitch-holes' }>> = {},
  id = 'holes',
  sourceId = 'stitch',
): Feature => ({
  ...base(id),
  kind: 'stitch-hole-set',
  source: {
    kind: 'derived',
    sourceId,
    op: {
      type: 'stitch-holes',
      pitchMm: 3.85,
      mode: 'fit-whole',
      corners: 'hole-at-corner',
      ...op,
    },
  },
});

const rivet = (id: string, centre: Vec2, diameterMm: number): Feature => ({
  ...base(id),
  kind: 'hardware-hole',
  hardwareType: 'rivet',
  source: { kind: 'shape', shape: { type: 'circle', centre, radius: diameterMm / 2 } },
});

const row = (id: string, sourceId: string, pitchMm: number, diameterMm: number): Feature => ({
  ...base(id),
  kind: 'hole-row',
  source: {
    kind: 'derived',
    sourceId,
    op: { type: 'hole-row', pitchMm, radiusMm: diameterMm / 2 },
  },
});

const mirrorOf = (source: Feature, id: string, axis: MirrorAxis): Feature =>
  ({
    ...source,
    ...base(id),
    source: { kind: 'derived', sourceId: source.id, op: { type: 'mirror', axis, glideMm: 0 } },
  }) as Feature;

function resolve(...features: Feature[]): ResolvedPart {
  const part = evaluate({
    id: 'p',
    name: 'p',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part', name: 'Flap', quantity: 1, features }],
  }).parts[0]!;
  for (const entry of part.features) expect(entry.ok, entry.feature.id).toBe(true);
  return part;
}

/** The same hole, or row, for hardware this wide (9.3a). */
const capped = (hole: Feature, widthMm: number): Feature =>
  ({ ...hole, fastener: { name: 'Snap', widthMm } }) as Feature;

const found = (part: ResolvedPart) =>
  hardwareHits(part, hardwareWidths(projectOf(part.part.features)));

/** Every hit, flat: which hole, what it meets, and where. */
const hitsOf = (part: ResolvedPart) =>
  [...found(part)].flatMap(([id, hits]) => hits.map((hit) => ({ id, ...hit })));

/** The same without the places, for comparing a part with itself turned. */
const namesOf = (part: ResolvedPart) =>
  hitsOf(part).map(({ id, with: what, other, points }) => [id, what, other, points.length]);

/** The same with whether it is the hole or the cap on it that hits. */
const saidOf = (part: ResolvedPart) =>
  hitsOf(part).map(({ id, by, with: what, other, points }) => [id, by, what, other, points.length]);

// ——— Stitching ———————————————————————————————————————————————————————————

/**
 * The audit's flap (H1): 100 × 60, stitched 3 mm in. Its bottom run is 94 mm
 * in 24 gaps of 3.9167 mm from x = 3, so the 13th hole is at x = 50.
 */
const flap = (...more: Feature[]) => resolve(outline(), inset(3), holes(), ...more);

describe('a punched hole and the stitching', () => {
  it('a rivet over the stitching names the holes it hits', () => {
    const hits = hitsOf(flap(rivet('rivet', at(50, 3.6), 4)));
    expect(hits).toEqual([
      {
        id: 'rivet',
        by: 'hole',
        with: 'stitch-holes',
        other: 'holes',
        points: [expect.anything()],
      },
    ]);
    expect(hits[0]!.points[0]!.x).toBeCloseTo(50, 9);
    expect(hits[0]!.points[0]!.y).toBeCloseTo(3, 9);
  });

  it('a wider one names all it hits, in the order they are sewn', () => {
    // 10 mm across at (50, 3): the holes 3.9167 mm either side are inside too.
    const [hit] = hitsOf(flap(rivet('rivet', at(50, 3), 10)));
    const xs = hit!.points.map((point) => point.x).sort((a, b) => a - b);
    [50 - 94 / 24, 50, 50 + 94 / 24].forEach((x, i) => expect(xs[i]).toBeCloseTo(x, 9));
    expect(xs).toHaveLength(3);
  });

  /** Ten gaps of exactly 3.85 mm, from (10, 30) to (48.5, 30). */
  const sewn = line('stitch', 'stitch-line', at(10, 30), at(48.5, 30));

  it('a hole between two stitches still cuts the thread', () => {
    const between = rivet('rivet', at(10 + 2.5 * 3.85, 30), 2);
    expect(hitsOf(resolve(outline(), sewn, holes(), between))).toEqual([
      { id: 'rivet', by: 'hole', with: 'stitch-line', other: 'stitch', points: [at(19.625, 30)] },
    ]);
  });

  it('a hole on a line with no holes yet is on the stitching', () => {
    const on = rivet('rivet', at(30, 31), 4);
    expect(hitsOf(resolve(outline(), sewn, on))).toMatchObject([
      { with: 'stitch-line', other: 'stitch' },
    ]);
  });

  it('a hole on the end of a line its offsets leave unsewn cuts no thread', () => {
    // The first hole is 10 mm along, at x = 20: the maker stopped short for the rivet.
    const short = holes({ startOffsetMm: 10 });
    const end = (x: number) => hitsOf(resolve(outline(), sewn, short, rivet('r', at(x, 30), 4)));
    expect(end(12)).toEqual([]);
    expect(end(17.9)).toEqual([]);
    expect(end(18.1)).toMatchObject([{ with: 'stitch-holes', other: 'holes' }]);
  });

  it('a hole beside the stitching, or touching it, is clear of it', () => {
    expect(hitsOf(flap(rivet('rivet', at(50, 12), 4)))).toEqual([]);
    expect(hitsOf(flap(rivet('rivet', at(50, 5), 4)))).toEqual([]);
    expect(hitsOf(flap(rivet('rivet', at(50, 4.99), 4)))).toMatchObject([{ with: 'stitch-holes' }]);
  });

  it('reads a stitch hole as its tooth where the iron is said', () => {
    // A 3 mm slit standing across the line reaches 1.5 mm from it; a 2 mm hole
    // centred 2.4 mm off cuts its tip, and one 2.6 mm off does not.
    const slit: Tooth = { kind: 'slit', lengthMm: 3, widthMm: 0.4, slantDeg: 90 };
    const round: Tooth = { kind: 'round', diameterMm: 3 };
    const with_ = (y: number, tooth?: Tooth) =>
      namesOf(
        resolve(
          outline(),
          sewn,
          holes(tooth === undefined ? {} : { tooth }),
          rivet('r', at(10 + 3.85, 30 + y), 2),
        ),
      );
    for (const tooth of [slit, round]) {
      expect(with_(2.4, tooth)).toEqual([['r', 'stitch-holes', 'holes', 1]]);
      expect(with_(2.6, tooth)).toEqual([]);
    }
    expect(with_(2.4)).toEqual([]);
    // Lying along the line the same slit is nowhere near.
    expect(with_(2.4, { ...slit, slantDeg: 0 })).toEqual([]);
  });

  it('a punch smaller than the tooth it falls inside hits it', () => {
    const slab: Tooth = { kind: 'slit', lengthMm: 3.8, widthMm: 3.8, slantDeg: 0 };
    const inside = rivet('r', at(10 + 3.85 + 0.6, 30), 0.5);
    expect(namesOf(resolve(outline(), sewn, holes({ tooth: slab }), inside))).toEqual([
      ['r', 'stitch-holes', 'holes', 1],
    ]);
  });

  it('names the mirrored line, not its holes, where a mirrored seam is cut between two', () => {
    const axis: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
    const set = holes();
    const across = [sewn, set, mirrorOf(sewn, 'stitch-2', axis), mirrorOf(set, 'holes-2', axis)];
    const between = rivet('r', at(100 - 19.625, 30), 2);
    expect(namesOf(resolve(outline(), ...across, between))).toEqual([
      ['r', 'stitch-line', 'stitch-2', 1],
    ]);
    // The holes mirrored without their line: the set is all there is to name.
    expect(namesOf(resolve(outline(), sewn, set, mirrorOf(set, 'holes-2', axis), between))).toEqual(
      [['r', 'stitch-line', 'holes-2', 1]],
    );
  });

  /** 1.5 mm holes along the seam 9.625 mm apart: at a stitch, between two, at one, between. */
  const alongSeam = [
    line('along', 'marking-line', at(10 + 3.85, 30), at(10 + 3.85 + 3 * 9.625, 30)),
    row('row', 'along', 9.625, 1.5),
  ];

  it('a row with a hole on a stitch and another between two marks them all, and is said once', () => {
    const [hit, ...more] = hitsOf(resolve(outline(), sewn, holes(), ...alongSeam));
    expect(more).toEqual([]);
    expect(hit).toMatchObject({ id: 'row', with: 'stitch-holes', other: 'holes' });
    const xs = (points: readonly Vec2[] | undefined) => points?.map(({ x }) => quantise(x));
    expect(xs(hit!.points)).toEqual([13.85, 33.1]);
    expect(xs(hit!.thread)).toEqual([23.475, 42.725]);
  });

  it('a row between the stitches of two hole sets on one line marks each hole once', () => {
    // Sewn from its start to x = 21.55, and from 33.1 to its end.
    const first = holes({ endOffsetMm: 26.95 }, 'first');
    const last = holes({ startOffsetMm: 23.1 }, 'last');
    const hits = hitsOf(
      resolve(
        outline(),
        sewn,
        first,
        last,
        line('along', 'marking-line', at(10 + 1.5 * 3.85, 30), at(10 + 8.5 * 3.85, 30)),
        row('row', 'along', 7 * 3.85, 1.5),
      ),
    );
    expect(hits).toMatchObject([{ with: 'stitch-line', other: 'stitch' }]);
    expect(hits[0]!.points.map(({ x }) => quantise(x))).toEqual([15.775, 42.725]);
  });

  it('two hole sets on one line say the holes, and not their line as well', () => {
    const coarse = holes({ pitchMm: 38.5 }, 'coarse');
    const r = rivet('r', at(10 + 3.85, 30), 2);
    expect(namesOf(resolve(outline(), sewn, holes(), coarse, r))).toEqual([
      ['r', 'stitch-holes', 'holes', 1],
    ]);
  });
});

// ——— Folds and other holes ———————————————————————————————————————————————

describe('a punched hole and a fold', () => {
  const fold = line('fold', 'fold-line', at(0, 30), at(100, 30));
  const with_ = (y: number) => hitsOf(resolve(outline(), fold, rivet('rivet', at(50, y), 4)));

  it('a hole centred on a fold is on it', () => {
    expect(with_(30)).toEqual([
      { id: 'rivet', by: 'hole', with: 'fold', other: 'fold', points: [at(50, 30)] },
    ]);
  });

  it('a hole that touches a fold is not on it, and one 0.01 mm nearer is', () => {
    expect(with_(32)).toEqual([]);
    expect(with_(31.99)).toHaveLength(1);
  });

  it('a row says which of its holes the fold goes through', () => {
    const along = line('along', 'marking-line', at(50, 10), at(50, 50));
    const hits = hitsOf(resolve(outline(), fold, along, row('row', 'along', 10, 4)));
    expect(hits).toMatchObject([{ id: 'row', with: 'fold', other: 'fold' }]);
    expect(hits[0]!.points).toHaveLength(1);
    expect(hits[0]!.points[0]!.y).toBeCloseTo(30, 9);
  });

  it('touching is not hitting, whatever the last digits of a distance are', () => {
    // Over it by a hundredth of EPS_LENGTH, as arithmetic leaves it, and by ten times it.
    expect(with_(32 - 1e-9)).toEqual([]);
    expect(with_(32 - 1e-6)).toHaveLength(1);
  });

  it('a marking line and an outline are neither', () => {
    const mark = line('mark', 'marking-line', at(0, 30), at(100, 30));
    expect(hitsOf(resolve(outline(), mark, rivet('rivet', at(50, 30), 4)))).toEqual([]);
  });
});

describe('two punched holes', () => {
  const pair = (apart: number) =>
    hitsOf(resolve(outline(), rivet('a', at(40, 30), 4), rivet('b', at(40 + apart, 30), 6)));

  it('two holes in one place are said once', () => {
    expect(pair(0)).toEqual([
      { id: 'b', by: 'hole', with: 'hole', other: 'a', points: [at(40, 30)] },
    ]);
  });

  it('meet when they are nearer than their two radii, and not when they touch', () => {
    expect(pair(4.99)).toMatchObject([{ id: 'b', with: 'hole', other: 'a' }]);
    expect(pair(5)).toEqual([]);
  });

  it('three in one place are each said against every one before', () => {
    const three = ['a', 'b', 'c'].map((id) => rivet(id, at(40, 30), 4));
    expect(namesOf(resolve(outline(), ...three))).toEqual([
      ['b', 'hole', 'a', 1],
      ['c', 'hole', 'a', 1],
      ['c', 'hole', 'b', 1],
    ]);
  });

  it('a row’s own neighbours are HOLES_OVERLAP’s, and another hole on it is said', () => {
    const along = line('along', 'marking-line', at(20, 30), at(80, 30));
    const slot = row('row', 'along', 2, 4);
    expect(hitsOf(resolve(outline(), along, slot))).toEqual([]);
    expect(namesOf(resolve(outline(), along, slot, rivet('r', at(20, 30), 1)))).toEqual([
      ['r', 'hole', 'row', 1],
    ]);
  });
});

// ——— The cap (9.23b) ————————————————————————————————————————————————————————

describe('the cap on a hole', () => {
  const fold = line('fold', 'fold-line', at(0, 30), at(100, 30));

  it('a cap over the stitches says cap, and a hole over them says hole, once each', () => {
    // 14.3 mm across at (50, 8): its rim is at y = 0.85, over the stitches at
    // y = 3 that are nearer x = 50 than √(7.15² − 5²) = 5.11 mm. A 4 mm hole
    // there stops 3 mm short of them.
    const at8 = flap(capped(rivet('snap', at(50, 8), 4), 14.3));
    expect(saidOf(at8)).toEqual([['snap', 'cap', 'stitch-holes', 'holes', 3]]);
    // Over them itself, it is the hole that is said, and the one stitch it cuts.
    const at36 = flap(capped(rivet('snap', at(50, 3.6), 4), 14.3));
    expect(saidOf(at36)).toEqual([['snap', 'hole', 'stitch-holes', 'holes', 1]]);
  });

  it('a hole on the thread silences its cap over the stitches either side: they are one line', () => {
    const sewn = line('stitch', 'stitch-line', at(10, 30), at(48.5, 30));
    const between = capped(rivet('snap', at(10 + 2.5 * 3.85, 30), 2), 9);
    expect(saidOf(resolve(outline(), sewn, holes(), between))).toEqual([
      ['snap', 'hole', 'stitch-line', 'stitch', 1],
    ]);
  });

  it('a cap on a fold its hole clears, touching it or 0.01 mm nearer', () => {
    const snap = (y: number, widthMm = 14.3) =>
      saidOf(resolve(outline(), fold, capped(rivet('snap', at(50, y), 4), widthMm)));
    expect(snap(35)).toEqual([['snap', 'cap', 'fold', 'fold', 1]]);
    expect(snap(37.15)).toEqual([]);
    expect(snap(37.14)).toHaveLength(1);
    expect(snap(31)).toEqual([['snap', 'hole', 'fold', 'fold', 1]]);
  });

  it('two caps that meet, and a cap over a hole with none, are said once on the later', () => {
    const [a, b] = [rivet('a', at(40, 30), 4), rivet('b', at(50, 30), 4)];
    const both = (first: Feature, second: Feature) => saidOf(resolve(outline(), first, second));
    const meet = [['b', 'cap', 'hole', 'a', 1]];
    expect(both(capped(a, 14.3), capped(b, 14.3))).toEqual(meet);
    // 10 mm apart: a cap reaches 7.15 mm and the bare hole beside it 2.
    expect(both(capped(a, 14.3), b)).toEqual([]);
    // 16.1 / 2 + 2 is over 10, whichever of the two has the cap.
    expect(both(capped(a, 16.1), b)).toEqual(meet);
    expect(both(a, capped(b, 16.1))).toEqual(meet);
    expect(both(capped(a, 16), b)).toEqual([]);
  });

  it('holes that cut as one are said as holes, whatever is on them', () => {
    const near = (x: number) => capped(rivet(`x${x}`, at(x, 30), 4), 9);
    expect(saidOf(resolve(outline(), near(40), near(43)))).toEqual([
      ['x43', 'hole', 'hole', 'x40', 1],
    ]);
  });

  it('a row’s caps are every one of its holes’', () => {
    // Holes at x = 20, 40, 60 and 80, 5 mm over the fold; the last is the snap's.
    const along = line('along', 'marking-line', at(20, 35), at(80, 35));
    const said = (widthMm: number) => {
      const studs = capped(row('row', 'along', 20, 4), widthMm);
      return hitsOf(resolve(outline(), fold, along, studs, rivet('snap', at(80, 42), 4)));
    };
    expect(said(9)).toEqual([]);
    const [onFold, meets, ...more] = said(11);
    expect(more).toEqual([]);
    expect(onFold).toMatchObject({ id: 'row', by: 'cap', with: 'fold', other: 'fold' });
    expect(onFold!.points.map(({ x }) => quantise(x))).toEqual([20, 40, 60, 80]);
    expect(meets).toMatchObject({ id: 'snap', by: 'cap', with: 'hole', other: 'row' });
  });

  it('a row across a fold says the hole on it, and the caps of the others that reach it', () => {
    // Holes at y = 10, 20, 30, 40 and 50, and the fold at 30.
    const along = line('along', 'marking-line', at(50, 10), at(50, 50));
    const said = (widthMm: number) =>
      hitsOf(resolve(outline(), fold, along, capped(row('row', 'along', 10, 4), widthMm))).map(
        ({ by, with: what, points }) => [by, what, points.map(({ y }) => quantise(y))],
      );
    expect(said(20)).toEqual([['hole', 'fold', [30]]]);
    expect(said(22)).toEqual([
      ['hole', 'fold', [30]],
      ['cap', 'fold', [20, 40]],
    ]);
  });

  it('a row with a hole on the end stitching says its other caps on the side stitching', () => {
    // A 200 × 20 strap, and 4 mm holes 20 mm apart down its middle from x = 3.5:
    // the sides are sewn 7 mm from them, the far end 13.5 mm from the last.
    const along = line('along', 'marking-line', at(3.5, 10), at(183.5, 10));
    const strap = (...fastener: number[]) => {
      const studs = row('row', 'along', 20, 4);
      const [widthMm] = fastener;
      return hitsOf(
        resolve(
          outline(200, 20),
          inset(3),
          holes(),
          along,
          widthMm === undefined ? studs : capped(studs, widthMm),
        ),
      );
    };
    const [onEnd, ...more] = strap();
    expect(more).toEqual([]);
    expect(onEnd).toMatchObject({ by: 'hole', with: 'stitch-holes', points: [{ x: 3 }] });
    expect(strap(13.9)).toEqual([onEnd]);

    const [first, second, ...others] = strap(14.3);
    expect(others).toEqual([]);
    expect(first).toEqual(onEnd);
    expect(second).toMatchObject({ by: 'cap', other: 'holes' });
    const xs = [...second!.points, ...(second!.thread ?? [])].map(({ x }) => x);
    // None of the first hole's own cap's, which is over the end stitching with it.
    expect(Math.min(...xs)).toBeGreaterThan(20);
    expect(Math.max(...xs)).toBeGreaterThan(180);
  });

  it('two rows that meet at one hole say the caps that meet further along', () => {
    // 3 mm apart where they start, 7 at the second holes and 11 at the third.
    const low = line('low', 'marking-line', at(20, 20), at(40, 20));
    const high = line('high', 'marking-line', at(20, 23), at(40, 31));
    const step = Math.hypot(10, 4);
    const rows = (widthMm: number) =>
      hitsOf(
        resolve(
          outline(),
          low,
          high,
          capped(row('a', 'low', 10, 4), widthMm),
          capped(row('b', 'high', step, 4), widthMm),
        ),
      ).map(({ id, by, other, points }) => [id, by, other, points.map(({ x }) => quantise(x))]);
    expect(rows(6)).toEqual([['b', 'hole', 'a', [20]]]);
    expect(rows(9)).toEqual([
      ['b', 'hole', 'a', [20]],
      ['b', 'cap', 'a', [30]],
    ]);
  });

  it('a mirrored hole has its original’s cap, and one of its own is not read', () => {
    const across: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
    const upright = line('fold', 'fold-line', at(75, 0), at(75, 60));
    const pair = (a: Feature, b: Feature) => saidOf(resolve(outline(), upright, a, b));
    const bare = rivet('a', at(20, 30), 4);
    const onB = [['b', 'cap', 'fold', 'fold', 1]];
    // At x = 80, 5 mm from the fold.
    expect(pair(capped(bare, 14.3), mirrorOf(bare, 'b', across))).toEqual(onB);
    expect(pair(bare, capped(mirrorOf(bare, 'b', across), 14.3))).toEqual([]);
  });

  it('a cap narrower than its hole, as a file may say, hides nothing the hole hits', () => {
    const [a, b] = [rivet('a', at(40, 30), 8), rivet('b', at(47, 30), 8)];
    const small = saidOf(resolve(outline(), capped(a, 3), capped(b, 3)));
    expect(small).toEqual([['b', 'hole', 'hole', 'a', 1]]);
  });
});

// ——— Properties ——————————————————————————————————————————————————————————

const coord = (min: number, max: number) => fc.double({ min, max, noNaN: true }).map(quantise);
const arbRivets = fc.array(
  fc.record({ x: coord(-5, 105), y: coord(-5, 65), diameter: coord(0.5, 15) }),
  { minLength: 1, maxLength: 6 },
);
const arbTooth: fc.Arbitrary<Tooth | undefined> = fc.constantFrom<(Tooth | undefined)[]>(
  undefined,
  { kind: 'round', diameterMm: 1.2 },
  { kind: 'slit', lengthMm: 1.925, widthMm: 0.4, slantDeg: 45 },
);

/** The flap with a fold, a row and these rivets on it. */
const busy = (rivets: readonly { x: number; y: number; diameter: number }[], tooth?: Tooth) =>
  flapWith(
    holes(tooth === undefined ? {} : { tooth }),
    line('fold', 'fold-line', at(20, 0), at(45, 60)),
    line('along', 'marking-line', at(60, 20), at(90, 40)),
    row('row', 'along', 9, 4),
    ...rivets.map(({ x, y, diameter }, i) => rivet(`r${i}`, at(x, y), diameter)),
  );
const flapWith = (...features: Feature[]) => resolve(outline(), inset(3), ...features);

/** Every punched feature of the busy flap: these rivets and the row. */
const punchedIn = (rivets: readonly unknown[]) => [...rivets.map((_, i) => `r${i}`), 'row'];

/** The busy flap, its rivets and its row all for hardware as wide as `caps` says. */
const busyWithCaps = (
  rivets: readonly { x: number; y: number; diameter: number }[],
  caps: readonly (number | null)[],
  tooth?: Tooth,
) => {
  const ids = punchedIn(rivets);
  return resolve(
    ...busy(rivets, tooth).part.features.map((feature) => {
      const widthMm = caps[ids.indexOf(feature.id)] ?? null;
      return widthMm === null ? feature : capped(feature, widthMm);
    }),
  );
};
const arbCaps = fc.array(fc.option(coord(1, 30)), { minLength: 7, maxLength: 7 });

/** A resolved part seen through `m`. A mirrored slit leans the other way. */
function through(part: ResolvedPart, m: Mat2x3, mirrored: boolean): ResolvedPart {
  const lean = (tooth: Tooth): Tooth =>
    mirrored && tooth.kind === 'slit' ? { ...tooth, slantDeg: -tooth.slantDeg } : tooth;
  const features = part.features.map((entry): ResolvedFeature => {
    if (!entry.ok) return entry;
    const path = PathOps.transform(entry.path, m);
    if (entry.holes === undefined) return { ...entry, path };
    const { tooth } = entry.holes;
    const placed = entry.holes.holes.map((hole) => ({
      ...hole,
      point: MatOps.apply(m, hole.point),
      tangent: MatOps.applyDirection(m, hole.tangent),
    }));
    const turned = {
      ...entry.holes,
      holes: placed,
      ...(tooth === undefined ? {} : { tooth: lean(tooth) }),
    };
    return { ...entry, path, holes: turned };
  });
  return { ...part, features };
}

describe('properties', () => {
  it('turning or mirroring the whole part changes no hit', () => {
    fc.assert(
      fc.property(
        arbRivets,
        arbCaps,
        arbTooth,
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.boolean(),
        (rivets, caps, tooth, angle, mirrored) => {
          const part = busyWithCaps(rivets, caps, tooth);
          const turn = MatOps.fromRotationAround(at(37, -12), angle);
          const m = mirrored ? MatOps.compose(MatOps.fromScale(-1, 1), turn) : turn;
          expect(saidOf(through(part, m, mirrored))).toEqual(saidOf(part));
        },
      ),
    );
  });

  it('a cap hits what a hole punched as wide would, but what its own hole hits already', () => {
    fc.assert(
      fc.property(arbRivets, arbCaps, arbTooth, (rivets, caps, tooth) => {
        const ids = punchedIn(rivets);
        const widthOf = (id: string, own: number) => Math.max(own, caps[ids.indexOf(id)] ?? own);
        // The holes themselves, and holes as wide as their caps.
        const cut = hitsOf(busy(rivets, tooth));
        const wide = hitsOf(
          resolve(
            ...busy(rivets, tooth).part.features.map((feature) => {
              if (feature.id === 'row') return row('row', 'along', 9, widthOf('row', 4));
              const i = ids.indexOf(feature.id);
              const { x, y, diameter } = rivets[i] ?? { x: 0, y: 0, diameter: 0 };
              return i < 0 ? feature : rivet(feature.id, at(x, y), widthOf(feature.id, diameter));
            }),
          ),
        );
        // The stitch line and the set along it are one thing to hit.
        const thing = ({ id, other }: { id: string; other: string }) =>
          `${id} ${other === 'holes' ? 'stitch' : other}`;
        const byHole = new Set(cut.map(thing));
        const expected = [
          ...cut,
          ...wide.filter((hit) => !byHole.has(thing(hit))).map((hit) => ({ ...hit, by: 'cap' })),
        ];
        const inOrder = (hits: readonly (HardwareHit | object)[]) =>
          hits.map((hit) => JSON.stringify(hit)).sort();
        // Of a row that hits a thing itself, its other holes' caps are said as
        // well: the property after this one's.
        const said = hitsOf(busyWithCaps(rivets, caps, tooth)).filter(
          (hit) => !(hit.id === 'row' && hit.by === 'cap' && byHole.has(thing(hit))),
        );
        expect(inOrder(said)).toEqual(inOrder(expected));
      }),
    );
  });

  it('a row says of each thing what its holes would, each a hole with a cap of its own', () => {
    const anywhere = fc.record({ x: coord(5, 95), y: coord(5, 55) });
    fc.assert(
      fc.property(
        fc.tuple(anywhere, anywhere),
        coord(1, 6),
        coord(6, 24),
        arbTooth,
        ([from, to], diameter, widthMm, tooth) => {
          fc.pre(Math.hypot(to.x - from.x, to.y - from.y) > 9);
          const things = [
            holes(tooth === undefined ? {} : { tooth }),
            line('fold', 'fold-line', at(20, 0), at(45, 60)),
            capped(rivet('snap', at(60, 30), 4), 14.3),
          ];
          const along = line('along', 'marking-line', from, to);
          const studs = capped(row('row', 'along', 9, diameter), widthMm);
          const whole = flapWith(...things, along, studs);
          const entry = whole.features.at(-1)!;
          const centres = entry.ok ? entry.holes!.holes.map(({ point }) => point) : [];

          // What each hits alone, by the thing: the stitch line and its set are one.
          const alone = centres.map((centre) =>
            hitsOf(flapWith(...things, capped(rivet('row', centre, diameter), widthMm))),
          );
          const summed = (hits: readonly { by: string; other: string }[]) =>
            new Set(hits.map(({ by, other }) => `${by} ${other === 'holes' ? 'stitch' : other}`));
          expect(summed(hitsOf(whole))).toEqual(summed(alone.flat()));

          // And marks the holes on the fold that are, by the hole or by the cap.
          for (const by of ['hole', 'cap']) {
            const onFold = hitsOf(whole).find((hit) => hit.by === by && hit.with === 'fold');
            expect(onFold?.points ?? []).toEqual(
              centres.filter((_, i) =>
                alone[i]!.some((hit) => hit.by === by && hit.with === 'fold'),
              ),
            );
          }
        },
      ),
    );
  });

  it('a hole further from everything than its radius has no hits', () => {
    fc.assert(
      fc.property(arbRivets, ([first]) => {
        const { x, y, diameter } = first!;
        const part = busy([{ x, y, diameter }]);
        const nearest = Math.min(
          ...part.features.flatMap((entry) => {
            if (!entry.ok || entry.feature.id === 'r0') return [];
            if (entry.holes?.radiusMm !== undefined) {
              const { radiusMm } = entry.holes;
              return entry.holes.holes.map(
                ({ point }) => Math.hypot(point.x - x, point.y - y) - radiusMm,
              );
            }
            return ['stitch-line', 'fold-line'].includes(entry.feature.kind)
              ? [PathOps.distanceToPath(entry.path, at(x, y))]
              : [];
          }),
        );
        // Both ways: the stitch line is sewn all round, so what is nearer is hit.
        fc.pre(Math.abs(nearest - diameter / 2) > 1e-6);
        expect(hitsOf(part).some(({ id }) => id === 'r0')).toBe(nearest < diameter / 2);
      }),
    );
  });

  it('names exactly the stitch holes inside the rim, however the set is searched', () => {
    fc.assert(
      fc.property(arbRivets, (rivets) => {
        const part = busy(rivets);
        const set = part.features.find((entry) => entry.feature.id === 'holes');
        const all = set?.ok === true ? set.holes!.holes : [];
        rivets.forEach(({ x, y, diameter }, i) => {
          const inside = all
            .map(({ point }) => point)
            .filter((point) => Math.hypot(point.x - x, point.y - y) < diameter / 2 - 1e-7);
          const said = hitsOf(part).find(
            ({ id, with: w }) => id === `r${i}` && w === 'stitch-holes',
          );
          expect(said?.points ?? []).toEqual(inside);
        });
      }),
    );
  });
});

describe('a heap of holes in one spot, as a damaged file can hold', () => {
  const heap = (count: number) =>
    resolve(outline(), ...Array.from({ length: count }, (_, i) => rivet(`r${i}`, at(50, 30), 4)));
  const saidBy = (part: ResolvedPart, id: string) =>
    hitsOf(part).filter((hit) => hit.id === id).length;

  it('says every other hole one meets, up to the most a design could mean', () => {
    const part = heap(MOST_HOLES_MET + 10);
    expect(saidBy(part, 'r1')).toBe(1);
    expect(saidBy(part, `r${MOST_HOLES_MET}`)).toBe(MOST_HOLES_MET);
    expect(saidBy(part, `r${MOST_HOLES_MET + 9}`)).toBe(MOST_HOLES_MET);
  });

  it('counts what a cap reaches apart, so it hides no hole cut as one with another', () => {
    // Forty 1.5 mm holes under one 45 mm cap, whose own hole cuts into the last of them.
    const small = Array.from({ length: 39 }, (_, i) =>
      rivet(`r${i}`, at(41 + 3 * (i % 7), 36 + 3 * Math.floor(i / 7)), 1.5),
    );
    const under = [...small, rivet('last', at(50, 30), 1.5)];
    const snap = capped(rivet('snap', at(50, 32), 4), 45);
    const said = saidOf(resolve(outline(), ...under, snap));
    expect(said.filter(([, by]) => by === 'hole')).toEqual([['snap', 'hole', 'hole', 'last', 1]]);
    expect(said.filter(([, by]) => by === 'cap')).toHaveLength(MOST_HOLES_MET);
  });

  it('and Problems opens with thousands of them, one list as long as the heap', () => {
    const { part } = heap(3000);
    const project = { id: 'p', name: 'p', settings: DEFAULT_SETTINGS, parts: [part] };
    const met = diagnose(project).filter((d) => d.problem.code === 'HARDWARE_HOLES_MEET');
    expect(met.length).toBeGreaterThan(2999);
    expect(met.length).toBeLessThanOrEqual(3000 * MOST_HOLES_MET);
  });
});

describe('what is kept', () => {
  it('is found again when only the width of the hardware changes, a mirrored hole’s too', () => {
    const drawn = line('fold', 'fold-line', at(75, 0), at(75, 60));
    const hole = rivet('a', at(20, 30), 4);
    const across: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
    const counterpart = mirrorOf(hole, 'b', across);
    const said = (widthMm: number) =>
      saidOf(resolve(drawn, counterpart, capped(hole, widthMm))).length;
    expect([said(14.3), said(9), said(14.3)]).toEqual([1, 0, 1]);
  });

  it('is asked again of the very same geometry at another width', () => {
    const drawn = line('fold', 'fold-line', at(25, 0), at(25, 60));
    const part = resolve(drawn, rivet('a', at(20, 30), 4));
    const hitsAt = (widthMm: number | undefined) => hardwareHits(part, () => widthMm).size;
    expect([14.3, 9, undefined, 14.3].map(hitsAt)).toEqual([1, 0, 0, 1]);
  });

  it('a part with no hardware has no hits', () => {
    expect(found(flap()).size).toBe(0);
    expect(found(resolve()).size).toBe(0);
  });

  it('is the same answer, not found again, while the geometry is the same (PERF-005)', () => {
    const part = flap(rivet('rivet', at(50, 3.6), 4));
    const renamed = { ...part, part: { ...part.part, name: 'Renamed' } };
    expect(found(renamed)).toBe(found(part));
  });

  it('is found again when only the iron’s pitch changes, on the same line and rivet', () => {
    const drawn = [
      line('stitch', 'stitch-line', at(10, 30), at(50, 30)),
      rivet('r', at(30, 30), 9),
    ];
    const cutBy = (pitchMm: number) =>
      hitsOf(resolve(...drawn, holes({ pitchMm })))[0]!.points.length;
    expect([cutBy(4), cutBy(2), cutBy(4)]).toEqual([3, 5, 3]);
  });

  it('is found again when the same shapes are another feature’s', () => {
    const part = resolve(
      line('fold', 'fold-line', at(20, 0), at(20, 60)),
      rivet('r', at(20, 30), 4),
    );
    const renumbered = {
      ...part,
      features: part.features.map((entry) => ({
        ...entry,
        feature: { ...entry.feature, id: `${entry.feature.id}-2` },
      })),
    } as ResolvedPart;
    expect(namesOf(part)).toEqual([['r', 'fold', 'fold', 1]]);
    expect(namesOf(renumbered)).toEqual([['r-2', 'fold', 'fold-2', 1]]);
  });
});

// ——— As problems —————————————————————————————————————————————————————————

const projectOf = (features: readonly Feature[], rest: Partial<Project> = {}): Project => ({
  id: 'p',
  name: 'p',
  settings: DEFAULT_SETTINGS,
  parts: [{ id: 'part', name: 'Flap', quantity: 1, features }],
  ...rest,
});

describe('what Problems says of them (9.23a)', () => {
  const fold = line('fold', 'fold-line', at(20, 0), at(20, 60));
  /**
   * Stitched 8 mm in: along the bottom 84 mm in 22 gaps, so a hole is at x = 50.
   * A rivet on the fold, one over the stitching, one twice, and one between two stitches.
   */
  const features = [
    outline(),
    inset(8),
    holes(),
    fold,
    rivet('folded', at(20, 30), 4),
    rivet('sewn', at(50, 8), 10),
    rivet('twice', at(70, 30), 4),
    rivet('again', at(70, 30), 4),
    rivet('thread', at(50 + 84 / 44, 52), 2),
  ].map((feature) => ({ ...feature, name: `My ${feature.id}` }) as Feature);
  const about = (id: string) => ({ featureId: id, featureName: `My ${id}` });

  it('says each once, as a warning on the hole, with what it hits', () => {
    expect(
      diagnose(projectOf(features)).map(({ problem, severity, featureId, related }) => ({
        ...problem,
        severity,
        featureId,
        related,
      })),
    ).toEqual([
      {
        code: 'HARDWARE_ON_FOLD',
        facts: { ...about('folded'), by: 'hole', foldId: 'fold', foldName: 'My fold' },
        severity: 'warning',
        featureId: 'folded',
        related: ['fold'],
      },
      {
        code: 'HARDWARE_OVER_STITCHING',
        facts: {
          ...about('sewn'),
          by: 'hole',
          stitchingId: 'holes',
          stitchingName: 'My holes',
          holes: 3,
        },
        severity: 'warning',
        featureId: 'sewn',
        related: ['holes'],
      },
      {
        code: 'HARDWARE_HOLES_MEET',
        facts: { ...about('again'), by: 'hole', otherId: 'twice', otherName: 'My twice' },
        severity: 'warning',
        featureId: 'again',
        related: ['twice'],
      },
      {
        code: 'HARDWARE_OVER_STITCHING',
        facts: {
          ...about('thread'),
          by: 'hole',
          stitchingId: 'stitch',
          stitchingName: 'My stitch',
          holes: 0,
        },
        severity: 'warning',
        featureId: 'thread',
        related: ['stitch'],
      },
    ]);
  });

  it('marks every hole of a row that is on the stitching, and counts the stitch holes', () => {
    const along = line('along', 'marking-line', at(50, 8), at(50 + 1.5 * (84 / 22), 8));
    const onSeam = row('row', 'along', 1.5 * (84 / 22), 1.5);
    const [said, ...more] = diagnose(projectOf([outline(), inset(8), holes(), along, onSeam]));
    expect(more).toEqual([]);
    expect(said).toMatchObject({
      problem: { code: 'HARDWARE_OVER_STITCHING', facts: { stitchingId: 'holes', holes: 1 } },
      location: { kind: 'points', points: [expect.anything(), expect.anything()] },
    });
  });

  it('tells apart two things one hole hits', () => {
    const second = line('fold-2', 'fold-line', at(0, 30), at(100, 30));
    const keys = diagnose(projectOf([outline(), fold, second, rivet('r', at(20, 30), 4)])).map(
      (d) => problemKey(d.problem),
    );
    expect(keys).toEqual(['HARDWARE_ON_FOLD:r:fold', 'HARDWARE_ON_FOLD:r:fold-2']);
  });

  it('tells a row’s hole on a thing from its caps on it, whose keys alone say so (9.23b)', () => {
    const along = line('along', 'marking-line', at(20, 30), at(20, 40));
    const level = line('fold', 'fold-line', at(0, 30), at(100, 30));
    const keys = diagnose(
      projectOf([outline(), level, along, capped(row('row', 'along', 10, 4), 22)]),
    ).map((d) => problemKey(d.problem));
    expect(keys).toEqual(['HARDWARE_ON_FOLD:row:fold', 'HARDWARE_ON_FOLD:row:fold:cap']);
  });
});

describe('a cap over an edge of the leather (9.23b)', () => {
  /** What is said of these on a plain 100 × 60 piece, with how far a cap passes an edge. */
  const saidOn = (...features: Feature[]) =>
    diagnose(projectOf([outline(), ...features])).map(({ problem: p, featureId, location }) => ({
      code: p.code,
      on: featureId,
      ...(p.code === 'HARDWARE_OVERHANGS' ? { by: p.facts.overhangMm } : {}),
      at: location?.kind === 'points' ? location.points : [],
    }));
  const over = (on: string, by: number, ...points: Vec2[]) => ({
    code: 'HARDWARE_OVERHANGS',
    on,
    by: expect.closeTo(by, 9) as number,
    at: points,
  });
  const snap = (x: number, y: number, widthMm = 14.3) =>
    capped(rivet('snap', at(x, y), 4), widthMm);

  it('a snap whose hole passes can still hang over', () => {
    // The audit's (H4): its hole's rim is 1.6 mm in, and its cap 7.15 − 3.6 mm out.
    expect(saidOn(snap(50, 3.6))).toEqual([over('snap', 3.55, at(50, 3.6))]);
    expect(saidOn(rivet('snap', at(50, 3.6), 4))).toEqual([]);
  });

  it('level with the edge is not over it, and 0.01 mm nearer is', () => {
    expect(saidOn(snap(50, 7.15))).toEqual([]);
    // Half a storage step over, which no position could take off: as for a rim (Q33).
    expect(saidOn(snap(50, 7.15, 14.3001))).toEqual([]);
    expect(saidOn(snap(50, 7.14))).toEqual([over('snap', 0.01, at(50, 7.14))]);
  });

  it('a cut-out’s edge is one too', () => {
    const slot: Feature = {
      ...outline(),
      ...base('slot'),
      role: 'inner',
      source: { kind: 'shape', shape: { type: 'circle', centre: at(50, 30), radius: 5 } },
    } as Feature;
    expect(saidOn(slot, snap(60, 30))).toEqual([over('snap', 2.15, at(60, 30))]);
    expect(saidOn(slot, snap(63, 30))).toEqual([]);
  });

  it('is not said of a hole whose own rim crosses the edge (Q33)', () => {
    expect(saidOn(snap(50, 1))).toEqual([{ code: 'OUTSIDE_PART', on: 'snap', at: [at(50, 1)] }]);
    expect(saidOn(snap(50, -3))).toEqual([{ code: 'OUTSIDE_PART', on: 'snap', at: [at(50, -3)] }]);
  });

  it('nor of a row with a hole over the edge, whose error is what to say of it', () => {
    const along = line('along', 'marking-line', at(20, 1), at(80, 7));
    // Holes at y = 1, 4 and 7: the first is over the edge, and the caps of all three.
    const three = capped(row('row', 'along', 31, 4), 14.3);
    const said = saidOn(along, three);
    expect(said.map(({ code, at: points }) => [code, points.length])).toEqual([
      ['OUTSIDE_PART', 1],
    ]);
    // And so for the board, which reads the same judgement while they move.
    const part = resolve(outline(), along, three);
    const entry = part.features[2]!;
    expect(entry.ok && edgeClearance(entry, materialOf(part), 14.3)).toMatchObject({
      off: [expect.anything()],
      overhanging: [],
      overhangMm: 0,
    });
  });

  it('is found again of the very same geometry when an original’s width changes', () => {
    const axis: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
    const sized = (widthMm: number) => {
      const hole = capped(rivet('snap', at(20, 3.6), 4), widthMm);
      return projectOf([outline(), hole, mirrorOf(rivet('snap', at(20, 3.6), 4), 'b', axis)]);
    };
    const resolved = evaluate(sized(14.3));
    const onMirrored = (widthMm: number) =>
      validate({ ...resolved, project: sized(widthMm) })
        .filter((d) => d.featureId === 'b')
        .map((d) => d.problem.code);
    expect([14.3, 7, 14.3].map(onMirrored)).toEqual([
      ['HARDWARE_OVERHANGS'],
      [],
      ['HARDWARE_OVERHANGS'],
    ]);
  });

  it('is said beside a hole too near the edge: moving the hole off it leaves the cap over', () => {
    expect(saidOn(snap(50, 3))).toEqual([
      { code: 'HOLE_TOO_CLOSE_TO_EDGE', on: 'snap', at: [at(50, 3)] },
      over('snap', 4.15, at(50, 3)),
    ]);
  });

  it('says the farthest of a row, and marks every hole whose cap is over', () => {
    const along = line('along', 'marking-line', at(20, 3.6), at(80, 9.6));
    const said = saidOn(along, capped(row('row', 'along', 31, 4), 14.3));
    // Holes at y = 3.6, 6.6 and 9.6: the last has room.
    expect(said).toEqual([over('row', 3.55, ...said[0]!.at)]);
    expect(said[0]!.at.map(({ y }) => quantise(y))).toEqual([3.6, 6.6]);
  });

  it('a mirrored hole hangs over by its original’s cap, on another piece as on its own', () => {
    const axis: MirrorAxis = { kind: 'line', origin: at(0, 0), angleRad: Math.PI / 2 };
    const own = [outline(), snap(50, 3.6)];
    const across = own.map((feature) => mirrorOf(feature, `${feature.id}-2`, axis));
    const pieces = (widthMm: number): Project => {
      const piece = { name: 'Piece', quantity: 1 };
      const left = [outline(), snap(50, 3.6, widthMm)];
      return projectOf([], {
        parts: [
          { ...piece, id: 'left', features: left },
          { ...piece, id: 'right', features: across },
        ],
      });
    };
    const overhangs = (project: Project) =>
      diagnose(project).map(({ problem: p, featureId }) => [
        featureId,
        p.code === 'HARDWARE_OVERHANGS' ? quantise(p.facts.overhangMm) : p.code,
      ]);
    expect(overhangs(pieces(14.3))).toEqual([
      ['snap', 3.55],
      ['snap-2', 3.55],
    ]);
    // Found again when only the original's width changes: the mirror is the same object.
    expect(overhangs(pieces(9))).toEqual([
      ['snap', 0.9],
      ['snap-2', 0.9],
    ]);
    expect(overhangs(pieces(7))).toEqual([]);
  });

  it('is as far as the cap passes the nearest side, wherever the hole is', () => {
    fc.assert(
      fc.property(coord(0, 100), coord(0, 60), coord(1, 8), coord(1, 40), (x, y, hole, widthMm) => {
        const edgeMm = Math.min(x, 100 - x, y, 60 - y);
        const overMm = widthMm / 2 - edgeMm;
        // Not where a hundredth of a quantum decides it: that is the test above's.
        fc.pre([overMm, hole / 2 - edgeMm].every((mm) => Math.abs(mm) > 2e-4));
        const said = saidOn(capped(rivet('r', at(x, y), hole), widthMm)).filter(
          ({ code }) => code === 'HARDWARE_OVERHANGS',
        );
        expect(said).toEqual(overMm > 0 && hole / 2 < edgeMm ? [over('r', overMm, at(x, y))] : []);
      }),
    );
  });

  it('is said exactly when a hole as wide as the cap would be off the leather', () => {
    // On a rounded piece with a cut-out, where no side is straight.
    const plain = outline();
    const rounded = {
      ...plain,
      source: {
        kind: 'shape',
        shape: {
          type: 'rect',
          origin: at(0, 0),
          width: 100,
          height: 60,
          radii: uniformRadii(20),
          rotation: 0,
        },
      },
    } as Feature;
    const slot = {
      ...rivet('slot', at(60, 30), 24),
      kind: 'cut-contour',
      role: 'inner',
    } as Feature;
    const codes = (hole: Feature) =>
      diagnose(projectOf([rounded, slot, hole])).map((d) => d.problem.code);
    fc.assert(
      fc.property(coord(0, 100), coord(0, 60), coord(0.5, 6), coord(6, 30), (x, y, hole, cap) => {
        const own = codes(rivet('r', at(x, y), hole));
        const wide = codes(rivet('r', at(x, y), cap));
        const said = codes(capped(rivet('r', at(x, y), hole), cap));
        expect(said.includes('HARDWARE_OVERHANGS')).toBe(
          wide.includes('OUTSIDE_PART') && !own.includes('OUTSIDE_PART'),
        );
        expect(said.filter((code) => code !== 'HARDWARE_OVERHANGS')).toEqual(own);
      }),
    );
  });
});

describe('accepting one (9.16)', () => {
  const fold = (x: number) => line('fold', 'fold-line', at(x, 0), at(x, 60));
  /** Accepted in `before`, is every such warning still accepted in `after`? */
  const stillAccepted = (before: Project, after: Project): boolean => {
    const acceptedWarnings = diagnose(before).map((d) => acceptance(before, d));
    expect(acceptedWarnings.length).toBeGreaterThan(0);
    const found = diagnose({ ...after, acceptedWarnings });
    expect(found.length).toBeGreaterThan(0);
    return found.every((d) => d.accepted === true);
  };
  const on = (...features: Feature[]) => projectOf([outline(), ...features]);

  it('stays accepted when the piece is made wider, and when something else moves', () => {
    const [f, r] = [fold(20), rivet('r', at(20, 30), 4)];
    const before = on(f, r, rivet('other', at(60, 30), 4));
    expect(stillAccepted(before, projectOf([outline(140), f, r]))).toBe(true);
    expect(stillAccepted(before, on(f, r, rivet('other', at(70, 40), 4)))).toBe(true);
  });

  it('stays accepted when the whole piece moves', () => {
    const [a, b] = [rivet('a', at(40, 30), 4), rivet('b', at(43, 30), 4)];
    const moved = [rivet('a', at(47, 21), 4), rivet('b', at(50, 21), 4)];
    expect(stillAccepted(on(a, b), on(...moved))).toBe(true);
  });

  it('is said again when either moves against the other, or grows', () => {
    const before = on(fold(20), rivet('r', at(20, 30), 4));
    expect(stillAccepted(before, on(fold(21), rivet('r', at(20, 30), 4)))).toBe(false);
    expect(stillAccepted(before, on(fold(20), rivet('r', at(19, 30), 4)))).toBe(false);
    expect(stillAccepted(before, on(fold(20), rivet('r', at(20, 30), 5)))).toBe(false);
  });

  it('a cap’s is said again when the hardware is another width, and a hole’s is not', () => {
    // A hole on the fold itself; and one 5 mm from it, where only its cap reaches.
    const cut = (widthMm?: number) => {
      const hole = rivet('r', at(20, 30), 4);
      return on(fold(20), widthMm === undefined ? hole : capped(hole, widthMm));
    };
    expect(stillAccepted(cut(), cut(14.3))).toBe(true);
    expect(stillAccepted(cut(14.3), cut(9))).toBe(true);

    const named = (widthMm: number, name: string): Feature => ({
      ...(rivet('r', at(20, 30), 4) as Extract<Feature, { kind: 'hardware-hole' }>),
      fastener: { name, widthMm },
    });
    const capOn = (widthMm: number, name = 'Snap') => on(fold(25), named(widthMm, name));
    expect(stillAccepted(capOn(14.3), capOn(14.3, 'Line 24 snap'))).toBe(true);
    expect(stillAccepted(capOn(14.3), capOn(12))).toBe(false);
    expect(stillAccepted(capOn(14.3), capOn(15))).toBe(false);
  });

  it('a row’s hole accepted before its hardware is said does not accept its other caps', () => {
    const along = line('along', 'marking-line', at(20, 30), at(20, 40));
    const level = line('fold', 'fold-line', at(0, 30), at(100, 30));
    const studs = row('row', 'along', 10, 4);
    const before = on(level, along, studs);
    const acceptedWarnings = diagnose(before).map((d) => acceptance(before, d));
    // The key 9.23a gave it, so what a file has already is still what is accepted.
    expect(acceptedWarnings.map((entry) => entry.problemKey)).toEqual([
      'HARDWARE_ON_FOLD:row:fold',
    ]);
    const after = diagnose({ ...on(level, along, capped(studs, 22)), acceptedWarnings });
    expect(after.map(({ problem: p, accepted }) => [problemKey(p), accepted === true])).toEqual([
      ['HARDWARE_ON_FOLD:row:fold', true],
      ['HARDWARE_ON_FOLD:row:fold:cap', false],
    ]);
  });

  it('either cap of two that meet, and an original’s, bring it back', () => {
    const [a, b] = [rivet('a', at(40, 30), 4), rivet('b', at(50, 30), 4)];
    const two = (ofA: number, ofB: number) => on(capped(a, ofA), capped(b, ofB));
    expect(stillAccepted(two(14.3, 14.3), two(14.3, 14.3))).toBe(true);
    expect(stillAccepted(two(14.3, 14.3), two(12, 14.3))).toBe(false);
    expect(stillAccepted(two(14.3, 14.3), two(14.3, 12))).toBe(false);

    const across: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
    const pair = (widthMm: number) => on(fold(66), capped(a, widthMm), mirrorOf(a, 'a-2', across));
    expect(acceptedOn('a-2', pair(14.3), pair(14.3))).toBe(true);
    expect(acceptedOn('a-2', pair(14.3), pair(13))).toBe(false);
  });

  it('one over the edge stays accepted when the piece moves, not when the edge or the cap does', () => {
    const snap = (y: number, widthMm = 14.3) => capped(rivet('r', at(50, y), 4), widthMm);
    const before = projectOf([outline(), snap(3.6)]);
    expect(
      stillAccepted(before, projectOf([outline(), snap(3.6), rivet('s', at(20, 30), 4)])),
    ).toBe(true);
    expect(stillAccepted(before, projectOf([outline(140), snap(3.6)]))).toBe(false);
    expect(stillAccepted(before, projectOf([outline(), snap(3.5)]))).toBe(false);
    expect(stillAccepted(before, projectOf([outline(), snap(3.6, 15)]))).toBe(false);
  });

  it('is said again when the stitching under it changes with the outline or the iron', () => {
    const r = rivet('r', at(50, 8), 10);
    const before = projectOf([outline(), inset(8), holes(), r]);
    expect(stillAccepted(before, projectOf([outline(120), inset(8), holes(), r]))).toBe(false);
    expect(stillAccepted(before, projectOf([outline(), inset(8), holes({ pitchMm: 3 }), r]))).toBe(
      false,
    );
  });

  it('is said again when the fold a counterpart is mirrored about moves', () => {
    const r = rivet('r', at(18, 30), 6);
    const pair = (x: number) =>
      on(fold(x), r, mirrorOf(r, 'r-2', { kind: 'fold', foldId: 'fold' }));
    const accepted = diagnose(pair(20)).map((d) => acceptance(pair(20), d));
    const meets = diagnose({ ...pair(19.5), acceptedWarnings: accepted }).find(
      (d) => d.problem.code === 'HARDWARE_HOLES_MEET',
    );
    expect(meets).toBeDefined();
    expect(meets?.accepted).toBeUndefined();
  });

  /** A left piece, and a right one that mirrors all of it and has these drawn on it as well. */
  const mirrored = (left: readonly Feature[], right: readonly Feature[] = []): Project => {
    const axis: MirrorAxis = { kind: 'line', origin: at(-50, 0), angleRad: Math.PI / 2 };
    const part = { id: 'left', name: 'Left', quantity: 1, features: left };
    const counterparts = left.map((f) => mirrorOf(f, `${f.id}-2`, axis));
    return projectOf([], {
      parts: [part, { ...part, id: 'right', name: 'Right', features: [...counterparts, ...right] }],
    });
  };

  /** One piece moved whole, as the board does it: a mirror takes the move into its axis. */
  const movePiece = (project: Project, id: string, by: Vec2): Project => {
    const shift = MatOps.fromTranslation(by);
    const move = (feature: Feature): Feature => {
      const { source } = feature;
      if (source.kind === 'path') {
        const path = PathOps.transform(source.path, shift);
        return { ...feature, source: { ...source, path } } as Feature;
      }
      if (source.kind === 'shape' && source.shape.type === 'circle') {
        const centre = MatOps.apply(shift, source.shape.centre);
        return { ...feature, source: { ...source, shape: { ...source.shape, centre } } } as Feature;
      }
      if (source.kind !== 'derived' || source.op.type !== 'mirror') return feature;
      const { op } = source;
      if (op.axis.kind !== 'line') return feature;
      const m = glideMatrix(op.axis.origin, op.axis.angleRad, op.glideMm);
      const { glideMm, ...axis } = decomposeGlide(MatOps.compose(m, shift))!;
      const placed = { ...op, axis: { kind: 'line', ...axis }, glideMm };
      return { ...feature, source: { ...source, op: placed } } as Feature;
    };
    return {
      ...project,
      parts: project.parts.map((part) =>
        part.id === id ? { ...part, features: part.features.map(move) } : part,
      ),
    };
  };

  /** Whether what was said of `on` in `before`, accepted, still is in `after`. */
  const acceptedOn = (on: string, before: Project, after: Project): boolean => {
    const said = (p: Project) => {
      const found = diagnose(p).filter(
        (d) => d.featureId === on && d.problem.code.startsWith('HARDWARE_'),
      );
      expect(found).toHaveLength(1);
      return found[0]!;
    };
    return (
      said({ ...after, acceptedWarnings: [acceptance(before, said(before))] }).accepted === true
    );
  };

  it('on a mirrored piece, minds the original’s hole and not where either piece lies', () => {
    const pieces = (x: number) => mirrored([fold(20), rivet('r', at(x, 30), 4)]);
    const before = pieces(20);
    expect(acceptedOn('r-2', before, before)).toBe(true);
    expect(acceptedOn('r-2', before, pieces(21))).toBe(false);
    for (const by of [at(10, 0), at(0, 10), at(7, 3)]) {
      expect(acceptedOn('r-2', before, movePiece(before, 'left', by))).toBe(true);
      expect(acceptedOn('r-2', before, movePiece(before, 'right', by))).toBe(true);
    }
  });

  it('on a mirrored piece, is said again when the original moves under what is drawn there', () => {
    // The rivet at x = 18.1 lands at −118.1: its rim is 0.1 mm over a crease at −120.
    const onFold = (x: number) =>
      mirrored(
        [rivet('r', at(x, 30), 4)],
        [line('crease', 'fold-line', at(-120, 0), at(-120, 60))],
      );
    expect(acceptedOn('r-2', onFold(18.1), onFold(20))).toBe(false);
    const onHole = (x: number) =>
      mirrored([rivet('r', at(x, 30), 4)], [rivet('own', at(-120, 30), 4)]);
    expect(acceptedOn('own', onHole(16.1), onHole(20))).toBe(false);
    expect(acceptedOn('own', onHole(20), movePiece(onHole(20), 'right', at(7, 3)))).toBe(true);
    expect(acceptedOn('own', onHole(20), movePiece(onHole(20), 'left', at(1, 0)))).toBe(false);
  });

  it('on a mirrored piece, comes back exactly when the two came nearer or further apart', () => {
    const offset = fc.integer({ min: -9_000, max: 9_000 }).map((n) => n / 10_000);
    const anywhere = fc.record({ x: coord(-900, 900), y: coord(-900, 900) });
    fc.assert(
      fc.property(offset, offset, anywhere, anywhere, (dx, dy, left, right) => {
        const pieces = (x: number, y: number) =>
          mirrored([rivet('a', at(40, 30), 4), rivet('b', at(x, y), 4)]);
        const after = (x: number, y: number) =>
          movePiece(movePiece(pieces(x, y), 'left', left), 'right', right);
        expect(acceptedOn('b-2', pieces(41, 30), after(41, 30))).toBe(true);
        fc.pre(Math.hypot(dx, dy) > 1e-3);
        expect(acceptedOn('b-2', pieces(41, 30), after(41 + dx, 30 + dy))).toBe(false);
      }),
    );
  });

  /** A flap folded round a lining this thick, its outline opened at x = 50. */
  const wallet = (liningMm: number, ...features: Feature[]): Project => {
    const opened = { ...outline(), foldAllowance: { foldId: 'fold', side: 'right' } } as Feature;
    const crease = {
      ...fold(50),
      nesting: { layer: 'outer', otherPartId: 'lining', betweenMm: 0 },
    } as Feature;
    const piece = { quantity: 1, name: 'Piece' };
    return projectOf([], {
      parts: [
        { ...piece, id: 'part', leatherThicknessMm: 1.2, features: [opened, crease, ...features] },
        { ...piece, id: 'lining', leatherThicknessMm: liningMm, features: [] },
      ],
    });
  };

  it('is said again when the fold’s allowance moves the crease under it', () => {
    // π·(1.2 + 1)/4 = 1.73 mm from the drawn fold, and 1.10 with a 0.2 mm lining.
    const r = rivet('r', at(50 + 1.7279 - 1.9, 30), 4);
    expect(acceptedOn('r', wallet(1, r), wallet(1, r))).toBe(true);
    expect(acceptedOn('r', wallet(1, r), wallet(0.2, r))).toBe(false);
  });

  it('is said again when the allowance moves the stitching under it', () => {
    const sewnAround = [inset(8), holes(), rivet('r', at(66.54, 8), 10)];
    const cutBy = (liningMm: number) =>
      diagnose(wallet(liningMm, ...sewnAround)).flatMap(({ problem }) =>
        problem.code === 'HARDWARE_OVER_STITCHING' ? [problem.facts.holes] : [],
      );
    expect([cutBy(1), cutBy(4)]).toEqual([[2], [3]]);
    expect(acceptedOn('r', wallet(1, ...sewnAround), wallet(1, ...sewnAround))).toBe(true);
    expect(acceptedOn('r', wallet(1, ...sewnAround), wallet(4, ...sewnAround))).toBe(false);
  });
});

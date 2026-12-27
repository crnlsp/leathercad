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
import { MOST_HOLES_MET, hardwareHits } from './hardwareClearance.js';
import { problemKey } from './problems/index.js';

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

/** Every hit, flat: which hole, what it meets, and where. */
const hitsOf = (part: ResolvedPart) =>
  [...hardwareHits(part)].flatMap(([id, hits]) => hits.map((hit) => ({ id, ...hit })));

/** The same without the places, for comparing a part with itself turned. */
const namesOf = (part: ResolvedPart) =>
  hitsOf(part).map(({ id, with: what, other, points }) => [id, what, other, points.length]);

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
      { id: 'rivet', with: 'stitch-holes', other: 'holes', points: [expect.anything()] },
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
      { id: 'rivet', with: 'stitch-line', other: 'stitch', points: [at(19.625, 30)] },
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
    expect(with_(30)).toEqual([{ id: 'rivet', with: 'fold', other: 'fold', points: [at(50, 30)] }]);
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
    expect(pair(0)).toEqual([{ id: 'b', with: 'hole', other: 'a', points: [at(40, 30)] }]);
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
        arbTooth,
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.boolean(),
        (rivets, tooth, angle, mirrored) => {
          const part = busy(rivets, tooth);
          const turn = MatOps.fromRotationAround(at(37, -12), angle);
          const m = mirrored ? MatOps.compose(MatOps.fromScale(-1, 1), turn) : turn;
          expect(namesOf(through(part, m, mirrored))).toEqual(namesOf(part));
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

  it('and Problems opens with thousands of them, one list as long as the heap', () => {
    const { part } = heap(3000);
    const project = { id: 'p', name: 'p', settings: DEFAULT_SETTINGS, parts: [part] };
    const met = diagnose(project).filter((d) => d.problem.code === 'HARDWARE_HOLES_MEET');
    expect(met.length).toBeGreaterThan(2999);
    expect(met.length).toBeLessThanOrEqual(3000 * MOST_HOLES_MET);
  });
});

describe('what is kept', () => {
  it('a part with no hardware has no hits', () => {
    expect(hardwareHits(flap()).size).toBe(0);
    expect(hardwareHits(resolve()).size).toBe(0);
  });

  it('is the same answer, not found again, while the geometry is the same (PERF-005)', () => {
    const part = flap(rivet('rivet', at(50, 3.6), 4));
    const renamed = { ...part, part: { ...part.part, name: 'Renamed' } };
    expect(hardwareHits(renamed)).toBe(hardwareHits(part));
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
        facts: { ...about('folded'), foldId: 'fold', foldName: 'My fold' },
        severity: 'warning',
        featureId: 'folded',
        related: ['fold'],
      },
      {
        code: 'HARDWARE_OVER_STITCHING',
        facts: { ...about('sewn'), stitchingId: 'holes', stitchingName: 'My holes', holes: 3 },
        severity: 'warning',
        featureId: 'sewn',
        related: ['holes'],
      },
      {
        code: 'HARDWARE_HOLES_MEET',
        facts: { ...about('again'), otherId: 'twice', otherName: 'My twice' },
        severity: 'warning',
        featureId: 'again',
        related: ['twice'],
      },
      {
        code: 'HARDWARE_OVER_STITCHING',
        facts: { ...about('thread'), stitchingId: 'stitch', stitchingName: 'My stitch', holes: 0 },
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

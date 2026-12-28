import { QUANTUM_MM } from '@leathercad/core';
import {
  MatOps,
  PathOps,
  Shapes,
  polyline,
  type Mat2x3,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { acceptance } from './accepted.js';
import { diagnose } from './diagnose.js';
import type { Feature, FoldHardware, FoldLine, MirrorAxis, Project } from './feature.js';
import { foldAllowance } from './foldAllowance.js';
import { productionSummary } from './productionSummary.js';
import { validate } from './validate.js';
import { evaluate } from './evaluate.js';
import { base, projectOf } from '../test/pieces.js';

const at = (x: number, y: number): Vec2 => ({ x, y });

const cut = (id: string, path = Shapes.rect(at(0, 0), 24, 60), role: 'outer' | 'inner' = 'outer') =>
  ({ ...base(id, id), kind: 'cut-contour', role, source: { kind: 'path', path } }) as Feature;

const D_RING: FoldHardware = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };

const fold = (holds?: FoldHardware, points = [at(-5, 30), at(29, 30)], id = 'fold'): FoldLine => ({
  ...base(id, 'Fold round the ring'),
  kind: 'fold-line',
  direction: 'valley',
  source: { kind: 'path', path: polyline(points, false) },
  ...(holds === undefined ? {} : { holds }),
});

const inside = (insideMm: number): FoldHardware => ({ ...D_RING, insideMm });

const said = (project: Project) =>
  diagnose(project).filter(({ problem }) => problem.code === 'STRAP_TOO_WIDE');

describe('a strap wider than the ring it goes round (DR11, 9.39)', () => {
  it('the bag’s 24 mm tab goes through a 25 mm ring, and through one of 24, and not through 20', () => {
    const tab = (insideMm: number) => said(projectOf([cut('tab'), fold(inside(insideMm))]));
    expect(tab(25)).toEqual([]);
    expect(tab(24)).toEqual([]);
    const [found, ...more] = tab(20);
    expect(more).toEqual([]);
    expect(found).toMatchObject({
      severity: 'warning',
      partId: 'part-0',
      featureId: 'fold',
      problem: {
        code: 'STRAP_TOO_WIDE',
        facts: {
          featureId: 'fold',
          featureName: 'Fold round the ring',
          hardwareName: 'D-ring',
          widthMm: expect.closeTo(24, 9),
          insideMm: 20,
        },
      },
    });
    // Shown where the leather folds, not along what overshoots it.
    const path = found?.location?.kind === 'path' ? found.location.path : null;
    expect(path && PathOps.length(path)).toBeCloseTo(24, 9);
  });

  it('is said of every fold that goes round one, and of no other', () => {
    const folds = [
      fold(inside(20), [at(0, 10), at(24, 10)], 'a'),
      fold(undefined, [at(0, 20), at(24, 20)], 'b'),
      fold(inside(25), [at(0, 40), at(24, 40)], 'c'),
      fold(inside(10), [at(0, 50), at(24, 50)], 'd'),
    ];
    expect(said(projectOf([cut('tab'), ...folds])).map((d) => d.featureId)).toEqual(['a', 'd']);
  });

  it('says nothing where the leather has no width to compare: off the piece, bent, no outline', () => {
    const narrow = inside(1);
    expect(said(projectOf([cut('tab'), fold(narrow, [at(0, 90), at(24, 90)])]))).toEqual([]);
    expect(said(projectOf([cut('tab'), fold(narrow, [at(0, 30), at(9, 30), at(24, 34)])]))).toEqual(
      [],
    );
    expect(said(projectOf([fold(narrow)]))).toEqual([]);
  });

  it('a crease drawn as a fold either side of a slot is one strap, said on one of them', () => {
    const slot = cut('slot', Shapes.rect(at(10, 25), 4, 10), 'inner');
    const half = (id: string, from: number, to: number, holds?: FoldHardware) =>
      fold(holds, [at(from, 30), at(to, 30)], id);
    const strap = (left?: FoldHardware, right?: FoldHardware) =>
      projectOf([cut('tab'), slot, half('left', 0, 10, left), half('right', 14, 24, right)]);
    expect(said(strap(inside(24)))).toEqual([]);
    const [found] = said(strap(inside(20)));
    expect(found).toMatchObject({
      featureId: 'left',
      problem: { facts: { widthMm: expect.closeTo(24, 9) } },
    });
    // Two that each go round one of their own are two strips.
    expect(said(strap(inside(12), inside(12)))).toEqual([]);
    expect(said(strap(inside(12), inside(9))).map((d) => d.featureId)).toEqual(['right']);
  });

  const axis: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
  const mirrored = (sourceId: string, own: object = {}): Feature =>
    ({
      ...fold(),
      ...base(`${sourceId}-2`, 'Fold, mirrored'),
      source: { kind: 'derived', sourceId, op: { type: 'mirror', axis, glideMm: 0 } },
      ...own,
    }) as Feature;

  /** A copy of a fold mirrored about any line. */
  const copyOf = (sourceId: string, about: MirrorAxis, id = 'copy'): Feature =>
    mirrored(sourceId, {
      ...base(id, 'Fold, mirrored'),
      source: { kind: 'derived', sourceId, op: { type: 'mirror', axis: about, glideMm: 0 } },
    });

  it('a mirrored fold goes round its original’s ring, on the leather where it is', () => {
    // A strap 100 long, 24 wide at the left end and 30 at the right.
    const strap = cut('strap', polyline([at(0, 0), at(100, 0), at(100, 30), at(0, 24)], true));
    const upright = (holds?: FoldHardware) => fold(holds, [at(10, -5), at(10, 40)]);
    const both = (insideMm: number, own = {}) =>
      said(projectOf([strap, upright(inside(insideMm)), mirrored('fold', own)])).map(
        (d) => d.featureId,
      );
    expect(both(30)).toEqual([]);
    expect(both(27)).toEqual(['fold-2']);
    expect(both(20)).toEqual(['fold', 'fold-2']);
    // One a file has on the counterpart itself is not read.
    expect(both(30, { holds: inside(5) })).toEqual([]);
  });

  it('half a crease mirrored past its slot is one strap through one ring, said and bought once', () => {
    // Drawn on the lower side of a slot, and mirrored about the strap's middle.
    const slot = cut('slot', Shapes.rect(at(10, 25), 4, 10), 'inner');
    const middle: MirrorAxis = { kind: 'line', origin: at(12, 0), angleRad: Math.PI / 2 };
    const half = (holds: FoldHardware) => fold(holds, [at(0, 30), at(10, 30)], 'half');
    const upper = copyOf('half', middle, 'upper');
    const bought = (project: Project) => productionSummary(evaluate(project)).hardware;

    const strap = (insideMm: number) =>
      projectOf([cut('tab'), slot, half(inside(insideMm)), upper]);
    expect(said(strap(24))).toEqual([]);
    expect(said(strap(20))).toMatchObject([
      { featureId: 'half', related: ['upper'], problem: { facts: { widthMm: 24 } } },
    ]);
    expect(bought(strap(20))).toEqual([{ ...inside(20), holes: 0, pieces: 1 }]);

    // The other end of a longer strap, both halves of it mirrored again: a second ring.
    const long = cut('tab', Shapes.rect(at(0, 0), 24, 160));
    const end: MirrorAxis = { kind: 'line', origin: at(0, 80), angleRad: 0 };
    const farSlot = cut('far-slot', Shapes.rect(at(10, 125), 4, 10), 'inner');
    const ends = [copyOf('half', end, 'far-half'), copyOf('upper', end, 'far-upper')];
    const belt = projectOf([long, slot, farSlot, half(inside(20)), upper, ...ends]);
    expect(said(belt).map((d) => d.featureId)).toEqual(['half', 'far-half']);
    expect(bought(belt)).toEqual([{ ...inside(20), holes: 0, pieces: 2 }]);

    // Hidden, the first of the two is not what is counted.
    const hidden = { ...half(inside(20)), visible: false };
    expect(bought(projectOf([cut('tab'), slot, hidden, upper]))).toEqual([
      { ...inside(20), holes: 0, pieces: 1 },
    ]);

    // Two folds that each say a ring are two, though they hold one object, as copies do.
    const same = inside(8);
    const other = fold(same, [at(14, 30), at(24, 30)], 'other');
    const two = projectOf([cut('tab'), slot, half(same), other]);
    expect(said(two).map((d) => d.featureId)).toEqual(['half', 'other']);
    expect(bought(two)).toEqual([{ ...same, holes: 0, pieces: 2 }]);
  });

  it('the two arms of a frame, each round its own ring, once a fold on each says so', () => {
    const frame = cut('frame', Shapes.rect(at(0, 0), 100, 60));
    const window = cut('window', Shapes.rect(at(20, 10), 60, 40), 'inner');
    const arm = (id: string, from: number, holds?: FoldHardware) =>
      fold(holds, [at(from, 30), at(from + 20, 30)], id);
    const widths = (...folds: Feature[]) =>
      said(projectOf([frame, window, ...folds])).map(({ problem }) =>
        problem.code === 'STRAP_TOO_WIDE' ? problem.facts.widthMm : null,
      );
    const ring = inside(20);
    // Up to there the app cannot tell the window from a slot for a tongue.
    expect(widths(arm('left', 0, ring), arm('right', 80))).toEqual([100]);
    expect(widths(fold(ring, [at(0, 30), at(100, 30)]))).toEqual([100]);
    const over: MirrorAxis = { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 };
    expect(widths(arm('left', 0, ring), copyOf('left', over))).toEqual([100]);
    // What the warning's own words ask for (`STRAP_TOO_WIDE.fix`), and no more than it.
    expect(widths(arm('left', 0, ring), arm('right', 80, ring))).toEqual([]);
  });

  describe('one crease is one ring, however it is drawn or mirrored in parts', () => {
    const slot = cut('slot', Shapes.rect(at(10, 25), 4, 10), 'inner');
    const upright = (x: number): MirrorAxis => ({
      kind: 'line',
      origin: at(x, 0),
      angleRad: Math.PI / 2,
    });
    const half = (to: number) => fold(inside(20), [at(0, 30), at(to, 30)]);
    /** What is warned of, how wide it is said to be, and how many rings are listed. */
    const told = (...features: Feature[]) => {
      const project = projectOf(features);
      return {
        warned: said(project).map((d) => d.featureId),
        rings: productionSummary(evaluate(project)).hardware.map((line) => line.pieces),
      };
    };
    const ONCE = { warned: ['fold'], rings: [1] };

    it('a half mirrored to the other half, with no slot between', () => {
      expect(told(cut('tab'), half(12), copyOf('fold', upright(12)))).toEqual(ONCE);
    });

    it('halves either side of a punched hole for the tongue', () => {
      const punch = {
        ...base('tongue', 'Tongue'),
        ...{ kind: 'hardware-hole', hardwareType: 'other' },
        source: { kind: 'path', path: Shapes.circle(at(12, 30), 2) },
      } as Feature;
      const rings = (...features: Feature[]) =>
        productionSummary(evaluate(projectOf(features))).hardware.filter((l) => 'insideMm' in l);
      const features = [cut('tab'), punch, half(10), copyOf('fold', upright(12))];
      expect(told(...features).warned).toEqual(['fold']);
      expect(rings(...features)).toEqual([{ ...inside(20), holes: 0, pieces: 1 }]);
    });

    it('halves each drawn just past the slot’s far edge', () => {
      expect(told(cut('tab'), slot, half(14.5), copyOf('fold', upright(12)))).toEqual(ONCE);
    });

    it('a whole fold mirrored onto itself', () => {
      expect(told(cut('tab'), slot, half(24), copyOf('fold', upright(12)))).toEqual(ONCE);
      const along: MirrorAxis = { kind: 'line', origin: at(0, 30), angleRad: 0 };
      expect(told(cut('tab'), slot, half(24), copyOf('fold', along))).toEqual(ONCE);
    });

    it('but two free arms are folded apart, each round its own', () => {
      const arms = [at(0, 0), at(62, 0), at(62, 60), at(38, 60), at(38, 20), at(24, 20)];
      const fork = cut('fork', polyline([...arms, at(24, 60), at(0, 60)], true));
      expect(told(fork, half(24), copyOf('fold', upright(31)))).toEqual({
        warned: ['fold', 'copy'],
        rings: [2],
      });
    });

    it('for any parts of it, over any slots: one ring and one warning for each run of leather folded', () => {
      const WIDTH = 60;
      const mm = fc.integer({ min: -10, max: 2 * WIDTH + 10 }).map((n) => n / 2);
      const partArb = fc.oneof(
        // Drawn on its own, or mirrored from an earlier one of the ring's parts about an upright.
        fc.record({
          by: fc.constant('drawn' as const),
          from: mm,
          length: fc.constantFrom(3, 9, 25),
        }),
        fc.record({ by: fc.constant('mirrored' as const), of: fc.nat(), about: mm }),
        fc.record({ by: fc.constant('onto itself' as const), of: fc.nat() }),
      );
      fc.assert(
        fc.property(
          fc.uniqueArray(fc.integer({ min: 1, max: WIDTH - 1 }), { maxLength: 6 }),
          fc.record({ from: mm, length: fc.integer({ min: 1, max: 80 }) }),
          fc.array(partArb, { maxLength: 4 }),
          fc.infiniteStream(fc.nat()),
          fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
          (edges, first, others, order, turn) => {
            const m = MatOps.fromRotationAround(at(-20, 70), turn);
            const away = (path: Path) => PathOps.transform(path, m);
            const line = (a: Vec2, angleRad: number): MirrorAxis => ({
              kind: 'line',
              origin: MatOps.apply(m, a),
              angleRad: angleRad + turn,
            });

            // Closed slots across the crease, and the strips of leather they leave.
            const sorted = [...edges].sort((a, b) => a - b);
            const slots = sorted.flatMap((from, i) =>
              i % 2 === 0 && sorted[i + 1] !== undefined ? [{ from, to: sorted[i + 1]! }] : [],
            );
            const strips = [0, ...slots.map(({ to }) => to)].map((from, i) => ({
              from,
              to: slots[i]?.from ?? WIDTH,
            }));

            interface Drawn {
              readonly from: number;
              readonly to: number;
              readonly holds: boolean;
              readonly feature: Feature;
            }
            const drawn = (id: string, from: number, to: number, holds?: FoldHardware): Drawn => {
              const points = [at(from, 30), at(to, 30)].map((p) => MatOps.apply(m, p));
              return { from, to, holds: holds !== undefined, feature: fold(holds, points, id) };
            };
            const ring = inside(0.3);
            const parts = [drawn('first', first.from, first.from + first.length, ring)];
            for (const [i, part] of others.entries()) {
              const id = `part-${i}`;
              if (part.by === 'drawn') {
                parts.push(drawn(id, part.from, part.from + part.length));
                continue;
              }
              const held = parts.filter(({ holds }) => holds);
              const source = held[part.of % held.length]!;
              const about = part.by === 'mirrored' ? part.about : null;
              const axis = about === null ? line(at(0, 30), 0) : line(at(about, 0), Math.PI / 2);
              const [from, to] =
                about === null
                  ? [source.from, source.to]
                  : [2 * about - source.to, 2 * about - source.from];
              parts.push({ from, to, holds: true, feature: copyOf(source.feature.id, axis, id) });
            }

            // Leather that is folded, side by side but for the slots between, is one crease.
            const isOn = (strip: (typeof strips)[number], part: Drawn) =>
              Math.min(strip.to, part.to) > Math.max(strip.from, part.from);
            const runs: (typeof strips)[] = [[]];
            for (const strip of strips) {
              if (parts.some((part) => isOn(strip, part))) runs.at(-1)!.push(strip);
              else runs.push([]);
            }
            const creases = runs.filter((run) =>
              run.some((strip) => parts.some((part) => part.holds && isOn(strip, part))),
            );
            const off = parts.filter(
              (part) => part.holds && !strips.some((strip) => isOn(strip, part)),
            );

            const sorting = parts.map(({ feature }) => ({ feature, by: order.next().value! }));
            const project = projectOf([
              cut('tab', away(Shapes.rect(at(0, 0), WIDTH, 60))),
              ...slots.map(({ from, to }) =>
                cut(`slot-${from}`, away(Shapes.rect(at(from, 25), to - from, 10)), 'inner'),
              ),
              ...sorting.sort((a, b) => a.by - b.by).map(({ feature }) => feature),
            ]);
            const widths = said(project).map(({ problem }) =>
              problem.code === 'STRAP_TOO_WIDE' ? Math.round(problem.facts.widthMm * 1e4) / 1e4 : 0,
            );
            const expected = creases.map((run) => run.at(-1)!.to - run[0]!.from);
            const upward = (a: number, b: number) => a - b;
            expect(widths.sort(upward)).toEqual(expected.sort(upward));
            // One off the leather has no crease to be part of.
            const [listed] = productionSummary(evaluate(project)).hardware;
            expect(listed?.pieces).toBe(creases.length + off.length);
          },
        ),
      );
    });
  });

  it('measures the crease where an allowance moved it, on the opened leather', () => {
    // Tapered: 24 wide at the bottom, 14 at the top; the fold where it is 19.
    const tapered = (holds: FoldHardware): Project => {
      const outline = cut('tab', polyline([at(0, 0), at(24, 0), at(19, 60), at(5, 60)], true));
      const opened = { ...outline, foldAllowance: { foldId: 'fold', side: 'left' } } as Feature;
      const nesting = { layer: 'outer', otherPartId: 'part-1', betweenMm: 0 } as const;
      const project = projectOf([opened, { ...fold(holds), nesting }], [cut('lining')]);
      const parts = project.parts.map((part) => ({ ...part, leatherThicknessMm: 1.5 }));
      return { ...project, parts };
    };
    expect(said(tapered(inside(19)))).toEqual([]);
    expect(said(tapered(inside(18.9)))[0]?.problem.facts).toMatchObject({
      widthMm: expect.closeTo(19, 9),
    });
  });

  it('changes no fold’s allowance, which is read from the leather it goes round alone', () => {
    const nesting = { layer: 'outer', otherPartId: 'part-1', betweenMm: 0.5 } as const;
    const read = (holds?: FoldHardware) => {
      const { parts, ...rest } = projectOf([cut('tab'), { ...fold(holds), nesting }], [cut('b')]);
      const thick = parts.map((part) => ({ ...part, leatherThicknessMm: 1.5 }));
      const reading = foldAllowance({ ...rest, parts: thick }, 'fold');
      return reading?.kind === 'reading' ? reading.allowanceMm : null;
    };
    expect(read()).toBeCloseTo(2 * Math.PI, 9);
    expect(read(D_RING)).toBe(read());
  });

  describe('properties', () => {
    const quanta = fc.integer({ min: 20_000, max: 1_000_000 });

    it('warns when the leather is wider by more than its own rounding, however the piece lies', () => {
      fc.assert(
        fc.property(
          quanta,
          fc.integer({ min: -20, max: 20 }).filter((n) => Math.abs(n - 1.5) > 1),
          fc.oneof(
            fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
            // A hair either side of level: under EPS_ANGLE, about it, and over.
            fc.constantFrom(0, 1e-10, -1e-10, 1e-9, -1e-9, 1e-7, -1e-7, Math.PI / 2 - 1e-10),
          ),
          fc.boolean(),
          (widthQuanta, over, turn, mirror) => {
            const widthMm = widthQuanta * QUANTUM_MM;
            const m: Mat2x3 = MatOps.compose(
              MatOps.fromRotationAround(at(70, -20), turn),
              MatOps.fromScale(mirror ? -1 : 1, 1),
            );
            const away = (points: readonly Vec2[]) => points.map((p) => MatOps.apply(m, p));
            const strap = [at(0, 0), at(widthMm, 0), at(widthMm, 60), at(0, 60)];
            const project = projectOf([
              cut('tab', polyline(away(strap), true)),
              fold(inside(widthMm - over * QUANTUM_MM), away([at(-3, 30), at(widthMm + 3, 30)])),
            ]);
            expect(said(project)).toHaveLength(over > 2 ? 1 : 0);
          },
        ),
      );
    });
  });

  describe('found again only when what it was found from changes (PERF-005)', () => {
    it('measures the leather once, however often something else is edited', () => {
      const project = projectOf([cut('tab'), fold(inside(20))], [cut('other')]);
      const crossed = vi.spyOn(PathOps, 'containsPoint');
      const first = validate(evaluate(project));
      const asked = crossed.mock.calls.length;
      expect(asked).toBeGreaterThan(0);
      const renamed = { ...project, name: 'Renamed' };
      expect(validate(evaluate(renamed))).toEqual(first);
      expect(crossed.mock.calls.length).toBe(asked);
      crossed.mockRestore();
    });

    it('asks again when the other half of its crease moves, though nothing of its own does', () => {
      const slot = cut('slot', Shapes.rect(at(10, 25), 4, 10), 'inner');
      const left = fold(inside(20), [at(0, 30), at(10, 30)], 'left');
      const right = (y: number) => fold(undefined, [at(14, y), at(24, y)], 'right');
      const tab = cut('tab');
      expect(said(projectOf([tab, slot, left, right(30)]))).toHaveLength(1);
      expect(said(projectOf([tab, slot, left, right(33)]))).toHaveLength(0);
      expect(said(projectOf([tab, slot, left]))).toHaveLength(0);
      expect(said(projectOf([tab, slot, left, right(30)]))).toHaveLength(1);
    });

    it('asks again when the original’s ring changes, though the mirrored fold is the same object', () => {
      const strap = cut('strap', Shapes.rect(at(0, 0), 100, 24));
      const copy = mirrored('fold');
      const upright = (insideMm: number) => fold(inside(insideMm), [at(10, -5), at(10, 40)]);
      expect(said(projectOf([strap, upright(25), copy]))).toEqual([]);
      const narrower = said(projectOf([strap, upright(20), copy]));
      expect(narrower.map((d) => d.featureId)).toEqual(['fold', 'fold-2']);
      const renamed = { ...inside(20), name: 'Buckle' };
      const again = said(projectOf([strap, fold(renamed, [at(10, -5), at(10, 40)]), copy]));
      expect(again.map((d) => d.problem.facts)).toMatchObject([
        { hardwareName: 'Buckle' },
        { hardwareName: 'Buckle' },
      ]);
    });
  });

  describe('accepted (9.16)', () => {
    const tab = (width: number, holds: FoldHardware, points?: Vec2[]): Project =>
      projectOf([cut('tab', Shapes.rect(at(0, 0), width, 60)), fold(holds, points)]);
    const before = tab(24, inside(20));
    const [warning] = said(before);
    const acceptedWarnings = [acceptance(before, warning!)];
    const stays = (project: Project) =>
      said({ ...project, acceptedWarnings }).map((d) => d.accepted === true);

    it('stays accepted for another name and another wire, and wherever the piece lies', () => {
      expect(stays(before)).toEqual([true]);
      expect(stays(tab(24, { name: 'Buckle', insideMm: 20, thicknessMm: 3 }))).toEqual([true]);
      const moved = projectOf([
        cut('tab', Shapes.rect(at(100, 7), 24, 60)),
        fold(inside(20), [at(95, 37), at(129, 37)]),
      ]);
      expect(stays(moved)).toEqual([true]);
    });

    it('comes back when the ring, the leather or the fold on it changes', () => {
      expect(stays(tab(24, inside(18)))).toEqual([false]);
      expect(stays(tab(24, inside(22)))).toEqual([false]);
      expect(stays(tab(26, inside(20)))).toEqual([false]);
      expect(stays(tab(24, inside(20), [at(-5, 10), at(29, 10)]))).toEqual([false]);
    });

    it('comes back when the crease goes on in another fold, and not for a fold elsewhere', () => {
      const slot = (x: number) => cut(`slot-${x}`, Shapes.rect(at(x, 25), 4, 10), 'inner');
      const drawn = (id: string, from: number, to: number, y = 30) =>
        fold(id === 'a' ? inside(8) : undefined, [at(from, y), at(to, y)], id);
      const [a, b, c] = [drawn('a', 0, 10), drawn('b', 14, 24), drawn('c', 28, 40)];
      const strap = (...folds: ReturnType<typeof fold>[]) =>
        projectOf([cut('tab', Shapes.rect(at(0, 0), 40, 60)), slot(10), slot(24), ...folds]);
      const was = strap(a, b);
      const kept = [acceptance(was, said(was)[0]!)];
      const again = (project: Project) =>
        said({ ...project, acceptedWarnings: kept }).map((d) => d.accepted === true);
      expect(again(was)).toEqual([true]);
      expect(again(strap(a, b, drawn('d', 0, 40, 50)))).toEqual([true]);
      expect(again(strap(a, b, c))).toEqual([false]);
      expect(again(strap(a))).toEqual([false]);
      expect(again(strap(a, drawn('b', 14, 20)))).toEqual([false]);
    });

    it('stays when the crease is only drawn again, mirrored on the same leather', () => {
      const [outline, half] = [cut('tab'), fold(inside(20), [at(0, 30), at(12, 30)])];
      const alone = projectOf([outline, half]);
      const about: MirrorAxis = { kind: 'line', origin: at(12, 0), angleRad: Math.PI / 2 };
      const other = copyOf('fold', about);
      const kept = [acceptance(alone, said(alone)[0]!)];
      const both = { ...projectOf([outline, half, other]), acceptedWarnings: kept };
      expect(said(both).map((d) => d.accepted === true)).toEqual([true]);
    });

    it('comes back on a mirrored fold when its original’s ring does, and not for its axis’ own ring', () => {
      const strap = cut('strap', Shapes.rect(at(0, 0), 100, 24));
      const upright = (x: number, id: string, insideMm: number) =>
        fold(inside(insideMm), [at(x, -5), at(x, 40)], id);
      const about: MirrorAxis = { kind: 'fold', foldId: 'middle' };
      const copy = mirrored('fold', {
        source: {
          kind: 'derived',
          sourceId: 'fold',
          op: { type: 'mirror', axis: about, glideMm: 0 },
        },
      });
      const belt = (ring: number, middle: number) =>
        projectOf([strap, upright(10, 'fold', ring), upright(50, 'middle', middle), copy]);
      const warned = said(belt(20, 20)).map((d) => acceptance(belt(20, 20), d));
      const quiet = (project: Project) =>
        said({ ...project, acceptedWarnings: warned })
          .filter((d) => d.accepted === true)
          .map((d) => d.featureId);
      expect(quiet(belt(20, 20))).toEqual(['fold', 'middle', 'fold-2']);
      expect(quiet(belt(19, 20))).toEqual(['middle']);
      expect(quiet(belt(20, 19))).toEqual(['fold', 'fold-2']);
    });

    it('stores the ring’s size and what the leather is drawn from, nothing measured, no name', () => {
      const stored = JSON.stringify(acceptedWarnings);
      expect(stored).toContain('"insideMm":20');
      expect(stored).not.toContain('widthMm');
      expect(stored).not.toContain('D-ring');
      expect(stored).not.toContain('thicknessMm');
    });
  });
});

import { EPS_POINT } from '@leathercad/core';
import {
  PathOps,
  circle,
  cubic,
  line as lineSegment,
  uniformRadii,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluate, evaluationErrors, resolvedFeatures, type ResolvedFeature } from './evaluate.js';
import {
  DEFAULT_SETTINGS,
  type CutContour,
  type Feature,
  type MarkingLine,
  type Project,
  type Run,
} from './feature.js';
import { derivationRefusal } from './graph.js';
import { skiveHatch } from './skiveBand.js';

/**
 * A skive band (9.21, E6): where the leather is thinned along an edge, derived
 * inward from an outline at a width, through the same run and inset as a
 * stitch line, so it follows the edge. It carries the thickness left.
 */

// ——— Builders ————————————————————————————————————————————————————————————

const base = (id: string, name: string) => ({ id, name, visible: true, locked: false });

function panel(
  width = 120,
  height = 80,
  radius = 0,
  role: 'outer' | 'inner' = 'outer',
): CutContour {
  return {
    ...base(role === 'outer' ? 'cut-1' : 'slot-1', 'Outline'),
    kind: 'cut-contour',
    role,
    source: {
      kind: 'shape',
      shape: {
        type: 'rect',
        origin: { x: 0, y: 0 },
        width,
        height,
        radii: uniformRadii(radius),
        rotation: 0,
      },
    },
  };
}

function band(
  widthMm = 10,
  run: Run = { kind: 'whole' },
  sourceId = 'cut-1',
  thicknessLeftMm = 0.6,
): MarkingLine {
  return {
    ...base('skive-1', 'Skive'),
    kind: 'marking-line',
    purpose: 'skive',
    source: {
      kind: 'derived',
      sourceId,
      op: { type: 'skive-band', widthMm, thicknessLeftMm, run },
    },
  };
}

function project(features: Feature[]): Project {
  return {
    id: 'p',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part-1', name: 'Panel', quantity: 1, features }],
  };
}

function resolved(features: Feature[], id = 'skive-1'): ResolvedFeature {
  const found = [...resolvedFeatures(evaluate(project(features)))].find(
    (entry) => entry.feature.id === id,
  );
  if (found === undefined) throw new Error(`${id} did not resolve`);
  return found;
}

function okBand(features: Feature[]) {
  const entry = resolved(features);
  if (!entry.ok || entry.edge === undefined) throw new Error('the band did not resolve');
  return { inner: entry.path, edge: entry.edge };
}

/** Points along a path, `n` per segment, ends included. */
function samples(path: Path, n = 8): Vec2[] {
  const measure = PathOps.measure(path);
  const total = measure.totalLength();
  const points: Vec2[] = [];
  const count = n * path.segments.length;
  for (let i = 0; i <= count; i++) points.push(measure.pointAtDistance((total * i) / count));
  return points;
}

function startOf(path: Path): Vec2 {
  const at = PathOps.start(path);
  if (at === null) throw new Error('an empty path has no start');
  return at;
}

function endOf(path: Path): Vec2 {
  const at = PathOps.end(path);
  if (at === null) throw new Error('an empty path has no end');
  return at;
}

const outline = (width: number, height: number, radius: number): Path =>
  (resolved([panel(width, height, radius)], 'cut-1') as Extract<ResolvedFeature, { ok: true }>)
    .path;

const arbPanel = fc
  .record({
    width: fc.double({ min: 20, max: 400, noNaN: true }),
    height: fc.double({ min: 20, max: 400, noNaN: true }),
    radiusShare: fc.double({ min: 0, max: 0.45, noNaN: true }),
    widthShare: fc.double({ min: 0.02, max: 0.4, noNaN: true }),
  })
  .map(({ width, height, radiusShare, widthShare }) => {
    const short = Math.min(width, height);
    return { width, height, radius: short * radiusShare, bandWidth: short * widthShare };
  });

// ——— Properties ——————————————————————————————————————————————————————————

describe('a skive band', () => {
  it('lies inside its outline, its inner edge at its width from the edge, for any panel', () => {
    fc.assert(
      fc.property(arbPanel, ({ width, height, radius, bandWidth }) => {
        const { inner } = okBand([panel(width, height, radius), band(bandWidth)]);
        const edge = outline(width, height, radius);
        for (const point of samples(inner)) {
          expect(PathOps.containsPoint(edge, point)).toBe(true);
          expect(PathOps.distanceToPath(edge, point)).toBeCloseTo(bandWidth, 6);
        }
      }),
    );
  });

  it('runs along the whole outline when its run is whole', () => {
    fc.assert(
      fc.property(arbPanel, ({ width, height, radius, bandWidth }) => {
        const { edge } = okBand([panel(width, height, radius), band(bandWidth)]);
        expect(edge.closed).toBe(true);
        expect(PathOps.length(edge)).toBeCloseTo(PathOps.length(outline(width, height, radius)), 6);
      }),
    );
  });

  it('hatches between its two edges: every tick runs from the inner edge to the edge, its width long', () => {
    fc.assert(
      fc.property(
        arbPanel,
        fc.double({ min: 0.5, max: 20, noNaN: true }),
        ({ width, height, radius, bandWidth }, stepMm) => {
          const { inner, edge } = okBand([panel(width, height, radius), band(bandWidth)]);
          const ticks = skiveHatch(edge, inner, stepMm);
          expect(ticks.length).toBeGreaterThan(0);
          for (const tick of ticks) {
            const [from, to] = [startOf(tick), endOf(tick)];
            expect(PathOps.distanceToPath(inner, from)).toBeLessThan(EPS_POINT);
            expect(PathOps.distanceToPath(edge, to)).toBeLessThan(1e-6);
            expect(PathOps.length(tick)).toBeCloseTo(bandWidth, 6);
          }
        },
      ),
    );
  });

  it('on any partial run, hatches no tick longer than the band is wide', () => {
    fc.assert(
      fc.property(
        arbPanel,
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 1, max: 3 }),
        ({ width, height, radius, bandWidth }, fromAnchor, gap) => {
          const run: Run = { kind: 'between', fromAnchor, toAnchor: (fromAnchor + gap) % 4 };
          const { inner, edge } = okBand([panel(width, height, radius), band(bandWidth, run)]);
          for (const tick of skiveHatch(edge, inner, 3)) {
            expect(PathOps.length(tick)).toBeLessThanOrEqual(bandWidth + 1e-9);
            expect(PathOps.distanceToPath(edge, endOf(tick))).toBeLessThan(1e-6);
          }
        },
      ),
    );
  });

  it('hatches at most one step apart along its inner edge', () => {
    fc.assert(
      fc.property(
        arbPanel,
        fc.double({ min: 0.5, max: 20, noNaN: true }),
        ({ width, height, radius, bandWidth }, stepMm) => {
          const { inner, edge } = okBand([panel(width, height, radius), band(bandWidth)]);
          const ticks = skiveHatch(edge, inner, stepMm);
          const along = PathOps.length(inner);
          expect(ticks.length).toBeGreaterThanOrEqual(Math.ceil(along / stepMm - EPS_POINT));
        },
      ),
    );
  });

  it('follows its edge through a resize', () => {
    fc.assert(
      fc.property(arbPanel, fc.double({ min: 1.1, max: 2, noNaN: true }), (p, grow) => {
        const before = okBand([panel(p.width, p.height, p.radius), band(p.bandWidth)]);
        const after = okBand([panel(p.width * grow, p.height, p.radius), band(p.bandWidth)]);
        const grown = outline(p.width * grow, p.height, p.radius);
        expect(PathOps.length(after.inner)).toBeGreaterThan(PathOps.length(before.inner));
        for (const point of samples(after.inner)) {
          expect(PathOps.distanceToPath(grown, point)).toBeCloseTo(p.bandWidth, 6);
        }
      }),
    );
  });

  it('is the stitch line its inset would be: the same inner edge as a stitch line at its width', () => {
    fc.assert(
      fc.property(arbPanel, ({ width, height, radius, bandWidth }) => {
        const stitch: Feature = {
          ...base('stitch-1', 'Stitch line'),
          kind: 'stitch-line',
          source: {
            kind: 'derived',
            sourceId: 'cut-1',
            op: { type: 'offset', distanceMm: bandWidth, side: 'inward', run: { kind: 'whole' } },
          },
        };
        const features = [panel(width, height, radius), band(bandWidth), stitch];
        const line = resolved(features, 'stitch-1');
        const { inner } = okBand(features);
        expect(line.ok && line.path).toEqual(inner);
      }),
    );
  });
});

// ——— Examples and the edge-case corpus ———————————————————————————————————

describe('a skive band, by example', () => {
  it('on a partial run follows only that stretch, its ends hatched as caps', () => {
    // Anchors 0 → 1 are one of the rectangle's short sides, 80 mm long.
    const { inner, edge } = okBand([
      panel(),
      band(10, { kind: 'between', fromAnchor: 0, toAnchor: 1 }),
    ]);
    expect(edge.closed).toBe(false);
    expect(PathOps.length(edge)).toBeCloseTo(80, 9);
    const ticks = skiveHatch(edge, inner, 3);
    expect(startOf(ticks[0]!)).toEqual(startOf(inner));
    expect(startOf(ticks.at(-1)!)).toEqual(endOf(inner));
  });

  it('round a cut-out runs into the leather, away from the hole', () => {
    const slot = panel(40, 20, 0, 'inner');
    const { inner } = okBand([panel(), slot, band(5, { kind: 'whole' }, 'slot-1')]);
    const hole = outline(40, 20, 0);
    for (const point of samples(inner)) {
      expect(PathOps.containsPoint(hole, point)).toBe(false);
      expect(PathOps.distanceToPath(hole, point)).toBeCloseTo(5, 9);
    }
  });

  it('refuses by name a width deeper than the outline can hold, as a stitch line does', () => {
    const errors = evaluationErrors(evaluate(project([panel(), band(60)])));
    expect(errors.map((e) => e.problem.code)).toEqual(['OFFSET_COLLAPSED']);
  });

  it('refuses by name a join its inset cannot make, as a stitch line does', () => {
    // The case a stitch line is refused on (derive.test.ts): a curve that
    // meets a side where the inset would trim an arc against a line, which
    // Tier 1 refuses rather than guesses (D8; 9.11 lifts it).
    const u: Feature = {
      ...panel(),
      source: {
        kind: 'path',
        path: PathOps.closed([
          cubic({ x: 0, y: 0 }, { x: 40, y: -20 }, { x: 80, y: 20 }, { x: 100, y: 0 }),
          lineSegment({ x: 100, y: 0 }, { x: 100, y: 60 }),
          lineSegment({ x: 100, y: 60 }, { x: 0, y: 60 }),
          lineSegment({ x: 0, y: 60 }, { x: 0, y: 0 }),
        ]),
      },
    };
    const errors = evaluationErrors(evaluate(project([u, band(3.5)])));
    expect(errors.map((e) => e.problem.code)).toEqual(['OFFSET_COLLAPSED']);
  });

  it('round a circle, all arcs, is a circle its width smaller', () => {
    const disc: CutContour = {
      ...panel(),
      source: { kind: 'shape', shape: { type: 'circle', centre: { x: 0, y: 0 }, radius: 30 } },
    };
    const { inner, edge } = okBand([disc, band(4)]);
    for (const point of samples(inner)) expect(Math.hypot(point.x, point.y)).toBeCloseTo(26, 9);
    for (const tick of skiveHatch(edge, inner, 2)) expect(PathOps.length(tick)).toBeCloseTo(4, 9);
  });

  it('refuses a width equal to the inradius, where the band would close to a line', () => {
    const errors = evaluationErrors(evaluate(project([panel(120, 80), band(40)])));
    expect(errors.map((e) => e.problem.code)).toEqual(['OFFSET_COLLAPSED']);
  });

  it('mirrored, is the band reflected, hatched as its original is', () => {
    const counterpart: MarkingLine = {
      ...band(),
      id: 'skive-2',
      source: {
        kind: 'derived',
        sourceId: 'skive-1',
        op: {
          type: 'mirror',
          axis: { kind: 'line', origin: { x: 200, y: 0 }, angleRad: Math.PI / 2 },
          glideMm: 0,
        },
      },
    };
    const features = [panel(), band(10), counterpart];
    const original = okBand(features);
    const mirrored = resolved(features, 'skive-2');
    if (!mirrored.ok || mirrored.edge === undefined) throw new Error('no mirrored edge');
    const reflect = (p: Vec2): Vec2 => ({ x: 400 - p.x, y: p.y });
    expect(PathOps.length(mirrored.edge)).toBeCloseTo(PathOps.length(original.edge), 9);
    const ticks = skiveHatch(mirrored.edge, mirrored.path, 3);
    expect(ticks).toHaveLength(skiveHatch(original.edge, original.inner, 3).length);
    for (const point of samples(mirrored.path)) {
      expect(PathOps.distanceToPath(original.inner, reflect(point))).toBeLessThan(EPS_POINT);
    }
  });

  it('refuses a width that is not more than zero, naming it', () => {
    const errors = evaluationErrors(evaluate(project([panel(), band(0)])));
    expect(errors[0]?.problem).toMatchObject({
      code: 'PARAMETER_INVALID',
      facts: { parameter: 'width', requirement: 'positive', value: 0 },
    });
  });

  it('refuses a thickness left that is not more than zero, naming it', () => {
    const errors = evaluationErrors(
      evaluate(project([panel(), band(10, { kind: 'whole' }, 'cut-1', 0)])),
    );
    expect(errors[0]?.problem).toMatchObject({
      code: 'PARAMETER_INVALID',
      facts: { parameter: 'thickness left', requirement: 'positive', value: 0 },
    });
  });

  it('is a skive marking that follows an outline, and nothing else', () => {
    const notSkive: MarkingLine = { ...band(), purpose: 'glue-area' };
    expect(derivationRefusal(project([panel(), notSkive]), notSkive)).toMatchObject({
      code: 'DERIVATION_INCOMPATIBLE',
      facts: { rule: 'skive-needs-skive-marking' },
    });

    const line: Feature = {
      ...base('line-1', 'Line'),
      kind: 'marking-line',
      purpose: 'other',
      source: {
        kind: 'path',
        path: PathOps.polyline(
          [
            { x: 0, y: 0 },
            { x: 50, y: 0 },
          ],
          false,
        ),
      },
    };
    const onALine = band(5, { kind: 'whole' }, 'line-1');
    expect(derivationRefusal(project([line, onALine]), onALine)).toMatchObject({
      code: 'DERIVATION_INCOMPATIBLE',
      facts: { rule: 'skive-needs-outline' },
    });

    expect(derivationRefusal(project([panel(), band()]), band())).toBeNull();
  });
});

describe('skiveHatch', () => {
  const edge = PathOps.polyline(
    [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
    ],
    false,
  );
  const inner = PathOps.polyline(
    [
      { x: 0, y: 5 },
      { x: 30, y: 5 },
    ],
    false,
  );

  it('refuses a step that is not more than zero, naming it', () => {
    expect(() => skiveHatch(edge, inner, 0)).toThrow(/0/);
    expect(() => skiveHatch(edge, inner, Number.NaN)).toThrow(RangeError);
  });

  it('hatches an open band with a tick at each end and evenly between', () => {
    const ticks = skiveHatch(edge, inner, 3);
    expect(ticks.map((tick) => startOf(tick).x)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30]);
    for (const tick of ticks) expect(endOf(tick).y).toBeCloseTo(0, 12);
  });

  it('leaves out what is cut away or punched: no tick runs through an opening, and none is lost (9.31)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.integer({ min: -20, max: 320 }).map((n) => n / 10),
            y: fc.integer({ min: -10, max: 60 }).map((n) => n / 10),
            r: fc.integer({ min: 1, max: 25 }).map((n) => n / 10),
          }),
          { maxLength: 5 },
        ),
        (rounds) => {
          const openings = rounds.map(({ x, y, r }) => circle({ x, y }, r));
          const whole = skiveHatch(edge, inner, 3);
          const clipped = skiveHatch(edge, inner, 3, openings);
          const inOpening = (p: Vec2, by = 0) =>
            rounds.some(({ x, y, r }) => Math.hypot(p.x - x, p.y - y) < r - by);
          for (const tick of clipped)
            for (const p of samples(tick)) expect(inOpening(p, 1e-6)).toBe(false);
          // Every point of a whole tick on the leather is still drawn.
          for (const p of whole.flatMap((tick) => samples(tick, 20))) {
            if (inOpening(p, -1e-6)) continue;
            expect(
              Math.min(...clipped.map((tick) => PathOps.distanceToPath(tick, p))),
            ).toBeLessThan(1e-6);
          }
        },
      ),
    );
  });

  it('is unchanged by an opening the band does not reach', () => {
    expect(skiveHatch(edge, inner, 3, [circle({ x: 15, y: 20 }, 4)])).toEqual(
      skiveHatch(edge, inner, 3),
    );
  });
});

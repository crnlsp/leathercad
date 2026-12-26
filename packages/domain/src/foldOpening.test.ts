import { EPS_LENGTH, EPS_POINT, QUANTUM_MM, approxEq } from '@leathercad/core';
import {
  MatOps,
  PathOps,
  circle,
  polyline,
  uniformRadii,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { acceptance } from './accepted.js';
import { diagnose } from './diagnose.js';
import { evaluate, type ResolvedFeature } from './evaluate.js';
import {
  DEFAULT_SETTINGS,
  type AppliedFoldAllowance,
  type CutContour,
  type Feature,
  type FoldLine,
  type FoldNesting,
  type MirrorAxis,
  type Part,
  type Project,
  type Run,
  type Seam,
} from './feature.js';
import { foldAllowance } from './foldAllowance.js';
import { projectAsDrawn } from './projectAsDrawn.js';
import { graphProblems, dependentsOf, referencesOf } from './graph.js';
import { seamVerdict } from './seams.js';

/**
 * A fold's allowance applied to its outline (9.1b, E4): the outline split at
 * the fold and one side moved out by the 9.1a reading. Everything here takes
 * the number from `foldAllowance` rather than working it out, so a formula
 * revised after the leather check (9.1a) changes none of it.
 */

// ——— Builders ————————————————————————————————————————————————————————————

const base = (id: string, name: string) => ({ id, name, visible: true, locked: false });

const at = (x: number, y: number): Vec2 => ({ x, y });

function rectOutline(id: string, width: number, height: number, radius = 0): CutContour {
  const origin = at(0, 0);
  const shape = {
    type: 'rect',
    origin,
    width,
    height,
    radii: uniformRadii(radius),
    rotation: 0,
  } as const;
  return {
    ...base(id, 'Outline'),
    kind: 'cut-contour',
    role: 'outer',
    source: { kind: 'shape', shape },
  };
}

const pathOutline = (id: string, path: Path): CutContour => ({
  ...base(id, 'Outline'),
  kind: 'cut-contour',
  role: 'outer',
  source: { kind: 'path', path },
});

const opened = (
  outline: CutContour,
  side: AppliedFoldAllowance['side'] = 'right',
  foldId = 'fold',
): CutContour => ({ ...outline, foldAllowance: { foldId, side } });

const NESTED: FoldNesting = { layer: 'outer', otherPartId: 'lining', betweenMm: 0 };

const foldLine = (points: readonly Vec2[], nesting: FoldNesting | null = NESTED): FoldLine => ({
  ...base('fold', 'Fold'),
  kind: 'fold-line',
  direction: 'valley',
  source: { kind: 'path', path: polyline(points, false) },
  ...(nesting === null ? {} : { nesting }),
});

/** A fold straight up at x, drawn from the bottom: its right is the +x side. */
const upright = (x: number, height = 95, nesting: FoldNesting | null = NESTED): FoldLine =>
  foldLine([at(x, 0), at(x, height)], nesting);

const stitched = (sourceId: string, id: string, run: Run = { kind: 'whole' }): Feature[] => [
  {
    ...base(id, 'Stitch line'),
    kind: 'stitch-line',
    source: {
      kind: 'derived',
      sourceId,
      op: { type: 'offset', distanceMm: 3, side: 'inward', run },
    },
  },
  {
    ...base(`${id}-holes`, 'Holes'),
    kind: 'stitch-hole-set',
    source: {
      kind: 'derived',
      sourceId: id,
      op: { type: 'stitch-holes', pitchMm: 3.85, mode: 'fit-whole', corners: 'hole-at-corner' },
    },
  },
];

interface Wallet {
  readonly shell: readonly Feature[];
  readonly lining?: readonly Feature[];
  readonly shellMm?: number | null;
  readonly liningMm?: number | null;
  readonly more?: readonly Part[];
  readonly seams?: readonly Seam[];
}

function wallet({
  shell,
  lining,
  shellMm = 1.2,
  liningMm = 0.8,
  more = [],
  seams,
}: Wallet): Project {
  const piece = (id: string, mm: number | null, features: readonly Feature[]): Part => ({
    id,
    name: id,
    quantity: 1,
    ...(mm === null ? {} : { leatherThicknessMm: mm }),
    features: [...features],
  });
  return {
    id: 'wallet',
    name: 'Wallet',
    settings: DEFAULT_SETTINGS,
    parts: [
      piece('shell', shellMm, shell),
      piece('lining', liningMm, lining ?? [rectOutline('lining-cut', 200, 95)]),
      ...more,
    ],
    ...(seams === undefined ? {} : { seams }),
  };
}

const find = (project: Project, id: string): ResolvedFeature => {
  const found = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((entry) => entry.feature.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

function pathOf(project: Project, id: string): Path {
  const entry = find(project, id);
  if (!entry.ok) throw new Error(`${id} did not resolve: ${JSON.stringify(entry.problem)}`);
  return entry.path;
}

/** The only number these tests take the allowance from. */
function readingOf(project: Project): number {
  const reading = foldAllowance(project, 'fold');
  if (reading?.kind !== 'reading') throw new Error('no reading');
  return reading.allowanceMm;
}

/** How far a path reaches along a direction, exactly. */
function extentAlong(path: Path, angle: number): number {
  const box = PathOps.bbox(PathOps.transform(path, MatOps.fromRotation(-angle)))!;
  return box.maxX - box.minX;
}

const moved = (path: Path, dx: number, dy = 0): Path =>
  PathOps.transform(path, MatOps.fromTranslation(at(dx, dy)));

/** Two paths with the same corners in the same order, to rounding. */
function expectSamePath(actual: Path, expected: Path, slack = 10 * EPS_POINT): void {
  expect(actual.segments.map((s) => s.kind)).toEqual(expected.segments.map((s) => s.kind));
  const [a, b] = [PathOps.vertices(actual), PathOps.vertices(expected)];
  for (const [i, point] of a.entries()) {
    expect(Math.hypot(point.x - b[i]!.x, point.y - b[i]!.y)).toBeLessThanOrEqual(slack);
  }
}

const codesOf = (project: Project): string[] => diagnose(project).map((d) => d.problem.code);

const thickness = fc.integer({ min: 4_000, max: 40_000 }).map((n) => n / 10_000);
const between = fc.integer({ min: 0, max: 60_000 }).map((n) => n / 10_000);
const side = fc.constantFrom('left' as const, 'right' as const);

// ——— Tests ——————————————————————————————————————————————————————————————

describe('the outline a fold’s allowance opens (9.1b)', () => {
  it('is longer square to the fold by exactly the reading, and no wider, at any fold position, angle and thickness', () => {
    fc.assert(
      fc.property(
        fc.record({
          width: fc.integer({ min: 120, max: 300 }),
          height: fc.integer({ min: 60, max: 110 }),
          radius: fc.constantFrom(0, 3, 6),
          position: fc.double({ min: 0.3, max: 0.7, noNaN: true }),
          lean: fc.oneof(fc.constant(0), fc.double({ min: -0.25, max: 0.25, noNaN: true })),
          shellMm: thickness,
          liningMm: thickness,
          betweenMm: between,
          side,
        }),
        (w) => {
          // Through the middle of the height, past both edges, leaning off upright.
          const middle = at(w.width * w.position, w.height / 2);
          const up = at(-Math.sin(w.lean) * w.height, Math.cos(w.lean) * w.height);
          const points = [
            at(middle.x - up.x, middle.y - up.y),
            at(middle.x + up.x, middle.y + up.y),
          ];
          const drawn = rectOutline('cut', w.width, w.height, w.radius);
          const project = wallet({
            shell: [opened(drawn, w.side), foldLine(points, { ...NESTED, betweenMm: w.betweenMm })],
            shellMm: w.shellMm,
            liningMm: w.liningMm,
          });
          const allowanceMm = readingOf(project);
          const [before, after] = [pathOf(projectAsDrawn(project), 'cut'), pathOf(project, 'cut')];
          const grown = (angle: number) => extentAlong(after, angle) - extentAlong(before, angle);
          expect(approxEq(grown(w.lean), allowanceMm, 10 * EPS_LENGTH)).toBe(true);
          expect(approxEq(grown(w.lean + Math.PI / 2), 0, 10 * EPS_LENGTH)).toBe(true);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('puts the crease in the middle of what it adds, half on each side', () => {
    fc.assert(
      fc.property(fc.integer({ min: 20, max: 180 }), side, thickness, (x, which, shellMm) => {
        const project = wallet({
          shell: [opened(rectOutline('cut', 200, 95), which), upright(x)],
          shellMm,
        });
        const half = readingOf(project) / 2;
        const outward = which === 'right' ? 1 : -1;
        const drawn = polyline([at(x, 0), at(x, 95)], false);
        expectSamePath(pathOf(project, 'fold'), moved(drawn, outward * half));
        const box = PathOps.bbox(pathOf(project, 'cut'))!;
        // Each half is as long as it was drawn, and half the allowance more.
        const crease = x + outward * half;
        expect(crease - box.minX).toBeCloseTo(x + half, 6);
        expect(box.maxX - crease).toBeCloseTo(200 - x + half, 6);
      }),
    );
  });

  it('follows a thickness, and is as drawn again without it', () => {
    const shell = [opened(rectOutline('cut', 200, 95)), upright(100)];
    const thin = wallet({ shell });
    const thick = wallet({ shell, liningMm: 2.4 });
    const widthOf = (project: Project) => extentAlong(pathOf(project, 'cut'), 0);
    expect(widthOf(thin)).toBeCloseTo(200 + readingOf(thin), 9);
    expect(widthOf(thick)).toBeCloseTo(200 + readingOf(thick), 9);
    expect(readingOf(thick)).toBeGreaterThan(readingOf(thin));
    expect(widthOf(projectAsDrawn(thin))).toBeCloseTo(200, 9);
    // Read again from the first, whose fold and outline are the same objects.
    expect(widthOf(thin)).toBeCloseTo(200 + readingOf(thin), 9);
  });

  it('is the same outline object while nothing it is read from changes', () => {
    const project = wallet({ shell: [opened(rectOutline('cut', 200, 95)), upright(100)] });
    const renamed = { ...project, name: 'Another name' };
    expect(pathOf(renamed, 'cut')).toBe(pathOf(project, 'cut'));
    expect(pathOf(renamed, 'fold')).toBe(pathOf(project, 'fold'));
  });

  it('stores what was drawn, untouched, and no number the allowance comes to', () => {
    const outline = opened(rectOutline('cut', 200, 95));
    evaluate(wallet({ shell: [outline, upright(100)] }));
    expect(outline.source).toEqual(rectOutline('cut', 200, 95).source);
    expect(outline.foldAllowance).toEqual({ foldId: 'fold', side: 'right' });
  });
});

describe('what derives from an outline opened at a fold', () => {
  it('keeps the stitching its inset from the longer edge, on both sides of the fold', () => {
    fc.assert(
      fc.property(thickness, fc.constantFrom(0, 6), side, (liningMm, radius, which) => {
        const shell = [
          opened(rectOutline('cut', 200, 95, radius), which),
          upright(100),
          ...stitched('cut', 'stitch'),
        ];
        const project = wallet({ shell, liningMm });
        const allowanceMm = readingOf(project);
        const box = PathOps.bbox(pathOf(project, 'stitch'))!;
        expect(box.maxX - box.minX).toBeCloseTo(194 + allowanceMm, 6);
        expect(box.maxY - box.minY).toBeCloseTo(89, 6);
        // Hole to hole all round, on the longer line; the drawing has no problem
        // the wallet without an allowance has not.
        const holes = find(project, 'stitch-holes');
        expect(holes.ok && (holes.holes?.count ?? 0) > 0).toBe(true);
        expect(codesOf(project)).toEqual(codesOf(projectAsDrawn(project)));
      }),
    );
  });

  it('keeps each corner a run or a dimension names, on the half it is on', () => {
    fc.assert(
      fc.property(fc.integer({ min: 10, max: 190 }), side, (x, which) => {
        const run: Run = { kind: 'between', fromAnchor: 0, toAnchor: 1 };
        const shell = [
          opened(rectOutline('cut', 200, 95), which),
          upright(x),
          ...stitched('cut', 'right-end', run),
          {
            ...base('dimension', 'Dimension'),
            kind: 'measurement',
            source: {
              kind: 'measurement',
              measure: 'horizontal',
              a: { kind: 'anchor', featureId: 'cut', anchor: 2 },
              b: { kind: 'anchor', featureId: 'cut', anchor: 1 },
              offsetMm: 5,
              precision: 2,
            },
          } as const,
        ];
        const project = wallet({ shell });
        const allowanceMm = readingOf(project);
        const end = PathOps.bbox(pathOf(project, 'right-end'))!;
        expect(end.minX).toBeCloseTo(197 + (which === 'right' ? allowanceMm : 0), 6);
        const dimension = find(project, 'dimension');
        expect(dimension.ok && dimension.text?.glyphs.map((g) => g.character).join('')).toBe(
          (200 + allowanceMm).toFixed(2),
        );
      }),
    );
  });

  it('lands a counterpart mirrored about the fold on the other half, once', () => {
    fc.assert(
      fc.property(fc.integer({ min: 20, max: 90 }), thickness, (x, shellMm) => {
        const slot: CutContour = {
          ...base('slot', 'Slot'),
          kind: 'cut-contour',
          role: 'inner',
          source: { kind: 'path', path: circle(at(x, 40), 4) },
        };
        const about: MirrorAxis = { kind: 'fold', foldId: 'fold' };
        const counterpart: CutContour = {
          ...base('slot-2', 'Slot mirrored'),
          kind: 'cut-contour',
          role: 'inner',
          source: {
            kind: 'derived',
            sourceId: 'slot',
            op: { type: 'mirror', axis: about, glideMm: 0 },
          },
        };
        const project = wallet({
          shell: [opened(rectOutline('cut', 200, 95)), upright(100), slot, counterpart],
          shellMm,
        });
        const [here, there] = ['slot', 'slot-2'].map((id) => PathOps.bbox(pathOf(project, id))!);
        const edge = PathOps.bbox(pathOf(project, 'cut'))!;
        // As far from its own end as the original is from the other.
        expect(edge.maxX - there!.maxX).toBeCloseTo(here!.minX - edge.minX, 6);
        // And nothing that follows the fold is said to have been left behind.
        expect(codesOf(project)).not.toContain('DRAWN_BEYOND_FOLD');
      }),
    );
  });

  it('gives a mirrored counterpart of the outline the allowance once, not twice', () => {
    const outline = opened(rectOutline('cut', 200, 95));
    const mirrored: CutContour = {
      ...base('other-cut', 'Outline'),
      kind: 'cut-contour',
      role: 'outer',
      source: {
        kind: 'derived',
        sourceId: 'cut',
        op: { type: 'mirror', axis: { kind: 'line', origin: at(0, -20), angleRad: 0 }, glideMm: 0 },
      },
    };
    const project = wallet({
      shell: [outline, upright(100)],
      more: [{ id: 'other', name: 'other', quantity: 1, features: [mirrored] }],
    });
    const widths = ['cut', 'other-cut'].map((id) => extentAlong(pathOf(project, id), 0));
    expect(widths[0]).toBeCloseTo(200 + readingOf(project), 9);
    expect(widths[1]).toBeCloseTo(widths[0]!, 9);
  });

  it('pairs each half with the inner hole for hole, its stitching half the allowance further from the crease', () => {
    // Both pieces are notched 1 mm at the spine, `gap` either side of the fold,
    // and stitched from the notch out round the end and back to it.
    fc.assert(
      fc.property(
        thickness,
        between,
        fc.integer({ min: 5, max: 20 }),
        (liningMm, betweenMm, gap) => {
          const outline = (id: string) =>
            pathOutline(
              id,
              polyline(
                [
                  at(0, 0),
                  at(100 - gap, 0),
                  at(100 - gap, 1),
                  at(100 + gap, 1),
                  at(100 + gap, 0),
                  at(200, 0),
                  at(200, 95),
                  at(100 + gap, 95),
                  at(100 + gap, 94),
                  at(100 - gap, 94),
                  at(100 - gap, 95),
                  at(0, 95),
                ],
                true,
              ),
            );
          const halves = (piece: string, sourceId: string): Feature[] => [
            ...stitched(sourceId, `${piece}-right`, {
              kind: 'between',
              fromAnchor: 3,
              toAnchor: 6,
            }),
            ...stitched(sourceId, `${piece}-left`, { kind: 'between', fromAnchor: 9, toAnchor: 0 }),
          ];
          const seams = (['right', 'left'] as const).map((half): Seam => ({
            id: `seam-${half}`,
            a: {
              holeSetId: `shell-${half}-holes`,
              stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
            },
            b: {
              holeSetId: `lining-${half}-holes`,
              stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
            },
          }));
          const project = wallet({
            shell: [
              opened(outline('cut')),
              upright(100, 95, { ...NESTED, betweenMm }),
              ...halves('shell', 'cut'),
            ],
            lining: [outline('lining-cut'), ...halves('lining', 'lining-cut')],
            liningMm,
            seams,
          });
          const allowanceMm = readingOf(project);
          for (const seam of seams) {
            const verdict = seamVerdict(project, seam);
            if (!verdict.ok) throw new Error(verdict.problem.code);
            expect(verdict.countA).toBe(verdict.countB);
            expect(verdict.driftMm).toBeLessThanOrEqual(EPS_LENGTH);
          }
          const crease = PathOps.bbox(pathOf(project, 'fold'))!.minX;
          expect(PathOps.bbox(pathOf(project, 'shell-right'))!.minX - crease).toBeCloseTo(
            gap + allowanceMm / 2,
            6,
          );
          expect(crease - PathOps.bbox(pathOf(project, 'shell-left'))!.maxX).toBeCloseTo(
            gap + allowanceMm / 2,
            6,
          );
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('an allowance that cannot be applied', () => {
  /** Why the outline did not open, with what is said about it. */
  function why(project: Project): string {
    const entry = find(project, 'cut');
    if (entry.ok) return 'opened';
    expect(entry.problem).toMatchObject({
      code: 'FOLD_ALLOWANCE_NOT_APPLIED',
      facts: { featureId: 'cut', foldId: 'fold', foldName: 'Fold' },
    });
    // The outline as drawn is what there is to point at, and the fold is where
    // it was drawn: nothing is half moved.
    expect(entry.location).toEqual({ kind: 'path', path: pathOf(projectAsDrawn(project), 'cut') });
    const drawnFold = find(projectAsDrawn(project), 'fold');
    const fold = find(project, 'fold');
    expect(fold.ok && drawnFold.ok && fold.path === drawnFold.path).toBe(true);
    return entry.problem.code === 'FOLD_ALLOWANCE_NOT_APPLIED' ? entry.problem.facts.why : '';
  }
  const cut = opened(rectOutline('cut', 200, 95));

  it('is named: no reading, the wrong layer, a bent fold, or an outline it cannot part', () => {
    expect(why(wallet({ shell: [cut, upright(100, 95, null)] }))).toBe('not-said');
    expect(why(wallet({ shell: [cut, upright(100)], shellMm: null }))).toBe('thickness-not-said');
    expect(why(wallet({ shell: [cut, upright(100)], liningMm: null }))).toBe('thickness-not-said');
    const whole = wallet({ shell: [cut, upright(100)] });
    expect(why({ ...whole, parts: whole.parts.slice(0, 1) })).toBe('other-piece-gone');
    expect(why(wallet({ shell: [cut, upright(100, 95, { ...NESTED, layer: 'inner' })] }))).toBe(
      'inner-layer',
    );
    expect(why(wallet({ shell: [cut, foldLine([at(100, 0), at(100, 50), at(110, 95)])] }))).toBe(
      'fold-bent',
    );
    expect(why(wallet({ shell: [cut, upright(230)] }))).toBe('not-crossed');
    expect(why(wallet({ shell: [cut, upright(200)] }))).toBe('not-crossed');
    const round = opened(pathOutline('cut', circle(at(100, 50), 50)));
    expect(why(wallet({ shell: [round, upright(100)] }))).toBe('curve-crossed');
    const u = polyline(
      [
        at(0, 0),
        at(200, 0),
        at(200, 30),
        at(40, 30),
        at(40, 60),
        at(200, 60),
        at(200, 95),
        at(0, 95),
      ],
      true,
    );
    expect(why(wallet({ shell: [opened(pathOutline('cut', u)), upright(100)] }))).toBe(
      'crossed-again',
    );
  });

  it('leaves what follows the outline failed with it, once, and never on the drawn one', () => {
    const project = wallet({
      shell: [cut, upright(230), ...stitched('cut', 'stitch')],
    });
    expect(find(project, 'stitch')).toMatchObject({
      ok: false,
      problem: { code: 'SOURCE_FAILED' },
    });
    expect(codesOf(project)).toContain('FOLD_ALLOWANCE_NOT_APPLIED');
  });

  it('loses a corner the fold passes through by name, and moves it to neither end', () => {
    // A corner drawn where the fold crosses the bottom edge.
    const outline = pathOutline(
      'cut',
      polyline([at(100, -5), at(200, 0), at(200, 95), at(0, 95), at(0, 0)], true),
    );
    // It is where the path starts, so its anchor is the last: its very end.
    const run: Run = { kind: 'between', fromAnchor: 4, toAnchor: 0 };
    const project = wallet({
      shell: [opened(outline), upright(100), ...stitched('cut', 'stitch', run)],
    });
    expect(find(project, 'cut')).toMatchObject({ ok: true });
    expect(find(project, 'stitch')).toMatchObject({
      ok: false,
      problem: { code: 'ANCHOR_MISSING', facts: { anchor: 4 } },
    });
  });
});

describe('what was drawn past the fold (DR9)', () => {
  const slotAt = (x: number): CutContour => ({
    ...base('slot', 'Slot'),
    kind: 'cut-contour',
    role: 'inner',
    source: { kind: 'path', path: circle(at(x, 40), 4) },
  });
  const withSlot = (x: number, which: 'left' | 'right' = 'right', liningMm = 0.8) =>
    wallet({
      shell: [opened(rectOutline('cut', 200, 95), which), upright(100), slotAt(x)],
      liningMm,
    });

  it('is reported on the side that moves, and nowhere else', () => {
    const [found] = diagnose(withSlot(150)).filter((d) => d.problem.code === 'DRAWN_BEYOND_FOLD');
    expect(found).toMatchObject({
      severity: 'warning',
      featureId: 'slot',
      problem: {
        facts: {
          featureName: 'Slot',
          foldId: 'fold',
          foldName: 'Fold',
          allowanceMm: readingOf(withSlot(150)),
        },
      },
    });
    expect(codesOf(withSlot(50))).toEqual([]);
    expect(codesOf(withSlot(50, 'left'))).toEqual(['DRAWN_BEYOND_FOLD']);
    expect(codesOf(withSlot(150, 'left'))).toEqual([]);
    // Across the fold is past it too; up to it is not.
    expect(codesOf(withSlot(100))).toEqual(['DRAWN_BEYOND_FOLD']);
    expect(codesOf(withSlot(96))).toEqual([]);
    expect(codesOf(projectAsDrawn(withSlot(150)))).toEqual([]);
  });

  it('stays accepted until the allowance is another one', () => {
    const project = withSlot(150);
    const [found] = diagnose(project);
    const acceptedWarnings = [acceptance(project, found!)];
    const accepted = (p: Project) => diagnose({ ...p, acceptedWarnings }).map((d) => d.accepted);
    expect(accepted(project)).toEqual([true]);
    expect(accepted({ ...project, name: 'Renamed' })).toEqual([true]);
    expect(accepted(withSlot(150, 'right', 1.4))).toEqual([undefined]);
  });

  it('a hole mirrored about another piece’s crease is said again when that piece’s allowance is another one', () => {
    // Nothing on the hole's own piece says an outline is opened: only the crease leads to it.
    const shell = [opened(rectOutline('cut', 200, 95)), upright(100)];
    // The crease moves half of it, so the counterpart starts a millimetre from the edge.
    const allowanceMm = readingOf(wallet({ shell }));
    const about = (liningMm: number): Project => {
      const op = (axis: MirrorAxis) => ({ type: 'mirror', axis, glideMm: 0 }) as const;
      const rivet = (id: string, source: Feature['source']) =>
        ({ ...base(id, 'Rivet'), kind: 'hardware-hole', hardwareType: 'rivet', source }) as Feature;
      const features: Feature[] = [
        rectOutline('flap-cut', 200, 95),
        rivet('rivet', { kind: 'path', path: circle(at(3 + allowanceMm, 40), 2) }),
        rivet('rivet-2', {
          kind: 'derived',
          sourceId: 'rivet',
          op: op({ kind: 'fold', foldId: 'fold' }),
        }),
      ];
      return wallet({
        shell,
        liningMm,
        more: [{ id: 'flap', name: 'flap', quantity: 1, features }],
      });
    };
    const said = (p: Project) => diagnose(p).find((d) => d.featureId === 'rivet-2')!;
    const acceptedWarnings = [acceptance(about(0.8), said(about(0.8)))];
    expect(said({ ...about(0.8), acceptedWarnings }).accepted).toBe(true);
    const thicker = said({ ...about(0.9), acceptedWarnings });
    expect([thicker.severity, thicker.accepted]).toEqual(['warning', undefined]);
  });

  it('a hole accepted near the opened edge is said again when the allowance is another one', () => {
    const near = (liningMm: number) =>
      wallet({
        shell: [
          opened(rectOutline('cut', 200, 95)),
          upright(100),
          { ...slotAt(198.3), kind: 'hardware-hole', hardwareType: 'rivet' } as unknown as Feature,
        ],
        liningMm,
      });
    const said = (p: Project) =>
      diagnose(p).find((d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE');
    const project = near(0.8);
    const acceptedWarnings = [acceptance(project, said(project)!)];
    expect(said({ ...project, acceptedWarnings })?.accepted).toBe(true);
    expect(said({ ...near(0.6), acceptedWarnings })).toMatchObject({ severity: 'warning' });
    expect(said({ ...near(0.6), acceptedWarnings })?.accepted).toBeUndefined();
  });
});

describe('the reference graph with an opened outline', () => {
  const sound = wallet({
    shell: [opened(rectOutline('cut', 200, 95)), upright(100), ...stitched('cut', 'stitch')],
  });
  const ruleOf = (project: Project) =>
    graphProblems(project).map((p) => ('rule' in p.facts ? p.facts.rule : p.code));
  const shellOf = (...shell: Feature[]) => wallet({ shell });

  it('makes the outline, and all that follows it, depend on the fold', () => {
    expect(graphProblems(sound)).toEqual([]);
    expect(referencesOf(sound.parts[0]!.features[0]!)).toEqual(['fold']);
    expect(dependentsOf(sound, ['fold'])).toEqual(['cut', 'stitch', 'stitch-holes']);
  });

  it('refuses what the table has no row for', () => {
    const cut = opened(rectOutline('cut', 200, 95));
    const inner = { ...opened(rectOutline('slot', 20, 20)), role: 'inner' } as const;
    expect(ruleOf(shellOf(rectOutline('cut', 200, 95), inner, upright(100)))).toEqual([
      'fold-allowance-needs-outer',
    ]);
    const mirrored: CutContour = {
      ...cut,
      source: {
        kind: 'derived',
        sourceId: 'lining-cut',
        op: { type: 'mirror', axis: { kind: 'line', origin: at(0, 0), angleRad: 0 }, glideMm: 0 },
      },
    };
    expect(ruleOf(shellOf(mirrored, upright(100)))).toEqual(['fold-allowance-needs-drawn-outline']);
    expect(
      ruleOf(
        shellOf(cut, {
          ...base('fold', 'Marking'),
          kind: 'marking-line',
          purpose: 'other',
          source: upright(9).source,
        }),
      ),
    ).toEqual(['fold-allowance-needs-fold']);
    expect(
      ruleOf(wallet({ shell: [cut], lining: [rectOutline('lining-cut', 9, 9), upright(4)] })),
    ).toEqual(['fold-allowance-needs-own-fold']);
    expect(ruleOf(shellOf(cut))).toEqual(['SOURCE_MISSING']);
  });

  it('refuses a fold that follows the outline it opens, and evaluates it without looping', () => {
    const [stitch] = stitched('cut', 'stitch');
    const follows: FoldLine = {
      ...upright(100),
      source: {
        kind: 'derived',
        sourceId: 'stitch',
        op: { type: 'mirror', axis: { kind: 'line', origin: at(0, 0), angleRad: 0 }, glideMm: 0 },
      },
    };
    const looped = shellOf(opened(rectOutline('cut', 200, 95)), stitch!, follows);
    expect(ruleOf(looped)).toEqual(['fold-allowance-needs-drawn-fold', 'CYCLE', 'CYCLE']);
    for (const id of ['cut', 'stitch', 'fold']) expect(find(looped, id).ok).toBe(false);
  });
});

it('opens to a quantum of what it was turned from, at any turn of the piece', () => {
  // A piece turned on the board stores points rounded to the quantum, so its
  // fold is no longer exactly square to its edges; it still opens to a clean
  // four-sided outline.
  fc.assert(
    fc.property(fc.double({ min: 0, max: 6.28, noNaN: true }), (turn) => {
      const quantised = (x: number, y: number) => {
        const p = MatOps.apply(MatOps.fromRotation(turn), at(x, y));
        return at(
          Math.round(p.x / QUANTUM_MM) * QUANTUM_MM,
          Math.round(p.y / QUANTUM_MM) * QUANTUM_MM,
        );
      };
      const corners = [quantised(0, 0), quantised(200, 0), quantised(200, 95), quantised(0, 95)];
      const project = wallet({
        shell: [
          opened(pathOutline('cut', polyline(corners, true))),
          foldLine([quantised(100, 0), quantised(100, 95)]),
          ...stitched('cut', 'stitch'),
        ],
      });
      expect(pathOf(project, 'cut').segments).toHaveLength(4);
      expect(pathOf(project, 'stitch').segments).toHaveLength(4);
    }),
  );
});

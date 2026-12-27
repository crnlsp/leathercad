import { EPS_LENGTH, EPS_POINT, QUANTUM_MM, approxEq } from '@leathercad/core';
import {
  MatOps,
  PathOps,
  Shapes,
  offsetPath,
  polyline,
  subPath,
  uniformRadii,
  type Mat2x3,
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
  type CutContour,
  type Feature,
  type GussetJoint,
  type Part,
  type Project,
  type Run,
  type Seam,
  type SeamGusset,
  type SeamSide,
} from './feature.js';
import { gussetSetOutMm, type GussetReading } from './gusset.js';
import { projectAsDrawn } from './projectAsDrawn.js';
import { gussetReading, seamVerdict } from './seams.js';

/**
 * A gusset's length along its seam, read and fitted (9.1c).
 *
 * The oracle is the leather laid out in plan. What the strip's middle runs
 * along is drawn from the panel's **cut edge**, half the strip's thickness to
 * the side the joint puts it on, and measured. The reading works from the
 * stitch line and how it turns, so the two share nothing but the pieces.
 */

// ——— Builders ————————————————————————————————————————————————————————————

const base = (id: string, name: string) => ({ id, name, visible: true, locked: false });
const at = (x: number, y: number): Vec2 => ({ x, y });

/** A panel's outline: square at the top, rounded at the bottom, walked anticlockwise. */
const panelPath = (width: number, height: number, radius: number): Path =>
  Shapes.roundedRect(at(0, 0), width, height, {
    bottomLeft: radius,
    bottomRight: radius,
    topRight: 0,
    topLeft: 0,
  });

const outline = (id: string, path: Path, more: Partial<CutContour> = {}): CutContour => ({
  ...base(id, 'Outline'),
  kind: 'cut-contour',
  role: 'outer',
  source: { kind: 'path', path },
  ...more,
});

const stitched = (sourceId: string, id: string, run: Run, marginMm: number): Feature[] => [
  {
    ...base(id, 'Stitch line'),
    kind: 'stitch-line',
    source: {
      kind: 'derived',
      sourceId,
      op: { type: 'offset', distanceMm: marginMm, side: 'inward', run },
    },
  },
  {
    ...base(`${id}-holes`, 'Holes'),
    kind: 'stitch-hole-set',
    source: {
      kind: 'derived',
      sourceId: id,
      op: { type: 'stitch-holes', pitchMm: 4, mode: 'fit-whole', corners: 'continuous' },
    },
  },
];

const drawnLine = (id: string, points: readonly Vec2[]): Feature => ({
  ...base(id, 'Crease'),
  kind: 'marking-line',
  purpose: 'other',
  source: { kind: 'path', path: polyline(points, false) },
});

const END_TO_END: SeamSide['stretch'] = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' };

interface Bag {
  readonly width?: number;
  readonly height?: number;
  readonly radius?: number;
  readonly marginMm?: number;
  readonly stripMm?: number;
  readonly stripWide?: number;
  readonly stripMargin?: number;
  readonly gussetMm?: number | null;
  readonly panelMm?: number | null;
  readonly gusset?: Omit<SeamGusset, 'side'>;
  /** Which side of the seam is written first. */
  readonly panelFirst?: boolean;
  readonly panelBackward?: boolean;
  readonly stripBackward?: boolean;
  readonly panelMoved?: Mat2x3;
  readonly stripMoved?: Mat2x3;
  readonly panelStretch?: SeamSide['stretch'];
  readonly panel?: readonly Feature[];
  readonly strip?: readonly Feature[];
  readonly more?: readonly Part[];
}

const DEFAULTS = {
  width: 160,
  height: 120,
  radius: 20,
  marginMm: 3,
  stripMm: 360,
  stripWide: 40,
  stripMargin: 3,
} as const;

const between = (fromAnchor: number, toAnchor: number): Run => ({
  kind: 'between',
  fromAnchor,
  toAnchor,
});

/** Down one side of the panel, along the bottom and up the other; along one edge of the strip. */
function bag(given: Bag = {}): Project {
  const b = { ...DEFAULTS, ...given };
  const { panelMoved = MatOps.IDENTITY, stripMoved = MatOps.IDENTITY } = given;
  const piece = (
    id: string,
    mm: number | null | undefined,
    features: readonly Feature[],
  ): Part => ({
    id,
    name: id,
    quantity: 1,
    ...(mm === null || mm === undefined ? {} : { leatherThicknessMm: mm }),
    features,
  });
  const panelCut = PathOps.transform(panelPath(b.width, b.height, b.radius), panelMoved);
  const stripCut = PathOps.transform(Shapes.rect(at(0, -200), b.stripMm, b.stripWide), stripMoved);
  const side = (holeSetId: string, backward = false): SeamSide => ({
    holeSetId,
    stretch: backward ? { kind: 'between', fromAnchor: 'end', toAnchor: 'start' } : END_TO_END,
  });
  const ofPanel: SeamSide = {
    ...side('front-line-holes', b.panelBackward),
    ...(given.panelStretch === undefined ? {} : { stretch: given.panelStretch }),
  };
  const ofStrip = side('strip-line-holes', b.stripBackward);
  const seam: Seam = {
    id: 'seam',
    a: b.panelFirst === true ? ofPanel : ofStrip,
    b: b.panelFirst === true ? ofStrip : ofPanel,
    gusset: { side: b.panelFirst === true ? 'b' : 'a', joint: 'round-panel', ...given.gusset },
  };
  return {
    id: 'bag',
    name: 'Bag',
    settings: DEFAULT_SETTINGS,
    parts: [
      piece(
        'front',
        given.panelMm === undefined ? 2 : given.panelMm,
        given.panel ?? [
          outline('front-cut', panelCut),
          ...stitched('front-cut', 'front-line', between(2, 1), b.marginMm),
        ],
      ),
      piece(
        'strip',
        given.gussetMm === undefined ? 1.6 : given.gussetMm,
        given.strip ?? [
          outline('strip-cut', stripCut),
          ...stitched('strip-cut', 'strip-line', between(3, 0), b.stripMargin),
        ],
      ),
      ...(given.more ?? []),
    ],
    seams: [seam],
  };
}

const seamOf = (project: Project): Seam => project.seams![0]!;

const find = (project: Project, id: string): ResolvedFeature =>
  evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((entry) => entry.feature.id === id)!;

function pathOf(project: Project, id: string): Path {
  const entry = find(project, id);
  if (!entry.ok) throw new Error(`${id} did not resolve: ${JSON.stringify(entry.problem)}`);
  return entry.path;
}

type Read = Extract<GussetReading, { kind: 'reading' }>;

function readingOf(project: Project): Read {
  const reading = gussetReading(project, seamOf(project));
  if (reading?.kind !== 'reading') throw new Error(`no reading: ${reading?.why}`);
  return reading;
}

const whyNot = (project: Project): string | undefined => {
  const reading = gussetReading(project, seamOf(project));
  return reading?.kind === 'not-read' ? reading.why : reading?.kind;
};

const codesOf = (project: Project): string[] => diagnose(project).map((d) => d.problem.code);

const fitting = (project: Project, fit: SeamGusset['fit'] = 'end'): Project => ({
  ...project,
  seams: project.seams!.map((seam) => ({ ...seam, gusset: { ...seam.gusset!, fit } })) as Seam[],
});

const near = (a: number, b: number, eps = 100 * EPS_LENGTH) =>
  expect(approxEq(a, b, eps)).toBe(true);

const joint = fc.constantFrom<GussetJoint>('turned', 'on-panel', 'round-panel');
const thickness = fc.integer({ min: 4_000, max: 40_000 }).map((n) => n / 10_000);
const mm = (min: number, max: number) =>
  fc.integer({ min: min * 100, max: max * 100 }).map((n) => n / 100);
/** Anywhere on the board, turned anyhow, and turned over or not. */
const rigid = fc
  .record({
    angle: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
    x: mm(-500, 500),
    y: mm(-500, 500),
    flipped: fc.boolean(),
  })
  .map(({ angle, x, y, flipped }) =>
    MatOps.composeAll(
      flipped ? MatOps.fromScale(-1, 1) : MatOps.IDENTITY,
      MatOps.fromRotation(angle),
      MatOps.fromTranslation(at(x, y)),
    ),
  );

const arbBag = fc.record({
  width: mm(80, 400),
  height: mm(60, 300),
  // Clear of the margin and the thickest leather, so every joint can be made.
  radius: mm(8, 28),
  marginMm: mm(2, 4),
  gussetMm: thickness,
  joint,
  stripMm: mm(120, 1400),
  stripWide: mm(20, 90),
  panelFirst: fc.boolean(),
  panelBackward: fc.boolean(),
  stripBackward: fc.boolean(),
});

/** How long the strip's middle is, laid out in plan from the panel's cut edge. */
function laidOut(
  b: { width: number; height: number; radius: number; gussetMm: number },
  out: 1 | -1,
) {
  const loop = panelPath(b.width, b.height, b.radius);
  const total = PathOps.length(loop);
  // Down the left side and round to the top of the right one: all but the top edge.
  const anchors = PathOps.vertices(loop);
  const top = anchors.findIndex((p) => p.x === 0 && p.y === b.height);
  const m = loop.segments.slice(0, top).reduce((s, seg) => s + lengthOf(seg), 0);
  const run = subPath(loop, m, m - b.width);
  expect(approxEq(PathOps.length(run), total - b.width, 100 * EPS_LENGTH)).toBe(true);
  // The outside of an anticlockwise loop is to its right.
  return PathOps.length(offsetPath(run, (-out * b.gussetMm) / 2, { join: 'round' })[0]!);
}

const lengthOf = (segment: Path['segments'][number]): number =>
  PathOps.length(PathOps.open([segment]));

// ——— Tests ——————————————————————————————————————————————————————————————

describe('how long a gusset must be (9.1c)', () => {
  it('is no different on a straight seam, however it is joined and however thick either piece is', () => {
    fc.assert(
      fc.property(arbBag, thickness, (b, panelMm) => {
        // One side of the panel, which does not turn.
        const project = bag({
          ...b,
          panelMm,
          gusset: { joint: b.joint },
          panel: [
            outline('front-cut', panelPath(b.width, b.height, 0)),
            ...stitched('front-cut', 'front-line', between(3, 0), b.marginMm),
          ],
        });
        const { panelMm: along, neededMm, gussetMm, differenceMm } = readingOf(project);
        expect(neededMm).toBe(along);
        near(along, b.width);
        near(differenceMm, b.width - gussetMm);
      }),
      { numRuns: 300 },
    );
  });

  it('is what the strip’s middle measures laid out round the panel’s cut edge', () => {
    fc.assert(
      fc.property(arbBag, (b) => {
        const { neededMm, panelMm } = readingOf(bag({ ...b, gusset: { joint: b.joint } }));
        if (b.joint === 'turned') expect(neededMm).toBe(panelMm);
        else near(neededMm, laidOut(b, b.joint === 'round-panel' ? 1 : -1));
      }),
      { numRuns: 1000 },
    );
  });

  it('does not change when either piece is moved, turned or turned over, or the seam is written the other way', () => {
    fc.assert(
      fc.property(arbBag, rigid, rigid, (b, panelMoved, stripMoved) => {
        const gusset = { joint: b.joint };
        const still = readingOf(
          bag({ ...b, gusset, panelFirst: false, panelBackward: false, stripBackward: false }),
        );
        const moved = readingOf(bag({ ...b, gusset, panelMoved, stripMoved }));
        near(moved.neededMm, still.neededMm, QUANTUM_MM);
        near(moved.differenceMm, still.differenceMm, QUANTUM_MM);
        expect([moved.gusset.id, moved.panel.id]).toEqual(['strip', 'front']);
      }),
      { numRuns: 500 },
    );
  });

  it('follows the gusset’s thickness by half the turn, and never the panel’s', () => {
    fc.assert(
      fc.property(arbBag, thickness, thickness, (b, thicker, panelMm) => {
        const read = (gussetMm: number, panel = 2) =>
          readingOf(bag({ ...b, gussetMm, panelMm: panel, gusset: { joint: b.joint } })).neededMm;
        const side = { turned: 0, 'on-panel': -1, 'round-panel': 1 }[b.joint];
        near(read(thicker) - read(b.gussetMm), (side * Math.PI * (thicker - b.gussetMm)) / 2);
        expect(read(b.gussetMm, panelMm)).toBe(read(b.gussetMm));
      }),
    );
  });

  it('is longer round the panel’s edge than standing on it by half a turn of its thickness', () => {
    fc.assert(
      fc.property(arbBag, (b) => {
        const read = (joint: GussetJoint) => readingOf(bag({ ...b, gusset: { joint } })).neededMm;
        near(read('round-panel') - read('on-panel'), Math.PI * b.gussetMm);
      }),
    );
  });

  it('gives the figures worked by hand in docs/geometry.md §9b', () => {
    const read = (joint: GussetJoint) => readingOf(bag({ gusset: { joint } }));
    // Two sides of 100, a bottom of 120, and two quarter circles of 17.
    const panelMm = 320 + 17 * Math.PI;
    expect(read('turned').panelMm).toBeCloseTo(panelMm, 9);
    expect(read('turned').neededMm).toBeCloseTo(panelMm, 9);
    expect(read('on-panel').neededMm).toBeCloseTo(panelMm + 2.2 * Math.PI, 9);
    expect(read('round-panel').neededMm).toBeCloseTo(panelMm + 3.8 * Math.PI, 9);
    expect(read('round-panel').differenceMm).toBeCloseTo(panelMm + 3.8 * Math.PI - 360, 9);
  });

  it('reads square corners as length and twice the height, the way makers measure a turned gusset', () => {
    // The 30 × 20 cm bag of the thread cited in docs/geometry.md §9b, measured
    // on the stitch line: a 70 cm gusset.
    const project = bag({
      width: 306,
      height: 203,
      radius: 0,
      gusset: { joint: 'turned' },
    });
    expect(readingOf(project).neededMm).toBeCloseTo(700, 9);
  });

  it('reads a panel mirrored from another as the one it mirrors', () => {
    const mirror = (id: string, sourceId: string, feature: Feature): Feature =>
      ({
        ...feature,
        id,
        source: {
          kind: 'derived',
          sourceId,
          op: {
            type: 'mirror',
            axis: { kind: 'line', origin: at(-10, 0), angleRad: 1.2 },
            glideMm: 0,
          },
        },
      }) as Feature;
    const front = bag();
    const back: Part = {
      ...front.parts[0]!,
      id: 'back',
      name: 'back',
      features: front.parts[0]!.features.map((f) => mirror(`back-${f.id}`, f.id, f)),
    };
    const ofBack: Seam = {
      ...seamOf(front),
      b: { ...seamOf(front).b, holeSetId: 'back-front-line-holes' },
    };
    const project = { ...front, parts: [...front.parts, back], seams: [ofBack] };
    near(readingOf(project).neededMm, readingOf(front).neededMm);
    expect(readingOf(project).panel.id).toBe('back');
  });

  it('reads a piece dimensioned from its stitching as one stitched from its edge', () => {
    const net = Shapes.roundedRect(at(0, 0), 154, 117, uniformRadii(17));
    const read = (joint: GussetJoint) =>
      readingOf(
        bag({
          gusset: { joint },
          panelStretch: { kind: 'whole' },
          panel: [
            {
              ...base('front-line', 'Stitch line'),
              kind: 'stitch-line',
              source: { kind: 'path', path: net },
            },
            stitched('x', 'front-line', { kind: 'whole' }, 3)[1]!,
            {
              ...outline('front-cut', net),
              source: {
                kind: 'derived',
                sourceId: 'front-line',
                op: { type: 'offset', distanceMm: 3, side: 'outward', run: { kind: 'whole' } },
              },
            } as Feature,
          ],
        }),
      );
    // All the way round is one whole turn.
    const round = PathOps.length(net);
    expect(read('turned').neededMm).toBeCloseTo(round, 9);
    expect(read('round-panel').neededMm).toBeCloseTo(round + 2 * Math.PI * 3.8, 9);
  });
});

describe('what a gusset’s length is not read from (9.1c)', () => {
  const joined = (joint?: GussetJoint): Pick<Bag, 'gusset'> => ({
    gusset: joint === undefined ? ({ joint: undefined } as never) : { joint },
  });

  it('says how it is joined is not said, and names no length', () => {
    const project = bag();
    const { joint: _, ...unsaid } = seamOf(project).gusset!;
    expect(whyNot({ ...project, seams: [{ ...seamOf(project), gusset: unsaid }] })).toBe(
      'joint-not-said',
    );
    const { gusset: __, ...plain } = seamOf(project);
    expect(gussetReading({ ...project, seams: [plain] }, plain)).toBeNull();
  });

  it('asks for the gusset’s thickness edge to edge, and never the panel’s', () => {
    expect(whyNot(bag({ gussetMm: null }))).toBe('thickness-not-said');
    expect(whyNot(bag({ panelMm: null }))).toBe('reading');
    // Turned, neither: one line lies on the other.
    expect(whyNot(bag({ gussetMm: null, panelMm: null, ...joined('turned') }))).toBe('reading');
  });

  it('refuses a corner it cannot bend round, and a bend too tight', () => {
    expect(whyNot(bag({ radius: 0 }))).toBe('sharp-corner');
    expect(whyNot(bag({ radius: 0, ...joined('turned') }))).toBe('reading');
    // Inside the panel's edge a thick strip runs out of room in a small corner.
    expect(whyNot(bag({ radius: 4, gussetMm: 3.9, ...joined('on-panel') }))).toBe('reading');
    expect(whyNot(bag({ radius: 4, gussetMm: 4.1, ...joined('on-panel') }))).toBe('bend-too-tight');
    expect(whyNot(bag({ radius: 4, gussetMm: 4.1 }))).toBe('reading');
  });

  it('refuses a sharp corner whatever the thickness, twice the margin included', () => {
    // There the strip's middle runs on the stitch line itself, and only its faces turn wide or tight.
    for (const joint of ['on-panel', 'round-panel'] as const) {
      fc.assert(
        fc.property(
          fc.integer({ min: 20, max: 60 }),
          fc.integer({ min: 4, max: 120 }),
          fc.integer({ min: 0, max: 10 }),
          (margin, thick, under) => {
            const marginMm = margin / 10;
            // No rounder than the margin, so the stitch line inside it has a corner.
            const radius = (marginMm * under) / 10;
            const project = bag({ marginMm, radius, gussetMm: thick / 10, ...joined(joint) });
            expect(whyNot(project)).toBe('sharp-corner');
          },
        ),
        {
          numRuns: 60,
          examples: [
            [30, 60, 0],
            [20, 40, 5],
          ],
        },
      );
    }
  });

  it('refuses a panel whose stitching and outline were not made from each other', () => {
    const line = polyline([at(3, 120), at(3, 3), at(100, 3)], false);
    const panel: Feature[] = [
      outline('front-cut', panelPath(160, 120, 0)),
      {
        ...base('front-line', 'Stitch line'),
        kind: 'stitch-line',
        source: { kind: 'path', path: line },
      },
      stitched('x', 'front-line', { kind: 'whole' }, 3)[1]!,
    ];
    expect(whyNot(bag({ panel }))).toBe('margin-not-known');
    expect(whyNot(bag({ panel, ...joined('turned') }))).toBe('reading');
  });

  it('refuses a gusset whose own stitching bends', () => {
    const strip = [
      outline('strip-cut', panelPath(200, 90, 12)),
      ...stitched('strip-cut', 'strip-line', between(2, 1), 3),
    ];
    expect(whyNot(bag({ strip }))).toBe('gusset-not-straight');
    // Turned, two curved edges are still sewn hole to hole.
    expect(whyNot(bag({ strip, ...joined('turned') }))).toBe('reading');
  });

  it('refuses a side that follows the other’s length, one piece sewn to itself, and a missing side', () => {
    const project = bag();
    const seam = seamOf(project);
    const why = (changed: Seam) => {
      const reading = gussetReading(project, changed);
      return reading?.kind === 'not-read' ? reading.why : reading?.kind;
    };
    const from = { kind: 'from', anchor: 'start', toward: 'next' } as const;
    expect(why({ ...seam, a: { ...seam.a, stretch: from } })).toBe('length-follows');
    expect(why({ ...seam, b: { ...seam.b, stretch: from } })).toBe('length-follows');
    expect(why({ ...seam, a: { ...seam.a, holeSetId: seam.b.holeSetId } })).toBe('same-piece');
    expect(why({ ...seam, b: { ...seam.b, holeSetId: 'gone' } })).toBe('side-missing');
    expect(
      why({ ...seam, b: { ...seam.b, stretch: { ...END_TO_END, fromAnchor: 40 } as never } }),
    ).toBe('side-missing');
  });
});

describe('gussetSetOutMm', () => {
  it('throws for a thickness or a margin that means nothing', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => gussetSetOutMm('turned', 3, bad)).toThrow(RangeError);
    }
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => gussetSetOutMm('turned', bad, 1)).toThrow(RangeError);
    }
    expect(gussetSetOutMm('on-panel', 3, 1.6)).toBeCloseTo(2.2, 12);
  });
});

describe('a gusset fitted to its seam (9.1c)', () => {
  it('makes both sides equal, by changing its length alone', () => {
    fc.assert(
      fc.property(arbBag, rigid, rigid, fc.constantFrom('start', 'end'), (b, p, s, end) => {
        const drawn = bag({ ...b, gusset: { joint: b.joint }, panelMoved: p, stripMoved: s });
        const before = readingOf(drawn);
        // More than the strip has straight is refused by name below.
        fc.pre(b.stripMm + before.differenceMm > 1);
        const fitted = fitting(drawn, end as 'start' | 'end');
        const after = readingOf(fitted);
        near(after.differenceMm, 0);
        expect(after.neededMm).toBe(before.neededMm);
        const [was, is] = [pathOf(drawn, 'strip-cut'), pathOf(fitted, 'strip-cut')];
        near(PathOps.length(is) - PathOps.length(was), 2 * before.differenceMm);
        near(
          Math.abs(PathOps.signedArea(is)) - Math.abs(PathOps.signedArea(was)),
          before.differenceMm * b.stripWide,
          QUANTUM_MM,
        );
        expect(is.segments).toHaveLength(was.segments.length);
        expect(find(fitted, 'strip-cut')).toMatchObject({ fitted: { seamId: 'seam' } });
      }),
      { numRuns: 1000 },
    );
  });

  it('moves the end that was asked for and leaves the other where it was drawn', () => {
    const drawn = bag();
    const boxes = (['start', 'end'] as const).map((end) =>
      PathOps.bbox(pathOf(fitting(drawn, end), 'strip-cut'))!,
    );
    const { differenceMm } = readingOf(drawn);
    expect(boxes[0]).toMatchObject({ maxX: 360, minX: expect.closeTo(-differenceMm, 9) });
    expect(boxes[1]).toMatchObject({ minX: 0, maxX: expect.closeTo(360 + differenceMm, 9) });
  });

  it('is the outline as drawn where nothing needs changing', () => {
    const straight = bag({
      width: 200,
      stripMm: 200,
      panel: [
        outline('front-cut', panelPath(200, 90, 0)),
        ...stitched('front-cut', 'front-line', between(3, 0), 3),
      ],
    });
    expect(pathOf(fitting(straight), 'strip-cut')).toBe(pathOf(straight, 'strip-cut'));
  });

  it('is the drawing again when it is taken off, whatever it was', () => {
    fc.assert(
      fc.property(arbBag, (b) => {
        const drawn = bag({ ...b, gusset: { joint: b.joint } });
        expect(projectAsDrawn(fitting(drawn))).toEqual(drawn);
        expect(projectAsDrawn(drawn)).toBe(drawn);
      }),
    );
  });

  it('follows the leather and the panel, with nothing stored to go stale', () => {
    fc.assert(
      fc.property(arbBag, thickness, mm(80, 400), (b, gussetMm, width) => {
        const drawn = bag({ ...b, stripMm: 900, gusset: { joint: b.joint, fit: 'end' } });
        const changed = bag({
          ...b,
          stripMm: 900,
          gussetMm,
          width,
          gusset: { joint: b.joint, fit: 'end' },
        });
        for (const project of [drawn, changed]) {
          near(readingOf(project).differenceMm, 0);
          const { minX, maxX } = PathOps.bbox(pathOf(project, 'strip-cut'))!;
          near(maxX - minX, readingOf(projectAsDrawn(project)).neededMm);
        }
      }),
    );
  });

  it('carries its stitching, its holes and a second edge’s stitching with it', () => {
    const drawn = bag();
    const far = stitched('strip-cut', 'far', between(1, 2), 3);
    const [front, strip] = drawn.parts;
    const project = fitting({
      ...drawn,
      parts: [front!, { ...strip!, features: [...strip!.features, ...far] }],
    });
    const { neededMm } = readingOf(project);
    for (const id of ['strip-line', 'far', 'strip-line-holes', 'far-holes']) {
      near(PathOps.length(pathOf(project, id)), neededMm);
    }
    const holes = find(project, 'strip-line-holes');
    expect(holes.ok && holes.holes!.holes.at(-1)!.point.x).toBeCloseTo(neededMm, 6);
    expect(codesOf(project)).not.toContain('DRAWN_BEYOND_FIT');
  });

  it('keeps every corner’s number, on the piece and on its stitching', () => {
    const project = fitting(bag());
    const corners = find(project, 'strip-cut');
    if (!corners.ok) throw new Error('not fitted');
    const total = PathOps.length(corners.path);
    const points = corners.anchors.map((s) =>
      PathOps.measure(corners.path).pointAtDistance(Math.min(s!, total)),
    );
    const { neededMm } = readingOf(project);
    // Numbered from the end of the edge the outline starts with, as drawn.
    const expected = [at(neededMm, -200), at(neededMm, -160), at(0, -160), at(0, -200)];
    for (const [i, point] of points.entries()) {
      expect(Math.hypot(point.x - expected[i]!.x, point.y - expected[i]!.y)).toBeLessThan(
        100 * EPS_POINT,
      );
    }
  });

  it('keeps the same geometry between revisions, whatever else is edited', () => {
    const project = fitting(bag());
    const again: Project = {
      ...project,
      name: 'Renamed',
      parts: project.parts.map((part) => (part.id === 'front' ? { ...part, name: 'Front' } : part)),
    };
    for (const id of ['strip-cut', 'strip-line', 'strip-line-holes', 'front-line']) {
      const [a, b] = [find(project, id), find(again, id)];
      if (!a.ok || !b.ok) throw new Error(id);
      expect(b.path).toBe(a.path);
      expect(b.holes).toBe(a.holes);
    }
    expect(seamVerdict(again, seamOf(again))).toBe(seamVerdict(project, seamOf(project)));
  });

  it('is worked out the same from a cold start as after any run of edits', () => {
    fc.assert(
      fc.property(fc.array(arbBag, { minLength: 2, maxLength: 5 }), (steps) => {
        const build = (b: (typeof steps)[number]) =>
          bag({ ...b, stripMm: 700, gusset: { joint: b.joint, fit: 'end' } });
        // The gusset's features are the same objects throughout; the rest changes.
        const strip = build(steps[0]!).parts[1]!;
        const at = (b: (typeof steps)[number]) => {
          const project = build(b);
          return {
            ...project,
            parts: [project.parts[0]!, { ...strip, leatherThicknessMm: b.gussetMm }],
          };
        };
        for (const b of steps) pathOf(at(b), 'strip-cut');
        const last = at(steps.at(-1)!);
        const cold = JSON.parse(JSON.stringify(last)) as Project;
        expect(pathOf(last, 'strip-cut')).toEqual(pathOf(cold, 'strip-cut'));
        expect(pathOf(last, 'strip-line')).toEqual(pathOf(cold, 'strip-line'));
      }),
      { numRuns: 50 },
    );
  });
});

describe('a gusset that cannot be fitted (9.1c)', () => {
  const why = (project: Project): string | undefined => {
    const entry = find(project, 'strip-cut');
    if (entry.ok) return undefined;
    expect(entry.problem.code).toBe('GUSSET_NOT_FITTED');
    expect(codesOf(project)).toContain('GUSSET_NOT_FITTED');
    // Pointed at where it was drawn.
    expect(entry.location).toMatchObject({ kind: 'path' });
    return entry.problem.code === 'GUSSET_NOT_FITTED' ? entry.problem.facts.why : undefined;
  };

  it('fails by name with what stops the reading', () => {
    expect(why(fitting(bag({ gussetMm: null })))).toBe('thickness-not-said');
    expect(why(fitting(bag({ radius: 0 })))).toBe('sharp-corner');
    expect(find(fitting(bag({ radius: 0 })), 'strip-cut')).toMatchObject({
      problem: { facts: { gussetName: 'strip', panelName: 'front', seamId: 'seam' } },
    });
  });

  it('is read by its seam as what stops it, not as stitching that is missing', () => {
    // Its own stitching follows the outline that could not be fitted, so it is not there to measure.
    const read = (project: Project) => {
      const reading = gussetReading(project, seamOf(project));
      return reading?.kind === 'not-read' ? reading.why : reading?.kind;
    };
    expect(read(fitting(bag({ gussetMm: null })))).toBe('thickness-not-said');
    expect(read(fitting(bag({ radius: 0 })))).toBe('sharp-corner');
    expect(read(fitting(bag({ gussetMm: null, panelFirst: true })))).toBe('thickness-not-said');
    const project = fitting(bag());
    const gone = { holeSetId: 'gone', stretch: END_TO_END };
    const orphan = { ...project, seams: [{ ...seamOf(project), b: gone }] };
    expect(read(orphan)).toBe('side-missing');
  });

  it('fails when more must come off than the strip has straight', () => {
    // Nearly a circle: ten millimetres of it are straight.
    const strip = [
      outline('strip-cut', Shapes.roundedRect(at(0, 0), 98, 90, uniformRadii(44))),
      ...stitched('strip-cut', 'strip-line', between(3, 0), 3),
    ];
    const small = { width: 30, height: 20, radius: 8 };
    expect(why(fitting(bag({ ...small, strip, gusset: { joint: 'turned' } })))).toBe('too-short');
  });

  it('fails where the gusset tapers and must be shorter, and is parted where it must be longer', () => {
    const tapered = (length: number) => [
      outline('strip-cut', polyline([at(0, 0), at(length, 0), at(length, 30), at(0, 40)], true)),
      ...stitched('strip-cut', 'strip-line', between(3, 0), 3),
    ];
    expect(why(fitting(bag({ strip: tapered(600) })))).toBe('not-square');
    const longer = fitting(bag({ strip: tapered(300) }));
    expect(why(longer)).toBeUndefined();
    near(readingOf(longer).differenceMm, 0);
  });

  it('fails when the outline follows another, has a fold’s allowance, or its stitching is drawn', () => {
    const [front, strip] = bag().parts;
    const cut = strip!.features[0] as CutContour;
    const withStrip = (features: readonly Feature[]) =>
      fitting({ ...bag(), parts: [front!, { ...strip!, features }] });
    const follows: CutContour = {
      ...cut,
      source: {
        kind: 'derived',
        sourceId: 'front-cut',
        op: { type: 'mirror', axis: { kind: 'line', origin: at(0, 0), angleRad: 0 }, glideMm: 0 },
      },
    };
    expect(why(withStrip([follows, ...strip!.features.slice(1)]))).toBe('outline-not-drawn');
    const fold: Feature = {
      ...base('fold', 'Fold'),
      kind: 'fold-line',
      direction: 'valley',
      source: { kind: 'path', path: polyline([at(90, -200), at(90, -160)], false) },
    };
    const folded: CutContour = { ...cut, foldAllowance: { foldId: 'fold', side: 'right' } };
    expect(why(withStrip([folded, fold, ...strip!.features.slice(1)]))).toBe('opened-at-fold');
    const drawn: Feature = {
      ...(strip!.features[1] as Extract<Feature, { kind: 'stitch-line' }>),
      source: { kind: 'path', path: polyline([at(0, -197), at(360, -197)], false) },
    };
    expect(why(withStrip([cut, drawn, strip!.features[2]!]))).toBe('stitching-not-following');
  });

  it('fails when two seams would fit it, or its panel is fitted itself', () => {
    const project = fitting(bag());
    const seam = seamOf(project);
    expect(why({ ...project, seams: [seam, { ...seam, id: 'seam-2' }] })).toBe('already');

    const other: Part = {
      id: 'lining',
      name: 'lining',
      quantity: 1,
      features: [
        outline('lining-cut', Shapes.rect(at(0, 400), 100, 50)),
        ...stitched('lining-cut', 'lining-line', between(3, 0), 3),
      ],
    };
    const chained: Seam = {
      id: 'seam-2',
      a: seam.b,
      b: { holeSetId: 'lining-line-holes', stretch: END_TO_END },
      gusset: { side: 'a', joint: 'turned', fit: 'end' },
    };
    expect(why({ ...project, parts: [...project.parts, other], seams: [seam, chained] })).toBe(
      'panel-fitted',
    );
  });

  it('is not thrown by a seam whose sides are gone', () => {
    const project = fitting(bag());
    const seam = seamOf(project);
    const gone = { holeSetId: 'gone', stretch: END_TO_END };
    expect(why({ ...project, seams: [{ ...seam, b: gone }] })).toBe('side-missing');
    // With the gusset's own side gone there is no outline to name.
    expect(codesOf({ ...project, seams: [{ ...seam, a: gone }] })).toContain('SEAM_SIDE_MISSING');
  });
});

describe('what is drawn on a fitted gusset (9.1c, DR9)', () => {
  const withDrawn = (...drawn: Feature[]): Project => {
    const project = fitting(bag());
    const [front, strip] = project.parts;
    return { ...project, parts: [front!, { ...strip!, features: [...strip!.features, ...drawn] }] };
  };

  it('is a warning on the end that moves, and nothing on the other', () => {
    const slot = (x: number) => drawnLine('mark', [at(x, -190), at(x, -170)]);
    expect(codesOf(withDrawn(slot(40)))).not.toContain('DRAWN_BEYOND_FIT');
    const beyond = withDrawn(slot(340));
    const found = diagnose(beyond).find((d) => d.problem.code === 'DRAWN_BEYOND_FIT');
    expect(found).toMatchObject({
      severity: 'warning',
      partId: 'strip',
      featureId: 'mark',
      problem: {
        facts: {
          panelName: 'front',
          seamId: 'seam',
          changeMm: expect.closeTo(readingOf(projectAsDrawn(beyond)).differenceMm, 9),
        },
      },
    });
  });

  it('is not stitching mirrored about the gusset’s middle, which moves with what it mirrors', () => {
    const about = (angleRad: number): Feature => ({
      ...base('far', 'Holes'),
      kind: 'stitch-hole-set' as const,
      source: {
        kind: 'derived',
        sourceId: 'strip-line-holes',
        op: { type: 'mirror', axis: { kind: 'line', origin: at(0, -180), angleRad }, glideMm: 0 },
      },
    });
    expect(codesOf(withDrawn(about(0)))).not.toContain('DRAWN_BEYOND_FIT');
    expect(codesOf(withDrawn(about(0.4)))).toContain('DRAWN_BEYOND_FIT');
  });

  it('stays accepted while the fit is the same, and comes back when it changes', () => {
    const project = withDrawn(drawnLine('mark', [at(340, -190), at(340, -170)]));
    const warning = diagnose(project).find((d) => d.problem.code === 'DRAWN_BEYOND_FIT')!;
    const accepted = { ...project, acceptedWarnings: [acceptance(project, warning)] };
    const isAccepted = (p: Project) =>
      diagnose(p).find((d) => d.problem.code === 'DRAWN_BEYOND_FIT')?.accepted === true;
    expect(isAccepted(accepted)).toBe(true);
    const front = (path: Path): Project => ({
      ...accepted,
      parts: accepted.parts.map((part) =>
        part.id === 'front'
          ? { ...part, features: [outline('front-cut', path), ...part.features.slice(1)] }
          : part,
      ),
    });
    const moved = PathOps.transform(panelPath(160, 120, 20), MatOps.fromTranslation(at(31, 7)));
    expect(isAccepted(front(moved))).toBe(true);
    expect(isAccepted(front(panelPath(170, 120, 20)))).toBe(false);
    const thicker = accepted.parts.map((part) =>
      part.id === 'strip' ? { ...part, leatherThicknessMm: 2.4 } : part,
    );
    expect(isAccepted({ ...accepted, parts: thicker })).toBe(false);
  });

  /** Whether `code` on `on`, accepted in `before`, still is in `after`, where it is still said. */
  const accepting = (code: string, on: string, before: Project, after: Project): boolean => {
    const said = (project: Project) => {
      const found = diagnose(project).find((d) => d.problem.code === code && d.featureId === on);
      expect(found).toBeDefined();
      return found!;
    };
    const acceptedWarnings = [acceptance(before, said(before))];
    return said({ ...after, acceptedWarnings }).accepted === true;
  };

  it('stays accepted when the gusset is moved whole, away from its panel', () => {
    const moved = (by: Vec2): Project => {
      const m = MatOps.fromTranslation(by);
      const [front, strip] = fitting(bag({ stripMoved: m })).parts;
      const ends = [at(340, -190), at(340, -170)].map((p) => MatOps.apply(m, p));
      const features = [...strip!.features, drawnLine('mark', ends)];
      return { ...fitting(bag()), parts: [front!, { ...strip!, features }] };
    };
    for (const by of [at(10, 0), at(0, -10), at(7, 3)]) {
      expect(accepting('DRAWN_BEYOND_FIT', 'mark', moved(at(0, 0)), moved(by))).toBe(true);
    }
  });

  it('a hole accepted near a fitted outline’s edge is said again when the fit is another', () => {
    const { maxX } = PathOps.bbox(pathOf(fitting(bag()), 'strip-cut'))!;
    // Its rim is 1 mm from the end that moves.
    const rivet = (endMm: number): Feature => ({
      ...base('rivet', 'Rivet'),
      kind: 'hardware-hole',
      hardwareType: 'rivet',
      source: { kind: 'shape', shape: { type: 'circle', centre: at(endMm - 3, -180), radius: 2 } },
    });
    const punched = (more: Bag = {}, endMm = maxX): Project => {
      const project = fitting(bag(more));
      const [front, strip] = project.parts;
      return {
        ...project,
        parts: [front!, { ...strip!, features: [...strip!.features, rivet(endMm)] }],
      };
    };
    const stays = (more: Bag) =>
      accepting('HOLE_TOO_CLOSE_TO_EDGE', 'rivet', punched(), punched(more));
    expect(stays({})).toBe(true);
    expect(stays({ panelMoved: MatOps.fromTranslation(at(-40, 9)) })).toBe(true);
    // The panel 0.2 mm shorter takes 0.4 mm off the gusset.
    expect(stays({ height: 119.8 })).toBe(false);
    expect(stays({ gussetMm: 1.5 })).toBe(false);

    // The panel's stitching drawn, and its edge made outside it: only the edge
    // says how far in the stitching is, and nothing the seam names reads it.
    const outside = (marginMm: number, by = at(0, 0)): Bag => {
      const line = Shapes.roundedRect(by, 154, 114, uniformRadii(17));
      const op = { type: 'offset', distanceMm: marginMm, side: 'outward', run: { kind: 'whole' } };
      return {
        stripMm: 600,
        panelStretch: { kind: 'whole' },
        panel: [
          {
            ...base('front-line', 'Stitch line'),
            kind: 'stitch-line',
            source: { kind: 'path', path: line },
          },
          stitched('x', 'front-line', { kind: 'whole' }, 3)[1]!,
          {
            ...outline('front-cut', line),
            source: { kind: 'derived', sourceId: 'front-line', op },
          } as Feature,
        ],
      };
    };
    const end = PathOps.bbox(pathOf(fitting(bag(outside(3))), 'strip-cut'))!.maxX;
    const kept = (more: Bag) =>
      accepting('HOLE_TOO_CLOSE_TO_EDGE', 'rivet', punched(outside(3), end), punched(more, end));
    expect(kept(outside(3))).toBe(true);
    expect(kept(outside(3, at(-40, 9)))).toBe(true);
    expect(kept(outside(2.9))).toBe(false);
  });

  it('a rivet accepted on its stitching is said again when the panel makes the fit another', () => {
    const rivet: Feature = {
      ...base('rivet', 'Rivet'),
      kind: 'hardware-hole',
      hardwareType: 'rivet',
      source: { kind: 'shape', shape: { type: 'circle', centre: at(61, -197), radius: 5 } },
    };
    const sewn = (more: Bag = {}): Project => {
      const project = fitting(bag(more), 'start');
      const [front, strip] = project.parts;
      return { ...project, parts: [front!, { ...strip!, features: [...strip!.features, rivet] }] };
    };
    const stays = (more: Bag) => accepting('HARDWARE_OVER_STITCHING', 'rivet', sewn(), sewn(more));
    expect(stays({ panelMoved: MatOps.fromTranslation(at(-40, 9)) })).toBe(true);
    expect(stays({ height: 100 })).toBe(false);
    expect(stays({ gussetMm: 2.4 })).toBe(false);
  });
});

describe('the holes of a gusset set outside its panel (9.1c, DR7)', () => {
  it('are paired where the strip reaches the panel’s, not where the two lines measure alike', () => {
    // As many holes on both, evenly spaced: the strip's are further apart, and
    // round each corner it has further still to go.
    const project = fitting(bag());
    const count = 97;
    const spread = (id: string, lengthMm: number): Feature =>
      ({
        ...stitched('x', id, { kind: 'whole' }, 3)[1]!,
        source: {
          kind: 'derived',
          sourceId: id,
          op: {
            type: 'stitch-holes',
            pitchMm: lengthMm / (count - 1),
            mode: 'fit-whole',
            corners: 'continuous',
          },
        },
      }) as Feature;
    const { panelMm, neededMm } = readingOf(project);
    const even: Project = {
      ...project,
      parts: project.parts.map((part) => ({
        ...part,
        features: [
          ...part.features.slice(0, 2),
          part.id === 'front' ? spread('front-line', panelMm) : spread('strip-line', neededMm),
        ],
      })),
    };
    const verdict = seamVerdict(even, seamOf(even));
    if (!verdict.ok) throw new Error(verdict.problem.code);
    expect([verdict.countA, verdict.countB]).toEqual([count, count]);
    // Taken alike they would end apart by the whole difference.
    const { gusset: _, ...plain } = seamOf(even);
    const alike = seamVerdict(even, plain);
    if (!alike.ok) throw new Error(alike.problem.code);
    expect(alike.driftMm).toBeCloseTo(neededMm - panelMm, 6);
    expect(verdict.driftMm).toBeLessThan(alike.driftMm / 2);
    expect(verdict.severity).toBe('warning');
    // Turned, one line lies on the other and nothing is counted twice.
    const turned = { ...seamOf(even), gusset: { side: 'a', joint: 'turned' } } as const;
    const same = seamVerdict(even, turned);
    expect(same).toMatchObject({ driftMm: alike.driftMm });
  });
});

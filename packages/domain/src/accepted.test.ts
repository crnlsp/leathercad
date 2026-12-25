import { uniformRadii, type Vec2, PathOps } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { acceptance } from './accepted.js';
import { countBySeverity } from './badges.js';
import { diagnose } from './diagnose.js';
import {
  DEFAULT_SETTINGS,
  type AcceptedWarning,
  type Cause,
  type Feature,
  type PocketRequirement,
  type Project,
} from './feature.js';
import { problemKey, type Diagnostic } from './problems/index.js';

// ——— Builders ————————————————————————————————————————————————————————————

const base = (id: string, name: string) => ({ id, name, visible: true, locked: false });

/** A `width` × 75 panel at `origin`, drawn as a rectangle or a path, stitched `inset` in, holed at 3.85. */
function stitchedPanel(
  inset: number,
  origin: Vec2 = { x: 0, y: 0 },
  { width = 105, drawn = false }: { width?: number; drawn?: boolean } = {},
): Feature[] {
  const { x, y } = origin;
  return [
    {
      ...base('cut-1', 'Outline'),
      kind: 'cut-contour',
      role: 'outer',
      source: drawn
        ? {
            kind: 'path',
            path: PathOps.polyline(
              [
                { x, y },
                { x: x + width, y },
                { x: x + width, y: y + 75 },
                { x, y: y + 75 },
              ],
              true,
            ),
          }
        : {
            kind: 'shape',
            shape: { type: 'rect', origin, width, height: 75, radii: uniformRadii(8), rotation: 0 },
          },
    },
    {
      ...base('stitch-1', 'Stitch line'),
      kind: 'stitch-line',
      source: {
        kind: 'derived',
        sourceId: 'cut-1',
        op: { type: 'offset', distanceMm: inset, side: 'inward', run: { kind: 'whole' } },
      },
    },
    {
      ...base('holes-1', 'Stitch holes'),
      kind: 'stitch-hole-set',
      source: {
        kind: 'derived',
        sourceId: 'stitch-1',
        op: { type: 'stitch-holes', pitchMm: 3.85, mode: 'fit-whole', corners: 'continuous' },
      },
    },
  ];
}

/** The bifold's card pocket (D20): 89 mm between drawn stitch lines. */
function pocket(holds: PocketRequirement, width = 89): Feature[] {
  return [
    {
      ...base('cut-1', 'Outline'),
      kind: 'cut-contour',
      role: 'outer',
      source: {
        kind: 'path',
        path: PathOps.polyline(
          [
            { x: -3, y: -60 },
            { x: width + 3, y: -60 },
            { x: width + 3, y: 0 },
            { x: -3, y: 0 },
          ],
          true,
        ),
      },
    },
    {
      ...base('stitch-1', 'Stitch line'),
      kind: 'stitch-line',
      source: {
        kind: 'path',
        path: PathOps.polyline(
          [
            { x: 0, y: -4 },
            { x: 0, y: -57 },
            { x: width, y: -57 },
            { x: width, y: -4 },
          ],
          false,
        ),
      },
      holds,
    },
  ];
}

const card = (easeMm: number): PocketRequirement => ({
  content: { kind: 'id-1' },
  easeMm,
  fully: false,
});

function project(features: Feature[], acceptedWarnings?: AcceptedWarning[]): Project {
  return {
    id: 'proj',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part-0', name: 'Part 0', quantity: 1, features }],
    ...(acceptedWarnings === undefined ? {} : { acceptedWarnings }),
  };
}

const warningOf = (p: Project, code: string): Diagnostic => {
  const found = diagnose(p).find((d) => d.problem.code === code && d.severity === 'warning');
  if (found === undefined) throw new Error(`no ${code} warning`);
  return found;
};

/** Accepts `code`'s warning in `before`, then lists `after`'s diagnostics with that acceptance stored. */
function acceptedIn(before: Feature[], code: string, after: Feature[] = before): Diagnostic[] {
  const accepted = acceptance(project(before), warningOf(project(before), code));
  return [...diagnose(project(after, [accepted]))];
}

/** The same acceptance after it has been through a save: JSON with six decimals. */
const saved = (entry: AcceptedWarning): AcceptedWarning =>
  JSON.parse(
    JSON.stringify(entry, (_, v: unknown) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)),
  ) as AcceptedWarning;

// ——— Tests ———————————————————————————————————————————————————————————————

describe('accepting a warning (9.16)', () => {
  it('stores its key and what it was found from: for DR8, the requirement and the ease', () => {
    const p = project(pocket(card(4)));
    const narrow = warningOf(p, 'POCKET_TOO_NARROW');
    expect(acceptance(p, narrow)).toEqual({
      problemKey: problemKey(narrow.problem),
      cause: { content: { kind: 'id-1' }, easeMm: 4, fully: false },
    });
  });

  it('marks the accepted warning, and only it', () => {
    const found = acceptedIn(pocket(card(4)), 'POCKET_TOO_NARROW');
    expect(found.filter((d) => d.accepted === true).map((d) => d.problem.code)).toEqual([
      'POCKET_TOO_NARROW',
    ]);
  });

  it('leaves a project with nothing accepted listed exactly as before', () => {
    const p = project(pocket(card(4)));
    expect(diagnose({ ...p, acceptedWarnings: [] })).toEqual(diagnose(p));
    expect(diagnose(p).some((d) => 'accepted' in d)).toBe(false);
  });

  it('is not counted: Print and the drawer count only what is not accepted', () => {
    const found = acceptedIn(pocket(card(4)), 'POCKET_TOO_NARROW');
    expect(countBySeverity(found).warning).toBe(
      found.filter((d) => d.severity === 'warning').length - 1,
    );
  });

  it('a DR8 warning comes back when its requirement or ease changes, never otherwise', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }).map((t) => t / 10),
        fc.integer({ min: 1, max: 100 }).map((t) => t / 10),
        fc.integer({ min: 70, max: 85 }),
        (ease, otherEase, width) => {
          const before = pocket(card(ease), width);
          const narrow = (features: Feature[]) =>
            acceptedIn(before, 'POCKET_TOO_NARROW', features).find(
              (d) => d.problem.code === 'POCKET_TOO_NARROW',
            );
          // Another width — a resized pocket — is not its cause: still accepted.
          expect(narrow(pocket(card(ease), width - 1))?.accepted).toBe(true);
          // The ease is.
          const eased = narrow(pocket(card(otherEase), width));
          expect(eased?.accepted).toBe(otherEase === ease ? true : undefined);
          // And so is what it holds, the same key (SF-H6) notwithstanding.
          const passport = narrow(
            pocket(
              { content: { kind: 'size', widthMm: 125, heightMm: 88 }, easeMm: ease, fully: false },
              width,
            ),
          );
          expect(passport?.accepted).toBeUndefined();
        },
      ),
    );
  });

  it('any other warning is found from stored parameters: moved anywhere it stays accepted', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 5, max: 14 }).map((t) => t / 10),
        fc.integer({ min: -10_000_000, max: 10_000_000 }).map((t) => t / 10_000),
        fc.integer({ min: -10_000_000, max: 10_000_000 }).map((t) => t / 10_000),
        fc.boolean(),
        (inset, x, y, drawn) => {
          const close = (features: Feature[]) =>
            acceptedIn(
              stitchedPanel(inset, undefined, { drawn }),
              'HOLE_TOO_CLOSE_TO_EDGE',
              features,
            ).find((d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE');
          expect(close(stitchedPanel(inset, { x, y }, { drawn }))?.accepted).toBe(true);
        },
      ),
    );
  });

  it('any other warning comes back when an inset or the outline changes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 5, max: 14 }).map((t) => t / 10),
        fc.boolean(),
        (inset, drawn) => {
          const close = (features: Feature[]) =>
            acceptedIn(
              stitchedPanel(inset, undefined, { drawn }),
              'HOLE_TOO_CLOSE_TO_EDGE',
              features,
            ).find((d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE');
          expect(close(stitchedPanel(inset - 0.2, undefined, { drawn }))?.accepted).toBeUndefined();
          expect(
            close(stitchedPanel(inset, undefined, { drawn, width: 110 }))?.accepted,
          ).toBeUndefined();
        },
      ),
    );
  });

  /** A left piece, and a right one that mirrors all of it (3.7b) and has these of its own. */
  const mirroredPair = (
    features: readonly Feature[],
    own: readonly Feature[] = [],
    angleRad = Math.PI / 2,
  ): Project => {
    const counterpart = (feature: Feature): Feature =>
      ({
        ...feature,
        id: `${feature.id}-2`,
        source: {
          kind: 'derived',
          sourceId: feature.id,
          op: {
            type: 'mirror',
            axis: { kind: 'line', origin: { x: -50, y: 0 }, angleRad },
            glideMm: 0,
          },
        },
      }) as Feature;
    const left = { id: 'left', name: 'Left', quantity: 1, features };
    const counterparts = features.map(counterpart);
    const right = { ...left, id: 'right', name: 'Right', features: [...counterparts, ...own] };
    return { ...project([]), parts: [left, right] };
  };

  const rectangle = (width: number, x = 0): Feature => ({
    ...base('cut', 'Outline'),
    kind: 'cut-contour',
    role: 'outer',
    source: {
      kind: 'shape',
      shape: {
        type: 'rect',
        origin: { x, y: 0 },
        width,
        height: 60,
        radii: uniformRadii(0),
        rotation: 0,
      },
    },
  });
  /** A 4 mm hole, its rim this far from the left edge. */
  const rivet = (edgeMm: number): Feature => ({
    ...base('hole', 'Rivet'),
    kind: 'hardware-hole',
    hardwareType: 'rivet',
    source: {
      kind: 'shape',
      shape: { type: 'circle', centre: { x: edgeMm + 2, y: 30 }, radius: 2 },
    },
  });
  const line = (kind: 'stitch-line' | 'marking-line', lengthMm: number) =>
    ({
      ...base('line', 'Line'),
      kind,
      source: {
        kind: 'path',
        path: PathOps.polyline(
          [
            { x: 20, y: 30 },
            { x: 20 + lengthMm, y: 30 },
          ],
          false,
        ),
      },
    }) as Feature;
  const holesOn = (id: string, sourceId: string, pitchMm: number): Feature => ({
    ...base(id, 'Holes'),
    kind: 'stitch-hole-set',
    source: {
      kind: 'derived',
      sourceId,
      op: { type: 'stitch-holes', pitchMm, mode: 'fit-whole', corners: 'continuous' },
    },
  });
  const punched = (pitchMm: number): Feature[] => [
    rectangle(100),
    line('marking-line', 40),
    {
      ...base('hole', 'Row'),
      kind: 'hole-row',
      source: { kind: 'derived', sourceId: 'line', op: { type: 'hole-row', pitchMm, radiusMm: 2 } },
    },
  ];

  it.each<[string, string, Feature[], Feature[], Feature[]?]>([
    [
      'its hole moves',
      'HOLE_TOO_CLOSE_TO_EDGE',
      [rectangle(100), rivet(1)],
      [rectangle(100), rivet(0.1)],
    ],
    [
      'its outline changes',
      'HOLE_TOO_CLOSE_TO_EDGE',
      [rectangle(100), rivet(1)],
      [rectangle(90), rivet(1)],
    ],
    [
      'its outline moves under a hole drawn on the mirrored piece',
      'HOLE_TOO_CLOSE_TO_EDGE',
      [rectangle(100)],
      [rectangle(100, 0.3)],
      [{ ...rivet(-105), id: 'hole-2' }],
    ],
    ['its row is closer set', 'HOLES_OVERLAP', punched(3), punched(2)],
    [
      'the line it is holed along is shorter',
      'HOLE_SPACING_DEVIATION',
      [line('stitch-line', 5.8)],
      [line('stitch-line', 5.4)],
      [holesOn('hole-2', 'line-2', 4)],
    ],
  ])(
    'on a mirrored piece it comes back when, on the original, %s: %s',
    (_, code, was, is, own = []) => {
      const said = (p: Project) => {
        const found = diagnose(p).find((d) => d.problem.code === code && d.featureId === 'hole-2');
        expect(found?.severity).toBe('warning');
        return found!;
      };
      const before = mirroredPair(was, own);
      const acceptedWarnings = [acceptance(before, said(before))];
      expect(said({ ...before, acceptedWarnings }).accepted).toBe(true);
      expect(said({ ...mirroredPair(is, own), acceptedWarnings }).accepted).toBeUndefined();
    },
  );

  it('on a mirrored piece it comes back when either piece is turned', () => {
    // As it does on a piece of its own: only where a piece lies is left out.
    const said = (p: Project) => diagnose(p).find((d) => d.featureId === 'hole-2')!;
    const drawn = [rectangle(100), rivet(1)];
    const upright = mirroredPair(drawn);
    const acceptedWarnings = [acceptance(upright, said(upright))];
    // A mirror's angle is the counterpart turned, or its original.
    const turned = said({ ...mirroredPair(drawn, [], Math.PI / 3), acceptedWarnings });
    expect([turned.severity, turned.accepted]).toEqual(['warning', undefined]);
  });

  it('comes back when the fold its hole is mirrored about moves', () => {
    const folded = (x: number): Project => {
      const fold = {
        ...base('fold', 'Fold'),
        kind: 'fold-line',
        direction: 'valley',
        source: {
          kind: 'path',
          path: PathOps.polyline(
            [
              { x, y: 0 },
              { x, y: 60 },
            ],
            false,
          ),
        },
      } as Feature;
      const op = { type: 'mirror', axis: { kind: 'fold', foldId: 'fold' }, glideMm: 0 } as const;
      const counterpart = {
        ...rivet(1),
        id: 'hole-2',
        source: { kind: 'derived', sourceId: 'hole', op },
      } as Feature;
      return project([rectangle(100), fold, rivet(1), counterpart]);
    };
    const said = (p: Project) => diagnose(p).find((d) => d.featureId === 'hole-2')!;
    const acceptedWarnings = [acceptance(folded(50), said(folded(50)))];
    expect(said({ ...folded(50), acceptedWarnings }).accepted).toBe(true);
    // Half a millimetre nearer the far edge, and still a warning.
    const moved = said({ ...folded(50.25), acceptedWarnings });
    expect([moved.severity, moved.accepted]).toEqual(['warning', undefined]);

    // And with the fold on another piece, as a file from before Q11 may hold it.
    const apart = (x: number): Project => {
      const [cut, fold, ...holes] = folded(x).parts[0]!.features;
      const piece = { name: 'Piece', quantity: 1 };
      const parts = [
        { ...piece, id: 'a', features: [cut!, ...holes] },
        { ...piece, id: 'b', features: [fold!] },
      ];
      return { ...project([]), parts };
    };
    const across = [acceptance(apart(50), said(apart(50)))];
    expect(said({ ...apart(50), acceptedWarnings: across }).accepted).toBe(true);
    const parted = said({ ...apart(50.25), acceptedWarnings: across });
    expect([parted.severity, parted.accepted]).toEqual(['warning', undefined]);
  });

  it('on a line that follows another piece’s, as an older file may hold, it comes back when either moves', () => {
    // A command refuses to make one (Q11), and a file from before that opens.
    const across = (x: number, by: number): Project => {
      const [cut, stitch, holes] = stitchedPanel(1, { x, y: 0 });
      const near = [{ ...stitchedPanel(1, { x: by, y: 0 })[0]!, id: 'near' }, stitch!, holes!];
      const piece = { name: 'Piece', quantity: 1 };
      return {
        ...project([]),
        parts: [
          { ...piece, id: 'a', features: [cut!] },
          { ...piece, id: 'b', features: near },
        ],
      };
    };
    const said = (p: Project) => warningOf(p, 'HOLE_TOO_CLOSE_TO_EDGE');
    const acceptedWarnings = [acceptance(across(0, 0), said(across(0, 0)))];
    const accepted = (x: number, by: number) =>
      said({ ...across(x, by), acceptedWarnings }).accepted;
    expect(accepted(0, 0)).toBe(true);
    expect(accepted(20, 20)).toBe(true);
    expect(accepted(0.2, 0)).toBeUndefined();
    expect(accepted(0, 0.2)).toBeUndefined();
  });

  it('on a seam’s mirrored side it comes back when the original’s pitch changes', () => {
    const whole = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
    /** 40 mm mirrored from the left, sewn to 41 mm: as many holes, 1 mm out by the last. */
    const sewn = (pitchMm: number): Project => {
      const pair = mirroredPair([line('stitch-line', 40), holesOn('hole', 'line', pitchMm)]);
      const other = [{ ...line('stitch-line', 41), id: 'other' }, holesOn('others', 'other', 4)];
      return {
        ...pair,
        parts: [...pair.parts, { id: 'b', name: 'B', quantity: 1, features: other }],
        seams: [
          {
            id: 'seam',
            a: { holeSetId: 'hole-2', stretch: whole },
            b: { holeSetId: 'others', stretch: whole },
          },
        ],
      };
    };
    const said = (p: Project) => warningOf(p, 'SEAM_HOLES_DRIFT');
    const acceptedWarnings = [acceptance(sewn(4), said(sewn(4)))];
    expect(said({ ...sewn(4), acceptedWarnings }).accepted).toBe(true);
    expect(said({ ...sewn(4.1), acceptedWarnings }).accepted).toBeUndefined();
  });

  describe('an acceptance as 1.7 and 1.8 stored it', () => {
    /** The subject, what it follows on its own piece, then the piece's cut outlines. */
    const stored = (...features: Feature[]) =>
      features.map(({ id, kind, source }) => ({ id, kind, source })) as unknown as Cause;
    const holds = (p: Project, subject: string, cause: Cause) => {
      const warning = diagnose(p).find((d) => d.featureId === subject && d.severity === 'warning')!;
      const entry = saved({ problemKey: problemKey(warning.problem), cause });
      return diagnose({ ...p, acceptedWarnings: [entry] }).some((d) => d.accepted === true);
    };

    it.each([false, true])('still holds on a piece that reads no other, drawn: %s', (drawn) => {
      const [cut, stitch, holes] = stitchedPanel(1, undefined, { drawn });
      const cause = stored(holes!, stitch!, cut!);
      expect(holds(project([cut!, stitch!, holes!]), 'holes-1', cause)).toBe(true);
    });

    it('is said once more on a mirrored piece, whose original it did not hold', () => {
      const pair = mirroredPair([rectangle(100), rivet(1)]);
      const [cut, hole] = pair.parts[1]!.features;
      expect(holds(pair, 'hole-2', stored(hole!, cut!))).toBe(false);
    });
  });

  it('whatever a file holds as a cause is read, and accepts nothing by chance', () => {
    const p = mirroredPair([rectangle(100), rivet(1)]);
    const warning = diagnose(p).find((d) => d.featureId === 'hole-2')!;
    const [{ id, kind }] = [p.parts[1]!.features[1]!];
    fc.assert(
      fc.property(fc.jsonValue(), fc.jsonValue(), (anything, source) => {
        for (const cause of [anything, [{ id, kind, source }], [source, source, source, source]]) {
          const entry = { problemKey: problemKey(warning.problem), cause } as AcceptedWarning;
          const found = diagnose({ ...p, acceptedWarnings: [entry] });
          expect(found.some((d) => d.accepted === true)).toBe(false);
        }
      }),
    );
  });

  it('stores nothing computed: every value in a cause is one the project itself stores', () => {
    const leaves = (value: unknown): unknown[] =>
      value !== null && typeof value === 'object' ? Object.values(value).flatMap(leaves) : [value];
    const pair = mirroredPair([rectangle(100), rivet(1)]);
    for (const [p, code] of [
      [project(stitchedPanel(1)), 'HOLE_TOO_CLOSE_TO_EDGE'],
      [project(stitchedPanel(1, { x: 3.3, y: -7.1 }, { drawn: true })), 'HOLE_TOO_CLOSE_TO_EDGE'],
      [project(pocket(card(4))), 'POCKET_TOO_NARROW'],
      // The counterpart's, found from another piece.
      [{ ...pair, parts: pair.parts.toReversed() }, 'HOLE_TOO_CLOSE_TO_EDGE'],
    ] as const) {
      const stored = new Set(leaves(p.parts));
      const { cause } = acceptance(p, warningOf(p, code));
      // An outline drawn as a path is held as text: its words are its values.
      const read = (value: unknown): unknown[] =>
        typeof value === 'string' && value.includes(' ')
          ? value
              .split(/[ ,]/)
              .filter((word) => word !== '~')
              .map((word) => (/^[a-z]/.test(word) ? word : Number(word)))
          : [value];
      for (const value of leaves(cause).flatMap(read))
        expect(stored, `${code}: ${String(value)}`).toContain(value);
    }
  });

  it('a renamed subject is the same cause', () => {
    const before = stitchedPanel(1);
    const renamed = before.map((f) => ({ ...f, name: `${f.name} renamed` }));
    const found = acceptedIn(before, 'HOLE_TOO_CLOSE_TO_EDGE', renamed);
    expect(found.find((d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE')?.accepted).toBe(true);
  });

  it('survives a save: its numbers written to six decimals still match', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 5, max: 14 }).map((t) => t / 10),
        (inset) => {
          const features = stitchedPanel(inset);
          const entry = saved(
            acceptance(project(features), warningOf(project(features), 'HOLE_TOO_CLOSE_TO_EDGE')),
          );
          const found = diagnose(project(features, [entry]));
          expect(found.find((d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE')?.accepted).toBe(
            true,
          );
        },
      ),
    );
  });

  it('an error is never accepted, even with a stored entry that names it', () => {
    const features = stitchedPanel(60);
    const error = diagnose(project(features)).find((d) => d.severity === 'error');
    expect(error).toBeDefined();
    expect(() => acceptance(project(features), error!)).toThrow(RangeError);
    const forged: AcceptedWarning = { problemKey: problemKey(error!.problem), cause: null };
    expect(diagnose(project(features, [forged])).some((d) => d.accepted === true)).toBe(false);
  });
});

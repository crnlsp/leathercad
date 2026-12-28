import { EPS_AREA, EPS_LENGTH, approxEq } from '@leathercad/core';
import {
  MatOps,
  PathOps,
  Shapes,
  polyline,
  uniformRadii,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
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
  type Part,
  type Project,
  type Seam,
} from './feature.js';
import { THREAD_ROUND_MM, THREAD_STITCH_FACTOR, productionSummary } from './productionSummary.js';

const base = (id: string, name: string, visible = true) => ({ id, name, visible, locked: false });

const rect = (width: number, height: number): Path =>
  Shapes.roundedRect({ x: 0, y: 0 }, width, height, uniformRadii(0));

const outline = (path: Path, role: 'outer' | 'inner' = 'outer', id = 'outline'): Feature => ({
  ...base(id, role === 'outer' ? 'Outline' : 'Cut-out'),
  kind: 'cut-contour',
  role,
  source: { kind: 'path', path },
});

/** A stitch line 3.5 mm inside the outline, and the holes along it. */
const stitching = (from = 'outline', suffix = ''): Feature[] => [
  {
    ...base(`line${suffix}`, 'Stitch line'),
    kind: 'stitch-line',
    source: {
      kind: 'derived',
      sourceId: from,
      op: { type: 'offset', distanceMm: 3.5, side: 'inward', run: { kind: 'whole' } },
    },
  },
  {
    ...base(`holes${suffix}`, 'Stitch holes'),
    kind: 'stitch-hole-set',
    source: {
      kind: 'derived',
      sourceId: `line${suffix}`,
      // An iron whose pitch no whole-millimetre length divides at a half, so a turn
      // of the piece cannot tip a count.
      op: { type: 'stitch-holes', pitchMm: 3.85, mode: 'fit-whole', corners: 'hole-at-corner' },
    },
  },
];

const rivet = (id: string, x: number, diameterMm: number, type: 'rivet' | 'snap' = 'rivet') =>
  ({
    ...base(id, 'Rivet'),
    kind: 'hardware-hole',
    hardwareType: type,
    source: {
      kind: 'shape',
      shape: { type: 'circle', centre: { x, y: 10 }, radius: diameterMm / 2 },
    },
  }) satisfies Feature;

const piece = (id: string, quantity: number, ...features: Feature[]): Part => ({
  id,
  name: id,
  quantity,
  features,
});

const projectOf = (parts: Part[], seams?: Seam[]): Project => ({
  id: 'project',
  name: 'Summary',
  settings: DEFAULT_SETTINGS,
  parts,
  ...(seams === undefined ? {} : { seams }),
});

const summaryOf = (project: Project) => productionSummary(evaluate(project));

describe('the production summary (9.12)', () => {
  it('counts a piece, its net leather and nothing else for a bare outline', () => {
    const summary = summaryOf(projectOf([piece('Panel', 1, outline(rect(40, 20)))]));
    expect(summary.pieces.map((p) => [p.name, p.quantity, p.holes])).toEqual([['Panel', 1, 0]]);
    expect(summary.toCut).toBe(1);
    expect(summary.holes).toBe(0);
    expect(summary.hardware).toEqual([]);
    expect(summary.threadMm).toBe(0);
    expect(approxEq(summary.leatherMm2, 800, EPS_AREA)).toBe(true);
  });

  it('takes the cut-outs out of the leather', () => {
    const summary = summaryOf(
      projectOf([
        piece(
          'Panel',
          1,
          outline(rect(40, 20)),
          outline(
            PathOps.transform(rect(10, 5), MatOps.fromTranslation({ x: 5, y: 5 })),
            'inner',
            'slot',
          ),
        ),
      ]),
    );
    expect(approxEq(summary.leatherMm2, 750, EPS_AREA)).toBe(true);
  });

  it('leaves out what is not cut: a hidden outline, no outline, an open outline', () => {
    const hidden: Feature = { ...outline(rect(40, 20)), visible: false };
    const open: Feature = outline(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 20 },
        ],
        false,
      ),
    );
    const summary = summaryOf(
      projectOf([
        piece('Hidden', 1, hidden),
        piece('Open', 1, open),
        piece('Words', 1, {
          ...base('words', 'Label'),
          kind: 'text-label',
          source: { kind: 'text', text: 'hi', at: { x: 0, y: 0 }, sizeMm: 5, rotationRad: 0 },
        }),
        piece('Panel', 2, outline(rect(10, 10))),
      ]),
    );
    expect(summary.pieces.map((p) => p.name)).toEqual(['Panel']);
    expect(summary.toCut).toBe(2);
  });

  it('counts the holes of a piece once per piece, and in all times its quantity', () => {
    const p = projectOf([piece('Panel', 3, outline(rect(60, 40)), ...stitching())]);
    const summary = summaryOf(p);
    const perPiece = summary.pieces[0]?.holes ?? 0;
    expect(perPiece).toBeGreaterThan(10);
    expect(summary.holes).toBe(perPiece * 3);
  });

  it('counts hardware by type and diameter, as holes, times the quantity', () => {
    const summary = summaryOf(
      projectOf([
        piece(
          'Strap',
          2,
          outline(rect(80, 20)),
          rivet('r1', 10, 4),
          rivet('r2', 20, 4),
          rivet('r3', 30, 5),
          rivet('s1', 40, 4, 'snap'),
        ),
      ]),
    );
    expect(summary.hardware).toEqual([
      { name: null, hardwareType: 'rivet', diameterMm: 4, holes: 4, pieces: 4 },
      { name: null, hardwareType: 'rivet', diameterMm: 5, holes: 2, pieces: 2 },
      { name: null, hardwareType: 'snap', diameterMm: 4, holes: 2, pieces: 2 },
    ]);
  });

  it('counts a pair of holes that meet across a fold as one piece of hardware', () => {
    const fold: Feature = {
      ...base('fold', 'Fold'),
      kind: 'fold-line',
      direction: 'valley',
      source: {
        kind: 'path',
        path: polyline(
          [
            { x: 50, y: 0 },
            { x: 50, y: 20 },
          ],
          false,
        ),
      },
    };
    const mirrored: Feature = {
      ...base('r2', 'Rivet mirrored'),
      kind: 'hardware-hole',
      hardwareType: 'rivet',
      source: {
        kind: 'derived',
        sourceId: 'r1',
        op: { type: 'mirror', axis: { kind: 'fold', foldId: 'fold' }, glideMm: 0 },
      },
    };
    const summary = summaryOf(
      projectOf([piece('Fob', 1, outline(rect(100, 20)), fold, rivet('r1', 30, 4), mirrored)]),
    );
    expect(summary.hardware).toHaveLength(1);
    expect(summary.hardware[0]).toMatchObject({
      hardwareType: 'rivet',
      diameterMm: 4,
      holes: 2,
      pieces: 1,
    });
  });

  describe('the list to buy from (9.38)', () => {
    const LINE_24: Fastener = { name: 'Line 24 snap', widthMm: 14.3 };
    const RIVET_9: Fastener = { name: 'Rivet 9 mm', widthMm: 9 };
    const named = (
      id: string,
      x: number,
      fastener: Fastener,
      own: Partial<HardwareHole> = {},
      diameterMm = 4,
    ): Feature => ({ ...rivet(id, x, diameterMm, 'snap'), fastener, ...own });
    const elsewhere = { countedElsewhere: true } as const;

    /** Holes 20 mm apart along an 80 mm line: five. */
    const row = (id: string, fastener?: Fastener): [Feature, HoleRow] => [
      {
        ...base(`${id}-mark`, 'Rivets'),
        kind: 'marking-line',
        purpose: 'other',
        source: {
          kind: 'path',
          path: polyline(
            [
              { x: 10, y: 30 },
              { x: 90, y: 30 },
            ],
            false,
          ),
        },
      },
      {
        ...base(id, 'Row of holes'),
        kind: 'hole-row',
        source: {
          kind: 'derived',
          sourceId: `${id}-mark`,
          op: { type: 'hole-row', pitchMm: 20, radiusMm: 1.5 },
        },
        ...(fastener === undefined ? {} : { fastener }),
      },
    ];
    const fold: Feature = {
      ...base('fold', 'Fold'),
      kind: 'fold-line',
      direction: 'valley',
      source: {
        kind: 'path',
        path: polyline(
          [
            { x: 50, y: 0 },
            { x: 50, y: 40 },
          ],
          false,
        ),
      },
    };
    const ACROSS: MirrorAxis = { kind: 'fold', foldId: 'fold' };
    const upright = (x: number): MirrorAxis => ({
      kind: 'line',
      origin: { x, y: 0 },
      angleRad: Math.PI / 2,
    });
    /** Not the fold's line, so what it mirrors does not meet when the piece is folded. */
    const BESIDE = upright(55);
    const mirrored = <F extends Feature>(of: F, id: string, axis: MirrorAxis): Feature =>
      ({
        ...of,
        id,
        source: {
          kind: 'derived',
          sourceId: of.id,
          op: { type: 'mirror', axis, glideMm: 0 },
        },
      }) as Feature;

    const cut = (id: string) => outline(rect(100, 40), 'outer', `${id}-outline`);
    const listOf = (...parts: Part[]) => summaryOf(projectOf(parts)).hardware;

    it('one snap through a flap and a body is one snap', () => {
      const flap = piece('Flap', 1, cut('flap'), named('cap', 20, LINE_24));
      const body = (own: Partial<HardwareHole>) =>
        piece('Body', 1, cut('body'), named('post', 20, LINE_24, own, 3));

      // Nothing is guessed from where they lie: the maker says it.
      expect(listOf(flap, body({}))).toEqual([{ ...LINE_24, holes: 2, pieces: 2 }]);
      expect(listOf(flap, body(elsewhere))).toEqual([{ ...LINE_24, holes: 2, pieces: 1 }]);
    });

    it('two bodies cut take two snaps, whichever hole counts', () => {
      const snap = (flap: Partial<HardwareHole>, body: Partial<HardwareHole>) =>
        listOf(
          piece('Flap', 2, cut('flap'), named('cap', 20, LINE_24, flap)),
          piece('Body', 2, cut('body'), named('post', 20, LINE_24, body)),
        );
      expect(snap({}, elsewhere)).toEqual([{ ...LINE_24, holes: 4, pieces: 2 }]);
      expect(snap(elsewhere, {})).toEqual([{ ...LINE_24, holes: 4, pieces: 2 }]);
    });

    it('a rivet row of five on a piece cut twice is ten', () => {
      expect(listOf(piece('Strap', 2, cut('strap'), ...row('rivets', RIVET_9)))).toEqual([
        { ...RIVET_9, holes: 10, pieces: 10 },
      ]);
    });

    it('adds a row’s rivets to the single ones of the same name', () => {
      expect(
        listOf(
          piece('Strap', 1, cut('strap'), ...row('rivets', RIVET_9), named('one', 50, RIVET_9)),
        ),
      ).toEqual([{ ...RIVET_9, holes: 6, pieces: 6 }]);
    });

    it('a belt’s adjustment holes are not bought', () => {
      const summary = summaryOf(projectOf([piece('Belt', 1, cut('belt'), ...row('holes'))]));
      expect(summary.hardware).toEqual([]);
      expect(summary.holes).toBe(5);
    });

    it('a pair across a fold counts once, a row’s too, and a pair side by side twice', () => {
      const snap = named('a', 20, LINE_24);
      const [mark, rivets] = row('rivets', RIVET_9);
      const pairs = (axis: MirrorAxis) =>
        listOf(
          piece(
            'Fob',
            1,
            cut('fob'),
            fold,
            snap,
            mirrored(snap, 'b', axis),
            mark,
            rivets,
            mirrored(rivets, 'rivets-b', axis),
          ),
        );
      expect(pairs(ACROSS)).toEqual([
        { ...LINE_24, holes: 2, pieces: 1 },
        { ...RIVET_9, holes: 10, pieces: 5 },
      ]);
      expect(pairs(BESIDE)).toEqual([
        { ...LINE_24, holes: 2, pieces: 2 },
        { ...RIVET_9, holes: 10, pieces: 10 },
      ]);
    });

    it('a hole whose pair across the fold is hidden, so not punched, still takes its own', () => {
      const snap = named('a', 20, LINE_24);
      const pair = mirrored(snap, 'b', ACROSS);
      const fob = (...holes: Feature[]) => listOf(piece('Fob', 2, cut('fob'), fold, ...holes));
      const one = [{ ...LINE_24, holes: 2, pieces: 2 }];
      expect(fob(snap, { ...pair, visible: false })).toEqual(one);
      expect(fob({ ...snap, visible: false }, pair)).toEqual(one);
    });

    it('a pair across a fold and its mirrored copy beside it are two', () => {
      // What Mirror copy makes of each half: the copy of b mirrors b, not the
      // copy of a, though those two are the ones that meet.
      const below: MirrorAxis = { kind: 'line', origin: { x: 0, y: 14 }, angleRad: 0 };
      const a = named('a', 20, LINE_24);
      const b = mirrored(a, 'b', ACROSS);
      const copies = [mirrored(a, 'a2', below), mirrored(b, 'b2', below)];
      const fob = (...holes: Feature[]) => listOf(piece('Fob', 1, cut('fob'), fold, ...holes));
      expect(fob(a, b, ...copies)).toEqual([{ ...LINE_24, holes: 4, pieces: 2 }]);
      // Without a, b's hole takes one of its own.
      expect(fob({ ...a, visible: false }, b, ...copies)).toEqual([
        { ...LINE_24, holes: 3, pieces: 2 },
      ]);
    });

    it('a pair mirrored about the line its fold is on meets across it, a file’s rounding aside', () => {
      const snap = named('a', 20, LINE_24);
      const pair = (axis: MirrorAxis, folds: Feature = fold) =>
        listOf(piece('Fob', 1, cut('fob'), folds, snap, mirrored(snap, 'b', axis)))[0]?.pieces;
      expect(pair(upright(50))).toBe(1);

      // A fold not square to the piece, whose angle a file keeps to six decimals.
      const angleRad = 1.234_567_4;
      const far = { x: 50 + 400 * Math.cos(angleRad), y: 400 * Math.sin(angleRad) };
      const slanted = {
        ...fold,
        source: { kind: 'path', path: polyline([{ x: 50, y: 0 }, far], false) },
      } as Feature;
      expect(pair({ kind: 'line', origin: far, angleRad: 1.234_567 }, slanted)).toBe(1);
      expect(pair(upright(50), slanted)).toBe(2);
    });

    it('two holes drawn apart that would meet across a fold are two, until one is ticked', () => {
      const pair = (own: Partial<HardwareHole>) =>
        listOf(
          piece('Fob', 1, cut('fob'), fold, named('a', 20, LINE_24), named('b', 80, LINE_24, own)),
        );
      expect(pair({})).toEqual([{ ...LINE_24, holes: 2, pieces: 2 }]);
      expect(pair(elsewhere)).toEqual([{ ...LINE_24, holes: 2, pieces: 1 }]);
    });

    it('one rivet goes through every layer of a piece folded twice', () => {
      const second = {
        ...fold,
        id: 'fold-2',
        source: {
          kind: 'path',
          path: polyline(
            [
              { x: 0, y: 20 },
              { x: 100, y: 20 },
            ],
            false,
          ),
        },
      } as Feature;
      const a = named('a', 20, RIVET_9);
      const b = mirrored(a, 'b', ACROSS);
      const c = mirrored(b, 'c', { kind: 'fold', foldId: 'fold-2' });
      expect(listOf(piece('Tab', 1, cut('tab'), fold, second, a, b, c))).toEqual([
        { ...RIVET_9, holes: 3, pieces: 1 },
      ]);
    });

    it('counts a fold’s pairs once whichever half was drawn, in any order', () => {
      const hole = fc.record({
        /** How the other half was made, when there is one. */
        pair: fc.constantFrom('fold', 'line', null),
        drawnBeyond: fc.boolean(),
        copied: fc.boolean(),
        fastener: fc.constantFrom(LINE_24, RIVET_9),
      });
      fc.assert(
        fc.property(
          fc.array(hole, { minLength: 1, maxLength: 5 }),
          fc.double({ min: 0.1, max: Math.PI - 0.1, noNaN: true }),
          fc.infiniteStream(fc.nat()),
          (drawn, angleRad, order) => {
            const centre = { x: 50, y: 20 };
            const along = { x: Math.cos(angleRad) * 30, y: Math.sin(angleRad) * 30 };
            const crease: Feature = {
              ...base('fold', 'Fold'),
              kind: 'fold-line',
              direction: 'valley',
              source: {
                kind: 'path',
                path: polyline(
                  [
                    { x: centre.x - along.x, y: centre.y - along.y },
                    { x: centre.x + along.x, y: centre.y + along.y },
                  ],
                  false,
                ),
              },
            };
            const across = MatOps.fromMirror(centre, angleRad);
            // Along the crease, 25 mm to its left; a copy is 7 mm further along.
            const at = (alongMm: number): Vec2 =>
              MatOps.apply(
                MatOps.compose(MatOps.fromRotation(angleRad), MatOps.fromTranslation(centre)),
                {
                  x: alongMm,
                  y: 25,
                },
              );
            const square = (alongMm: number): MirrorAxis => ({
              kind: 'line',
              origin: at(alongMm + 3.5),
              angleRad: angleRad + Math.PI / 2,
            });

            const bought = { [LINE_24.name]: 0, [RIVET_9.name]: 0 };
            const features = drawn.flatMap(({ pair, drawnBeyond, copied, fastener }, i) => {
              const spot = 20 * i - 50;
              const [a, b] = [`a${String(i)}`, `b${String(i)}`];
              const first = {
                ...named(a, 0, fastener),
                source: {
                  kind: 'path',
                  path: Shapes.circle(drawnBeyond ? MatOps.apply(across, at(spot)) : at(spot), 2),
                },
              } as Feature;
              const halves =
                pair === null
                  ? [first]
                  : [
                      first,
                      mirrored(
                        first,
                        b,
                        pair === 'fold' ? ACROSS : { kind: 'line', origin: centre, angleRad },
                      ),
                    ];
              bought[fastener.name]! += copied ? 2 : 1;
              return copied
                ? [...halves, ...halves.map((half) => mirrored(half, `${half.id}-2`, square(spot)))]
                : halves;
            });
            const shuffled = [...features, crease]
              .map((feature) => [order.next().value as number, feature] as const)
              .sort(([a], [b]) => a - b)
              .map(([, feature]) => feature);

            const list = listOf(piece('Wallet', 1, cut('wallet'), ...shuffled));
            for (const line of list) expect(line.pieces).toBe(bought[line.name!]);
            expect(list.reduce((n, line) => n + line.holes, 0)).toBe(features.length);
          },
        ),
      );
    });

    it('a mirrored hole reads the tick from its original, and not one of its own', () => {
      const pair = (original: Partial<HardwareHole>, counterpart: Partial<HardwareHole>) => {
        const snap = named('a', 20, LINE_24, original);
        const other = { ...mirrored(snap, 'b', BESIDE), countedElsewhere: undefined };
        return listOf(piece('Body', 1, cut('body'), snap, { ...other, ...counterpart } as Feature));
      };
      expect(pair(elsewhere, {})).toEqual([{ ...LINE_24, holes: 2, pieces: 0 }]);
      expect(pair({}, elsewhere)).toEqual([{ ...LINE_24, holes: 2, pieces: 2 }]);
    });

    it('keeps in sight hardware whose every hole is counted with another', () => {
      // The flap's hole says what it is; the body's never had a name.
      const summary = listOf(
        piece('Flap', 1, cut('flap'), named('cap', 20, LINE_24)),
        piece('Body', 1, cut('body'), { ...rivet('post', 20, 4), ...elsewhere }),
      );
      expect(summary).toEqual([
        { ...LINE_24, holes: 1, pieces: 1 },
        { name: null, hardwareType: 'rivet', diameterMm: 4, holes: 1, pieces: 0 },
      ]);
    });

    it('one name at two widths is two things to buy; at two punches or for two types, one', () => {
      const wide = { name: 'Rivet', widthMm: 9 };
      const narrow = { name: 'Rivet', widthMm: 7 };
      expect(
        listOf(
          piece(
            'Panel',
            1,
            cut('panel'),
            named('a', 10, wide),
            named('b', 30, narrow),
            named('c', 50, wide, { hardwareType: 'other' }, 3),
          ),
        ),
      ).toEqual([
        { ...narrow, holes: 1, pieces: 1 },
        { ...wide, holes: 2, pieces: 2 },
      ]);
    });

    it('reads a name without the spaces round it, or what a file may hide in it', () => {
      const says = (name: string) => ({ name, widthMm: 14.3 });
      expect(
        listOf(
          piece(
            'Panel',
            1,
            cut('panel'),
            named('a', 10, says(' Line 24 snap')),
            named('b', 30, says('Line 24 snap\t')),
            named('c', 50, says('Line 24\u202e snap')),
            // Stored to 0.0001 mm: a file's rounding is no other width.
            named('d', 70, { ...LINE_24, widthMm: 14.300_01 }),
          ),
        ),
      ).toEqual([{ ...LINE_24, holes: 4, pieces: 4 }]);

      // Two that look the same are one, shown as one of them was typed.
      const both = (...names: string[]) =>
        listOf(
          piece('Panel', 1, cut('panel'), ...names.map((name, i) => named(name, i, says(name)))),
        ).map((line) => [line.name, line.pieces]);
      expect(both('Line  24 snap', 'Line 24 snap')).toEqual([['Line 24 snap', 2]]);
      expect(both('Cafe\u0301', 'Caf\u00e9')).toEqual([['Caf\u00e9', 2]]);
      expect(both('Line  24 snap')).toEqual([['Line  24 snap', 1]]);
      expect(both('Snap', 'snap')).toHaveLength(2);
      // At two widths they are two things of one name, so each line can say its width.
      expect(
        listOf(
          piece(
            'Panel',
            1,
            cut('panel'),
            named('a', 10, { name: 'Line  24 snap', widthMm: 9 }),
            named('b', 30, LINE_24),
          ),
        ).map((line) => line.name),
      ).toEqual(['Line 24 snap', 'Line 24 snap']);
    });

    it('lists what has a name first, 7 before 12, then the rest by type and hole', () => {
      const says = (name: string) => ({ name, widthMm: 14 });
      const list = listOf(
        piece(
          'Panel',
          1,
          cut('panel'),
          rivet('s', 10, 4),
          named('a', 20, says('Rivet 12 mm')),
          named('b', 30, says('Rivet 7 mm')),
          named('c', 40, says('Concho')),
          // A maker's name for it, and not the unnamed rivet's line.
          named('d', 50, says('rivet')),
        ),
      );
      expect(list.map((line) => line.name)).toEqual([
        'Concho',
        'rivet',
        'Rivet 7 mm',
        'Rivet 12 mm',
        null,
      ]);
    });

    it('buys one for every hole not counted with another, in whatever order they come', () => {
      const holeArb = fc.record({
        fastener: fc.option(
          fc.record({
            name: fc.constantFrom('Line 24 snap', 'Line  24 snap', 'Rivet', ' Rivet'),
            widthMm: fc.constantFrom(9, 14.3),
          }),
          { nil: undefined },
        ),
        hardwareType: fc.constantFrom('rivet' as const, 'snap' as const),
        diameterMm: fc.constantFrom(3, 4),
        ticked: fc.boolean(),
        inRow: fc.boolean(),
      });
      const partArb = fc.record({
        quantity: fc.integer({ min: 1, max: 4 }),
        holes: fc.array(holeArb, { maxLength: 5 }),
      });
      fc.assert(
        fc.property(fc.array(partArb, { maxLength: 4 }), (drawn) => {
          let bought = 0;
          let punched = 0;
          const parts = drawn.map(({ quantity, holes }, p) => {
            const features = holes.flatMap((said, h): Feature[] => {
              const { fastener, hardwareType, diameterMm, ticked, inRow } = said;
              const id = `${String(p)}-${String(h)}`;
              const each = inRow ? (fastener === undefined ? 0 : 5) : 1;
              punched += each * quantity;
              if (inRow) {
                bought += each * quantity;
                return row(id, fastener);
              }
              if (!ticked) bought += quantity;
              const hole = rivet(id, 10 + 15 * h, diameterMm, hardwareType);
              const named = fastener === undefined ? hole : { ...hole, fastener };
              return [ticked ? { ...named, ...elsewhere } : named];
            });
            return piece(`Part ${String(p)}`, quantity, cut(String(p)), ...features);
          });
          const list = listOf(...parts);
          expect(list.reduce((n, line) => n + line.pieces, 0)).toBe(bought);
          expect(list.reduce((n, line) => n + line.holes, 0)).toBe(punched);
          expect(
            listOf(...parts.map((p) => ({ ...p, features: p.features.toReversed() })).toReversed()),
          ).toEqual(list);
        }),
      );
    });
  });

  describe('the rings and buckles folds go round (9.39)', () => {
    const D_RING: FoldHardware = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };
    const foldAt = (id: string, y: number, own: Partial<FoldLine> = {}): FoldLine => ({
      ...base(id, 'Fold'),
      kind: 'fold-line',
      direction: 'valley',
      source: {
        kind: 'path',
        path: polyline(
          [
            { x: -2, y },
            { x: 42, y },
          ],
          false,
        ),
      },
      ...own,
    });
    const tab = (id: string, quantity: number, ...features: Feature[]) =>
      piece(id, quantity, outline(rect(40, 60)), ...features);
    const listOf = (...parts: Part[]) => summaryOf(projectOf(parts)).hardware;
    const ring = (id: string, y = 30, holds = D_RING) => foldAt(id, y, { holds });

    it('two tabs list two rings, and a piece cut twice needs twice as many', () => {
      expect(listOf(tab('left', 1, ring('a')), tab('right', 1, ring('b')))).toEqual([
        { ...D_RING, holes: 0, pieces: 2 },
      ]);
      expect(listOf(tab('tab', 2, ring('a')))).toEqual([{ ...D_RING, holes: 0, pieces: 2 }]);
      expect(listOf(tab('strap', 3, ring('a', 10), ring('b', 50)))).toEqual([
        { ...D_RING, holes: 0, pieces: 6 },
      ]);
    });

    it('lists none for a fold that says of none, nor for one on a piece that is not cut', () => {
      expect(listOf(tab('tab', 1, foldAt('a', 30)))).toEqual([]);
      expect(listOf(piece('label', 1, ring('a')))).toEqual([]);
    });

    it('a hidden fold’s is not listed, as a hidden hole’s hardware is not', () => {
      expect(listOf(tab('tab', 1, { ...ring('a'), visible: false }))).toEqual([]);
    });

    it('a mirrored fold is another ring, its original’s, whatever it says itself', () => {
      const axis: MirrorAxis = { kind: 'line', origin: { x: 0, y: 25 }, angleRad: 0 };
      const mirrored = (own: Partial<FoldLine> = {}) =>
        foldAt('b', 0, {
          source: { kind: 'derived', sourceId: 'a', op: { type: 'mirror', axis, glideMm: 0 } },
          ...own,
        });
      expect(listOf(tab('strap', 1, ring('a', 10), mirrored()))).toEqual([
        { ...D_RING, holes: 0, pieces: 2 },
      ]);
      const claims = mirrored({ holds: { ...D_RING, name: 'Buckle' } });
      expect(listOf(tab('strap', 1, ring('a', 10), claims))).toEqual([
        { ...D_RING, holes: 0, pieces: 2 },
      ]);
      expect(listOf(tab('strap', 1, foldAt('a', 10), claims))).toEqual([]);
      // Hidden, the original is not bought; what mirrors it still reads it.
      expect(listOf(tab('strap', 1, { ...ring('a', 10), visible: false }, mirrored()))).toEqual([
        { ...D_RING, holes: 0, pieces: 1 },
      ]);
    });

    it('two folds side by side, one either side of a slot, are two: a fold is not counted elsewhere', () => {
      expect(listOf(tab('strap', 1, ring('a', 29), ring('b', 31)))[0]?.pieces).toBe(2);
    });

    it('one name at two inside widths, or of two wires, is two things to buy', () => {
      const wider = { ...D_RING, insideMm: 30 };
      const thinner = { ...D_RING, thicknessMm: 3 };
      const list = listOf(
        tab('tab', 1, ring('a', 10, wider), ring('b', 20), ring('c', 30, thinner), ring('d', 40)),
      );
      expect(list).toEqual([
        { ...thinner, holes: 0, pieces: 1 },
        { ...D_RING, holes: 0, pieces: 2 },
        { ...wider, holes: 0, pieces: 1 },
      ]);
    });

    it('a ring and a snap of one name, at one size, are two lines', () => {
      const snap: Feature = {
        ...rivet('hole', 20, 4, 'snap'),
        fastener: { name: 'D-ring', widthMm: 25 },
      };
      expect(listOf(tab('tab', 1, snap, ring('a')))).toEqual([
        { name: 'D-ring', widthMm: 25, holes: 1, pieces: 1 },
        { ...D_RING, holes: 0, pieces: 1 },
      ]);
    });

    it('reads a name as it looks, as a hole’s hardware is read', () => {
      const typed = (name: string) => ({ ...D_RING, name });
      const list = listOf(
        tab('tab', 1, ring('a', 10, typed(' D  ring')), ring('b', 20, typed('D ring\u0007'))),
      );
      expect(list).toEqual([{ ...D_RING, name: 'D ring', holes: 0, pieces: 2 }]);
    });

    it('is listed by name among the rest, before what has none', () => {
      const snap: Feature = {
        ...rivet('s', 20, 4, 'snap'),
        fastener: { name: 'Line 24 snap', widthMm: 14.3 },
      };
      const list = listOf(
        tab('tab', 1, rivet('r', 10, 4), snap, ring('a', 20, { ...D_RING, name: 'Roller buckle' })),
        tab('other', 1, ring('b')),
      );
      expect(list.map((line) => line.name)).toEqual([
        'D-ring',
        'Line 24 snap',
        'Roller buckle',
        null,
      ]);
    });

    it('buys one for every visible fold with one, times its piece, in whatever order they come', () => {
      const one = fc.record({
        size: fc.integer({ min: 0, max: 2 }),
        visible: fc.boolean(),
        says: fc.boolean(),
        on: fc.integer({ min: 0, max: 2 }),
      });
      const quantities = fc.tuple(
        ...[0, 1, 2].map(() => fc.integer({ min: 1, max: 4 })),
      ) as fc.Arbitrary<[number, number, number]>;
      fc.assert(
        fc.property(fc.array(one, { maxLength: 8 }), quantities, (folds, each) => {
          const sizes = [20, 25, 30];
          const features = folds.map(({ size, visible, says }, i) => ({
            ...foldAt(
              `f${i}`,
              5 + i * 5,
              says ? { holds: { ...D_RING, insideMm: sizes[size]! } } : {},
            ),
            visible,
          }));
          const listed = (order: readonly number[]) =>
            listOf(
              ...order.map((k) =>
                tab(`p${k}`, each[k]!, ...features.filter((_, i) => folds[i]!.on === k)),
              ),
            );
          const expected = sizes.flatMap((insideMm, size) => {
            const pieces = folds
              .filter((f) => f.says && f.visible && f.size === size)
              .reduce((total, f) => total + each[f.on]!, 0);
            return pieces === 0 ? [] : [{ ...D_RING, insideMm, holes: 0, pieces }];
          });
          expect(listed([0, 1, 2])).toEqual(expected);
          expect(listed([2, 0, 1])).toEqual(expected);
        }),
      );
    });
  });

  describe('thread, an estimate', () => {
    const outer = piece('Outer', 1, outline(rect(100, 60)), ...stitching());
    const pocket = piece(
      'Pocket',
      2,
      outline(rect(80, 40), 'outer', 'pocket-outline'),
      ...stitching('pocket-outline', '-p'),
    );
    const stitchedLength = (p: Project, id: string) => {
      const entry = evaluate(p)
        .parts.flatMap((part) => part.features)
        .find((e) => e.feature.id === id);
      if (entry === undefined || !entry.ok) throw new Error(`${id} must resolve`);
      return PathOps.length(entry.path);
    };

    it('is four times the stitching, rounded up to the next 10 cm', () => {
      const p = projectOf([outer]);
      const summary = summaryOf(p);
      const stitching = stitchedLength(p, 'holes');
      expect(summary.stitchingMm).toBeCloseTo(stitching, 6);
      expect(summary.threadMm).toBe(
        Math.ceil((THREAD_STITCH_FACTOR * stitching) / THREAD_ROUND_MM) * THREAD_ROUND_MM,
      );
      expect(THREAD_STITCH_FACTOR).toBe(4);
      expect(THREAD_ROUND_MM).toBe(100);
    });

    it('adds up every hole set times its quantity when nothing is sewn together', () => {
      const p = projectOf([outer, pocket]);
      expect(summaryOf(p).stitchingMm).toBeCloseTo(
        stitchedLength(p, 'holes') + 2 * stitchedLength(p, 'holes-p'),
        6,
      );
    });

    it('counts two hole sets joined by a seam once, and what the seam leaves over', () => {
      const a = piece(
        'A',
        1,
        outline(rect(100, 60), 'outer', 'a-outline'),
        ...stitching('a-outline', '-a'),
      );
      const b = piece(
        'B',
        2,
        outline(rect(100, 60), 'outer', 'b-outline'),
        ...stitching('b-outline', '-b'),
      );
      const seam: Seam = {
        id: 'seam',
        a: { holeSetId: 'holes-a', stretch: { kind: 'whole' } },
        b: { holeSetId: 'holes-b', stretch: { kind: 'whole' } },
      };
      const p = projectOf([a, b], [seam]);
      // Both go through the same holes: A once, B's two pieces riding along.
      expect(summaryOf(p).stitchingMm).toBeCloseTo(stitchedLength(p, 'holes-a'), 6);
      expect(summaryOf({ ...p, seams: [] }).stitchingMm).toBeCloseTo(
        3 * stitchedLength(p, 'holes-a'),
        6,
      );
    });
  });

  describe('properties', () => {
    const size = fc.record({
      width: fc.integer({ min: 30, max: 120 }),
      height: fc.integer({ min: 30, max: 120 }),
      angle: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
      dx: fc.integer({ min: -200, max: 200 }),
      dy: fc.integer({ min: -200, max: 200 }),
    });

    const placed = (path: Path, s: { angle: number; dx: number; dy: number }): Path =>
      PathOps.transform(
        path,
        MatOps.compose(MatOps.fromRotation(s.angle), MatOps.fromTranslation({ x: s.dx, y: s.dy })),
      );

    /** A piece with a cut-out, holes and a rivet, drawn in place by `s`. */
    const projectAt = (
      s: { width: number; height: number; angle: number; dx: number; dy: number },
      quantity = 1,
    ) =>
      projectOf([
        piece(
          'Panel',
          quantity,
          outline(placed(rect(s.width, s.height), s)),
          outline(
            placed(PathOps.transform(rect(8, 6), MatOps.fromTranslation({ x: 10, y: 10 })), s),
            'inner',
            'slot',
          ),
          ...stitching(),
          {
            ...base('rivet', 'Rivet'),
            kind: 'hardware-hole',
            hardwareType: 'rivet',
            source: { kind: 'path', path: placed(Shapes.circle({ x: 20, y: 20 }, 2), s) },
          },
        ),
      ]);

    it('does not change when the piece is moved or turned', () => {
      fc.assert(
        fc.property(size, (s) => {
          const home = summaryOf(projectAt({ ...s, angle: 0, dx: 0, dy: 0 }));
          const away = summaryOf(projectAt(s));
          expect(away.toCut).toBe(home.toCut);
          expect(away.holes).toBe(home.holes);
          expect(away.hardware).toEqual(home.hardware);
          expect(away.threadMm).toBe(home.threadMm);
          expect(Math.abs(away.leatherMm2 - home.leatherMm2)).toBeLessThan(1e-6);
          expect(Math.abs(away.stitchingMm - home.stitchingMm)).toBeLessThan(1e-6);
        }),
      );
    });

    it('multiplies counts, leather and stitching by the quantity', () => {
      fc.assert(
        fc.property(size, fc.integer({ min: 1, max: 6 }), (s, quantity) => {
          const one = summaryOf(projectAt(s, 1));
          const many = summaryOf(projectAt(s, quantity));
          expect(many.toCut).toBe(one.toCut * quantity);
          expect(many.holes).toBe(one.holes * quantity);
          expect(many.hardware.map((h) => h.holes)).toEqual(
            one.hardware.map((h) => h.holes * quantity),
          );
          expect(Math.abs(many.leatherMm2 - one.leatherMm2 * quantity)).toBeLessThan(1e-6);
          expect(Math.abs(many.stitchingMm - one.stitchingMm * quantity)).toBeLessThan(1e-6);
        }),
      );
    });

    it('never has less than no leather, nor more than the outlines enclose', () => {
      fc.assert(
        fc.property(
          size,
          fc.integer({ min: 1, max: 200 }),
          fc.integer({ min: 1, max: 200 }),
          fc.integer({ min: 1, max: 4 }),
          (s, cutW, cutH, quantity) => {
            const p = projectOf([
              piece(
                'Panel',
                quantity,
                outline(placed(rect(s.width, s.height), s)),
                // A cut-out that may be as large as, or larger than, the piece.
                outline(placed(rect(cutW, cutH), s), 'inner', 'slot'),
              ),
            ]);
            const { leatherMm2 } = summaryOf(p);
            expect(leatherMm2).toBeGreaterThanOrEqual(0);
            expect(leatherMm2).toBeLessThanOrEqual(s.width * s.height * quantity + EPS_LENGTH);
          },
        ),
      );
    });
  });
});

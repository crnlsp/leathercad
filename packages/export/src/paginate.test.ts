import { ResourceLimitError } from '@leathercad/core';
import { DEFAULT_SETTINGS, ORIENTATIONS, PAPER_NAMES } from '@leathercad/domain';
import { PathOps, RectOps, Shapes } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { FOLD_CLEARANCE_MM, TILE_OVERLAP_MM, paginate } from './paginate.js';
import {
  DEFAULT_PAGE_SETUP,
  PAPER_SIZES,
  contentAreaMm,
  pageSetupFor,
  type PageSetup,
} from './paper.js';
import { PRINT_STYLES, type ExportPart, type ExportScene } from './scene.js';

function part(id: string, widthMm: number, heightMm: number, name = id): ExportPart {
  const bounds = RectOps.fromCorners({ x: 0, y: 0 }, { x: widthMm, y: heightMm });
  return {
    id,
    name,
    title: name,
    quantity: 1,
    boundsMm: bounds,
    paths: [
      {
        role: 'cut',
        style: PRINT_STYLES.cut,
        path: { segments: [], closed: true },
      },
    ],
    // No caption unless a test gives it one: see `captioned`.
    texts: [],
  };
}

/** The part with a straight fold across it, at `at` along `axis`. */
function withFold(plain: ExportPart, axis: 'x' | 'y', at: number): ExportPart {
  const b = plain.boundsMm;
  const path =
    axis === 'x'
      ? PathOps.polyline(
          [
            { x: at, y: b.minY },
            { x: at, y: b.maxY },
          ],
          false,
        )
      : PathOps.polyline(
          [
            { x: b.minX, y: at },
            { x: b.maxX, y: at },
          ],
          false,
        );
  return { ...plain, paths: [...plain.paths, { role: 'fold', style: PRINT_STYLES.fold, path }] };
}

/**
 * A part whose caption is `captionMm` wide, set above it from its left edge
 * the way `captionFor` sets one.
 */
function captioned(id: string, widthMm: number, heightMm: number, captionMm: number): ExportPart {
  const plain = part(id, widthMm, heightMm);
  const box = PathOps.polyline(
    [
      { x: 0, y: heightMm + 1 },
      { x: captionMm, y: heightMm + 1 },
      { x: captionMm, y: heightMm + 3.5 },
      { x: 0, y: heightMm + 3.5 },
    ],
    true,
  );
  return {
    ...plain,
    texts: [{ role: 'annotation', source: id, glyphs: [box], sizeMm: 3.5 }],
  };
}

/** Everything a placed part prints — geometry and every word — on the sheet. */
function inkOnSheet(placement: { part: ExportPart; offsetMm: { x: number; y: number } }) {
  const boxes = [
    placement.part.boundsMm,
    ...placement.part.texts.flatMap((text) => text.glyphs.map((g) => PathOps.bbox(g)!)),
  ];
  const box = RectOps.unionAll(boxes)!;
  return RectOps.fromCorners(
    { x: box.minX + placement.offsetMm.x, y: box.minY + placement.offsetMm.y },
    { x: box.maxX + placement.offsetMm.x, y: box.maxY + placement.offsetMm.y },
  );
}

function scene(parts: ExportPart[]): ExportScene {
  return { projectName: 'Test', parts };
}

const AREA = contentAreaMm(DEFAULT_PAGE_SETUP);

describe('paginate', () => {
  it('puts everything on one page when it fits', () => {
    const result = paginate(scene([part('a', 100, 60), part('b', 80, 50)]), DEFAULT_PAGE_SETUP);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]!.placements).toHaveLength(2);
    expect(result.tiled).toHaveLength(0);
  });

  it('spills onto a second page rather than shrinking anything', () => {
    // The user's choice: multiple A4 sheets, never a scaled fit.
    const tall = Math.floor(AREA.heightMm * 0.6);
    const result = paginate(
      scene([part('a', 180, tall), part('b', 180, tall), part('c', 180, tall)]),
      DEFAULT_PAGE_SETUP,
    );
    expect(result.pages.length).toBeGreaterThanOrEqual(2);
    const placed = result.pages.flatMap((page) => page.placements).length;
    expect(placed).toBe(3);
  });

  it('places every part exactly once', () => {
    const parts = Array.from({ length: 12 }, (_, i) => part(`p${i}`, 60 + i, 40 + i));
    const result = paginate(scene(parts), DEFAULT_PAGE_SETUP);
    const ids = result.pages.flatMap((page) => page.placements.map((p) => p.part.id)).sort();
    expect(ids).toEqual(parts.map((p) => p.id).sort());
  });

  it('keeps every placement inside the printable area', () => {
    // A part straddling the margin would be clipped by the printer, which is
    // exactly the silent failure this project exists to avoid.
    const parts = Array.from({ length: 10 }, (_, i) => part(`p${i}`, 55 + i * 3, 45 + i * 2));
    const result = paginate(scene(parts), DEFAULT_PAGE_SETUP);

    for (const page of result.pages) {
      for (const placement of page.placements) {
        const minX = placement.offsetMm.x + placement.part.boundsMm.minX;
        const minY = placement.offsetMm.y + placement.part.boundsMm.minY;
        const maxX = placement.offsetMm.x + placement.part.boundsMm.maxX;
        const maxY = placement.offsetMm.y + placement.part.boundsMm.maxY;

        expect(minX).toBeGreaterThanOrEqual(AREA.x - 1e-6);
        expect(minY).toBeGreaterThanOrEqual(AREA.y - 1e-6);
        expect(maxX).toBeLessThanOrEqual(AREA.x + AREA.widthMm + 1e-6);
        expect(maxY).toBeLessThanOrEqual(AREA.y + AREA.heightMm + 1e-6);
      }
    }
  });

  it('never overlaps two parts on a page', () => {
    const parts = Array.from({ length: 8 }, (_, i) => part(`p${i}`, 50 + i * 5, 40 + i * 4));
    const result = paginate(scene(parts), DEFAULT_PAGE_SETUP);

    for (const page of result.pages) {
      const boxes = page.placements.map((p) => RectOps.translate(p.part.boundsMm, p.offsetMm));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const overlap = RectOps.intersection(boxes[i]!, boxes[j]!);
          const area = overlap === null ? 0 : RectOps.width(overlap) * RectOps.height(overlap);
          expect(area).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('tiles a part too large for the sheet, never scaling it or leaving it out', () => {
    // 7.2a. Before it, a part larger than the sheet was reported and left out
    // of the file. Now it is printed across sheets, at 1:1, to tape together.
    const result = paginate(scene([part('big', 400, 300, 'Bag gusset')]), DEFAULT_PAGE_SETUP);

    // A4 portrait prints 190 × 268.5 mm, and the gusset fits neither way; with
    // a 10 mm overlap each further sheet adds 180 × 258.5. 400 wide needs 3
    // columns, 300 + 5 for its name 2 rows.
    expect(result.tiled).toHaveLength(1);
    expect(result.tiled[0]).toMatchObject({ rows: 2, columns: 3 });
    expect(result.pages).toHaveLength(6);
    expect(result.pages.map((page) => page.tile?.label)).toEqual([
      'R1 C1',
      'R1 C2',
      'R1 C3',
      'R2 C1',
      'R2 C2',
      'R2 C3',
    ]);
    for (const page of result.pages) {
      expect(page.placements).toHaveLength(1);
      expect(page.placements[0]!.part.name).toBe('Bag gusset');
    }
  });

  it('says what was tiled, on which paper, and which paper would hold it whole', () => {
    // Too wide for A4 portrait as drawn, and too wide turned: 200 + 5 for its name.
    const result = paginate(scene([part('big', 300, 200, 'Panel')]), DEFAULT_PAGE_SETUP);
    expect(result.tiled[0]).toMatchObject({
      part: { name: 'Panel' },
      widthMm: 300,
      heightMm: 200,
      on: { paper: { name: 'A4' }, orientation: 'portrait' },
      rows: 1,
      columns: 2,
    });
    // A3 portrait holds it, turned.
    expect(result.tiled[0]!.fitsOn[0]).toEqual({ paper: { name: 'A3' }, orientation: 'portrait' });
  });

  it('knows the size of the piece from the size it prints at, with a dimension beside it', () => {
    const strap = part('strap', 38, 1175, 'Strap');
    const beside = Shapes.rect({ x: 50, y: 0 }, 21.1, 100);
    const drawn: ExportPart = {
      ...strap,
      paths: [
        { role: 'cut', path: Shapes.rect({ x: 0, y: 0 }, 38, 1175), style: PRINT_STYLES.cut },
        { role: 'annotation', path: beside, style: PRINT_STYLES.annotation },
      ],
      boundsMm: { ...strap.boundsMm, maxX: 71.1 },
    };
    const [tiled] = paginate(scene([drawn]), DEFAULT_PAGE_SETUP).tiled;
    expect(tiled).toMatchObject({ widthMm: 71.1, heightMm: 1175 });
    expect(tiled!.pieceMm).toEqual({ widthMm: 38, heightMm: 1175 });
    // With no cut line in the file, what it prints is all there is to say.
    const marks = { ...drawn, paths: drawn.paths.slice(-1) };
    const [only] = paginate(scene([marks]), DEFAULT_PAGE_SETUP).tiled;
    expect(only!.pieceMm).toEqual({ widthMm: 71.1, heightMm: 1175 });
  });

  it('suggests turning the chosen paper before changing it', () => {
    // The paper in the printer is the one the maker chose. A strap too long
    // for Letter portrait either way fits Letter landscape — which is the
    // answer, not A4 landscape, which happens to come first in the list and
    // which a printer loaded with Letter does not have.
    const letter = { ...DEFAULT_PAGE_SETUP, paper: PAPER_SIZES.Letter };
    const result = paginate(scene([part('strap', 255, 100, 'Strap')]), letter);

    expect(result.tiled[0]!.fitsOn[0]).toEqual({
      paper: { name: 'Letter' },
      orientation: 'landscape',
    });
  });

  it('says so when no paper would hold it whole', () => {
    const result = paginate(scene([part('big', 900, 700, 'Tote side')]), DEFAULT_PAGE_SETUP);
    expect(result.tiled[0]!.fitsOn).toEqual([]);
  });

  it('packs the parts that fit first, then tiles the one that does not', () => {
    const result = paginate(
      scene([part('big', 400, 300), part('small', 80, 60)]),
      DEFAULT_PAGE_SETUP,
    );
    expect(result.pages[0]!.tile).toBeUndefined();
    expect(result.pages[0]!.placements[0]!.part.id).toBe('small');
    expect(result.pages.slice(1).every((page) => page.tile?.part.id === 'big')).toBe(true);
    expect(result.pages.map((page) => page.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps a tape join off a fold (Q13)', () => {
    // A body 300 × 200 with its fold down the middle, too large for A4
    // portrait either way: it tiles 1 × 2, and a centred grid put the join on
    // the fold. (The QA case was a 200 × 90 wallet, which now prints whole,
    // turned.)
    const body = withFold(part('wallet', 300, 200), 'x', 150);
    const tiles = paginate(scene([body]), DEFAULT_PAGE_SETUP).pages.flatMap((p) => p.tile ?? []);

    expect(tiles.map((t) => t.label)).toEqual(['R1 C1', 'R1 C2']);
    for (const join of tiles.flatMap((t) => t.joinsMm.x)) {
      expect(Math.abs(join - 150)).toBeGreaterThanOrEqual(FOLD_CLEARANCE_MM - 1e-9);
    }
  });

  it('keeps the joins off every straight fold, and still covers the piece, as a property (Q13)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 700 }),
        fc.integer({ min: 40, max: 500 }),
        fc.double({ min: 0.1, max: 0.9, noNaN: true }),
        fc.boolean(),
        (width, height, at, vertical) => {
          const plain = part('p', width, height);
          const fold = vertical ? width * at : height * at;
          const folded = withFold(plain, vertical ? 'x' : 'y', fold);
          const tiles = paginate(scene([folded]), DEFAULT_PAGE_SETUP).pages.flatMap(
            (p) => p.tile ?? [],
          );
          if (tiles.length === 0) return; // it fits whole, turned
          const joins = tiles.flatMap((t) => (vertical ? t.joinsMm.x : t.joinsMm.y));
          const grid = RectOps.unionAll(tiles.map((t) => t.windowMm))!;
          // Covered whatever happens: moving a join never uncovers the piece.
          expect(RectOps.containsRect(grid, folded.boundsMm)).toBe(true);
          // And off the fold whenever the grid has the room to move.
          const cells = vertical ? tiles[0]!.columns : tiles[0]!.rows;
          const printable = vertical ? AREA.widthMm : AREA.heightMm;
          const size = vertical ? width : height + 5;
          const room = (cells - 1) * (printable - TILE_OVERLAP_MM) + printable - size;
          if (room >= 2 * FOLD_CLEARANCE_MM + TILE_OVERLAP_MM) {
            for (const join of joins) {
              expect(Math.abs(join - fold)).toBeGreaterThanOrEqual(FOLD_CLEARANCE_MM - 1e-9);
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('never prints a caption over the next piece (Q12)', () => {
    // The QA case: a 20 mm keeper with a long name, then a pocket beside it.
    const result = paginate(
      scene([captioned('keeper', 20, 90, 80), captioned('pocket', 100, 60, 12)]),
      DEFAULT_PAGE_SETUP,
    );
    const [keeper, pocket] = result.pages[0]!.placements.map(inkOnSheet);
    expect(RectOps.intersects(keeper!, pocket!)).toBe(false);
  });

  it('keeps every caption on the paper, as a property (Q12)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            width: fc.integer({ min: 5, max: 150 }),
            height: fc.integer({ min: 5, max: 150 }),
            caption: fc.integer({ min: 5, max: 160 }),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        fc.constantFrom(...PAPER_NAMES),
        fc.constantFrom(...ORIENTATIONS),
        (specs, paper, orientation) => {
          const setup = pageSetupFor({ ...DEFAULT_SETTINGS, paper, orientation });
          const area = contentAreaMm(setup);
          const parts = specs.map((s, i) => captioned(`p${i}`, s.width, s.height, s.caption));
          for (const page of paginate(scene(parts), setup).pages) {
            if (page.tile !== undefined) continue;
            const inks = page.placements.map(inkOnSheet);
            for (const [i, ink] of inks.entries()) {
              // A caption no longer than the printable area stays on it —
              // across as drawn, up the side once turned.
              if (RectOps.width(ink) <= area.widthMm) {
                expect(ink.minX).toBeGreaterThanOrEqual(area.x - 1e-9);
                expect(ink.maxX).toBeLessThanOrEqual(area.x + area.widthMm + 1e-9);
              }
              if (RectOps.height(ink) <= area.heightMm) {
                expect(ink.minY).toBeGreaterThanOrEqual(area.y - 1e-9);
                expect(ink.maxY).toBeLessThanOrEqual(area.y + area.heightMm + 1e-9);
              }
              for (const other of inks.slice(i + 1)) {
                expect(RectOps.intersects(ink, other)).toBe(false);
              }
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('fills the room beside a tall part, rather than starting a row (7.8)', () => {
    // A shelf packer put one short part beside the tall one, then wrapped to
    // a row below it that did not fit, and so took a second sheet.
    const parts = [part('tall', 100, 250), part('a', 80, 70), part('b', 80, 70), part('c', 80, 70)];
    const result = paginate(scene(parts), DEFAULT_PAGE_SETUP);
    expect(result.pages).toHaveLength(1);
    const placed = new Map(
      result.pages[0]!.placements.map((p) => [
        p.part.id,
        RectOps.translate(p.part.boundsMm, p.offsetMm),
      ]),
    );
    for (const id of ['a', 'b', 'c']) {
      expect(placed.get(id)!.minX).toBeGreaterThan(placed.get('tall')!.maxX);
    }
  });

  it('goes back to an earlier sheet for a part that fits there (7.8)', () => {
    // Two parts too tall to share a sheet, then a small one: it takes the
    // room left on the first, which a shelf packer never went back to.
    const tall = AREA.heightMm - 5 - 40;
    const result = paginate(
      scene([part('one', 150, tall), part('two', 150, tall), part('small', 30, 20)]),
      DEFAULT_PAGE_SETUP,
    );
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]!.placements.map((p) => p.part.id)).toEqual(['one', 'small']);
  });

  it('keeps parts whole, apart and on the printable area, on every paper, as a property', () => {
    const papers = PAPER_NAMES.flatMap((paper) =>
      ORIENTATIONS.map((orientation) => pageSetupFor({ ...DEFAULT_SETTINGS, paper, orientation })),
    );
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            width: fc.double({ min: 1, max: 300, noNaN: true }),
            height: fc.double({ min: 1, max: 300, noNaN: true }),
          }),
          { minLength: 1, maxLength: 16 },
        ),
        fc.constantFrom(...papers),
        (specs, setup) => {
          const area = contentAreaMm(setup);
          const parts = specs.map((s, i) => part(`p${String(i)}`, s.width, s.height));
          const result = paginate(scene(parts), setup);

          // Every part exactly once: packed whole, or tiled.
          const packed = result.pages.filter((p) => p.tile === undefined);
          const ids = [
            ...packed.flatMap((p) => p.placements.map((placement) => placement.part.id)),
            ...result.tiled.map((t) => t.part.id),
          ].sort();
          expect(ids).toEqual(parts.map((p) => p.id).sort());

          for (const page of packed) {
            // With room for its name — above it, or on its left once turned —
            // inside the printable area…
            const boxes = page.placements.map((p) => {
              const box = RectOps.translate(p.part.boundsMm, p.offsetMm);
              return p.turned ? { ...box, minX: box.minX - 5 } : { ...box, maxY: box.maxY + 5 };
            });
            for (const box of boxes) {
              expect(box.minX).toBeGreaterThanOrEqual(area.x - 1e-6);
              expect(box.minY).toBeGreaterThanOrEqual(area.y - 1e-6);
              expect(box.maxX).toBeLessThanOrEqual(area.x + area.widthMm + 1e-6);
              expect(box.maxY).toBeLessThanOrEqual(area.y + area.heightMm + 1e-6);
            }
            // …and the gap between any two, one way or the other.
            for (const [i, a] of boxes.entries()) {
              for (const b of boxes.slice(i + 1)) {
                const apart = Math.max(
                  b.minX - a.maxX,
                  a.minX - b.maxX,
                  b.minY - a.maxY,
                  a.minY - b.maxY,
                );
                expect(apart).toBeGreaterThanOrEqual(6 - 1e-6);
              }
            }
          }
          // The same parts give the same sheets, every time.
          expect(paginate(scene(parts), setup)).toEqual(result);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('turns a part a quarter when that saves a sheet (7.8)', () => {
    // The bifold sample: an outer and a lining wider than A4 portrait's
    // 190 mm, and a pocket. As drawn, the outer and lining are taped across
    // two sheets each, five in all; turned, they print whole on two.
    const parts = [part('outer', 200, 95), part('lining', 196, 91), part('pocket', 95, 68)];
    const result = paginate(scene(parts), DEFAULT_PAGE_SETUP);
    expect(result.tiled).toEqual([]);
    expect(result.pages).toHaveLength(2);
    const placed = result.pages.flatMap((page) => page.placements);
    expect(placed.find((p) => p.part.id === 'outer')!.turned).toBe(true);
    expect(placed.find((p) => p.part.id === 'lining')!.turned).toBe(true);
  });

  it('turns a part exactly, words and all, and by nothing else', () => {
    const outer = { ...captioned('outer', 200, 95, 30), paths: [] as ExportPart['paths'] };
    const drawn: ExportPart = {
      ...outer,
      paths: [
        {
          role: 'cut',
          style: PRINT_STYLES.cut,
          path: PathOps.polyline(
            [
              { x: 0, y: 0 },
              { x: 200, y: 0 },
              { x: 200, y: 95 },
              { x: 0, y: 95 },
            ],
            true,
          ),
        },
      ],
    };
    const placement = paginate(scene([drawn]), DEFAULT_PAGE_SETUP).pages[0]!.placements[0]!;
    expect(placement.turned).toBe(true);
    // (x, y) to (−y, x), exactly: a quarter turn, no scale, no rounding.
    expect(PathOps.vertices(placement.part.paths[0]!.path)).toEqual(
      PathOps.vertices(drawn.paths[0]!.path).map(({ x, y }) => ({ x: 0 - y, y: x })),
    );
    expect(placement.part.boundsMm).toEqual({ minX: -95, minY: 0, maxX: 0, maxY: 200 });
    // The name turns with it, up its left side.
    const caption = PathOps.bbox(placement.part.texts[0]!.glyphs[0]!)!;
    expect(caption.maxX).toBeLessThanOrEqual(-95);
  });

  it('prints parts as drawn when turning saves nothing', () => {
    const parts = [part('a', 100, 60), part('b', 80, 50), part('c', 150, 40)];
    const placed = paginate(scene(parts), DEFAULT_PAGE_SETUP).pages.flatMap((p) => p.placements);
    expect(placed.every((p) => !p.turned)).toBe(true);
  });

  it('fits more on A3 than on A4', () => {
    const parts = Array.from({ length: 6 }, (_, i) => part(`p${i}`, 120, 120));
    const a4 = paginate(scene(parts), DEFAULT_PAGE_SETUP);
    const a3 = paginate(scene(parts), { ...DEFAULT_PAGE_SETUP, paper: PAPER_SIZES.A3 });
    expect(a3.pages.length).toBeLessThan(a4.pages.length);
  });

  it('handles an empty project', () => {
    const result = paginate(scene([]), DEFAULT_PAGE_SETUP);
    expect(result.pages).toHaveLength(0);
    expect(result.tiled).toHaveLength(0);
  });
});

describe('tiling, as a property (7.2a)', () => {
  const sheets = PAPER_NAMES.flatMap((paper) =>
    ORIENTATIONS.map((orientation) => pageSetupFor({ ...DEFAULT_SETTINGS, paper, orientation })),
  );
  const oversized = fc.record({
    setup: fc.constantFrom(...sheets),
    widthMm: fc.double({ min: 30, max: 1600, noNaN: true }),
    heightMm: fc.double({ min: 30, max: 1600, noNaN: true }),
  });

  /** The tiles of one part, and the region they must cover: bounds plus its name. */
  function tilesOf(setup: PageSetup, widthMm: number, heightMm: number) {
    const bounds = RectOps.fromCorners({ x: -17, y: 23 }, { x: -17 + widthMm, y: 23 + heightMm });
    const shape: ExportPart = { ...part('p', 1, 1), boundsMm: bounds };
    const result = paginate(scene([shape]), setup);
    const region = { ...bounds, maxY: bounds.maxY + 5 };
    return { result, region, area: contentAreaMm(setup) };
  }

  it('covers the whole part, with windows the size of the printable area', () => {
    fc.assert(
      fc.property(oversized, ({ setup, widthMm, heightMm }) => {
        const { result, region, area } = tilesOf(setup, widthMm, heightMm);
        if (result.tiled.length === 0) return; // it fits: packed whole instead

        const tiles = result.pages.map((page) => page.tile!);
        const { rows, columns } = result.tiled[0]!;
        expect(tiles).toHaveLength(rows * columns);

        for (const tile of tiles) {
          expect(RectOps.width(tile.windowMm)).toBeCloseTo(area.widthMm, 9);
          expect(RectOps.height(tile.windowMm)).toBeCloseTo(area.heightMm, 9);
        }
        // The outermost windows reach past every edge of the region…
        const minX = Math.min(...tiles.map((t) => t.windowMm.minX));
        const maxX = Math.max(...tiles.map((t) => t.windowMm.maxX));
        const minY = Math.min(...tiles.map((t) => t.windowMm.minY));
        const maxY = Math.max(...tiles.map((t) => t.windowMm.maxY));
        expect(minX).toBeLessThanOrEqual(region.minX + 1e-9);
        expect(maxX).toBeGreaterThanOrEqual(region.maxX - 1e-9);
        expect(minY).toBeLessThanOrEqual(region.minY + 1e-9);
        expect(maxY).toBeGreaterThanOrEqual(region.maxY - 1e-9);
        // …by the same amount on each side: the grid is centred.
        expect(region.minX - minX).toBeCloseTo(maxX - region.maxX, 6);
        expect(maxY - region.maxY).toBeCloseTo(region.minY - minY, 6);
        // And no sheet is wasted: one column or row fewer would not reach.
        const stepX = area.widthMm - TILE_OVERLAP_MM;
        const stepY = area.heightMm - TILE_OVERLAP_MM;
        const width = RectOps.width(region);
        const height = RectOps.height(region);
        if (columns > 1) expect((columns - 2) * stepX + area.widthMm).toBeLessThan(width);
        if (rows > 1) expect((rows - 2) * stepY + area.heightMm).toBeLessThan(height);
      }),
    );
  });

  it('overlaps neighbours by exactly the overlap, with a shared join line in its middle', () => {
    fc.assert(
      fc.property(oversized, ({ setup, widthMm, heightMm }) => {
        const { result } = tilesOf(setup, widthMm, heightMm);
        if (result.tiled.length === 0) return;
        const tiles = result.pages.map((page) => page.tile!);
        const at = (row: number, column: number) =>
          tiles.find((t) => t.row === row && t.column === column);

        for (const tile of tiles) {
          const right = at(tile.row, tile.column + 1);
          if (right !== undefined) {
            expect(tile.windowMm.maxX - right.windowMm.minX).toBeCloseTo(TILE_OVERLAP_MM, 9);
            // The same number on both sheets, not merely a close one.
            const join = tile.joinsMm.x.at(-1)!;
            expect(right.joinsMm.x[0]).toBe(join);
            expect(join).toBeCloseTo(right.windowMm.minX + TILE_OVERLAP_MM / 2, 9);
          }
          const below = at(tile.row + 1, tile.column);
          if (below !== undefined) {
            expect(below.windowMm.maxY - tile.windowMm.minY).toBeCloseTo(TILE_OVERLAP_MM, 9);
            const join = tile.joinsMm.y.at(-1)!;
            expect(below.joinsMm.y[0]).toBe(join);
            expect(join).toBeCloseTo(tile.windowMm.minY + TILE_OVERLAP_MM / 2, 9);
          }
          // A sheet on the edge of the grid has no join on that edge.
          expect(tile.joinsMm.x).toHaveLength(
            (tile.column > 1 ? 1 : 0) + (tile.column < tile.columns ? 1 : 0),
          );
          expect(tile.joinsMm.y).toHaveLength(
            (tile.row > 1 ? 1 : 0) + (tile.row < tile.rows ? 1 : 0),
          );
        }
      }),
    );
  });

  it('places each window on the printable area by a translation alone', () => {
    fc.assert(
      fc.property(oversized, ({ setup, widthMm, heightMm }) => {
        const { result, area } = tilesOf(setup, widthMm, heightMm);
        for (const page of result.pages) {
          const tile = page.tile;
          if (tile === undefined) continue;
          const { offsetMm } = page.placements[0]!;
          expect(tile.windowMm.minX + offsetMm.x).toBeCloseTo(area.x, 9);
          expect(tile.windowMm.minY + offsetMm.y).toBeCloseTo(area.y, 9);
        }
      }),
    );
  });
});

// A small scene must not become hundreds of thousands of allocated tiles.
describe('page preflight (PERF-012)', () => {
  it('refuses the audit’s 100 m square before allocating its tile grid', () => {
    expect(() =>
      paginate(scene([part('huge', 100_000, 100_000)]), DEFAULT_PAGE_SETUP),
    ).toThrowError(ResourceLimitError);
  });
});

it('bounds the sum of tiled parts before allocating either grid (PERF-012)', () => {
  const parts = Array.from({ length: 4 }, (_, i) => part(String(i), 50_000, 20));
  expect(() => paginate(scene(parts), DEFAULT_PAGE_SETUP)).toThrowError(ResourceLimitError);
});

it('includes assembly maps in the sheet work limit (PERF-012)', () => {
  const width = AREA.widthMm + 19 * (AREA.widthMm - TILE_OVERLAP_MM);
  const height = AREA.heightMm + 24 * (AREA.heightMm - TILE_OVERLAP_MM) - 5;
  expect(() =>
    paginate(scene([part('a', width, height), part('b', width, height)]), DEFAULT_PAGE_SETUP),
  ).toThrowError(ResourceLimitError);
});

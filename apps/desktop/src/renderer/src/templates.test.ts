import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  addDrawnStitchLine,
  addFoldLine,
  addHardwareHole,
  addMarkingLine,
  addPart,
  addSeam,
  addSkiveBand,
  addStitchHoles,
  addStitchLine,
  emptyDocument,
  mirrorAcrossFold,
  rectShape,
  renameFeature,
  setDerivation,
  setPartGrain,
  setPartQuantity,
  setPartThickness,
  setProjectName,
  shapePart,
  setShape,
  translateFeatures,
  type Command,
} from '@leathercad/document';
import {
  IRON_STYLES,
  diagnose,
  evaluate,
  exportReadiness,
  seamVerdict,
  toothOfStyle,
  toothOutline,
  type Project,
  type Tooth,
} from '@leathercad/domain';
import { EPS_LENGTH } from '@leathercad/core';
import fc from 'fast-check';
import { PathOps, intersectPaths, type Path, type Vec2 } from '@leathercad/geometry';
import { STARTER_IRONS } from '@leathercad/platform';
import { loadProject, saveProject } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import { paperOptionsFor } from './sheets.js';
import { BUILT_IN_TEMPLATES, importedName } from './templates.js';

/**
 * The templates that ship with the app (8.12), beside the sample wallet: each
 * built here with the app's own commands and written by its own serialiser,
 * so each is a file the app could have saved. Regenerate with
 * `UPDATE_FIXTURES=1 pnpm vitest run apps/desktop/src/renderer/src/templates.test.ts`.
 */

const FIXTURES = resolve(import.meta.dirname, '../../../../../fixtures/projects');
const SAVE = { applicationVersion: '0.0.0', now: () => new Date('2026-10-23T00:00:00.000Z') };

const at = (x: number, y: number): Vec2 => ({ x, y });
const line = (points: Vec2[]): Path => PathOps.polyline(points, false);

function build(id: string, commands: Command[]): Project {
  return commands.reduce((document, command) => command.apply(document), emptyDocument(id)).project;
}

/**
 * A card holder: a 105 × 70 outer stitched all round, and a pocket for each
 * face, cut twice, stitched on its three sewn sides and open at the top.
 * The proposed construction and rounded top corners are audited in docs/template-audit.md.
 */
export function cardHolder(): Project {
  return build('template-card-holder', [
    setProjectName('Card holder'),
    addPart(shapePart('outer', 'outer-outline', 'Outer', rectShape(at(0, 0), 105, 70, 4))),
    addStitchLine('outer', 'outer-stitch', 'outer-outline', 3),
    addStitchHoles('outer', 'outer-holes', 'outer-stitch'),
    addPart(
      shapePart('pocket', 'pocket-outline', 'Pocket', {
        // Eleven outer-side gaps; round upward so the last outer hole is inside the seam.
        ...rectShape(at(0, -60), 105, 47.3487),
        radii: { bottomLeft: 4, bottomRight: 4, topRight: 3, topLeft: 3 },
      }),
    ),
    addStitchLine('pocket', 'pocket-stitch', 'pocket-outline', 3, {
      kind: 'between',
      fromAnchor: 2,
      toAnchor: 1,
    }),
    addStitchHoles('pocket', 'pocket-holes', 'pocket-stitch'),
    setPartQuantity('pocket', 2),
    addSeam({
      id: 'pocket-left-seam',
      a: {
        holeSetId: 'pocket-holes',
        stretch: { kind: 'between', fromAnchor: 3, toAnchor: 'start' },
      },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'from', anchor: 3, toward: 'previous' } },
    }),
    addSeam({
      id: 'pocket-bottom-seam',
      a: { holeSetId: 'pocket-holes', stretch: { kind: 'between', fromAnchor: 3, toAnchor: 0 } },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'between', fromAnchor: 3, toAnchor: 0 } },
    }),
    addSeam({
      id: 'pocket-right-seam',
      a: {
        holeSetId: 'pocket-holes',
        stretch: { kind: 'between', fromAnchor: 0, toAnchor: 'end' },
      },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'from', anchor: 0, toward: 'next' } },
    }),
  ]);
}

/** The long wallet's sizes in millimetres; docs/template-audit.md says why each is what it is. */
const LONG = {
  /** Along the fold: two columns of cards. */
  length: 186,
  /** Open, across the fold. */
  open: 195,
  corner: 5,
  inset: 3,
  // Twenty-one and ten gaps of the outer's end spacing, rounded up to the
  // storage quantum so the last outer hole is inside each seam.
  panel: 87.0614,
  pocket: 44.8255,
  /** How far above the panel's sewn edge the back pocket sits. */
  step: 15,
  /** The divider's holes, whose spacing goes four times into the step. */
  dividerGap: 3.75,
  dividerGaps: 9,
  outerThickness: 1.4,
  innerThickness: 0.8,
} as const;

/**
 * A long wallet: opened like a book, folded once along its long side. Each
 * half has a panel for notes, open toward the fold, and on it two rows of two
 * card pockets. Only the outer crosses the fold, so no layer nests in another
 * there and none needs a fold's allowance (9.1a). Audited in
 * docs/template-audit.md.
 */
export function longWallet(): Project {
  const { length, open, corner, inset, panel, pocket, step, dividerGap, dividerGaps } = LONG;
  const beside = length + 10;
  // Room between them on the board for each piece's caption.
  const [panelAt, frontAt, backAt] = [at(beside, 108), at(beside, 38), at(beside, -32)];
  const middle = beside + length / 2;

  /** A piece cut twice, of the inner leather, its grain along the wallet. */
  const inner = (id: string, name: string, origin: Vec2, height: number, bottom: number) => [
    addPart(
      shapePart(id, `${id}-outline`, name, {
        ...rectShape(origin, length, height),
        radii: { bottomLeft: bottom, bottomRight: bottom, topRight: 0, topLeft: 0 },
      }),
    ),
    setPartQuantity(id, 2),
    setPartGrain(id, 0),
    setPartThickness(id, LONG.innerThickness),
  ];

  /** Stitched on its sewn edge and both ends, open toward the fold, and sewn to the outer. */
  const sewnToOuter = (id: string) => [
    addStitchLine(id, `${id}-stitch`, `${id}-outline`, inset, {
      kind: 'between',
      fromAnchor: 2,
      toAnchor: 1,
    }),
    addStitchHoles(id, `${id}-holes`, `${id}-stitch`),
    addSeam({
      id: `${id}-left-seam`,
      a: {
        holeSetId: `${id}-holes`,
        stretch: { kind: 'between', fromAnchor: 3, toAnchor: 'start' },
      },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'from', anchor: 3, toward: 'previous' } },
    }),
    addSeam({
      id: `${id}-edge-seam`,
      a: { holeSetId: `${id}-holes`, stretch: { kind: 'between', fromAnchor: 3, toAnchor: 0 } },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'between', fromAnchor: 3, toAnchor: 0 } },
    }),
    addSeam({
      id: `${id}-right-seam`,
      a: {
        holeSetId: `${id}-holes`,
        stretch: { kind: 'between', fromAnchor: 0, toAnchor: 'end' },
      },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'from', anchor: 0, toward: 'next' } },
    }),
  ];

  /**
   * The line between the two columns of cards, up to 3 mm under the opening.
   * Drawn: nothing derives a line from a piece's middle.
   */
  const divider = (id: string, bottom: number, gaps: number) => [
    addDrawnStitchLine(id, `${id}-divider`, {
      kind: 'path',
      path: line([
        at(middle, bottom + pocket - inset - gaps * dividerGap),
        at(middle, bottom + pocket - inset),
      ]),
    }),
    renameFeature(`${id}-divider`, 'Divider'),
    addStitchHoles(id, `${id}-divider-holes`, `${id}-divider`),
  ];

  return build('template-long-wallet', [
    setProjectName('Long wallet'),
    addPart(
      shapePart('outer', 'outer-outline', 'Outer', rectShape(at(0, 0), length, open, corner)),
    ),
    setPartGrain('outer', 0),
    setPartThickness('outer', LONG.outerThickness),
    addStitchLine('outer', 'outer-stitch', 'outer-outline', inset),
    addStitchHoles('outer', 'outer-holes', 'outer-stitch'),
    addFoldLine('outer', 'outer-fold', {
      kind: 'path',
      path: line([at(0, open / 2), at(length, open / 2)]),
    }),

    ...inner('panel', 'Inside panel', panelAt, panel, corner),
    ...sewnToOuter('panel'),
    addMarkingLine('panel', 'panel-back-pocket', {
      kind: 'path',
      path: line([at(beside, panelAt.y + step), at(beside + length, panelAt.y + step)]),
    }),
    renameFeature('panel-back-pocket', 'Back pocket sits here'),

    ...inner('front', 'Front card pocket', frontAt, pocket, corner),
    ...sewnToOuter('front'),
    ...divider('front', frontAt.y, dividerGaps),

    // Sewn to the panel along its bottom, which the front pocket hides. Its
    // ends are punched with the panel's, glued, so they carry no holes.
    ...inner('back', 'Back card pocket', backAt, pocket, 0),
    addStitchLine('back', 'back-stitch', 'back-outline', inset, {
      kind: 'between',
      fromAnchor: 3,
      toAnchor: 0,
    }),
    addStitchHoles('back', 'back-holes', 'back-stitch', { startOffsetMm: 6, endOffsetMm: 6 }),
    addSkiveBand('back', 'back-skive', 'back-outline', {
      kind: 'between',
      fromAnchor: 3,
      toAnchor: 0,
    }),
    setDerivation('back-skive', {
      type: 'skive-band',
      widthMm: 8,
      thicknessLeftMm: 0.5,
      run: { kind: 'between', fromAnchor: 3, toAnchor: 0 },
    }),
    // The divider above the front pocket: one gap on from the front's last hole.
    ...divider('back', backAt.y, step / dividerGap - 1),
  ]);
}

/** The passport cover's sizes in millimetres; docs/template-audit.md says why each is what it is. */
const PASSPORT = {
  /** Open, across the fold. */
  open: 200,
  /** Along the fold. */
  height: 136,
  corner: 5,
  inset: 3,
  // Fourteen gaps of the outer's spacing along its long sides, rounded up to
  // the storage quantum so the last outer hole is inside each seam.
  sleeve: 60.5089,
  outerThickness: 1.2,
  sleeveThickness: 0.8,
} as const;

/**
 * A passport cover: opened like a book, folded once down its middle, with a
 * sleeve on each side for the passport's own covers, open toward the fold.
 * Only the outer crosses the fold, so none needs a fold's allowance (9.1a).
 * Audited in docs/template-audit.md.
 */
export function passportCover(): Project {
  const { open, height, corner, inset, sleeve } = PASSPORT;
  return build('template-passport-cover', [
    setProjectName('Passport cover'),
    addPart(
      shapePart('outer', 'outer-outline', 'Outer', rectShape(at(0, 0), open, height, corner)),
    ),
    setPartGrain('outer', 90),
    setPartThickness('outer', PASSPORT.outerThickness),
    addStitchLine('outer', 'outer-stitch', 'outer-outline', inset),
    addStitchHoles('outer', 'outer-holes', 'outer-stitch'),
    addFoldLine('outer', 'outer-fold', {
      kind: 'path',
      path: line([at(open / 2, 0), at(open / 2, height)]),
    }),

    addPart(
      shapePart('sleeve', 'sleeve-outline', 'Sleeve', {
        ...rectShape(at(open + 10, 0), sleeve, height),
        radii: { bottomLeft: corner, bottomRight: 0, topRight: 0, topLeft: corner },
      }),
    ),
    setPartQuantity('sleeve', 2),
    setPartGrain('sleeve', 90),
    setPartThickness('sleeve', PASSPORT.sleeveThickness),
    // Along the top, down the sewn edge and back along the bottom.
    addStitchLine('sleeve', 'sleeve-stitch', 'sleeve-outline', inset, {
      kind: 'between',
      fromAnchor: 1,
      toAnchor: 0,
    }),
    addStitchHoles('sleeve', 'sleeve-holes', 'sleeve-stitch'),
    addSeam({
      id: 'sleeve-top-seam',
      a: {
        holeSetId: 'sleeve-holes',
        stretch: { kind: 'between', fromAnchor: 2, toAnchor: 'start' },
      },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'from', anchor: 2, toward: 'previous' } },
    }),
    addSeam({
      id: 'sleeve-edge-seam',
      a: { holeSetId: 'sleeve-holes', stretch: { kind: 'between', fromAnchor: 2, toAnchor: 3 } },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'between', fromAnchor: 2, toAnchor: 3 } },
    }),
    addSeam({
      id: 'sleeve-bottom-seam',
      a: {
        holeSetId: 'sleeve-holes',
        stretch: { kind: 'between', fromAnchor: 3, toAnchor: 'end' },
      },
      b: { holeSetId: 'outer-holes', stretch: { kind: 'from', anchor: 3, toward: 'next' } },
    }),
  ]);
}

/** A key fob: a strap with round ends, folded through a ring and closed with a rivet. */
export function keyFob(): Project {
  return build('template-key-fob', [
    setProjectName('Key fob'),
    addPart(shapePart('strap', 'strap-outline', 'Strap', rectShape(at(0, 0), 140, 26, 13))),
    addFoldLine('strap', 'strap-fold', { kind: 'path', path: line([at(70, 0), at(70, 26)]) }),
    // One rivet through both layers: a hole in each half, the fold between them.
    addHardwareHole('strap', 'strap-rivet-a', at(14, 13), 2),
    mirrorAcrossFold(['strap-rivet-a'], ['strap-rivet-b'], 'strap-fold'),
  ]);
}

/** A coaster: a 100 mm square with soft corners, stitched all round. */
export function coaster(): Project {
  return build('template-coaster', [
    setProjectName('Coaster'),
    addPart(shapePart('coaster', 'coaster-outline', 'Coaster', rectShape(at(0, 0), 100, 100, 10))),
    addStitchLine('coaster', 'coaster-stitch', 'coaster-outline', 4),
    addStitchHoles('coaster', 'coaster-holes', 'coaster-stitch'),
  ]);
}

const RECIPES: Readonly<Record<string, () => Project>> = {
  'long-wallet': longWallet,
  'passport-cover': passportCover,
  'card-holder': cardHolder,
  'key-fob': keyFob,
  coaster,
};

describe('the built-in templates (8.12)', () => {
  for (const [id, recipe] of Object.entries(RECIPES)) {
    const fixture = resolve(FIXTURES, `${id}.lcp`);

    if (process.env.UPDATE_FIXTURES === '1') {
      it(`${id} is written by the current serialiser`, () => {
        writeFileSync(fixture, saveProject(recipe(), SAVE));
        expect(existsSync(fixture)).toBe(true);
      });
    }

    it(`${id} is the project its commands build, so the file and the recipe cannot drift`, () => {
      const { project } = loadProject(new Uint8Array(readFileSync(fixture)));
      expect(project).toEqual(recipe());
    });

    it(`${id} is clean: a template that shows a problem teaches the wrong thing`, () => {
      const project = recipe();
      for (const part of evaluate(project).parts) {
        for (const entry of part.features) expect(entry.ok, entry.feature.id).toBe(true);
      }
      expect(diagnose(project)).toEqual([]);
      expect(exportReadiness(project)).toMatchObject({ errors: 0, warnings: 0 });
    });
  }

  it('lists every recipe, and the sample wallet first', () => {
    expect(BUILT_IN_TEMPLATES.map((template) => template.id)).toEqual([
      'bifold-wallet',
      ...Object.keys(RECIPES),
    ]);
  });
});

describe('an imported template’s name (X29)', () => {
  it('is the project’s own name, not its file’s', () => {
    expect(importedName(' Card holder ', '/p/card-holder.lcp')).toBe('Card holder');
  });

  it('is the file’s name for a project with none of its own', () => {
    expect(importedName('', 'C:\\p\\Strap.LCP')).toBe('Strap');
  });
});

/** The long wallet's dividers: nothing derives a line from a piece's middle. */
const DRAWN_STITCHING = new Set(['front-divider', 'back-divider']);

describe('the long wallet, checked as leatherwork (9.31)', () => {
  const resolved = (id: string) => {
    const entry = evaluate(longWallet())
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    if (entry?.ok !== true) throw new Error(`${id} must resolve`);
    return entry;
  };
  const boxOf = (id: string) => {
    const box = PathOps.bbox(resolved(id).path);
    if (box === null) throw new Error(`${id} has extent`);
    return box;
  };
  /** A pocket's depth, from its opening down to its sewn edge's stitch line. */
  const depthOf = (id: string) => boxOf(`${id}-outline`).maxY - boxOf(`${id}-stitch`).minY;

  it('pairs the panel’s and the front pocket’s holes with the outer’s, within 0.01 mm', () => {
    const project = longWallet();
    const verdicts = (project.seams ?? []).map((seam) => seamVerdict(project, seam));
    expect(
      verdicts.map((verdict) => {
        if (!verdict.ok) throw new Error(verdict.problem.code);
        expect(verdict.driftMm).toBeLessThan(0.01);
        return [verdict.countA, verdict.countB];
      }),
    ).toEqual([
      [22, 22],
      [48, 48],
      [22, 22],
      [11, 11],
      [48, 48],
      [11, 11],
    ]);
  });

  it('takes the tallest euro note whole, and shows about 12 mm of each card', () => {
    const across = boxOf('panel-stitch');
    // €500: 160 × 82 mm. Flat geometry between stitch lines, not a fit in leather.
    expect(across.maxX - across.minX).toBeGreaterThanOrEqual(160 + 2);
    expect(depthOf('panel')).toBeGreaterThanOrEqual(84);
    expect(53.98 - depthOf('front')).toBeCloseTo(12, 0);
    // The back row's card stands a step higher, and still under the panel's opening.
    expect(LONG.step + LONG.inset + 53.98).toBeLessThan(LONG.panel);
    // Each column, from an end's stitching to the divider: a card and 4.4 mm.
    expect(boxOf('front-divider').minX - boxOf('front-stitch').minX - 85.6).toBeCloseTo(4.4, 6);
  });

  it('leaves a strip at the fold that closes round 8 cards and 20 notes, by the audit’s sum', () => {
    const strip = LONG.open - 2 * LONG.panel;
    const leather = 2 * 3 * LONG.innerThickness;
    const cards = 4 * 0.76; // two of a half's four overlap, in both halves
    const notes = 20 * 0.12;
    // The outer goes half a turn round them, bending at the middle of its thickness.
    const needed = (Math.PI * (leather + cards + notes + LONG.outerThickness)) / 2;
    expect(strip).toBeGreaterThanOrEqual(needed);
  });

  it('runs one row of divider holes up both pockets, once the back one sits on its line', () => {
    const above = (id: string, up: number) =>
      (resolved(`${id}-divider-holes`).holes?.holes ?? []).map(
        (hole) => hole.point.y - boxOf(`${id}-outline`).minY + up,
      );
    const mark = boxOf('panel-back-pocket').minY - boxOf('panel-outline').minY;
    expect(Math.abs(mark - LONG.step)).toBeLessThanOrEqual(EPS_LENGTH);
    const row = [...above('front', 0), ...above('back', mark)];
    expect(row).toHaveLength(14);
    for (let i = 1; i < row.length; i++)
      expect(row[i]! - row[i - 1]!).toBeCloseTo(LONG.dividerGap, 3);
  });

  it('says every piece’s grain and thickness, and skives the edge the front pocket hides', () => {
    for (const part of longWallet().parts) {
      expect(part.grainDeg, part.name).toBe(0);
      expect(part.leatherThicknessMm, part.name).toBeGreaterThan(0);
    }
    const band = boxOf('back-skive');
    expect(band.minY - boxOf('back-outline').minY).toBeCloseTo(8, 6);
  });

  it('prints on two sheets, nothing taped, on A4 portrait and Letter either way', () => {
    const plans = paperOptionsFor(longWallet())
      .filter(
        ({ paper, orientation }) =>
          paper === 'Letter' || (paper === 'A4' && orientation === 'portrait'),
      )
      .map(({ plan }) => [plan.sheets.length, plan.pagination.tiled.length]);
    expect(plans).toEqual([
      [2, 0],
      [2, 0],
      [2, 0],
    ]);
  });
});

describe('the passport cover, checked as leatherwork (9.31)', () => {
  const resolved = (id: string) => {
    const entry = evaluate(passportCover())
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    if (entry?.ok !== true) throw new Error(`${id} must resolve`);
    return entry;
  };
  const boxOf = (id: string) => {
    const box = PathOps.bbox(resolved(id).path);
    if (box === null) throw new Error(`${id} has extent`);
    return box;
  };
  /** ISO/IEC 7810 ID-3, and ICAO's tolerance on each side. */
  const ID3 = { along: 125, across: 88, tolerance: 0.75 };

  /**
   * Room between a passport's cover and the edge's stitching, closed: the
   * outer goes half a turn round the passport and both sleeves, bending at
   * the middle of its own thickness; what is left is shared by the halves.
   */
  const spareRound = (passportMm: number) => {
    const { open, inset, sleeveThickness, outerThickness } = PASSPORT;
    const bend = (Math.PI * (passportMm + 2 * sleeveThickness + outerThickness)) / 2;
    return (open - bend) / 2 - inset - ID3.across;
  };

  it('pairs a sleeve’s holes with the outer’s, within 0.01 mm', () => {
    const project = passportCover();
    const verdicts = (project.seams ?? []).map((seam) => seamVerdict(project, seam));
    expect(
      verdicts.map((verdict) => {
        if (!verdict.ok) throw new Error(verdict.problem.code);
        expect(verdict.driftMm).toBeLessThan(0.01);
        return [verdict.countA, verdict.countB];
      }),
    ).toEqual([
      [15, 15],
      [35, 35],
      [15, 15],
    ]);
  });

  it('sews the second sleeve as the first: the outer’s holes are the same turned half round', () => {
    const points = (resolved('outer-holes').holes?.holes ?? []).map((hole) => hole.point);
    expect(points).toHaveLength(168);
    for (const { x, y } of points) {
      const turned = at(PASSPORT.open - x, PASSPORT.height - y);
      const nearest = Math.min(...points.map((p) => Math.hypot(p.x - turned.x, p.y - turned.y)));
      expect(nearest).toBeLessThanOrEqual(EPS_LENGTH);
    }
  });

  it('takes the largest passport ICAO allows, closed, 5 mm thick, with room each way', () => {
    const stitch = boxOf('sleeve-stitch');
    const along = stitch.maxY - stitch.minY;
    expect(along).toBeCloseTo(130, 6);
    expect(along - (ID3.along + ID3.tolerance)).toBeGreaterThan(4);
    expect(spareRound(5) - ID3.tolerance).toBeGreaterThan(2);
    // The audit's other two: a thick passport is a tight one.
    expect([5, 7, 8].map((mm) => Number(spareRound(mm).toFixed(2)))).toEqual([2.87, 1.3, 0.52]);
  });

  it('holds more than half of each cover, and keeps the sleeves clear of the bend', () => {
    const depth = boxOf('sleeve-outline').maxX - boxOf('sleeve-stitch').minX;
    expect(depth - spareRound(5)).toBeGreaterThan(ID3.across / 2);
    const bend = (Math.PI * (8 + 2 * PASSPORT.sleeveThickness + PASSPORT.outerThickness)) / 2;
    expect(PASSPORT.open - 2 * PASSPORT.sleeve).toBeGreaterThan(bend);
  });

  it('says every piece’s grain, along the fold, and its thickness', () => {
    for (const part of passportCover().parts) {
      expect(part.grainDeg, part.name).toBe(90);
      expect(part.leatherThicknessMm, part.name).toBeGreaterThan(0);
    }
  });

  it('prints with nothing taped on A4 and Letter either way: one sheet of A4, two of Letter', () => {
    const plans = paperOptionsFor(passportCover())
      .filter(({ paper }) => paper === 'A4' || paper === 'Letter')
      .map(({ paper, orientation, plan }) => [
        `${paper} ${orientation}`,
        plan.sheets.length,
        plan.pagination.tiled.length,
      ]);
    expect(plans).toEqual([
      ['A4 portrait', 1, 0],
      ['A4 landscape', 1, 0],
      ['Letter portrait', 2, 0],
      ['Letter landscape', 2, 0],
    ]);
  });
});

describe('templates checked as leatherwork (8.14b)', () => {
  it('declares all three card-holder seams and pairs their holes within 0.01 mm', () => {
    const project = cardHolder();
    expect(project.seams?.map((seam) => seam.id)).toEqual([
      'pocket-left-seam',
      'pocket-bottom-seam',
      'pocket-right-seam',
    ]);
    const verdicts = (project.seams ?? []).map((seam) => seamVerdict(project, seam));
    expect(verdicts).toHaveLength(3);
    for (const verdict of verdicts) {
      if (!verdict.ok) throw new Error(verdict.problem.code);
      expect(verdict.countA).toBe(verdict.countB);
      expect(verdict.driftMm).toBeLessThan(0.01);
      expect(verdict.severity).toBe('info');
    }
    expect(verdicts.map((verdict) => (verdict.ok ? verdict.countA : 0))).toEqual([12, 27, 12]);
  });
  it('covers about 82% of a payment card while leaving a usable grip above the opening', () => {
    const pocket = evaluate(cardHolder()).parts.find((part) => part.part.id === 'pocket');
    const outline = pocket?.features.find((entry) => entry.feature.id === 'pocket-outline');
    const stitching = pocket?.features.find((entry) => entry.feature.id === 'pocket-stitch');
    if (outline?.ok !== true || stitching?.ok !== true) throw new Error('pocket must resolve');
    const opening = PathOps.bbox(outline.path)?.maxY ?? -Infinity;
    const floor = PathOps.bbox(stitching.path)?.minY ?? Infinity;
    const depth = opening - floor;
    // Flat geometry measured from the bottom stitch line, not the cut edge.
    // This is a design target, not proof of retention in a particular leather.
    expect(depth / 53.98).toBeGreaterThanOrEqual(0.8);
    expect(depth / 53.98).toBeLessThanOrEqual(0.84);
    for (const cardHeight of [50, 50.8, 53.98, 54, 55]) {
      expect(cardHeight - depth).toBeGreaterThanOrEqual(5);
      expect(cardHeight - depth).toBeLessThanOrEqual(11);
    }
  });
  it('keeps the card-holder stitching attached when its pocket outline is resized', () => {
    fc.assert(
      fc.property(fc.integer({ min: 90, max: 140 }), (width) => {
        const project = cardHolder();
        const outline = project.parts
          .flatMap((p) => p.features)
          .find((f) => f.id === 'pocket-outline');
        const stitch = project.parts
          .flatMap((p) => p.features)
          .find((f) => f.id === 'pocket-stitch');
        expect(stitch?.source).toMatchObject({
          kind: 'derived',
          sourceId: 'pocket-outline',
          op: { type: 'offset', distanceMm: 3 },
        });
        if (outline?.source.kind !== 'shape' || outline.source.shape.type !== 'rect')
          throw new Error('pocket is rectangular');
        const changed = setShape(outline.id, { ...outline.source.shape, width }).apply({ project });
        const entry = evaluate(changed.project)
          .parts.flatMap((p) => p.features)
          .find((f) => f.feature.id === 'pocket-stitch');
        if (entry?.ok !== true) throw new Error('resized stitching must resolve');
        const bounds = PathOps.bbox(entry.path);
        expect(Math.abs((bounds?.maxX ?? Infinity) - (width - 3))).toBeLessThanOrEqual(EPS_LENGTH);
        expect(Math.abs((bounds?.minX ?? Infinity) - 3)).toBeLessThanOrEqual(EPS_LENGTH);
      }),
    );
  });
  it('keeps the key-fob rivet holes paired when the original hole or fold moves', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -5, max: 5 }),
        fc.integer({ min: -5, max: 5 }),
        (holeDelta, foldDelta) => {
          const project = keyFob();
          const mirror = project.parts
            .flatMap((p) => p.features)
            .find((f) => f.id === 'strap-rivet-b');
          expect(mirror?.source).toMatchObject({
            kind: 'derived',
            sourceId: 'strap-rivet-a',
            op: { type: 'mirror', axis: { kind: 'fold', foldId: 'strap-fold' } },
          });
          const moved = translateFeatures(['strap-rivet-a'], { x: holeDelta, y: 0 }).apply({
            project,
          });
          const changed = translateFeatures(['strap-fold'], { x: foldDelta, y: 0 }).apply(moved);
          const entry = evaluate(changed.project)
            .parts.flatMap((p) => p.features)
            .find((f) => f.feature.id === 'strap-rivet-b');
          if (entry?.ok !== true) throw new Error('mirrored rivet must resolve');
          const bounds = PathOps.bbox(entry.path);
          const centre = ((bounds?.minX ?? Infinity) + (bounds?.maxX ?? Infinity)) / 2;
          expect(Math.abs(centre - (126 - holeDelta + 2 * foldDelta))).toBeLessThanOrEqual(
            EPS_LENGTH,
          );
        },
      ),
    );
  });
  it('loads every built-in template cleanly and preserves its checks after saving again', () => {
    for (const template of BUILT_IN_TEMPLATES) {
      const project = loadProject(readFileSync(resolve(FIXTURES, template.id + '.lcp'))).project;
      const loaded = loadProject(saveProject(project, SAVE)).project;
      for (const part of loaded.parts) {
        const outline = part.features.find(
          (feature) => feature.kind === 'cut-contour' && feature.role === 'outer',
        );
        if (outline?.source.kind !== 'shape') continue;
        for (const feature of part.features.filter(
          (feature) => feature.kind === 'stitch-line' && !DRAWN_STITCHING.has(feature.id),
        ))
          expect(feature.source, template.id).toMatchObject({
            kind: 'derived',
            sourceId: outline.id,
            op: { type: 'offset' },
          });
      }
      expect(diagnose(loaded), template.id).toEqual([]);
      expect(loaded).toEqual(project);
      for (const seam of loaded.seams ?? [])
        expect(seamVerdict(loaded, seam)).toMatchObject({ ok: true, severity: 'info' });
    }
  });
});

describe('the iron’s tooth on the built-in templates (9.26)', () => {
  /** Every hole set of the project pricked by this iron: its pitch and its tooth. */
  function prickedBy(project: Project, pitchMm: number, tooth: Tooth): Project {
    return {
      ...project,
      parts: project.parts.map((part) => ({
        ...part,
        features: part.features.map((feature) => {
          if (feature.kind !== 'stitch-hole-set') return feature;
          const { source } = feature;
          if (source.kind !== 'derived' || source.op.type !== 'stitch-holes') return feature;
          return { ...feature, source: { ...source, op: { ...source.op, pitchMm, tooth } } };
        }),
      })),
    };
  }

  /** How far a tooth's outline reaches from its hole, at most: half its longest size. */
  const reach = (tooth: Tooth): number =>
    (tooth.kind === 'round' ? tooth.diameterMm : Math.max(tooth.lengthMm, tooth.widthMm)) / 2;

  // Whether a laser would join two holes, which decides whether
  // STITCH_HOLES_TOUCH is needed. Two outlines can meet only where their holes
  // are closer than the two reaches added; on every template, at every starter
  // iron, in every style — either lean, since the bound is the slant's own — the closest two holes — a corner
  // hole and its neighbour included — are further apart than that.
  it('keeps every two holes further apart than their teeth reach, so no outlines touch', () => {
    const pitches = [...new Set(STARTER_IRONS.map((iron) => iron.pitchMm))];
    let tightest = Number.POSITIVE_INFINITY;
    for (const template of BUILT_IN_TEMPLATES) {
      const loaded = loadProject(readFileSync(resolve(FIXTURES, template.id + '.lcp'))).project;
      for (const pitchMm of pitches) {
        for (const style of IRON_STYLES) {
          const tooth = toothOfStyle(style, pitchMm);
          for (const part of evaluate(prickedBy(loaded, pitchMm, tooth)).parts) {
            for (const entry of part.features) {
              if (!entry.ok || entry.holes === undefined) continue;
              const points = entry.holes.holes.map((hole) => hole.point);
              const outlines = entry.holes.holes.map((hole) => toothOutline(hole, tooth));
              for (let i = 0; i < points.length; i++) {
                for (let j = i + 1; j < points.length; j++) {
                  const apart = Math.hypot(
                    points[i]!.x - points[j]!.x,
                    points[i]!.y - points[j]!.y,
                  );
                  tightest = Math.min(tightest, apart / (2 * reach(tooth)));
                  if (apart > 2 * reach(tooth)) continue;
                  // Never reached on the templates today; the check a closer
                  // pair would need, so the claim does not rest on the bound.
                  expect(intersectPaths(outlines[i]!, outlines[j]!), template.id).toEqual([]);
                }
              }
            }
          }
        }
      }
    }
    // Measured 1.54 on 2026-11-17: the closest two holes are half as far again
    // as the distance at which their teeth could first meet.
    expect(tightest).toBeGreaterThan(1.5);
  });
});

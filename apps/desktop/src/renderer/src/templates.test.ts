import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  addCutOut,
  addDrawnStitchLine,
  addFoldLine,
  addHardwareHole,
  addHoleRow,
  addMarkingLine,
  addMeasurement,
  addPart,
  addSeam,
  addSkiveBand,
  addStitchHoles,
  addStitchLine,
  addTextLabel,
  editPathPoint,
  emptyDocument,
  fitGusset,
  fitGussetRefusal,
  flipFeatures,
  mirrorAcrossFold,
  pathPart,
  placeHardwareFromEdge,
  rectShape,
  removeGussetFit,
  renameFeature,
  setCountedElsewhere,
  setDerivation,
  setFoldHardware,
  setPartGrain,
  setPartQuantity,
  setPartThickness,
  setProjectName,
  shapePart,
  setShape,
  transformFeatures,
  translateFeatures,
  type Command,
} from '@leathercad/document';
import {
  IRON_STYLES,
  diagnose,
  evaluate,
  exportReadiness,
  grainMark,
  productionSummary,
  seamVerdict,
  toothOfStyle,
  toothOutline,
  type Project,
  type Run,
  type SeamSide,
  type Tooth,
} from '@leathercad/domain';
import { EPS_LENGTH, quantise } from '@leathercad/core';
import fc from 'fast-check';
import {
  MatOps,
  PathOps,
  SegmentOps,
  intersectPaths,
  offsetPath,
  type Path,
  type Segment,
  type Vec2,
} from '@leathercad/geometry';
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

/** The watch strap's sizes in millimetres; docs/template-audit.md says why each is what it is. */
const STRAP = {
  /** At the watch, between its lugs. */
  lug: 20,
  /** At the buckle, inside it. */
  buckle: 16,
  /** Finished, from the turned end. */
  holeSide: 120,
  buckleSide: 75,
  /** Leather beyond each fold, turned round the bar and glued down. */
  turn: 15,
  /** Each side of the turn drawn in this much by its end, so it hides under the strap. */
  turnIn: 0.5,
  /** Straight at the watch before the taper starts, and where the taper ends. */
  lugStraight: 10,
  holeTaperEnd: 50,
  buckleTaperEnd: 62,
  /** How far each lining stops short of a turned end, and the skive starts past it. */
  liningShort: 5,
  inset: 2.5,
  pitch: 3,
  /** From a turned end to the first stitch hole. */
  stitchStart: 7,
  /** The adjustment holes, from the watch end. */
  firstHole: 52,
  holeGap: 6,
  holeGaps: 6,
  holeRadius: 1,
  slot: { length: 10, width: 3 },
  /** How far the fixed keeper sits from the buckle. */
  keeperFromBuckle: 15,
  keeper: { length: 55, width: 6, overlap: 8 },
  topThickness: 1.2,
  liningThickness: 1,
  /** What skiving leaves at a turned end, and at a keeper's ends. */
  skivedTo: 0.6,
} as const;

/**
 * A watch strap: a hole side and a buckle side, each a top turned round its
 * bars and a lining over the turned ends, and two keepers. Only the tops cross
 * a fold, so no layer nests in another there and none needs a fold's allowance
 * (9.1a). Audited in docs/template-audit.md.
 */
export function watchStrap(): Project {
  const { turn, inset, pitch, liningShort, stitchStart, holeSide, buckleSide, keeper } = STRAP;
  const wide = STRAP.lug / 2;
  const narrow = STRAP.buckle / 2;

  /**
   * An outline the same above and below its middle, `y`: the points along its
   * lower edge from the watch, as [along, half its width there]. A round end is
   * a half circle on the last of them.
   */
  const outline = (y: number, lower: readonly (readonly [number, number])[], round: boolean) => {
    const below = lower.map(([x, half]) => at(x, y - half));
    const above = lower.map(([x, half]) => at(x, y + half)).reverse();
    const [end, half] = lower.at(-1)!;
    const tip: Segment = round
      ? {
          kind: 'arc',
          centre: at(end, y),
          radius: half,
          startAngle: -Math.PI / 2,
          sweepAngle: Math.PI,
        }
      : { kind: 'line', a: below.at(-1)!, b: above[0]! };
    return {
      segments: [
        ...line(below).segments,
        tip,
        ...line(above).segments,
        { kind: 'line' as const, a: above.at(-1)!, b: below[0]! },
      ],
      closed: true,
    };
  };

  const piece = (id: string, name: string, path: Path, thicknessMm: number) => [
    addPart(pathPart(id, `${id}-outline`, name, path)),
    setPartGrain(id, 0),
    setPartThickness(id, thicknessMm),
  ];
  /** A row of stitching along one run of a piece's edge, held clear of its turned ends. */
  const stitched = (id: string, on: string, from: number, to: number, startMm: number) => [
    addStitchLine(on, `${id}-stitch`, `${on}-outline`, inset, {
      kind: 'between',
      fromAnchor: from,
      toAnchor: to,
    }),
    addStitchHoles(on, `${id}-holes`, `${id}-stitch`, {
      pitchMm: pitch,
      // Evenly along the row: the taper's ends bend it by 2°, not a corner.
      corners: 'continuous',
      startOffsetMm: startMm,
      endOffsetMm: startMm,
    }),
  ];
  const whole = (holeSetId: string): SeamSide => ({
    holeSetId,
    stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
  });
  /** An end thinned, so the layers that meet there make no lump. */
  const skived = (id: string, on: string, widthMm: number, from: number, to: number) => {
    const run: Run = { kind: 'between', fromAnchor: from, toAnchor: to };
    return [
      addSkiveBand(on, id, `${on}-outline`, run),
      setDerivation(id, { type: 'skive-band', widthMm, thicknessLeftMm: STRAP.skivedTo, run }),
    ];
  };
  /** A straight line across or along a piece, as a source. */
  const straight = (...ends: [Vec2, Vec2]) => ({ kind: 'path' as const, path: line(ends) });
  const sewn = (id: string, lining: string, top: string) =>
    addSeam({ id, a: whole(`${lining}-holes`), b: whole(`${top}-holes`) });

  const tipStarts = holeSide - narrow;
  const turned = [-turn, wide - STRAP.turnIn] as const;
  const atWatch = [0, wide] as const;
  const lugEnds = [STRAP.lugStraight, wide] as const;
  // Where a lining starts, the turned end's skive starts too.
  const skiveWidth = turn - liningShort;
  const liningStart = stitchStart - liningShort;
  const slotY = STRAP.slot.width / 2;
  // Each piece's middle on the board, with room between them for a caption.
  const [holeY, holeLiningY, buckleY, buckleLiningY, keeperY] = [0, -34, -68, -102, -130];
  const lastHole = STRAP.firstHole + STRAP.holeGap * STRAP.holeGaps;
  const keeperAt = buckleSide - STRAP.keeperFromBuckle;

  return build('template-watch-strap', [
    setProjectName('Watch strap'),

    ...piece(
      'hole-top',
      'Hole side, top',
      outline(
        holeY,
        [turned, atWatch, lugEnds, [STRAP.holeTaperEnd, narrow], [tipStarts, narrow]],
        true,
      ),
      STRAP.topThickness,
    ),
    ...stitched('hole-top', 'hole-top', 0, 6, stitchStart),
    addFoldLine('hole-top', 'hole-fold', straight(at(0, holeY - wide), at(0, holeY + wide))),
    renameFeature('hole-fold', 'Fold round the spring bar'),
    ...skived('hole-skive', 'hole-top', skiveWidth, 7, 8),
    addMarkingLine(
      'hole-top',
      'hole-row-line',
      straight(at(STRAP.firstHole, holeY), at(lastHole, holeY)),
    ),
    renameFeature('hole-row-line', 'Adjustment holes'),
    addHoleRow('hole-top', 'hole-row', 'hole-row-line'),
    setDerivation('hole-row', {
      type: 'hole-row',
      pitchMm: STRAP.holeGap,
      radiusMm: STRAP.holeRadius,
    }),

    ...piece(
      'hole-lining',
      'Hole side, lining',
      outline(
        holeLiningY,
        [[liningShort, wide], lugEnds, [STRAP.holeTaperEnd, narrow], [tipStarts, narrow]],
        true,
      ),
      STRAP.liningThickness,
    ),
    ...stitched('hole-lining', 'hole-lining', 6, 5, liningStart),
    sewn('hole-seam', 'hole-lining', 'hole-top'),

    ...piece(
      'buckle-top',
      'Buckle side, top',
      outline(
        buckleY,
        [
          turned,
          atWatch,
          lugEnds,
          [STRAP.buckleTaperEnd, narrow],
          [buckleSide, narrow],
          [buckleSide + turn, narrow - STRAP.turnIn],
        ],
        false,
      ),
      STRAP.topThickness,
    ),
    ...stitched('buckle-lower', 'buckle-top', 0, 3, stitchStart),
    ...stitched('buckle-upper', 'buckle-top', 6, 9, stitchStart),
    addFoldLine(
      'buckle-top',
      'buckle-fold',
      straight(at(0, buckleY - wide), at(0, buckleY + wide)),
    ),
    renameFeature('buckle-fold', 'Fold round the spring bar'),
    ...skived('buckle-skive', 'buckle-top', skiveWidth, 10, 11),
    addCutOut('buckle-top', 'buckle-slot', {
      kind: 'shape',
      shape: rectShape(
        at(buckleSide - STRAP.slot.length / 2, buckleY - slotY),
        STRAP.slot.length,
        STRAP.slot.width,
        slotY,
      ),
    }),
    renameFeature('buckle-slot', 'Slot for the buckle’s tongue'),
    // Drawn either side of the slot: a line across it would leave the leather.
    ...([-1, 1] as const).flatMap((side) => {
      const id = side < 0 ? 'buckle-end-fold-lower' : 'buckle-end-fold-upper';
      const [edge, slot] = [buckleY + side * narrow, buckleY + side * slotY];
      return [
        addFoldLine('buckle-top', id, straight(at(buckleSide, edge), at(buckleSide, slot))),
        renameFeature(id, 'Fold round the buckle’s bar'),
      ];
    }),
    ...skived('buckle-end-skive', 'buckle-top', skiveWidth, 4, 5),
    ...[keeperAt, keeperAt - keeper.width].flatMap((x, i) => [
      addMarkingLine(
        'buckle-top',
        `keeper-line-${i + 1}`,
        straight(at(x, buckleY - narrow), at(x, buckleY + narrow)),
      ),
      renameFeature(`keeper-line-${i + 1}`, 'Fixed keeper sits here'),
    ]),

    ...piece(
      'buckle-lining',
      'Buckle side, lining',
      outline(
        buckleLiningY,
        [
          [liningShort, wide],
          lugEnds,
          [STRAP.buckleTaperEnd, narrow],
          [buckleSide - liningShort, narrow],
        ],
        false,
      ),
      STRAP.liningThickness,
    ),
    ...stitched('lining-lower', 'buckle-lining', 7, 2, liningStart),
    ...stitched('lining-upper', 'buckle-lining', 3, 6, liningStart),
    sewn('buckle-lower-seam', 'lining-lower', 'buckle-lower'),
    sewn('buckle-upper-seam', 'lining-upper', 'buckle-upper'),

    addPart(
      shapePart(
        'keeper',
        'keeper-outline',
        'Keeper',
        rectShape(at(0, keeperY), keeper.length, keeper.width, 0),
      ),
    ),
    setPartGrain('keeper', 0),
    setPartThickness('keeper', STRAP.liningThickness),
    setPartQuantity('keeper', 2),
    // Two stitches across the middle of the overlap, through both ends.
    ...(
      [
        ['keeper-right', 0, 1],
        ['keeper-left', 2, 3],
      ] as const
    ).flatMap(([id, from, to]) => [
      addStitchLine('keeper', `${id}-stitch`, 'keeper-outline', keeper.overlap / 2, {
        kind: 'between',
        fromAnchor: from,
        toAnchor: to,
      }),
      addStitchHoles('keeper', `${id}-holes`, `${id}-stitch`, {
        pitchMm: pitch,
        startOffsetMm: (keeper.width - pitch) / 2,
        endOffsetMm: (keeper.width - pitch) / 2,
      }),
      ...skived(`${id}-skive`, 'keeper', keeper.overlap, from, to),
    ]),
    sewn('keeper-seam', 'keeper-right', 'keeper-left'),
  ]);
}

/** The list to buy from, as the app reads it. */
const hardwareOf = (project: Project) => productionSummary(evaluate(project)).hardware;

/** The belt's sizes in millimetres; docs/template-audit.md says why each is what it is. */
const BELT = {
  width: 38,
  /** Turned back round the buckle's bar, from the cut end to the fold. */
  turnBack: 75,
  /** The belt's size: from the fold to the middle hole. */
  size: 950,
  /** From the middle hole to the tip. */
  tip: 150,
  /** The four other holes, either side of the middle one. */
  holeGap: 25,
  slot: { length: 25, width: 5 },
  /** The two screws, from the fold. */
  screws: [22, 54],
  screwRadius: 2.5,
  screw: { name: 'Chicago screw', widthMm: 11 },
  /** A 40 mm buckle, turning on a bar 5 mm across. */
  buckle: { name: 'Buckle', insideMm: 40, thicknessMm: 5 },
  /** Skived past the fold, so the turn round the bar is thin too. */
  skivePastFold: 15,
  strapThickness: 3.5,
  skivedThickness: 1.8,
  keeper: { length: 104, width: 15, thickness: 2 },
  inset: 3,
} as const;

/**
 * A belt: one strap, turned back round a buckle and held by two screws, and a
 * loose keeper. It stands upright on the board because a taped piece is never
 * turned: upright it takes two sheets fewer on portrait paper. Audited in
 * docs/template-audit.md.
 */
export function belt(): Project {
  const { width, turnBack, size, tip, holeGap, slot, screws, keeper, inset } = BELT;
  const middle = width / 2;
  const middleHole = turnBack + size;
  const keeperAt = at(width + 20, 0);
  const path = (points: Vec2[]) => ({ kind: 'path', path: line(points) }) as const;
  /** A mark whose corner a dimension can hold, as no end of a plain line can. */
  const pointer = (y: number) => path([at(5, y - 1.5), at(8, y), at(5, y + 1.5)]);
  const turnedEnd = { kind: 'between', fromAnchor: 3, toAnchor: 0 } as const;
  // Centred on the keeper's end: two gaps of the iron's pitch, three holes.
  const keeperOffset = (keeper.width - 2 * 3.85) / 2;
  const along = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
  const keeperEnd = (id: string, fromAnchor: number, toAnchor: number) => [
    addStitchLine('keeper', id, 'keeper-outline', inset, { kind: 'between', fromAnchor, toAnchor }),
    addStitchHoles('keeper', `${id}-holes`, id, {
      startOffsetMm: keeperOffset,
      endOffsetMm: keeperOffset,
    }),
  ];

  return build('template-belt', [
    setProjectName('Belt'),
    addPart(
      shapePart('strap', 'strap-outline', 'Strap', {
        ...rectShape(at(0, 0), width, turnBack + size + tip),
        // Square where it is turned back, so the skive's hatching runs straight.
        radii: { bottomLeft: 0, bottomRight: 0, topRight: middle, topLeft: middle },
      }),
    ),
    setPartGrain('strap', 90),
    setPartThickness('strap', BELT.strapThickness),

    // The buckle's end. One fold right across the slot, so it reaches both
    // edges of a strap of any width.
    addFoldLine('strap', 'strap-fold', path([at(0, turnBack), at(width, turnBack)])),
    setFoldHardware('strap-fold', BELT.buckle),
    addCutOut('strap', 'strap-slot', {
      kind: 'shape',
      shape: rectShape(
        at(middle - slot.width / 2, turnBack - slot.length / 2),
        slot.width,
        slot.length,
        slot.width / 2,
      ),
    }),
    renameFeature('strap-slot', 'Buckle tongue slot'),
    ...screws.map((fromFold, i) =>
      addHardwareHole(
        'strap',
        `strap-screw-${String(i + 1)}`,
        at(middle, turnBack - fromFold),
        BELT.screwRadius,
        'screw',
        BELT.screw,
      ),
    ),
    mirrorAcrossFold(
      ['strap-screw-1', 'strap-screw-2'],
      ['strap-screw-1-front', 'strap-screw-2-front'],
      'strap-fold',
    ),
    addSkiveBand('strap', 'strap-skive', 'strap-outline', turnedEnd),
    setDerivation('strap-skive', {
      type: 'skive-band',
      widthMm: turnBack + BELT.skivePastFold,
      thicknessLeftMm: BELT.skivedThickness,
      run: turnedEnd,
    }),

    // The tip's end: the holes, on a line that moves as one.
    addMarkingLine(
      'strap',
      'strap-hole-line',
      path([at(middle, middleHole - 2 * holeGap), at(middle, middleHole + 2 * holeGap)]),
    ),
    renameFeature('strap-hole-line', 'Hole line'),
    addHoleRow('strap', 'strap-holes', 'strap-hole-line'),

    // The belt's size, read from the drawing and printed beside it.
    addMarkingLine('strap', 'strap-size-from', pointer(turnBack)),
    renameFeature('strap-size-from', 'Size from here'),
    addMarkingLine('strap', 'strap-size-to', pointer(middleHole)),
    renameFeature('strap-size-to', 'Middle hole'),
    addMeasurement(
      'strap-size',
      'vertical',
      { kind: 'anchor', featureId: 'strap-size-from', anchor: 0 },
      { kind: 'anchor', featureId: 'strap-size-to', anchor: 0 },
      40,
    ),
    renameFeature('strap-size', 'Belt size'),
    // From the hole's mark to the end, so a new length whose holes were not
    // moved with it reads something other than 150.
    addMeasurement(
      'strap-tip',
      'vertical',
      { kind: 'anchor', featureId: 'strap-size-to', anchor: 0 },
      { kind: 'extent', featureId: 'strap-outline', x: 'min', y: 'max' },
      40,
    ),
    renameFeature('strap-tip', 'Middle hole to tip'),
    addTextLabel('strap', 'strap-size-words', at(0, 0), 'Belt size: fold to middle hole'),
    // Between the dimension and the strap, below every paper's lowest join.
    // Turned where it is made, and by what the file keeps, so it loads as built.
    transformFeatures(['strap-size-words'], MatOps.fromRotation(quantise(Math.PI / 2))),
    translateFeatures(['strap-size-words'], at(-12, turnBack + 7)),

    // Its two ends meet between the strap's layers, and are sewn to each other.
    addPart(
      shapePart(
        'keeper',
        'keeper-outline',
        'Keeper',
        rectShape(keeperAt, keeper.width, keeper.length),
      ),
    ),
    setPartGrain('keeper', 90),
    setPartThickness('keeper', keeper.thickness),
    ...keeperEnd('keeper-end-a', 3, 0),
    ...keeperEnd('keeper-end-b', 1, 2),
    addSeam({
      id: 'keeper-seam',
      a: { holeSetId: 'keeper-end-a-holes', stretch: along },
      b: { holeSetId: 'keeper-end-b-holes', stretch: along },
    }),
  ]);
}

/** The sheath's sizes in millimetres; docs/template-audit.md says why each is what it is. */
const SHEATH = {
  /** The knife it is drawn round. */
  knife: {
    blade: { length: 100, width: 25, spine: 4 },
    handle: { width: 28, thickness: 20 },
  },
  /** One half's edge, from the fold: the foot, the turn, where the handle starts, and the mouth. */
  foot: 8,
  turn: { x: 48, y: 30, radius: 45 },
  shoulder: { x: 54, y: 120, radius: 100 },
  mouth: 165,
  thickness: 3.2,
  inset: 5,
  pitch: 5,
  /** The first and last stitches, clear of the mouth's edge and of the bend. */
  stitchStart: 4,
  stitchEnd: 3,
  welt: 13,
  /** How far the welt stops short of the fold line, where the leather bends round it. */
  weltShort: 3.5,
  /** From the foot to the blade's tip, and so to the handle at 120. */
  tip: 20,
  loop: { width: 30, length: 144, skive: 10, skivedTo: 1.6 },
  /** The loop's stitching: a box, the same on both its ends and on the back. */
  box: { width: 20, height: 15, fromFold: 17, up: 130 },
} as const;

/**
 * A knife sheath: one piece folded along the blade's spine and sewn down its
 * edge over a welt, with a folded belt loop sewn to its back. Drawn grain side
 * up, so the back is the half right of the fold and the sheath is right-handed.
 * Audited in docs/template-audit.md.
 */
export function sheath(): Project {
  const { foot, turn, shoulder, mouth, inset, welt, weltShort, loop, box } = SHEATH;
  const beside = { loop: 70, welt: 107 };

  /** Drawn corner to corner, then its turns rounded, as a maker draws it. */
  const piece = (id: string, name: string, corners: Vec2[], rounded: [number, number][]) => [
    addPart(pathPart(id, `${id}-outline`, name, PathOps.polyline(corners, true))),
    setPartThickness(id, SHEATH.thickness),
    // The last first, so rounding one does not renumber the next.
    ...rounded.map(([vertex, radiusMm]) =>
      editPathPoint({ kind: 'round', featureId: `${id}-outline`, vertex, radiusMm }),
    ),
  ];
  /** The blade edge's stitching: from the foot up to the mouth, or down to it. */
  const sewnEdge = (id: string, on: string, from: number, to: number, up: boolean) => [
    addStitchLine(on, `${id}-stitch`, `${on}-outline`, inset, {
      kind: 'between',
      fromAnchor: from,
      toAnchor: to,
    }),
    addStitchHoles(on, `${id}-holes`, `${id}-stitch`, {
      pitchMm: SHEATH.pitch,
      // Evenly along the row, which has no corner in it.
      corners: 'continuous',
      startOffsetMm: up ? SHEATH.stitchEnd : SHEATH.stitchStart,
      endOffsetMm: up ? SHEATH.stitchStart : SHEATH.stitchEnd,
    }),
  ];
  const boxed = (id: string, on: string, x: number, y: number) => [
    addDrawnStitchLine(on, `${id}-stitch`, {
      kind: 'shape',
      shape: rectShape(at(x, y), box.width, box.height),
    }),
    addStitchHoles(on, `${id}-holes`, `${id}-stitch`, { pitchMm: SHEATH.pitch }),
  ];
  /** Two rows from end to end, or two boxes right round. */
  const sewn = (id: string, a: string, b: string, stretch: SeamSide['stretch']) =>
    addSeam({
      id,
      a: { holeSetId: `${a}-holes`, stretch },
      b: { holeSetId: `${b}-holes`, stretch },
    });
  const along = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
  const round = { kind: 'whole' } as const;

  /** The blade's edge of the back half, before its turns are rounded. */
  const edge = [
    at(foot, 0),
    at(turn.x, turn.y),
    at(shoulder.x, shoulder.y),
    at(shoulder.x, mouth),
  ] as const;
  // The welt's inner edge is that one, a welt's width in, run on to stop short of the fold.
  const [inner] = offsetPath(line([...edge]), welt, { join: 'round' });
  if (inner === undefined) throw new Error('the blade’s edge has a welt’s width beside it');
  const [low, bend, ...upper] = [
    SegmentOps.start(inner.segments[0]!),
    ...inner.segments.map(SegmentOps.end),
  ] as [Vec2, Vec2, ...Vec2[]];
  const slope = (bend.y - low.y) / (bend.x - low.x);
  const end = at(weltShort, low.y + slope * (weltShort - low.x));

  const loopAt = (box.width - loop.width) / 2;
  const loopEnds = [
    ['loop-lower-skive', 3, 0],
    ['loop-upper-skive', 1, 2],
  ] as const;

  return build('template-sheath', [
    setProjectName('Knife sheath'),

    ...piece(
      'body',
      'Sheath, grain side up',
      [at(-foot, 0), ...edge, ...edge.map(({ x, y }) => at(-x, y)).reverse()].slice(0, -1),
      [
        [7, turn.radius],
        [6, shoulder.radius],
        [3, shoulder.radius],
        [2, turn.radius],
      ],
    ),
    setPartGrain('body', 90),
    // Away from the side drawn, which is the grain: it ends up outside.
    addFoldLine(
      'body',
      'body-fold',
      { kind: 'path', path: line([at(0, 0), at(0, mouth)]) },
      'mountain',
    ),
    renameFeature('body-fold', 'Fold along the spine'),
    ...sewnEdge('back', 'body', 0, 3, true),
    renameFeature('back-stitch', 'Stitch line, back'),
    ...sewnEdge('front', 'body', 4, 7, false),
    renameFeature('front-stitch', 'Stitch line, front'),
    ...boxed('back-box', 'body', box.fromFold, box.up),
    renameFeature('back-box-stitch', 'Belt loop is sewn here'),

    ...piece(
      'welt',
      'Welt',
      [at(weltShort, 0), ...edge, ...upper.reverse(), bend, end].map(({ x, y }) =>
        at(quantise(beside.welt + x), quantise(y)),
      ),
      [
        [7, turn.radius - welt],
        [6, shoulder.radius - welt],
        [3, shoulder.radius],
        [2, turn.radius],
      ],
    ),
    ...sewnEdge('welt', 'welt', 0, 3, true),

    addPart(
      shapePart(
        'loop',
        'loop-outline',
        'Belt loop',
        rectShape(at(beside.loop, 0), loop.width, loop.length),
      ),
    ),
    setPartGrain('loop', 90),
    setPartThickness('loop', SHEATH.thickness),
    addFoldLine(
      'loop',
      'loop-fold',
      {
        kind: 'path',
        path: line([
          at(beside.loop, loop.length / 2),
          at(beside.loop + loop.width, loop.length / 2),
        ]),
      },
      'mountain',
    ),
    renameFeature('loop-fold', 'Fold over the belt'),
    ...boxed('loop-box', 'loop', beside.loop - loopAt, inset),
    mirrorAcrossFold(
      ['loop-box-stitch', 'loop-box-holes'],
      ['loop-box-upper-stitch', 'loop-box-upper-holes'],
      'loop-fold',
    ),
    ...loopEnds.flatMap(([id, fromAnchor, toAnchor]) => {
      const run: Run = { kind: 'between', fromAnchor, toAnchor };
      return [
        addSkiveBand('loop', id, 'loop-outline', run),
        setDerivation(id, {
          type: 'skive-band',
          widthMm: loop.skive,
          thicknessLeftMm: loop.skivedTo,
          run,
        }),
      ];
    }),

    sewn('front-seam', 'front', 'welt', along),
    sewn('back-seam', 'back', 'welt', along),
    sewn('loop-seam', 'loop-box', 'back-box', round),
    sewn('loop-upper-seam', 'loop-box-upper', 'back-box', round),
  ]);
}

/** The bag's sizes in millimetres; docs/template-audit.md says why each is what it is. */
const BAG = {
  /** The front and the back, their bottom corners round and their mouth square. */
  panel: { width: 230, height: 160, corner: 40, thickness: 2 },
  inset: 4,
  /** From the mouth to the first stitch. */
  stitchStart: 4,
  /** Between the gusset's two folds, and what is turned out beyond each. */
  gusset: { between: 56, flange: 8, skivedTo: 1, thickness: 1.5 },
  /** Two rows a tab, from the mouth, and the ring's tab: a strip folded round it. */
  ring: { rows: [14, 26], holes: 4 },
  tab: { width: 24, length: 60, thickness: 1.5 },
  flap: { width: 210, length: 170, corner: 30, thickness: 2, skive: 10, skivedTo: 1 },
  /** How far down the back the flap reaches. */
  flapOnBack: 15,
  /** A D-ring, 25 mm inside, of wire 4 mm thick. */
  dRing: { name: 'D-ring', insideMm: 25, thicknessMm: 4 },
  /** From the mouth to the stud, and from the flap's tip to the hole that goes over it. */
  stud: {
    fastener: { name: 'Stud', widthMm: 6.5 },
    below: 65,
    screwRadius: 2,
    fromTip: 20,
    holeRadius: 3,
    slit: 5,
  },
} as const;

/** How long the gusset's strip is: a panel's stitching, down one side, along the bottom and up the other. */
const gussetLength = ({ width, height, corner }: Record<'width' | 'height' | 'corner', number>) =>
  quantise(2 * (height - corner) + (width - 2 * corner) + Math.PI * (corner - BAG.inset));

/**
 * A shoulder bag: a front, a back and one gusset sewn round three sides of
 * both, its edges turned out, with a flap and a ring at each end of the gusset.
 * The gusset is fitted to the front (9.1c), so it follows another size. Its
 * flanges are skive bands and its rings' stitching is inset from its own ends:
 * all of it follows its outline. Audited in docs/template-audit.md.
 */
export function bag(): Project {
  const { panel, inset, stitchStart, gusset, ring, tab, flap, flapOnBack, stud } = BAG;
  const iron = 3.85;
  const strip = { length: gussetLength(panel), width: gusset.between + 2 * gusset.flange };
  // The strip stands upright: a taped piece is never turned, and upright it
  // takes one sheet fewer on portrait paper.
  const backAt = at(panel.width + 30, 0);
  const flapAt = at(0, panel.height + 30);
  const tabAt = at(backAt.x, flapAt.y);
  const stripAt = at(backAt.x + panel.width + 30, 0);
  const middle = panel.width / 2;
  const flapMiddle = flapAt.x + flap.width / 2;
  const flapHole = flapAt.y + stud.fromTip;
  const path = (points: Vec2[]) => ({ kind: 'path', path: line(points) }) as const;
  const along = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;

  const piece = (
    id: string,
    name: string,
    shape: ReturnType<typeof rectShape>,
    grainDeg: number,
    thickness: number,
  ) => [
    addPart(shapePart(id, `${id}-outline`, name, shape)),
    setPartGrain(id, grainDeg),
    setPartThickness(id, thickness),
  ];
  /** Stitching inset from one run of a piece's edge, its holes this far from both its ends. */
  const stitched = (
    id: string,
    on: string,
    name: string,
    fromEdge: number,
    [fromAnchor, toAnchor]: readonly [number, number],
    clear: number,
  ) => [
    addStitchLine(on, `${id}-stitch`, `${on}-outline`, fromEdge, {
      kind: 'between',
      fromAnchor,
      toAnchor,
    }),
    renameFeature(`${id}-stitch`, name),
    addStitchHoles(on, `${id}-holes`, `${id}-stitch`, {
      // Round a corner without stopping at it, so both pieces are spaced alike.
      corners: 'continuous',
      startOffsetMm: clear,
      endOffsetMm: clear,
    }),
  ];
  const sewn = (a: string, b: string) => ({
    id: `${a}-seam`,
    a: { holeSetId: `${a}-holes`, stretch: along },
    b: { holeSetId: `${b}-holes`, stretch: along },
  });
  /** Sewn round a panel with its edge turned, every tenth pair marked to hold it round the corners. */
  const gusseted = (side: 'front' | 'back') =>
    addSeam({
      ...sewn(`${side}-edge`, side),
      marks: { kind: 'every', n: 10 },
      gusset: { side: 'a', joint: 'turned' },
    });
  const skived = (id: string, on: string, run: Run, widthMm: number, thicknessLeftMm: number) => [
    addSkiveBand(on, id, `${on}-outline`, run),
    setDerivation(id, { type: 'skive-band', widthMm, thicknessLeftMm, run }),
  ];

  const body = (id: string, name: string, origin: Vec2) => [
    ...piece(
      id,
      name,
      {
        ...rectShape(origin, panel.width, panel.height),
        radii: {
          bottomLeft: panel.corner,
          bottomRight: panel.corner,
          topRight: 0,
          topLeft: 0,
        },
      },
      90,
      panel.thickness,
    ),
    ...stitched(id, id, 'Stitch line, gusset', inset, [2, 1], stitchStart),
  ];
  // Centred across a strip of this width: the same four gaps of the iron.
  const centred = (width: number) => (width - ring.holes * iron) / 2;
  const [nearMouth, below] = ring.rows;
  const rows = [
    ['upper', nearMouth],
    ['lower', below],
  ] as const;
  const stripEnds = [
    ['bottom', [3, 0]],
    ['top', [1, 2]],
  ] as const;

  return build('template-bag', [
    setProjectName('Bag with a gusset'),

    ...body('front', 'Front', at(0, 0)),
    addHardwareHole(
      'front',
      'front-stud',
      at(middle, panel.height - stud.below),
      stud.screwRadius,
      'stud',
      stud.fastener,
    ),
    // Kept from the mouth, the nearest edge, so it goes with another height.
    placeHardwareFromEdge('front-stud'),
    // To the hole's edge: where to mark the stud, read off the paper.
    addMeasurement(
      'front-stud-height',
      'vertical',
      { kind: 'extent', featureId: 'front-outline', x: 'max', y: 'max' },
      { kind: 'extent', featureId: 'front-stud', x: 'max', y: 'max' },
      -88,
    ),
    renameFeature('front-stud-height', 'Mouth to the stud’s hole'),

    ...body('back', 'Back', backAt),
    // The flap's row on the back, inset from its mouth.
    ...stitched(
      'back-flap',
      'back',
      'Stitch line, flap',
      flapOnBack - inset,
      [1, 2],
      (panel.width - flap.width) / 2 + inset,
    ),

    ...piece(
      'gusset',
      'Gusset, grain side up',
      rectShape(stripAt, strip.width, strip.length),
      90,
      gusset.thickness,
    ),
    ...stitched('front-edge', 'gusset', 'Stitch line, front', inset, [2, 3], stitchStart),
    ...stitched('back-edge', 'gusset', 'Stitch line, back', inset, [0, 1], stitchStart),
    ...(
      [
        ['front', [2, 3]],
        ['back', [0, 1]],
      ] as const
    ).flatMap(([side, [fromAnchor, toAnchor]]) => [
      ...skived(
        `gusset-${side}-flange`,
        'gusset',
        { kind: 'between', fromAnchor, toAnchor },
        gusset.flange,
        gusset.skivedTo,
      ),
      renameFeature(`gusset-${side}-flange`, `Flange, ${side}: skive and fold out`),
    ]),
    addTextLabel(
      'gusset',
      'gusset-words',
      at(stripAt.x + gusset.flange + 5, 60),
      'Fold both edges up, grain in',
    ),
    ...stripEnds.flatMap(([end, run]) =>
      rows.flatMap(([row, fromMouth]) =>
        stitched(
          `ring-${end}-${row}`,
          'gusset',
          `Ring, ${end} end, ${row} row`,
          fromMouth,
          run,
          centred(strip.width),
        ),
      ),
    ),

    ...piece('tab', 'Ring tab', rectShape(tabAt, tab.width, tab.length), 90, tab.thickness),
    setPartQuantity('tab', 2),
    addFoldLine(
      'tab',
      'tab-fold',
      path([
        at(tabAt.x, tabAt.y + tab.length / 2),
        at(tabAt.x + tab.width, tabAt.y + tab.length / 2),
      ]),
      'mountain',
    ),
    renameFeature('tab-fold', 'Fold round the ring'),
    setFoldHardware('tab-fold', BAG.dRing),
    ...(
      [
        ['outer', [3, 0]],
        ['inner', [1, 2]],
      ] as const
    ).flatMap(([leg, run]) =>
      (
        [
          ['lower', inset],
          ['upper', inset + below - nearMouth],
        ] as const
      ).flatMap(([row, fromEnd]) =>
        stitched(
          `tab-${leg}-${row}`,
          'tab',
          `Stitch line, ${leg} leg, ${row}`,
          fromEnd,
          run,
          centred(tab.width),
        ),
      ),
    ),

    // Drawn as it hangs in front: sewn along its top, its tip at the bottom.
    ...piece(
      'flap',
      'Flap',
      {
        ...rectShape(flapAt, flap.width, flap.length),
        radii: {
          bottomLeft: flap.corner,
          bottomRight: flap.corner,
          topRight: 0,
          topLeft: 0,
        },
      },
      90,
      flap.thickness,
    ),
    ...stitched('flap', 'flap', 'Stitch line, back', inset, [1, 2], inset),
    ...skived(
      'flap-skive',
      'flap',
      { kind: 'between', fromAnchor: 1, toAnchor: 2 },
      flap.skive,
      flap.skivedTo,
    ),
    addHardwareHole(
      'flap',
      'flap-hole',
      at(flapMiddle, flapHole),
      stud.holeRadius,
      'stud',
      stud.fastener,
    ),
    renameFeature('flap-hole', 'Goes over the stud'),
    // Drawn, not kept from the tip: its slit is drawn, and they stay together, and a
    // half-round tip has no straight edge. Over the front's stud: one to buy (9.38).
    setCountedElsewhere('flap-hole', true),
    addMarkingLine(
      'flap',
      'flap-slit',
      path([
        at(flapMiddle, flapHole + stud.holeRadius),
        at(flapMiddle, flapHole + stud.holeRadius + stud.slit),
      ]),
      'other',
    ),
    renameFeature('flap-slit', 'Slit, cut through'),

    gusseted('front'),
    gusseted('back'),
    fitGusset('front-edge-seam'),
    addSeam(sewn('flap', 'back-flap')),
    ...stripEnds.flatMap(([end]) =>
      rows.map(([row]) => addSeam(sewn(`ring-${end}-${row}`, `tab-outer-${row}`))),
    ),
  ]);
}

/** A key fob: a strap with round ends, folded through a ring and closed with a rivet. */
export function keyFob(): Project {
  return build('template-key-fob', [
    setProjectName('Key fob'),
    addPart(shapePart('strap', 'strap-outline', 'Strap', rectShape(at(0, 0), 140, 26, 13))),
    addFoldLine('strap', 'strap-fold', { kind: 'path', path: line([at(70, 0), at(70, 26)]) }),
    // One rivet through both layers: a hole in each half, the fold between them.
    // As wide as its hole: no source says which rivet, so no wider cap is claimed.
    addHardwareHole('strap', 'strap-rivet-a', at(14, 13), 2, 'rivet', {
      name: 'Rivet',
      widthMm: 4,
    }),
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
  'watch-strap': watchStrap,
  belt,
  sheath,
  bag,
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

describe('the key fob, checked as leatherwork (9.40)', () => {
  it('buys one rivet for its two holes, as wide as the hole it is drawn with', () => {
    expect(hardwareOf(keyFob())).toEqual([{ name: 'Rivet', widthMm: 4, holes: 2, pieces: 1 }]);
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

/**
 * Stitching across a piece rather than along its edge, which nothing derives
 * from the outline: the long wallet's dividers and the sheath's belt loop,
 * whose second end mirrors its first.
 */
const DRAWN_STITCHING = new Set([
  'front-divider',
  'back-divider',
  'back-box-stitch',
  'loop-box-stitch',
  'loop-box-upper-stitch',
]);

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

describe('the watch strap, checked as leatherwork (9.31)', () => {
  const entryOf = (id: string) => {
    const entry = evaluate(watchStrap())
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    if (entry?.ok !== true) throw new Error(`${id} must resolve`);
    return entry;
  };
  const boxOf = (id: string) => {
    const box = PathOps.bbox(entryOf(id).path);
    if (box === null) throw new Error(`${id} has extent`);
    return box;
  };

  it('pairs each lining’s holes with its top’s, and a keeper’s two ends, within 0.01 mm', () => {
    const project = watchStrap();
    const verdicts = (project.seams ?? []).map((seam) => {
      const verdict = seamVerdict(project, seam);
      if (!verdict.ok) throw new Error(verdict.problem.code);
      expect(verdict.driftMm).toBeLessThan(0.01);
      return [seam.id, verdict.countA, verdict.countB];
    });
    expect(verdicts).toEqual([
      ['hole-seam', 77, 77],
      ['buckle-lower-seam', 21, 21],
      ['buckle-upper-seam', 21, 21],
      ['keeper-seam', 2, 2],
    ]);
  });

  it('puts a lining’s holes over its top’s, laid 5 mm short of the turned end', () => {
    // By place, not only by count: the linings are drawn below their tops.
    for (const [top, lining] of [
      ['hole-top', 'hole-lining'],
      ['buckle-lower', 'lining-lower'],
      ['buckle-upper', 'lining-upper'],
    ] as const) {
      const a = entryOf(`${top}-holes`).holes?.holes ?? [];
      const b = entryOf(`${lining}-holes`).holes?.holes ?? [];
      expect(b).toHaveLength(a.length);
      const down = a[0]!.point.y - b[0]!.point.y;
      a.forEach((hole, i) => {
        expect(b[i]!.point.x).toBeCloseTo(hole.point.x, 6);
        expect(b[i]!.point.y + down).toBeCloseTo(hole.point.y, 6);
      });
    }
  });

  it('puts every adjustment hole where the strap is narrow enough for the buckle', () => {
    const holes = entryOf('hole-row').holes?.holes ?? [];
    expect(holes).toHaveLength(7);
    // The tip's end of the strap goes through the buckle up to the hole used.
    expect(Math.min(...holes.map((hole) => hole.point.x))).toBeGreaterThan(STRAP.holeTaperEnd);
    const wrist = (hole: number) => STRAP.buckleSide + 40 + hole - 2 * Math.PI;
    expect(wrist(STRAP.firstHole)).toBeCloseTo(160.7, 1);
    expect(wrist(Math.max(...holes.map((hole) => hole.point.x)))).toBeCloseTo(196.7, 1);
  });

  it('turns enough leather round the thickest bar it names, and glues the rest', () => {
    // Half a turn round a 1.8 mm bar at the middle of the leather, half of it past the fold.
    const round = (Math.PI * (1.8 + STRAP.topThickness)) / 2;
    expect(STRAP.turn - round / 2).toBeCloseTo(12.6, 1);
    // The skive starts past that half turn, so the leather on the bar is whole.
    expect(STRAP.liningShort).toBeGreaterThan(round / 2);
    expect(boxOf('hole-skive').maxX).toBeCloseTo(-STRAP.liningShort, 6);
    expect(boxOf('buckle-end-skive').minX).toBeCloseTo(STRAP.buckleSide + STRAP.liningShort, 6);
  });

  it('closes a keeper round both halves of the strap, and leaves a tail to reach them', () => {
    const { keeper, topThickness, liningThickness } = STRAP;
    const layers = 2 * (topThickness + liningThickness);
    // The loop at the middle of its own leather, with 1 mm across and 0.5 mm up to slide.
    const loop = 2 * (STRAP.buckle + 1) + 2 * (layers + 0.5) + Math.PI * liningThickness;
    expect(keeper.length - keeper.overlap).toBeCloseTo(loop, 0);
    const shortestTail = STRAP.holeSide - (STRAP.firstHole + STRAP.holeGap * STRAP.holeGaps);
    expect(shortestTail).toBeGreaterThan(STRAP.keeperFromBuckle + 2 * keeper.width);
  });

  it('keeps the grain arrow off the adjustment holes', () => {
    const part = evaluate(watchStrap()).parts.find((each) => each.part.id === 'hole-top')!;
    expect(grainMark(part)!.point.x).toBeLessThan(STRAP.firstHole - 10);
  });

  it('says every piece’s grain and thickness', () => {
    for (const part of watchStrap().parts) {
      expect(part.grainDeg, part.name).toBe(0);
      expect(part.leatherThicknessMm, part.name).toBeGreaterThan(0);
    }
  });

  it('prints on one sheet, nothing taped, on A4 and Letter either way', () => {
    const plans = paperOptionsFor(watchStrap()).filter(
      ({ paper }) => paper === 'A4' || paper === 'Letter',
    );
    expect(plans).toHaveLength(4);
    for (const { plan } of plans) {
      expect(plan.sheets).toHaveLength(1);
      expect(plan.pagination.tiled).toHaveLength(0);
    }
  });
});

describe('the belt, checked as leatherwork (9.31)', () => {
  const entryOf = (project: Project, id: string) => {
    const entry = evaluate(project)
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    if (entry?.ok !== true) throw new Error(`${id} must resolve`);
    return entry;
  };
  const boxOf = (project: Project, id: string) => {
    const box = PathOps.bbox(entryOf(project, id).path);
    if (box === null) throw new Error(`${id} has extent`);
    return box;
  };
  const holesUp = (project: Project) =>
    (entryOf(project, 'strap-holes').holes?.holes ?? [])
      .map((hole) => hole.point.y)
      .sort((a, b) => a - b);
  const foldAt = boxOf(belt(), 'strap-fold').minY;
  /** What the printed dimension spans, from the one mark to the other. */
  const sizeRead = (project: Project) => textOf(project, 'strap-size');
  /** What a dimension prints. */
  const textOf = (project: Project, id: string) => Number(entryOf(project, id).text?.layout.text);

  /** The two steps of docs/template-audit.md: a new length, then the hole line and its mark. */
  const resized = (project: Project, by: number): Project => {
    const outline = project.parts[0]!.features.find((each) => each.id === 'strap-outline')!;
    if (outline.source.kind !== 'shape' || outline.source.shape.type !== 'rect')
      throw new Error('the strap is a rectangle');
    const { shape } = outline.source;
    const longer = setShape(outline.id, { ...shape, height: shape.height + by }).apply({ project });
    return translateFeatures(['strap-hole-line', 'strap-size-to'], at(0, by)).apply(longer).project;
  };

  it('is a size 95: 950 mm from the fold to the middle of five holes 25 mm apart', () => {
    const fromFold = holesUp(belt()).map((y) => y - foldAt);
    expect(fromFold).toHaveLength(5);
    [900, 925, 950, 975, 1000].forEach((mm, i) => expect(fromFold[i]).toBeCloseTo(mm, 6));
    expect(sizeRead(belt())).toBeCloseTo(950, 6);
    expect(boxOf(belt(), 'strap-outline').maxY - (fromFold[2]! + foldAt)).toBeCloseTo(150, 6);
  });

  it('stays clean, and its dimension reads the new size, at any size from 70 to 130', () => {
    fc.assert(
      fc.property(fc.integer({ min: -250, max: 350 }), (by) => {
        const project = resized(belt(), by);
        expect(diagnose(project)).toEqual([]);
        expect(sizeRead(project)).toBeCloseTo(950 + by, 6);
        expect(textOf(project, 'strap-tip')).toBe(150);
        expect(holesUp(project)[2]! - foldAt).toBeCloseTo(950 + by, 6);
      }),
      { numRuns: 40 },
    );
  });

  it('reads another length from the middle hole to the tip when only the strap was changed', () => {
    const outline = belt().parts[0]!.features.find((each) => each.id === 'strap-outline')!;
    if (outline.source.kind !== 'shape' || outline.source.shape.type !== 'rect')
      throw new Error('the strap is a rectangle');
    const { shape } = outline.source;
    const longer = setShape(outline.id, { ...shape, height: shape.height + 50 });
    const { project } = longer.apply({ project: belt() });
    expect(diagnose(project)).toEqual([]);
    expect(sizeRead(project)).toBe(950);
    expect(textOf(project, 'strap-tip')).toBe(200);
  });

  it('buys two Chicago screws with 11 mm heads and one buckle, which sits in the fold (9.40)', () => {
    expect(hardwareOf(belt())).toEqual([
      { name: 'Buckle', insideMm: 40, thicknessMm: 5, holes: 0, pieces: 1 },
      { name: 'Chicago screw', widthMm: 11, holes: 4, pieces: 2 },
    ]);
  });

  it('pairs each screw hole with its partner across the fold', () => {
    const middleOf = (id: string) => {
      const box = boxOf(belt(), id);
      return (box.minY + box.maxY) / 2 - foldAt;
    };
    for (const id of ['strap-screw-1', 'strap-screw-2'])
      expect(middleOf(id) + middleOf(`${id}-front`)).toBeCloseTo(0, 6);
  });

  it('leaves leather between the slot and the screws, and room for the keeper between them', () => {
    const slot = boxOf(belt(), 'strap-slot');
    const near = boxOf(belt(), 'strap-screw-1-front');
    const far = boxOf(belt(), 'strap-screw-2-front');
    expect((slot.minY + slot.maxY) / 2).toBeCloseTo(foldAt, 6);
    expect(near.minY - slot.maxY).toBeGreaterThanOrEqual(5);
    // An 11 mm head on each screw.
    const apart = (far.minY + far.maxY - near.minY - near.maxY) / 2;
    expect(apart - 11).toBeGreaterThanOrEqual(BELT.keeper.width + 5);
    // The turn round a 5 mm bar, at the skived thickness, stays inside the first pair.
    const turn = (Math.PI * (5 + BELT.skivedThickness)) / 2;
    expect(2 * BELT.screws[0]).toBeGreaterThan(turn);
  });

  it('skives from the turned-back end to past the fold, and says each piece’s grain and thickness', () => {
    const project = belt();
    expect(boxOf(project, 'strap-skive').maxY - foldAt).toBeCloseTo(BELT.skivePastFold, 6);
    for (const part of project.parts) {
      expect(part.grainDeg, part.name).toBe(90);
      expect(part.leatherThicknessMm, part.name).toBeGreaterThan(0);
    }
  });

  it('cuts a keeper that goes round the strap and the tip, its ends paired hole for hole', () => {
    const { length, thickness } = BELT.keeper;
    // Round two layers with 2 mm of ease across and 1 mm deep, at the middle of its thickness.
    const round = 2 * (BELT.width + 2 + thickness) + 2 * (2 * BELT.strapThickness + 1 + thickness);
    expect(length).toBeCloseTo(round, 6);
    const project = belt();
    expect(project.seams).toHaveLength(1);
    const verdict = seamVerdict(project, project.seams![0]!);
    expect(verdict).toMatchObject({ ok: true, countA: 3, countB: 3, severity: 'info' });
    if (verdict.ok) expect(verdict.driftMm).toBeLessThan(0.01);
  });

  it('takes the sheets the audit says, the strap taped in one strip and the keeper whole', () => {
    const sheets = paperOptionsFor(belt())
      .filter(({ paper }) => paper === 'A4' || paper === 'Letter')
      .map(({ paper, orientation, plan }) => [
        `${paper} ${orientation}`,
        plan.sheets.length,
        plan.pagination.tiled.length,
      ]);
    expect(sheets).toEqual([
      ['A4 portrait', 6, 1],
      ['A4 landscape', 8, 1],
      ['Letter portrait', 6, 1],
      ['Letter landscape', 8, 1],
    ]);
  });
});

describe('the sheath, checked as leatherwork (9.31)', () => {
  const { knife, box, loop, thickness, tip, welt, inset } = SHEATH;
  const entryOf = (id: string, project = sheath()) => {
    const entry = evaluate(project)
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    if (entry?.ok !== true) throw new Error(`${id} must resolve`);
    return entry;
  };
  const boxOf = (id: string, project = sheath()) => {
    const found = PathOps.bbox(entryOf(id, project).path);
    if (found === null) throw new Error(`${id} has extent`);
    return found;
  };
  const pointsOf = (id: string) => (entryOf(id).holes?.holes ?? []).map((hole) => hole.point);
  /** How far the welt is drawn from where it goes, on the back half. */
  const weltAt = boxOf('welt-outline').maxX - boxOf('body-outline').maxX;

  it('pairs both halves’ holes with the welt’s, and both ends of the loop’s with the back’s', () => {
    const project = sheath();
    const verdicts = (project.seams ?? []).map((seam) => {
      const verdict = seamVerdict(project, seam);
      if (!verdict.ok) throw new Error(verdict.problem.code);
      expect(verdict.driftMm).toBeLessThan(0.01);
      return [seam.id, verdict.countA, verdict.countB];
    });
    expect(verdicts).toEqual([
      ['front-seam', 35, 35],
      ['back-seam', 35, 35],
      ['loop-seam', 14, 14],
      ['loop-upper-seam', 14, 14],
    ]);
  });

  it('puts the three rows one over another once it is folded, by place and not only by count', () => {
    const back = pointsOf('back-holes');
    const front = pointsOf('front-holes').reverse();
    const between = pointsOf('welt-holes');
    expect([front.length, between.length]).toEqual([back.length, back.length]);
    back.forEach((point, i) => {
      expect(front[i]!.x).toBeCloseTo(-point.x, 6);
      expect(front[i]!.y).toBeCloseTo(point.y, 6);
      expect(between[i]!.x - weltAt).toBeCloseTo(point.x, 6);
      expect(between[i]!.y).toBeCloseTo(point.y, 6);
    });
  });

  /** Leather from the fold to a blade's edge: half its spine, the turn round it, and its width. */
  const toEdge = (deep: number) => knife.blade.spine / 2 + (Math.PI * thickness) / 4 + deep;

  it('keeps the blade’s edge off the welt, and 8 mm of welt between it and the thread', () => {
    const { length, width } = knife.blade;
    const outline = entryOf('welt-outline').path;
    const thread = entryOf('welt-stitch').path;
    // A straight back and a blunt belly, a quarter of an ellipse over its last 40 mm.
    const belly = 40;
    for (let up = 0; up <= length; up += 0.5) {
      const deep = up < belly ? width * Math.sqrt(1 - ((belly - up) / belly) ** 2) : width;
      const edge = at(weltAt + toEdge(deep), tip + up);
      expect(PathOps.containsPoint(outline, edge), String(up)).toBe(false);
      expect(PathOps.distanceToPath(outline, edge), String(up)).toBeGreaterThan(1.6);
      expect(PathOps.distanceToPath(thread, edge), String(up)).toBeGreaterThan(8);
    }
    expect(welt - inset).toBe(8);
  });

  it('goes round the handle, leaving about 3 mm between it and the welt', () => {
    const { width, thickness: across } = knife.handle;
    const [a, b, half] = [width / 2, across / 2, thickness / 2];
    /**
     * The leather from the fold to the welt, at the middle of its thickness:
     * round an oval handle until it runs straight to the welt's face.
     */
    const round = (gapMm: number) => {
      const end = at(width + gapMm, thickness);
      let length = 0;
      let last = at(-half, 0);
      for (let i = 1; i <= 2000; i++) {
        const angle = (Math.PI * i) / 2000;
        const normal = at(-Math.cos(angle) * b, Math.sin(angle) * a);
        const long = Math.hypot(normal.x, normal.y);
        const next = at(
          a - a * Math.cos(angle) + (half * normal.x) / long,
          b * Math.sin(angle) + (half * normal.y) / long,
        );
        const step = at(next.x - last.x, next.y - last.y);
        length += Math.hypot(step.x, step.y);
        last = next;
        if (step.y < 0 && step.x * (end.y - next.y) >= step.y * (end.x - next.x)) break;
      }
      return length + Math.hypot(end.x - last.x, end.y - last.y);
    };
    const leather = SHEATH.shoulder.x - welt;
    expect(round(2)).toBeLessThan(leather);
    expect(round(3)).toBeCloseTo(leather, 0);
  });

  it('ends its stitching past the bend at the fold, and its welt where the bend begins', () => {
    // Half a turn round the welt, shared by the two halves.
    const bend = (Math.PI * thickness) / 2;
    const nearest = Math.min(...pointsOf('back-holes').map((point) => point.x));
    expect(nearest).toBeGreaterThan(bend + 2);
    expect(boxOf('welt-outline').minX - weltAt).toBeCloseTo(bend - thickness / 2, 0);
  });

  it('sews the loop where the handle lies, never the blade, and clear of the welt', () => {
    const sewn = boxOf('back-box-stitch');
    expect(sewn.minY).toBeGreaterThanOrEqual(tip + knife.blade.length + 10);
    expect(sewn.maxX).toBeLessThan(SHEATH.shoulder.x - welt);
    expect(boxOf('body-outline').maxY - sewn.maxY).toBe(20);
  });

  /**
   * What the loop leaves below a belt 4 mm thick: both its layers lie flat at
   * the box, one goes round the belt, and the two meet again under it.
   */
  const underBelt = (beltMm: number, lengthMm: number) => {
    const clear = lengthMm / 2 - inset - box.height;
    const left = 2 * (clear - beltMm) - (4 + (Math.PI * thickness) / 2);
    return (left ** 2 - 4 ** 2) / (2 * left);
  };

  it('takes a 40 mm belt with 7 mm to spare, and a 45 mm one only just', () => {
    expect(underBelt(40, loop.length)).toBeCloseTo(7, 0);
    expect(underBelt(45, loop.length)).toBeCloseTo(1, 0);
  });

  it('takes a wider belt by the loop’s height alone: its fold and its far end follow', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), (by) => {
        const project = sheath();
        const outline = project.parts
          .flatMap((p) => p.features)
          .find((f) => f.id === 'loop-outline');
        if (outline?.source.kind !== 'shape' || outline.source.shape.type !== 'rect')
          throw new Error('the loop is a rectangle');
        const { shape } = outline.source;
        const longer = setShape(outline.id, { ...shape, height: loop.length + by });
        const next = longer.apply({ project }).project;
        expect(diagnose(next)).toEqual([]);
        expect(boxOf('loop-fold', next).minY).toBeCloseTo((loop.length + by) / 2, 3);
        expect(loop.length + by - boxOf('loop-box-upper-stitch', next).maxY).toBeCloseTo(inset, 3);
      }),
      { numRuns: 20 },
    );
  });

  it('is drawn grain side up: each fold turns the grain out, and grain is said where it matters', () => {
    const { parts } = sheath();
    const folds = parts.flatMap((p) => p.features).filter((f) => f.kind === 'fold-line');
    expect(folds.map((fold) => fold.direction)).toEqual(['mountain', 'mountain']);
    for (const part of parts) expect(part.leatherThicknessMm, part.name).toBe(thickness);
    // The welt is cut from what is left, whichever way that runs.
    expect(parts.map((part) => part.grainDeg)).toEqual([90, undefined, 90]);
    expect(boxOf('loop-lower-skive').maxY).toBe(loop.skive);
    expect(boxOf('loop-upper-skive').minY).toBe(loop.length - loop.skive);
  });

  it('prints on one sheet, nothing taped, on A4 and Letter either way', () => {
    const plans = paperOptionsFor(sheath()).filter(
      ({ paper }) => paper === 'A4' || paper === 'Letter',
    );
    expect(plans).toHaveLength(4);
    for (const { plan } of plans) {
      expect(plan.sheets).toHaveLength(1);
      expect(plan.pagination.tiled).toHaveLength(0);
    }
  });
});

describe('the bag, checked as leatherwork (9.31)', () => {
  const { panel, gusset, inset, tab, ring, flap, flapOnBack, stud } = BAG;
  const resolved = (project: Project, id: string) => {
    const entry = evaluate(project)
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    if (entry?.ok !== true) throw new Error(`${id} must resolve`);
    return entry;
  };
  const boxOf = (project: Project, id: string) => {
    const box = PathOps.bbox(resolved(project, id).path);
    if (box === null) throw new Error(`${id} has extent`);
    return box;
  };
  const holesOf = (project: Project, id: string) =>
    (resolved(project, `${id}-holes`).holes?.holes ?? []).map((hole) => hole.point);
  type Rect = ReturnType<typeof rectShape>;
  /** Sizes typed for these pieces' outlines, as Properties does. */
  const typed = (project: Project, ids: readonly string[], change: (shape: Rect) => Rect) =>
    ids.reduce((next, id) => {
      const { feature } = resolved(next, `${id}-outline`);
      if (feature.source.kind !== 'shape' || feature.source.shape.type !== 'rect')
        throw new Error(`${id} is a rectangle`);
      return setShape(feature.id, change(feature.source.shape)).apply({ project: next }).project;
    }, project);
  const PANELS = ['front', 'back'] as const;
  /** From the front's inside to the back's: the wall, less a half bend at each side, and the two bends' leather. */
  const depthMm = gusset.between + (2 - Math.PI / 4) * gusset.thickness;
  const countsOf = (project: Project) =>
    (project.seams ?? []).map((seam) => {
      const verdict = seamVerdict(project, seam);
      if (!verdict.ok) throw new Error(verdict.problem.code);
      expect(verdict.driftMm, seam.id).toBeLessThan(0.01);
      return [seam.id, verdict.countA, verdict.countB];
    });

  it('pairs the gusset with both panels, the flap with the back and both tabs with the gusset', () => {
    expect(countsOf(bag())).toEqual([
      ['front-edge-seam', 130, 130],
      ['back-edge-seam', 130, 130],
      ['flap-seam', 53, 53],
      ['ring-bottom-upper-seam', 5, 5],
      ['ring-bottom-lower-seam', 5, 5],
      ['ring-top-upper-seam', 5, 5],
      ['ring-top-lower-seam', 5, 5],
    ]);
  });

  it('fits the gusset to the front, turned, and cuts it 503.1 mm long', () => {
    const project = bag();
    expect(project.seams?.map((seam) => seam.gusset)).toMatchObject([
      { joint: 'turned', fit: 'start' },
      { joint: 'turned' },
      ...Array.from({ length: 5 }, () => undefined),
    ]);
    const { minY, maxY } = boxOf(project, 'gusset-outline');
    expect(maxY - minY).toBeCloseTo(240 + 150 + 36 * Math.PI, 3);
  });

  it('stays clean and sewn all round at another width, height or corner of both panels', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 150, max: 330 }),
        fc.integer({ min: 100, max: 260 }),
        fc.integer({ min: inset, max: 60 }),
        (width, height, corner) => {
          const other = typed(bag(), PANELS, (shape) => ({
            ...shape,
            width,
            height,
            radii: { ...shape.radii, bottomLeft: corner, bottomRight: corner },
          }));
          // The flap is as much narrower than the panels as it was.
          const next = typed(other, ['flap'], (shape) => ({ ...shape, width: width - 20 }));
          expect(diagnose(next)).toEqual([]);
          countsOf(next);
          const strip = boxOf(next, 'gusset-outline');
          expect(strip.maxY - strip.minY).toBeCloseTo(
            2 * (height - corner) + width - 2 * corner + Math.PI * (corner - inset),
            3,
          );
          // The rings' rows and the flanges went with the end that moved.
          ring.rows.forEach((fromMouth, i) => {
            const row = ['upper', 'lower'][i]!;
            for (const { y } of holesOf(next, `ring-top-${row}`))
              expect(strip.maxY - y).toBeCloseTo(fromMouth, 6);
            for (const { y } of holesOf(next, `ring-bottom-${row}`))
              expect(y - strip.minY).toBeCloseTo(fromMouth, 6);
          });
          for (const side of PANELS) {
            const flange = boxOf(next, `gusset-${side}-flange`);
            expect(flange.minY).toBeCloseTo(strip.minY, 6);
            expect(flange.maxY).toBeCloseTo(strip.maxY, 6);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  /**
   * Where the flap's hole comes to against the stud, the flap brought over the
   * mouth: how far aside of it, and how far past it.
   */
  const meetingOf = (project: Project) => {
    const centre = (id: string) => {
      const { minX, maxX, minY, maxY } = boxOf(project, id);
      return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    };
    const [stud, hole] = [centre('front-stud'), centre('flap-hole')];
    const over = depthMm + 2 * panel.thickness + (Math.PI / 2) * flap.thickness;
    const reach = boxOf(project, 'flap-outline').maxY - hole.y;
    const toStud = flapOnBack + over + (boxOf(project, 'front-outline').maxY - stud.y);
    return {
      aside: hole.x - centre('flap-outline').x - (stud.x - centre('front-outline').x),
      past: reach - toStud,
    };
  };

  it('still brings the flap’s hole to the stud from 150 × 100 to 330 × 260 mm, with no new diagnostic (9.40)', () => {
    const built = meetingOf(bag());
    expect(built.aside).toBeCloseTo(0, 6);
    expect(built.past).toBeCloseTo(5, 1);
    fc.assert(
      fc.property(
        fc.integer({ min: 150, max: 330 }),
        fc.integer({ min: 100, max: 260 }),
        fc.integer({ min: inset, max: 60 }),
        fc.integer({ min: 140, max: 230 }),
        (width, height, corner, flapLength) => {
          const panels = typed(bag(), PANELS, (shape) => ({
            ...shape,
            width,
            height,
            radii: { ...shape.radii, bottomLeft: corner, bottomRight: corner },
          }));
          const narrowed = typed(panels, ['flap'], (shape) => ({ ...shape, width: width - 20 }));
          const meets = meetingOf(narrowed);
          expect(meets.aside).toBeCloseTo(0, 6);
          expect(meets.past).toBeCloseTo(built.past, 6);
          expect(diagnose(narrowed)).toEqual([]);
          // A longer flap takes its hole further from the sewn end by as much.
          const longer = typed(narrowed, ['flap'], (shape) => ({ ...shape, height: flapLength }));
          expect(meetingOf(longer).past).toBeCloseTo(built.past + flapLength - flap.length, 6);
          expect(diagnose(longer)).toEqual([]);
          // The slit is drawn, and a typed size keeps it on the hole's rim.
          expect(boxOf(longer, 'flap-slit').minY).toBeCloseTo(boxOf(longer, 'flap-hole').maxY, 6);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('keeps the stud from the mouth, and draws its hole in the flap beside its slit (9.40)', () => {
    const { source } = resolved(bag(), 'front-stud').feature;
    expect(source).toMatchObject({
      kind: 'derived',
      sourceId: 'front-outline',
      op: { type: 'from-edge', insetMm: 65, along: { from: 'middle', offsetMm: 0 } },
    });
    // Not from an edge: it would leave its slit behind, and have no place on a round tip.
    expect(resolved(bag(), 'flap-hole').feature.source.kind).toBe('shape');
  });

  const flapFeatures = () =>
    bag()
      .parts.find((part) => part.id === 'flap')!
      .features.map((feature) => feature.id);

  it.each([
    [
      'turned half round',
      () => {
        const { minX, maxX, minY, maxY } = boxOf(bag(), 'flap-outline');
        const [x, y] = [(minX + maxX) / 2, (minY + maxY) / 2];
        return transformFeatures(
          flapFeatures(),
          MatOps.composeAll(
            MatOps.fromTranslation(at(-x, -y)),
            MatOps.fromRotation(Math.PI),
            MatOps.fromTranslation(at(x, y)),
          ),
        );
      },
    ],
    ['flipped top to bottom', () => flipFeatures(flapFeatures(), 'vertical')],
  ] as const)(
    'keeps the slit on the flap’s hole when the flap is %s and made longer',
    (_, turn) => {
      const turned = turn().apply({ project: bag() }).project;
      /** From the hole's middle to the slit's: which way the slit leaves it, and how far. */
      const apart = (project: Project) => {
        const centre = (id: string) => {
          const { minX, maxX, minY, maxY } = boxOf(project, id);
          return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
        };
        const [hole, slit] = [centre('flap-hole'), centre('flap-slit')];
        return [slit.x - hole.x, slit.y - hole.y];
      };
      // Turned, the slit leaves the hole the other way, towards the tip's old side.
      expect(apart(turned)[1]).toBeCloseTo(-apart(bag())[1]!, 6);
      const longer = typed(turned, ['flap'], (shape) => ({ ...shape, height: 200 }));
      apart(turned).forEach((mm, i) => expect(apart(longer)[i]).toBeCloseTo(mm, 6));
      // Flipped alone, the flap's stitching no longer matches the back's; the height adds nothing.
      const codes = (project: Project) =>
        diagnose(project).map(({ featureId, problem }) => [featureId, problem.code]);
      expect(codes(longer)).toEqual(codes(turned));
    },
  );

  it('still has the flap’s hole, to print, when the flap’s tip is made half round', () => {
    const round = typed(bag(), ['flap'], (shape) => ({
      ...shape,
      radii: { ...shape.radii, bottomLeft: flap.width / 2, bottomRight: flap.width / 2 },
    }));
    expect(boxOf(round, 'flap-hole')).toEqual(boxOf(bag(), 'flap-hole'));
    expect(diagnose(round)).toEqual([]);
  });

  it('buys one stud for its two holes, and two D-rings for the tabs (9.40)', () => {
    expect(hardwareOf(bag())).toEqual([
      { name: 'D-ring', insideMm: 25, thicknessMm: 4, holes: 0, pieces: 2 },
      { name: 'Stud', widthMm: 6.5, holes: 2, pieces: 1 },
    ]);
  });

  it('is as long whatever any piece’s thickness: with its edge turned one stitch line lies on the other', () => {
    const thicker = ['front', 'back', 'gusset', 'flap', 'tab'].reduce(
      (project, id) => setPartThickness(id, 3).apply({ project }).project,
      bag(),
    );
    expect(diagnose(thicker)).toEqual([]);
    expect(boxOf(thicker, 'gusset-outline')).toEqual(boxOf(bag(), 'gusset-outline'));
  });

  it('says so when only the front, or only the panels, were given another size', () => {
    const wider = (shape: Rect) => ({ ...shape, width: 250 });
    const said = (ids: readonly string[]) =>
      diagnose(typed(bag(), ids, wider)).map(({ severity, featureId, problem }) => [
        severity,
        problem.code,
        featureId,
      ]);
    const unpaired = (id: string) => ['error', 'SEAM_HOLE_COUNT_MISMATCH', id];
    expect(said(['front'])).toEqual([unpaired('back-edge-holes')]);
    expect(said(PANELS)).toEqual([unpaired('flap-holes')]);
  });

  it('keeps the stud and its hole in the middle of another width, and as far from their edges at another height', () => {
    const across = (box: { minX: number; maxX: number }) => (box.minX + box.maxX) / 2;
    const wider = typed(bag(), [...PANELS, 'flap'], (shape) => ({
      ...shape,
      width: shape.width + 24,
    }));
    for (const [hole, on] of [
      ['front-stud', 'front'],
      ['flap-hole', 'flap'],
      ['flap-slit', 'flap'],
    ] as const)
      expect(across(boxOf(wider, hole)), hole).toBeCloseTo(
        across(boxOf(wider, `${on}-outline`)),
        6,
      );
    // The stud is kept from the mouth, so what the printed dimension reads stays.
    const readsMm = (project: Project) =>
      boxOf(project, 'front-outline').maxY - boxOf(project, 'front-stud').maxY;
    expect(readsMm(bag())).toBeCloseTo(63, 9);
    const taller = typed(bag(), PANELS, (shape) => ({ ...shape, height: 180 }));
    expect(diagnose(taller)).toEqual([]);
    expect(readsMm(taller)).toBeCloseTo(63, 9);
  });

  it('asks for the rings’ stitching again when the gusset is given another width', () => {
    const deeper = typed(bag(), ['gusset'], (shape) => ({ ...shape, width: 92 }));
    const unpaired = diagnose(deeper);
    expect(unpaired.map(({ problem }) => problem.code)).toEqual(
      Array.from({ length: 4 }, () => 'SEAM_HOLE_COUNT_MISMATCH'),
    );
    // The flanges and the long stitching followed: only the rings' rows, which are not on the edge.
    for (const { featureId } of unpaired) expect(featureId).toMatch(/^ring-/);
    for (const side of PANELS) {
      const flange = boxOf(deeper, `gusset-${side}-flange`);
      const outline = boxOf(deeper, 'gusset-outline');
      expect(
        Math.min(Math.abs(flange.minX - outline.minX), Math.abs(outline.maxX - flange.maxX)),
      ).toBeCloseTo(gusset.flange, 6);
    }
  });

  it('turns out a flange its stitching has room on, clear of the bend at its fold', () => {
    // A square bend takes a quarter turn at the middle of the leather, half of it each side of the line.
    const bend = (Math.PI / 4) * gusset.thickness;
    expect(gusset.flange - bend / 2 - inset).toBeGreaterThan(3);
  });

  /** From the cut edge to the inside of the gusset's wall. */
  const wallMm = gusset.flange - (Math.PI / 8) * gusset.thickness + gusset.thickness;

  it('is 58 mm deep, 212 wide and 151 tall inside, and takes a 198 × 129 mm book clear of its corners', () => {
    expect(depthMm).toBeCloseTo(57.8, 1);
    const [wide, tall] = [panel.width - 2 * wallMm, panel.height - wallMm];
    expect([wide, tall].map((mm) => mm.toFixed(1))).toEqual(['212.2', '151.1']);
    // Standing on its long edge between the round corners, it stops where its own corners meet them.
    const radius = panel.corner - wallMm;
    const aside = radius - (wide - 198) / 2;
    const stands = radius - Math.sqrt(radius ** 2 - aside ** 2);
    expect(stands).toBeCloseTo(11.3, 1);
    expect(tall - stands - 129).toBeGreaterThan(10);
  });

  it('brings the flap over the mouth to the stud with 5 mm to spare, its tip 90 mm down the front', () => {
    // Round the back's edge, across and round the front's, bending at the middle of its thickness.
    const over = depthMm + 2 * panel.thickness + (Math.PI / 2) * flap.thickness;
    expect(over).toBeCloseTo(65, 1);
    const hole = flap.length - stud.fromTip;
    expect(hole - (flapOnBack + over + stud.below)).toBeCloseTo(5, 1);
    expect(flap.length - flapOnBack - over).toBeCloseTo(90, 1);
    // As wide as the inside, within 1.5 mm a side, so the rings come up beside it.
    expect((panel.width - 2 * wallMm - flap.width) / 2).toBeCloseTo(1.1, 1);
  });

  it('folds each tab round its ring just under the mouth, both its legs’ holes one over another', () => {
    const project = bag();
    const fold = boxOf(project, 'tab-fold').minY;
    for (const row of ['upper', 'lower']) {
      const outer = holesOf(project, `tab-outer-${row}`);
      // Walked the other way, so the last of one lies on the first of the other.
      const inner = holesOf(project, `tab-inner-${row}`).reverse();
      outer.forEach((point, i) => {
        expect(inner[i]!.x).toBeCloseTo(point.x, 6);
        expect(inner[i]!.y - fold).toBeCloseTo(fold - point.y, 6);
      });
    }
    // Half the turn round a 4 mm ring, then straight to the row nearest the mouth.
    const [upper, lower] = ring.rows;
    const turn = ((4 + tab.thickness) * Math.PI) / 4;
    const barUnderMouth = upper - (tab.length / 2 - inset - (lower - upper) - turn);
    expect(barUnderMouth).toBeCloseTo(4.3, 1);
    // The two legs and the ring stand no further out than the flange beside them.
    expect(2 * tab.thickness + 4).toBeLessThan(gusset.flange - (Math.PI / 8) * gusset.thickness);
  });

  it('says every piece’s grain and thickness, and skives the flanges and the flap’s sewn end', () => {
    const { parts } = bag();
    expect(parts.map((part) => part.grainDeg)).toEqual([90, 90, 90, 90, 90]);
    expect(parts.map((part) => part.leatherThicknessMm)).toEqual([2, 2, 1.5, 1.5, 2]);
    const left = parts
      .flatMap((part) => part.features)
      .flatMap(({ id, source }) =>
        source.kind === 'derived' && source.op.type === 'skive-band'
          ? [[id, source.op.widthMm, source.op.thicknessLeftMm]]
          : [],
      );
    expect(left).toEqual([
      ['gusset-front-flange', 8, 1],
      ['gusset-back-flange', 8, 1],
      ['flap-skive', 10, 1],
    ]);
  });

  it('could not be fitted with its folds drawn: a fold along the strip is on both its ends', () => {
    // Why the flanges are skive bands, which follow the strip's edge.
    const project = removeGussetFit('front-edge-seam').apply({ project: bag() }).project;
    expect(fitGussetRefusal(project, 'front-edge-seam')).toBeNull();
    const { minX, minY, maxY } = boxOf(project, 'gusset-outline');
    const fold = line([at(minX + gusset.flange, minY), at(minX + gusset.flange, maxY)]);
    const drawn = addFoldLine('gusset', 'drawn-fold', { kind: 'path', path: fold });
    expect(fitGussetRefusal(drawn.apply({ project }).project, 'front-edge-seam')).toMatchObject({
      code: 'GUSSET_FIT_REFUSED',
      facts: { why: 'drawn-beyond', aboutName: 'Fold (valley)' },
    });
  });

  it('takes the sheets the audit says, only the gusset taped', () => {
    const plans = paperOptionsFor(bag())
      .filter(({ paper }) => paper === 'A4' || paper === 'Letter')
      .map(({ paper, orientation, plan }) => {
        expect(plan.pagination.tiled.map((each) => each.part.id)).toEqual(['gusset']);
        return [paper, orientation, plan.sheets.length];
      });
    expect(plans).toEqual([
      ['A4', 'portrait', 5],
      ['A4', 'landscape', 6],
      ['Letter', 'portrait', 6],
      ['Letter', 'landscape', 6],
    ]);
  });
});

describe('a built-in template given another width (9.31)', () => {
  const resized = (project: Project, side: 'width' | 'height', mm: number, ids: string[]) =>
    ids.reduce((next, id) => {
      const outline = next.parts.flatMap((part) => part.features).find((each) => each.id === id)!;
      if (outline.source.kind !== 'shape' || outline.source.shape.type !== 'rect')
        throw new Error(`${id} is a rectangle`);
      const shape = { ...outline.source.shape, [side]: mm };
      return setShape(id, shape).apply({ project: next }).project;
    }, project);
  const boxOf = (project: Project, id: string) => {
    const entry = evaluate(project)
      .parts.flatMap((part) => part.features)
      .find((each) => each.feature.id === id);
    const box = entry?.ok === true ? PathOps.bbox(entry.path) : null;
    if (box === null) throw new Error(`${id} has extent`);
    return box;
  };
  const middleOf = (project: Project, id: string) => {
    const { minX, maxX, minY, maxY } = boxOf(project, id);
    return at((minX + maxX) / 2, (minY + maxY) / 2);
  };

  it('folds a passport cover down its middle for a thicker passport, 200 to 208 mm', () => {
    const wider = resized(passportCover(), 'width', 208, ['outer-outline']);
    expect(middleOf(wider, 'outer-fold').x).toBeCloseTo(104, 6);
    expect(diagnose(wider)).toEqual([]);
  });

  it('keeps a belt’s slot, screws and holes down its middle, 38 to 45 mm', () => {
    const wider = resized(belt(), 'width', 45, ['strap-outline']);
    for (const id of [
      'strap-slot',
      'strap-screw-1',
      'strap-screw-1-front',
      'strap-screw-2',
      'strap-screw-2-front',
      'strap-hole-line',
    ])
      expect(middleOf(wider, id).x, id).toBeCloseTo(22.5, 6);
    expect(boxOf(wider, 'strap-fold')).toMatchObject({ minX: 0, maxX: 45 });
    // All that is said: the strap no longer goes through its 40 mm buckle.
    expect(diagnose(wider).map(({ featureId, problem }) => [featureId, problem.code])).toEqual([
      ['strap-fold', 'STRAP_TOO_WIDE'],
    ]);
    // Not a height typed: where they are along the strap is the belt's size.
    expect(middleOf(wider, 'strap-hole-line').y).toBe(middleOf(belt(), 'strap-hole-line').y);
  });

  it('folds a long wallet across its middle, edge to edge, and keeps its card columns alike', () => {
    const deeper = resized(longWallet(), 'height', 210, ['outer-outline']);
    expect(middleOf(deeper, 'outer-fold').y).toBeCloseTo(105, 6);
    const pieces = ['outer', 'panel', 'front', 'back'].map((id) => `${id}-outline`);
    const wider = resized(longWallet(), 'width', 200, pieces);
    expect(boxOf(wider, 'outer-fold')).toMatchObject({ minX: 0, maxX: 200 });
    for (const id of ['front', 'back'])
      expect(middleOf(wider, `${id}-divider`).x).toBeCloseTo(middleOf(wider, `${id}-outline`).x, 6);
    // Where the back pocket sits runs across the panel, and still does.
    const [line, panel] = [boxOf(wider, 'panel-back-pocket'), boxOf(wider, 'panel-outline')];
    expect([line.minX, line.maxX]).toEqual([panel.minX, panel.maxX]);
    expect(diagnose(wider)).toEqual([]);
  });

  it('folds the bifold and the key fob down their middles', () => {
    for (const [name, outline, fold] of [
      ['bifold-wallet', 'outer-outline', 'outer-fold'],
      ['key-fob', 'strap-outline', 'strap-fold'],
    ] as const) {
      const { project } = loadProject(readFileSync(resolve(FIXTURES, `${name}.lcp`)));
      const { minX, maxX } = boxOf(project, outline);
      const wider = resized(project, 'width', maxX - minX + 10, [outline]);
      expect(middleOf(wider, fold).x, name).toBeCloseTo((minX + maxX + 10) / 2, 6);
    }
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
    // Measured 1.54 on 2026-11-17. Two keepers' ends are too short to follow
    // the iron: the belt's fits two gaps of 3.85 mm at 5 mm (1.38), and the
    // watch strap's holes stay 3 mm apart at 3.85 mm (1.23). Teeth could first
    // meet at 1.
    expect(tightest).toBeGreaterThan(1.2);
  });
});

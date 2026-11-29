import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  addDrawnStitchLine,
  addFoldLine,
  addMarkingLine,
  addPart,
  addStitchHoles,
  pathPart,
  setPartMirroredPair,
  setPageSetup,
  setPartQuantity,
  setProjectName,
  type Command,
} from '@leathercad/document';
import { seamVerdict, type FeatureId, type PartId } from '@leathercad/domain';
import { PathOps, arc, cubic, line, type Path, type Segment } from '@leathercad/geometry';
import { loadProject, saveProject } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import { at, holdsCard, holdsSize, sew } from '../harness/actions.js';
import { Bench } from '../harness/bench.js';
import { checkMatrixClaims } from '../harness/coverage.js';
import { openingOf, stitchReading } from './support.js';

/**
 * A maker's bifold (M) with two document pockets and five
 * card pockets, rebuilt from its 1:1 PDF with the audit's fixes. The audit and
 * every number below are in docs/template-audit.md, § A maker's bifold.
 *
 * Coordinates are the wallet's, opened flat with its inside up: x along its
 * length, y up from the bottom edge, the bill opening along the top. All
 * stitching is 3 mm in, all body corners 6 mm.
 *
 * Regenerate the file with
 * `UPDATE_FIXTURES=1 pnpm vitest run tests/smart-features/src/scenarios/bifold-audit.test.ts`.
 */

checkMatrixClaims();

const FIXTURE = resolve(import.meta.dirname, '../../../../fixtures/projects/bifold-audit.lcp');
const SAVE = { applicationVersion: '0.0.0', now: () => new Date('2026-11-22T00:00:00.000Z') };

/** The current Polish vehicle registration certificate, folded (Dz.U. 2022 poz. 989). */
const DOWOD = { widthMm: 73, heightMm: 105 } as const;
/** An A7 document sleeve, as sold for it: 80 × 115 mm. */
const A7_SLEEVE = { widthMm: 80, heightMm: 115 } as const;
/** The maker's ease across a pocket's opening (D22). */
const EASE = 2;

type Corners = { bl?: number; br?: number; tr?: number; tl?: number };
type Notch = { edge: 'top' | 'right'; at: number; widthMm: number; depthMm: number };

/**
 * A panel `w` × `h` from (ox, oy), anticlockwise from its bottom edge, with
 * these corner radii and at most one thumb notch. The notch is the PDF's bell:
 * two cubics that leave and rejoin the edge along it and meet square at its
 * deepest point, so the knife never turns back on itself.
 */
function panel(ox: number, oy: number, w: number, h: number, r: Corners, notch?: Notch): Path {
  const p = (x: number, y: number) => at(ox + x, oy + y);
  const [bl, br, tr, tl] = [r.bl ?? 0, r.br ?? 0, r.tr ?? 0, r.tl ?? 0];
  const s: Segment[] = [line(p(bl, 0), p(w - br, 0))];
  if (br > 0) s.push(arc(p(w - br, br), br, -Math.PI / 2, Math.PI / 2));
  if (notch?.edge === 'right') {
    const [c, half, d] = [notch.at, notch.widthMm / 2, notch.depthMm];
    s.push(
      line(p(w, br), p(w, c - half)),
      cubic(p(w, c - half), p(w, c - half / 2), p(w - d, c - half / 2), p(w - d, c)),
      cubic(p(w - d, c), p(w - d, c + half / 2), p(w, c + half / 2), p(w, c + half)),
      line(p(w, c + half), p(w, h - tr)),
    );
  } else s.push(line(p(w, br), p(w, h - tr)));
  if (tr > 0) s.push(arc(p(w - tr, h - tr), tr, 0, Math.PI / 2));
  if (notch?.edge === 'top') {
    const [c, half, d] = [notch.at, notch.widthMm / 2, notch.depthMm];
    s.push(
      line(p(w - tr, h), p(c + half, h)),
      cubic(p(c + half, h), p(c + half / 2, h), p(c + half / 2, h - d), p(c, h - d)),
      cubic(p(c, h - d), p(c - half / 2, h - d), p(c - half / 2, h), p(c - half, h)),
      line(p(c - half, h), p(tl, h)),
    );
  } else s.push(line(p(w - tr, h), p(tl, h)));
  if (tl > 0) s.push(arc(p(tl, h - tl), tl, Math.PI / 2, Math.PI / 2));
  s.push(line(p(0, h - tl), p(0, bl)));
  if (bl > 0) s.push(arc(p(bl, bl), bl, Math.PI, Math.PI / 2));
  return PathOps.closed(s);
}

/**
 * One half of the body's seam: from the bottom edge `x0`, out to the end,
 * round both corners, ending 3 mm under the bill opening. `end` is the body's
 * end at x = 0 or at x = `length`. The outer and the divider have the same
 * half-seam, so their holes pair however much shorter the divider is.
 */
function halfSeam(ox: number, oy: number, x0: number, end: 'left' | 'right', length: number) {
  const p = (x: number, y: number) => at(ox + x, oy + y);
  if (end === 'left') {
    return PathOps.open([
      line(p(x0, 3), p(6, 3)),
      arc(p(6, 6), 3, -Math.PI / 2, -Math.PI / 2),
      line(p(3, 6), p(3, 90)),
      arc(p(6, 90), 3, Math.PI, -Math.PI / 2),
    ]);
  }
  return PathOps.open([
    line(p(x0, 3), p(length - 6, 3)),
    arc(p(length - 6, 6), 3, -Math.PI / 2, Math.PI / 2),
    line(p(length - 3, 6), p(length - 3, 90)),
    arc(p(length - 6, 90), 3, 0, Math.PI / 2),
  ]);
}

/** A pocket's stitching, open at its top: down one side, along the bottom, up the other. */
function pocketU(ox: number, oy: number, w: number, top: number, cornerRadius: number): Path {
  const p = (x: number, y: number) => at(ox + x, oy + y);
  if (cornerRadius === 0)
    return PathOps.polyline([p(3, top), p(3, 3), p(w - 3, 3), p(w - 3, top)], false);
  return PathOps.open([
    line(p(3, top), p(3, 6)),
    arc(p(6, 6), 3, Math.PI, Math.PI / 2),
    line(p(6, 3), p(w - 3, 3)),
    line(p(w - 3, 3), p(w - 3, top)),
  ]);
}

/** The document pocket's stitching, open toward the spine at x = 112. */
function documentU(ox: number, oy: number): Path {
  const p = (x: number, y: number) => at(ox + x, oy + y);
  return PathOps.open([
    line(p(109, 87), p(3, 87)),
    line(p(3, 87), p(3, 6)),
    arc(p(6, 6), 3, Math.PI, Math.PI / 2),
    line(p(6, 3), p(109, 3)),
  ]);
}

const mark = (piece: string, id: string, a: [number, number], b: [number, number]): Command =>
  addMarkingLine(piece as PartId, id, {
    kind: 'path',
    path: PathOps.polyline([at(...a), at(...b)], false),
  });
const stitch = (piece: string, id: string, path: Path): Command =>
  addDrawnStitchLine(piece as PartId, id, { kind: 'path', path });
const piece = (id: string, name: string, path: Path): Command =>
  addPart(pathPart(id as PartId, `${id}-outline`, name, path));
const wholeLine = (holeSetId: FeatureId) => ({
  holeSetId,
  stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const,
});

// Where each piece lies on the board.
const OUTER = { x: 0, y: 0 };
const DIVIDER = { x: 0, y: -110 };
const FACING_A = { x: 0, y: 110 };
const FACING_B = { x: 0, y: -140 };
const DOCUMENT = { x: 0, y: -250 };
const DOCUMENT_FACING = { x: 130, y: -250 };
const CARD = { x: 0, y: -320 };
const CARD_FRONT = { x: 110, y: -320 };

/** The audited bifold, built as a maker builds it in the app. */
function auditedBifold(): Bench {
  const { x: ax, y: ay } = OUTER;
  const { x: bx, y: by } = DIVIDER;
  const { x: cx, y: cy } = DOCUMENT;
  return new Bench().do(
    setProjectName('Bifold, audited'),
    // The 272 mm outer fits across A4 turned landscape, so it prints on one sheet.
    setPageSetup('A4', 'landscape'),

    // A — the outer, 272 × 96, folded in the middle.
    piece('outer', 'A Outer', panel(ax, ay, 272, 96, { bl: 6, br: 6, tr: 6, tl: 6 })),
    addFoldLine('outer' as PartId, 'outer-fold', {
      kind: 'path',
      path: PathOps.polyline([at(ax + 136, ay), at(ax + 136, ay + 96)], false),
    }),
    mark('outer', 'outer-facing-edge', [ax + 3, ay + 80], [ax + 269, ay + 80]),
    // Sewn to the divider: both ends and the bottom, open 42 mm across the spine.
    stitch('outer', 'outer-seam-left', halfSeam(ax, ay, 115, 'left', 272)),
    addStitchHoles('outer' as PartId, 'outer-seam-left-holes', 'outer-seam-left'),
    stitch('outer', 'outer-seam-right', halfSeam(ax, ay, 157, 'right', 272)),
    addStitchHoles('outer' as PartId, 'outer-seam-right-holes', 'outer-seam-right'),
    // The bill opening, through A and its facing only, sewn first. Its first
    // and last holes are one pitch from the seams' end holes, not on them.
    stitch(
      'outer',
      'outer-top',
      PathOps.polyline([at(ax + 6, ay + 93), at(ax + 266, ay + 93)], false),
    ),
    addStitchHoles('outer' as PartId, 'outer-top-holes', 'outer-top', {
      startOffsetMm: 3.85,
      endOffsetMm: 3.85,
    }),

    // B — the divider, 12 mm shorter, its bill-opening notch at the spine.
    piece(
      'divider',
      'B Divider',
      panel(
        bx,
        by,
        260,
        96,
        { bl: 6, br: 6, tr: 6, tl: 6 },
        { edge: 'top', at: 130, widthMm: 24, depthMm: 4 },
      ),
    ),
    addFoldLine('divider' as PartId, 'divider-fold', {
      kind: 'path',
      path: PathOps.polyline([at(bx + 130, by), at(bx + 130, by + 92)], false),
    }),
    mark('divider', 'divider-facing-edge', [bx + 3, by + 80], [bx + 257, by + 80]),
    mark('divider', 'divider-document-left', [bx + 112, by + 3], [bx + 112, by + 90]),
    mark('divider', 'divider-document-left-top', [bx + 3, by + 90], [bx + 112, by + 90]),
    mark('divider', 'divider-document-right', [bx + 148, by + 3], [bx + 148, by + 90]),
    mark('divider', 'divider-document-right-top', [bx + 148, by + 90], [bx + 257, by + 90]),
    stitch('divider', 'divider-seam-left', halfSeam(bx, by, 115, 'left', 260)),
    addStitchHoles('divider' as PartId, 'divider-seam-left-holes', 'divider-seam-left'),
    stitch('divider', 'divider-seam-right', halfSeam(bx, by, 145, 'right', 260)),
    addStitchHoles('divider' as PartId, 'divider-seam-right-holes', 'divider-seam-right'),
    sew({
      id: 'seam-left',
      a: wholeLine('outer-seam-left-holes'),
      b: wholeLine('divider-seam-left-holes'),
    }),
    sew({
      id: 'seam-right',
      a: wholeLine('outer-seam-right-holes'),
      b: wholeLine('divider-seam-right-holes'),
    }),

    // T-A and T-B — thin facings at the bill opening, grain toward the bills.
    piece('facing-a', 'T-A Facing', panel(FACING_A.x, FACING_A.y, 272, 16, { tr: 6, tl: 6 })),
    piece(
      'facing-b',
      'T-B Facing',
      panel(
        FACING_B.x,
        FACING_B.y,
        260,
        16,
        { tr: 6, tl: 6 },
        { edge: 'top', at: 130, widthMm: 24, depthMm: 4 },
      ),
    ),

    // C — the document pocket, a mirrored pair, open toward the spine.
    piece(
      'document',
      'C Document pocket',
      panel(cx, cy, 112, 90, { bl: 6 }, { edge: 'right', at: 45, widthMm: 24, depthMm: 5 }),
    ),
    setPartMirroredPair('document' as PartId, true),
    stitch('document', 'document-stitch', documentU(cx, cy)),
    holdsSize('document-stitch', DOWOD, EASE, true),
    // Where the middle and back card pockets' bottom edges go (proposed, 14 mm steps).
    mark('document', 'document-card-middle', [cx + 3, cy + 14], [cx + 93, cy + 14]),
    mark('document', 'document-card-back', [cx + 3, cy + 28], [cx + 93, cy + 28]),
    piece(
      'document-facing',
      'LC Notch facing',
      panel(
        DOCUMENT_FACING.x,
        DOCUMENT_FACING.y,
        12,
        90,
        {},
        { edge: 'right', at: 45, widthMm: 24, depthMm: 5 },
      ),
    ),
    setPartMirroredPair('document-facing' as PartId, true),

    // P — card pockets, 96 × 52 cut, the top 4 mm turned under: 48 finished.
    piece('card', 'P Card pocket, back and middle', panel(CARD.x, CARD.y, 96, 52, {})),
    setPartQuantity('card' as PartId, 3),
    addFoldLine(
      'card' as PartId,
      'card-turn',
      {
        kind: 'path',
        path: PathOps.polyline([at(CARD.x, CARD.y + 48), at(CARD.x + 96, CARD.y + 48)], false),
      },
      'mountain',
    ),
    stitch('card', 'card-stitch', pocketU(CARD.x, CARD.y, 96, 48, 0)),
    holdsCard('card-stitch', EASE),
    piece(
      'card-front',
      'P Card pocket, front',
      panel(CARD_FRONT.x, CARD_FRONT.y, 96, 52, { bl: 6 }),
    ),
    setPartMirroredPair('card-front' as PartId, true),
    addFoldLine(
      'card-front' as PartId,
      'card-front-turn',
      {
        kind: 'path',
        path: PathOps.polyline(
          [at(CARD_FRONT.x, CARD_FRONT.y + 48), at(CARD_FRONT.x + 96, CARD_FRONT.y + 48)],
          false,
        ),
      },
      'mountain',
    ),
    stitch('card-front', 'card-front-stitch', pocketU(CARD_FRONT.x, CARD_FRONT.y, 96, 48, 6)),
    holdsCard('card-front-stitch', EASE),
  );
}

describe("M — a maker's bifold, audited", () => {
  if (process.env.UPDATE_FIXTURES === '1') {
    it('is written by the current serialiser', () => {
      writeFileSync(FIXTURE, saveProject(auditedBifold().project, SAVE));
      expect(existsSync(FIXTURE)).toBe(true);
    });
  }

  it('SF-M1 · holds a card in every card pocket and the folded dowód fully in its pocket, and says nothing', () => {
    auditedBifold().expect([]);
  });

  it('SF-M2 · the file is the project its recipe builds, so the two cannot drift', () => {
    expect(loadProject(new Uint8Array(readFileSync(FIXTURE))).project).toEqual(
      auditedBifold().project,
    );
  });

  it('SF-M3 · the outer and the 12 mm shorter divider pair hole for hole on both half-seams', () => {
    // Each half-seam: 109 mm along the bottom, 84 up the end, two 3 mm quarter
    // circles (4.712 mm each) — 202.42 mm, the same on both pieces.
    const project = auditedBifold().project;
    for (const seam of project.seams ?? []) {
      const verdict = seamVerdict(project, seam);
      if (!verdict.ok) throw new Error(verdict.problem.code);
      expect(verdict.countA, seam.id).toBe(verdict.countB);
      expect(verdict.driftMm, seam.id).toBeLessThan(0.01);
    }
    expect(project.seams?.map((seam) => seam.id)).toEqual(['seam-left', 'seam-right']);
  });

  it('SF-M4 · a card pocket leaves 90 mm between stitch lines, 4.4 mm more than a card', () => {
    // 96 wide, stitched 3 mm in on both sides: 90; a card is 85.60.
    const project = auditedBifold().project;
    expect(stitchReading(project, 'card-stitch')?.widthMm).toBeCloseTo(90, 6);
    expect(stitchReading(project, 'card-front-stitch')?.widthMm).toBeCloseTo(90, 6);
  });

  it('SF-M5 · the document pocket is 84 mm across its opening and 109 mm deep below it', () => {
    // Stitched at 3 and 87 mm: 84 across. The end stitching is 3 mm in from
    // an edge 112 mm from the opening: 109 deep. The dowód needs 73 + 2 and 105.
    const project = auditedBifold().project;
    expect(stitchReading(project, 'document-stitch')?.widthMm).toBeCloseTo(84, 6);
    expect(openingOf(project, 'document', 'document-stitch')?.depthMm).toBeCloseTo(109, 6);
  });

  it('SF-M6 · the dowód in an A7 sleeve goes in across its width but stands 6 mm proud', () => {
    // 80 + 2 ≤ 84 across; 115 against 109 deep.
    auditedBifold()
      .do(holdsSize('document-stitch', A7_SLEEVE, EASE, true))
      .expect(
        [
          {
            code: 'POCKET_TOO_SHALLOW',
            severity: 'warning',
            on: 'document-stitch',
            facts: { depthMm: 109, neededMm: 115 },
          },
        ],
        'held fully in its sleeve',
      )
      .do(holdsSize('document-stitch', A7_SLEEVE, EASE, false))
      .expect([], 'standing proud in its sleeve');
  });

  it('SF-M7 · a turned-under top is not read as the opening: the card pocket reads 49 mm deep, not 45 (L5)', () => {
    // LIMIT L5: cut 52 high, stitched 3 mm up from the bottom, the opening is
    // read at the cut edge — 49 — not at the turn 4 mm below it, 48 − 3 = 45.
    const project = auditedBifold().project;
    expect(openingOf(project, 'card', 'card-stitch')?.depthMm).toBeCloseTo(49, 6);
  });
});

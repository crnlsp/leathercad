import {
  foldAllowance,
  type FeatureId,
  type FoldNesting,
  type Part,
  type PartId,
} from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  addAllowancePart,
  addFoldLine,
  addPart,
  deletePart,
  duplicatePart,
  emptyDocument,
  rectShape,
  rectanglePart,
  setFoldNesting,
  mirrorFeatures,
  setPartThickness,
} from './commands.js';
import type { Document } from './document.js';
import { copyFeatures, copyPieces, pasteFeatures, pastePieces } from './pieces.js';

const SHELL = 'shell' as PartId;
const LINING = 'lining' as PartId;
const FOLD = 'fold' as FeatureId;

/** A shell folded round a lining, and nothing said of either's thickness. */
function wallet(): Document {
  const spine = PathOps.polyline(
    [
      { x: 110, y: 0 },
      { x: 110, y: 90 },
    ],
    false,
  );
  return [
    addPart(rectanglePart(SHELL, 'shell-cut', 'Shell', rectShape({ x: 0, y: 0 }, 220, 90))),
    addPart(rectanglePart(LINING, 'lining-cut', 'Lining', rectShape({ x: 0, y: 100 }, 217, 90))),
    addFoldLine(SHELL, FOLD, { kind: 'path', path: spine }),
    setFoldNesting(FOLD, { layer: 'outer', otherPartId: LINING, betweenMm: 0 }),
  ].reduce((document, step) => step.apply(document), emptyDocument('doc'));
}

const piece = (document: Document, id: string): Part =>
  document.project.parts.find((part) => part.id === id)!;

const nestingOf = (part: Part): FoldNesting | undefined =>
  part.features.flatMap((f) => (f.kind === 'fold-line' ? [f.nesting] : []))[0];

describe('a piece’s thickness (9.1a)', () => {
  it('is said once for the piece, quantised, and absent again when cleared', () => {
    const said = setPartThickness(SHELL, 1.200_04).apply(wallet());
    expect(piece(said, SHELL).leatherThicknessMm).toBe(1.2);
    expect(piece(said, LINING)).not.toHaveProperty('leatherThicknessMm');

    const cleared = setPartThickness(SHELL, null).apply(said);
    expect(piece(cleared, SHELL)).not.toHaveProperty('leatherThicknessMm');
  });

  it('is named for what it did, and moves nothing the piece draws', () => {
    expect(setPartThickness(SHELL, 1.2).label).toEqual({ action: 'set-thickness' });
    expect(setPartThickness(SHELL, null).label).toEqual({ action: 'clear-thickness' });
    const before = wallet();
    const after = setPartThickness(SHELL, 1.2).apply(before);
    expect(piece(after, SHELL).features).toBe(piece(before, SHELL).features);
  });

  it('refuses leather with no thickness', () => {
    for (const bad of [0, -1, 0.000_01, NaN, Infinity]) {
      expect(() => setPartThickness(SHELL, bad)).toThrow(RangeError);
    }
  });

  it('is the maker’s for a seam-allowance piece, when they have said one', () => {
    const source = { kind: 'shape', shape: rectShape({ x: 0, y: 0 }, 60, 40) } as const;
    const made = (thickness?: number) =>
      addAllowancePart(SHELL, 's', 'o', source, 3.5, thickness).apply(emptyDocument('doc'));
    expect(piece(made(1.4), SHELL).leatherThicknessMm).toBe(1.4);
    expect(piece(made(), SHELL)).not.toHaveProperty('leatherThicknessMm');
  });
});

describe('what a fold folds round, through copies and deletions (9.1a)', () => {
  it('follows the pasted lining when the two are pasted together', () => {
    const document = wallet();
    const { pieces } = copyPieces(document.project, [SHELL, LINING]);
    const ids = { parts: ['shell-2', 'lining-2'], features: ['a', 'b', 'c'], seams: [] };
    const pasted = pastePieces(pieces, ids, null).apply(document);
    expect(nestingOf(piece(pasted, 'shell-2'))).toEqual({
      layer: 'outer',
      otherPartId: 'lining-2',
      betweenMm: 0,
    });
    expect(nestingOf(piece(pasted, SHELL))?.otherPartId).toBe(LINING);
  });

  it('goes on wrapping the same lining when only the shell is copied', () => {
    const document = wallet();
    const { pieces } = copyPieces(document.project, [SHELL]);
    const ids = { parts: ['shell-2'], features: ['a', 'b'], seams: [] };
    const pasted = pastePieces(pieces, ids, null).apply(document);
    const duplicated = duplicatePart(SHELL, 'shell-2', ['a', 'b']).apply(document);
    for (const made of [pasted, duplicated]) {
      expect(nestingOf(piece(made, 'shell-2'))?.otherPartId).toBe(LINING);
    }
  });

  it('says nothing when the fold is pasted into the lining it named', () => {
    const document = wallet();
    const { copied } = copyFeatures(document.project, [FOLD]);
    const into = (partId: PartId) =>
      pasteFeatures(copied, { features: ['a'], seams: [] }, partId, null).apply(document);
    const inLining = into(LINING);
    expect(foldAllowance(inLining.project, 'a')).toEqual({ kind: 'not-said' });
    // Into any other piece it goes on folding round the lining.
    expect(nestingOf(piece(into(SHELL), SHELL))?.otherPartId).toBe(LINING);
    expect(foldAllowance(into(SHELL).project, 'a')).toMatchObject({ kind: 'thickness-not-said' });
  });

  it('is never the fold’s own piece, when the shell is mirrored into a piece of its own', () => {
    const document = wallet();
    const ids = ['shell-cut', FOLD];
    const axis = { origin: { x: 300, y: 0 }, angleRad: Math.PI / 2 };
    const next = mirrorFeatures(ids, ['a', 'b'], axis, ['shell-m']).apply(document);
    expect(nestingOf(piece(next, 'shell-m'))?.otherPartId).toBe(LINING);
  });

  it('is kept when the lining is deleted, for the fold to say it is gone', () => {
    const document = deletePart(LINING).apply(wallet());
    expect(document.project.parts).toHaveLength(1);
    expect(nestingOf(piece(document, SHELL))?.otherPartId).toBe(LINING);
  });
});

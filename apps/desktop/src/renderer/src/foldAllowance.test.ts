import {
  addFoldLine,
  addPart,
  emptyDocument,
  rectanglePart,
  rectShape,
} from '@leathercad/document';
import { foldAllowance, type FoldLine, type FoldNesting, type Project } from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { NOT_SAID, allowanceText, foldedWith, foldsWithChoices } from './foldAllowance.js';

const i18n = createI18n('en');

/** An outer with a fold in it, and a lining: what each says of its thickness. */
function wallet(outerMm?: number, liningMm?: number, nesting?: FoldNesting): Project {
  const line = PathOps.polyline(
    [
      { x: 100, y: 0 },
      { x: 100, y: 95 },
    ],
    false,
  );
  const { project } = [
    addPart(rectanglePart('outer', 'o', 'Outer', rectShape({ x: 0, y: 0 }, 200, 95))),
    addPart(rectanglePart('lining', 'l', 'Lining', rectShape({ x: 0, y: 100 }, 200, 95))),
    addFoldLine('outer', 'fold', { kind: 'path', path: line }),
  ].reduce((document, step) => step.apply(document), emptyDocument('doc'));
  const mm = [outerMm, liningMm];
  return {
    ...project,
    parts: project.parts.map((part, i) => ({
      ...part,
      ...(mm[i] === undefined ? {} : { leatherThicknessMm: mm[i] }),
      features: part.features.map((f) =>
        f.id === 'fold' && nesting !== undefined ? ({ ...f, nesting } as FoldLine) : f,
      ),
    })),
  };
}

const foldOf = (project: Project): FoldLine =>
  project.parts.flatMap((part) => part.features).find((f) => f.kind === 'fold-line')!;
const said = (project: Project) => allowanceText(foldAllowance(project, 'fold')!, i18n);
const round: FoldNesting = { layer: 'outer', otherPartId: 'lining', betweenMm: 0 };

describe('what a fold’s allowance says (9.1a)', () => {
  it('names the outer piece as the one to be longer, whichever piece the fold is on', () => {
    expect(said(wallet(1.2, 0.8, round))).toBe(
      'Allowance: 3.14 mm. Outer must be this much longer than Lining to fold round it and lie flat.',
    );
    expect(said(wallet(0.8, 1.2, { ...round, layer: 'inner' }))).toContain(
      'Lining must be this much longer than Outer',
    );
  });

  it('says the one thing it needs, naming a piece whose thickness is not said', () => {
    expect(said(wallet(1.2, 0.8))).toMatch(/^Choose the piece it folds with/);
    expect(said(wallet(1.2, undefined, round))).toContain('thickness on Lining to');
    expect(said(wallet(undefined, undefined, round))).toContain('thickness on Outer and Lining to');
    expect(said(wallet(1.2, 0.8, { ...round, otherPartId: 'x' }))).toContain('not in this project');
  });
});

describe('the piece a fold folds with (9.1a)', () => {
  const values = (project: Project) =>
    foldsWithChoices(project, foldOf(project), i18n).map((option) => option.value);

  it('is any piece but its own, or not said', () => {
    expect(values(wallet(1.2, 0.8))).toEqual([NOT_SAID, 'lining']);
  });

  it('is still listed once deleted, as gone', () => {
    expect(values(wallet(1.2, 0.8, { ...round, otherPartId: 'x' }))).toEqual([
      NOT_SAID,
      'x',
      'lining',
    ]);
  });

  const told = (project: Project, partId: string) => foldedWith(project, foldOf(project), partId);

  it('starts as the outer layer with nothing between, and keeps what was said when changed', () => {
    expect(told(wallet(), 'lining')).toEqual(round);
    const inside: FoldNesting = { layer: 'inner', otherPartId: 'x', betweenMm: 3 };
    expect(told(wallet(1, 1, inside), 'lining')).toEqual({ ...inside, otherPartId: 'lining' });
    expect(told(wallet(1, 1, round), NOT_SAID)).toBeUndefined();
  });

  it('starts agreeing with the other piece’s fold, so both name one piece as the longer', () => {
    for (const layer of ['outer', 'inner'] as const) {
      const project = addFoldLine('lining', 'liningFold', foldOf(wallet()).source).apply({
        project: wallet(1.2, 0.8, { layer, otherPartId: 'lining', betweenMm: 3 }),
      }).project;
      const liningFold = project.parts[1]!.features.find((f) => f.kind === 'fold-line')!;
      const nesting = foldedWith(project, liningFold, 'outer')!;
      expect(nesting.betweenMm).toBe(3);
      const both = {
        ...project,
        parts: project.parts.map((part) => ({
          ...part,
          features: part.features.map((f) =>
            f.id === liningFold.id ? { ...liningFold, nesting } : f,
          ),
        })),
      };
      expect(allowanceText(foldAllowance(both, liningFold.id)!, i18n)).toBe(said(both));
    }
  });
});

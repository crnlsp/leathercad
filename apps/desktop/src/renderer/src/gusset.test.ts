import {
  addPart,
  addSeam,
  addStitchHoles,
  addStitchLine,
  emptyDocument,
  fitGusset,
  rectShape,
  rectanglePart,
  setPartThickness,
  setSeamGusset,
  type Command,
} from '@leathercad/document';
import { gussetReading, type GussetJoint, type PartId, type Project } from '@leathercad/domain';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { fittedBy, gussetText } from './gusset.js';
import { chipSubject } from './outlineSizes.js';

const { t } = createI18n('en');

const stitched = (id: string, from: number, to: number): Command[] => [
  addStitchLine(id as PartId, `${id}-line`, `${id}-cut`, 3, {
    kind: 'between',
    fromAnchor: from,
    toAnchor: to,
  }),
  addStitchHoles(id as PartId, `${id}-holes`, `${id}-line`),
];

/** A front with 20 mm bottom corners, and a strip `lengthMm` long sewn round it. */
function bag(lengthMm: number, joint?: GussetJoint, ...then: Command[]): Project {
  const stretch = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
  return [
    addPart(
      rectanglePart('front' as PartId, 'front-cut', 'Front', {
        ...rectShape({ x: 0, y: 0 }, 160, 120),
        radii: { bottomLeft: 20, bottomRight: 20, topRight: 0, topLeft: 0 },
      } as ReturnType<typeof rectShape>),
    ),
    addPart(
      rectanglePart(
        'strip' as PartId,
        'strip-cut',
        'Gusset',
        rectShape({ x: 0, y: 200 }, lengthMm, 40),
      ),
    ),
    ...stitched('front', 2, 1),
    ...stitched('strip', 3, 0),
    addSeam({
      id: 'seam',
      a: { holeSetId: 'strip-holes', stretch },
      b: { holeSetId: 'front-holes', stretch },
    }),
    setSeamGusset('seam', { side: 'a', ...(joint === undefined ? {} : { joint }) }),
    ...then,
  ].reduce((document, step) => step.apply(document), emptyDocument('doc')).project;
}

const said = (project: Project) => {
  const seam = project.seams![0]!;
  return gussetText(gussetReading(project, seam)!, seam, t);
};
const THICK = setPartThickness('strip' as PartId, 1.6);

describe('what a seam says of its gusset (9.1c)', () => {
  it('gives the length each side needs and the difference, naming the piece to change', () => {
    expect(said(bag(360, 'round-panel', THICK))).toBe(
      'Gusset needs 385.35 mm along this seam and has 360.00 mm, so it is 25.35 mm too short. ' +
        'Front is 373.41 mm along its stitching.',
    );
    expect(said(bag(400, 'turned'))).toContain('so it is 26.59 mm too long');
    const right = 320 + 17 * Math.PI;
    expect(said(bag(right, 'turned'))).toContain('needs 373.41 mm along this seam, and is that');
    expect(said(bag(360, 'turned', fitGusset('seam')))).toContain('Gusset is fitted: 373.41 mm');
  });

  it('says the one thing it needs before it can', () => {
    expect(said(bag(360))).toBe('Choose how Gusset is sewn to Front to read the length it needs.');
    expect(said(bag(360, 'on-panel'))).toContain('Set the leather’s thickness on Gusset');
  });
});

describe('a fitted gusset’s own sizes (9.1c)', () => {
  const fitted = bag(360, 'turned', fitGusset('seam'));

  it('are the drawing’s, with how far the fit is from them', () => {
    expect(fittedBy(fitted, 'strip-cut')).toEqual({
      panel: 'Front',
      changeMm: expect.closeTo(17 * Math.PI - 40, 9),
    });
    expect(fittedBy(fitted, 'front-cut')).toBeNull();
    expect(fittedBy(bag(360, 'turned'), 'strip-cut')).toBeNull();
    // Thickness not said, the joint it was fitted by can no longer be read.
    const lost = setSeamGusset('seam', { side: 'a', joint: 'on-panel' }).apply({ project: fitted });
    expect(fittedBy(lost.project, 'strip-cut')).toEqual({ panel: 'Front', changeMm: null });
  });

  it('have no chips on the board, beside edges that are not that long', () => {
    const picked = { features: new Set(['strip-cut']), parts: new Set<PartId>() };
    expect(chipSubject(bag(360, 'turned'), picked)).not.toBeNull();
    expect(chipSubject(fitted, picked)).toBeNull();
  });
});

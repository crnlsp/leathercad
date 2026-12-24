import {
  DEFAULT_SETTINGS,
  evaluate,
  foldAllowance,
  type Part,
  type Project,
} from '@leathercad/domain';
import { PathOps, polyline, uniformRadii } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { exportDxf } from './dxf/writer.js';
import { EXPORT_PRESETS } from './presets.js';
import { buildExportScene, type ExportPart } from './scene.js';
import { exportSvg } from './svg/writer.js';

const shown = { visible: true, locked: false } as const;

/** 200 × 95 with 6 mm corners, folded in the middle and stitched 3.5 mm in all round. */
function piece(id: string, y: number, leatherThicknessMm: number): Part {
  return {
    id,
    name: id,
    quantity: 1,
    leatherThicknessMm,
    features: [
      {
        ...shown,
        id: `${id}-cut`,
        kind: 'cut-contour',
        role: 'outer',
        name: 'Outline',
        source: {
          kind: 'shape',
          shape: {
            type: 'rect',
            origin: { x: 0, y },
            width: 200,
            height: 95,
            radii: uniformRadii(6),
            rotation: 0,
          },
        },
      },
      {
        ...shown,
        id: `${id}-fold`,
        kind: 'fold-line',
        direction: 'valley',
        name: 'Fold',
        source: {
          kind: 'path',
          path: polyline(
            [
              { x: 100, y },
              { x: 100, y: y + 95 },
            ],
            false,
          ),
        },
      },
      {
        ...shown,
        id: `${id}-stitch`,
        kind: 'stitch-line',
        name: 'Stitch line',
        source: {
          kind: 'derived',
          sourceId: `${id}-cut`,
          op: { type: 'offset', distanceMm: 3.5, side: 'inward', run: { kind: 'whole' } },
        },
      },
    ],
  };
}

/** A shell round a lining, its outline as drawn or with its fold's allowance. */
function bifold(allowed: boolean): Project {
  const shell = piece('Shell', 0, 1.2);
  return {
    id: 'bifold',
    name: 'Bifold',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        ...shell,
        features: shell.features.map((feature) => {
          if (feature.kind === 'fold-line') {
            return {
              ...feature,
              nesting: { layer: 'outer', otherPartId: 'Lining', betweenMm: 0 },
            };
          }
          return allowed && feature.kind === 'cut-contour'
            ? { ...feature, foldAllowance: { foldId: 'Shell-fold', side: 'right' } }
            : feature;
        }),
      },
      piece('Lining', -110, 0.8),
    ],
  };
}

const sceneOf = (project: Project, roles?: Parameters<typeof buildExportScene>[2]) =>
  buildExportScene(evaluate(project), project.name, roles);

const allowanceMm = (): number => {
  const reading = foldAllowance(bifold(true), 'Shell-fold');
  if (reading?.kind !== 'reading') throw new Error('no reading');
  return reading.allowanceMm;
};

const cutWidth = (part: ExportPart): number => {
  const cut = part.paths.find((path) => path.role === 'cut');
  const box = PathOps.bbox(cut!.path)!;
  return box.maxX - box.minX;
};

describe('a fold’s allowance on paper (9.1b)', () => {
  it('prints and cuts the outer piece longer by the reading, and the inner as it was', () => {
    for (const roles of [undefined, EXPORT_PRESETS['laser-cut']]) {
      const [shell, lining] = sceneOf(bifold(true), roles).parts;
      const [drawnShell, drawnLining] = sceneOf(bifold(false), roles).parts;
      expect(cutWidth(shell!)).toBeCloseTo(cutWidth(drawnShell!) + allowanceMm(), 9);
      expect(lining).toEqual(drawnLining);
    }
  });

  it('is drawn again when the other piece’s leather changes, though the shell’s own does not', () => {
    // The ink of a part is kept by its features, which a thickness elsewhere leaves alone.
    const thin = bifold(true);
    const thick: Project = {
      ...thin,
      parts: thin.parts.map((part) =>
        part.id === 'Lining' ? { ...part, leatherThicknessMm: 2 } : part,
      ),
    };
    const before = cutWidth(sceneOf(thin).parts[0]!);
    expect(cutWidth(sceneOf(thick).parts[0]!)).toBeGreaterThan(before);
  });

  it('writes one closed outline to a cutter, with no join at the fold', () => {
    const cuts = sceneOf(bifold(true), EXPORT_PRESETS['laser-cut']).parts[0]!.paths;
    expect(cuts.filter((path) => path.role === 'cut')).toHaveLength(1);
    expect(cuts[0]!.path.closed).toBe(true);
    // Eight sides, as drawn: the strip is part of the straight edges it is between.
    expect(cuts[0]!.path.segments).toHaveLength(8);
    expect(exportDxf(sceneOf(bifold(true), EXPORT_PRESETS['laser-cut'])).text).not.toBe('');
  });

  it('writes the SVG of the allowed bifold as it always has (golden)', async () => {
    await expect(exportSvg(sceneOf(bifold(true))).text).toMatchFileSnapshot(
      '../__golden__/fold-allowance-bifold.svg',
    );
  });
});

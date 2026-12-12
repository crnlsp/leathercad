import { DEFAULT_SETTINGS, evaluate, type Project } from '@leathercad/domain';
import { PathOps, uniformRadii } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { exportDxf } from './dxf/writer.js';
import { pageSetupFor } from './paper.js';
import { buildExportScene, type ExportPath } from './scene.js';
import { planSheets } from './sheetPlan.js';
import { exportSvg } from './svg/writer.js';

/** A strap `width` × 30 mm, its grain at `grainDeg` when said. */
function strap(width: number, grainDeg?: number): Project {
  return {
    id: 'strap',
    name: 'Strap',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        id: 'part-strap',
        name: 'Strap',
        quantity: 1,
        ...(grainDeg === undefined ? {} : { grainDeg }),
        features: [
          {
            id: 'cut',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width,
                height: 30,
                radii: uniformRadii(4),
                rotation: 0,
              },
            },
          },
        ],
      },
    ],
  };
}

const sceneOf = (project: Project) => buildExportScene(evaluate(project), project.name);

/** The arrow's direction on paper, in degrees folded onto [0, 180): from tip to tip. */
function arrowDeg(paths: readonly ExportPath[]): number {
  const strokes = paths.filter((item) => item.role === 'mark');
  expect(strokes).toHaveLength(6);
  // Every stroke starts at one of the two tips (render's grainArrow).
  const from = PathOps.start(strokes[3]!.path)!;
  const to = PathOps.start(strokes[0]!.path)!;
  const deg = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return ((deg % 180) + 180) % 180;
}

const folded = (deg: number): number => ((deg % 180) + 180) % 180;
const apart = (a: number, b: number): number => {
  const off = Math.abs(folded(a) - folded(b));
  return Math.min(off, 180 - off);
};

describe('a piece’s grain on paper (9.22)', () => {
  it('points, in sheet space, along the piece’s turn on the sheet plus its grain', () => {
    fc.assert(
      fc.property(
        // Short enough to print as drawn on A4 portrait, or long enough that
        // only a quarter turn fits it on one sheet.
        fc.constantFrom(120, 260),
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        (width, grainDeg) => {
          const project = strap(width, grainDeg);
          const plan = planSheets(sceneOf(project), pageSetupFor(project.settings));
          const placement = plan.sheets.flatMap((sheet) => sheet.placements)[0]!;
          const turn = placement.turned ? 90 : 0;
          expect(apart(arrowDeg(placement.part.paths), turn + grainDeg)).toBeLessThan(1e-6);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('turns with a piece the sheet plan turns', () => {
    const project = strap(260, 0);
    const plan = planSheets(sceneOf(project), pageSetupFor(project.settings));
    expect(plan.parts.get('part-strap')?.turned).toBe(true);
  });

  it('is in the marking layer of the SVG and the DXF, and nowhere else changes', () => {
    const grained = sceneOf(strap(120, 0));
    const plain = sceneOf(strap(120));
    const notMarks = (paths: readonly ExportPath[]) => paths.filter((p) => p.role !== 'mark');
    expect(notMarks(grained.parts[0]!.paths)).toEqual(notMarks(plain.parts[0]!.paths));
    expect(plain.parts[0]!.paths.some((p) => p.role === 'mark')).toBe(false);

    const svg = exportSvg(grained).text;
    expect(svg).toContain('<g id="mark"');
    expect(exportSvg(plain).text).not.toContain('<g id="mark"');

    const onLayer = (dxf: string, layer: string) => {
      const lines = dxf.split('\r\n');
      return lines.filter((line, i) => line === layer && lines[i - 1]?.trim() === '8').length;
    };
    expect(onLayer(exportDxf(grained).text, 'mark')).toBeGreaterThan(0);
    expect(onLayer(exportDxf(plain).text, 'mark')).toBe(0);
    expect(onLayer(exportDxf(grained).text, 'cut')).toBe(onLayer(exportDxf(plain).text, 'cut'));
  });

  it('writes the SVG of a strap with its grain as it always has (golden)', async () => {
    await expect(exportSvg(sceneOf(strap(120, 0))).text).toMatchFileSnapshot(
      '../__golden__/grain-strap.svg',
    );
  });
});

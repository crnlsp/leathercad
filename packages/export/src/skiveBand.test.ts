import { DEFAULT_SETTINGS, evaluate, type Project } from '@leathercad/domain';
import { PathOps, uniformRadii } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { exportDxf } from './dxf/writer.js';
import { EXPORT_PRESETS } from './presets.js';
import { buildExportScene, type ExportPath } from './scene.js';
import { exportSvg } from './svg/writer.js';

/** A 100 × 60 panel, skived 8 mm in along one short side when `skived`. */
function panel(skived: boolean): Project {
  return {
    id: 'panel',
    name: 'Panel',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        id: 'part-panel',
        name: 'Panel',
        quantity: 1,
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
                width: 100,
                height: 60,
                radii: uniformRadii(0),
                rotation: 0,
              },
            },
          },
          ...(skived
            ? [
                {
                  id: 'skive',
                  kind: 'marking-line' as const,
                  purpose: 'skive' as const,
                  name: 'Skive',
                  visible: true,
                  locked: false,
                  source: {
                    kind: 'derived' as const,
                    sourceId: 'cut',
                    op: {
                      type: 'skive-band' as const,
                      widthMm: 8,
                      thicknessLeftMm: 0.6,
                      run: { kind: 'between' as const, fromAnchor: 0, toAnchor: 1 },
                    },
                  },
                },
              ]
            : []),
        ],
      },
    ],
  };
}

const sceneOf = (project: Project, roles?: Parameters<typeof buildExportScene>[2]) =>
  buildExportScene(evaluate(project), project.name, roles);

const marks = (paths: readonly ExportPath[]) => paths.filter((p) => p.role === 'mark');

describe('a skive band on paper (9.21)', () => {
  it('prints its inner edge and its hatching, every tick its width long, in the marking role', () => {
    const { paths } = sceneOf(panel(true)).parts[0]!;
    const [inner, ...ticks] = marks(paths);
    // 60 mm along the side, a tick at most 3 mm apart and one at each end.
    expect(PathOps.length(inner!.path)).toBeCloseTo(60, 9);
    expect(ticks).toHaveLength(21);
    for (const tick of ticks) expect(PathOps.length(tick.path)).toBeCloseTo(8, 9);
  });

  it('changes nothing else on the sheet', () => {
    const notMarks = (paths: readonly ExportPath[]) => paths.filter((p) => p.role !== 'mark');
    expect(notMarks(sceneOf(panel(true)).parts[0]!.paths)).toEqual(
      notMarks(sceneOf(panel(false)).parts[0]!.paths),
    );
  });

  it('is absent from a cutting export: never cut', () => {
    const cut = sceneOf(panel(true), EXPORT_PRESETS['laser-cut']);
    expect(cut).toEqual(sceneOf(panel(false), EXPORT_PRESETS['laser-cut']));
    expect(exportDxf(cut).text).toEqual(
      exportDxf(sceneOf(panel(false), EXPORT_PRESETS['laser-cut'])).text,
    );
  });

  it('is in the marking layer of the SVG and the DXF', () => {
    const onLayer = (dxf: string, layer: string) => {
      const lines = dxf.split('\r\n');
      return lines.filter((line, i) => line === layer && lines[i - 1]?.trim() === '8').length;
    };
    expect(exportSvg(sceneOf(panel(true))).text).toContain('<g id="mark"');
    expect(onLayer(exportDxf(sceneOf(panel(true))).text, 'mark')).toBeGreaterThan(0);
    expect(onLayer(exportDxf(sceneOf(panel(false))).text, 'mark')).toBe(0);
  });

  it('writes the SVG of a panel with one skive band as it always has (golden)', async () => {
    await expect(exportSvg(sceneOf(panel(true))).text).toMatchFileSnapshot(
      '../__golden__/skive-band-panel.svg',
    );
  });
});

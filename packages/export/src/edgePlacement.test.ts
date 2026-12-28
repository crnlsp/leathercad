import {
  DEFAULT_SETTINGS,
  evaluate,
  type CutContour,
  type HardwareHole,
  type Project,
} from '@leathercad/domain';
import { uniformRadii } from '@leathercad/geometry';
import { expect, it } from 'vitest';

import { exportDxf } from './dxf/writer.js';
import { EXPORT_PRESETS } from './presets.js';
import { buildExportScene } from './scene.js';

const base = { visible: true, locked: false } as const;

/** A 100 × 60 flap with one snap in it, wherever it says it is. */
function flap(source: HardwareHole['source']): Project {
  const outline: CutContour = {
    ...base,
    id: 'cut',
    name: 'Outline',
    kind: 'cut-contour',
    role: 'outer',
    source: {
      kind: 'shape',
      shape: {
        type: 'rect',
        origin: { x: 0, y: 0 },
        width: 100,
        height: 60,
        radii: uniformRadii(6),
        rotation: 0,
      },
    },
  };
  const snap: HardwareHole = {
    ...base,
    id: 'snap',
    name: 'Snap 4 mm',
    kind: 'hardware-hole',
    hardwareType: 'snap',
    source,
  };
  return {
    id: 'p',
    name: 'Flap',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'flap', name: 'Flap', quantity: 1, features: [outline, snap] }],
  };
}

it('a hole placed from an edge is printed and cut as a free one at the same place (9.24a)', () => {
  const placed = flap({
    kind: 'derived',
    sourceId: 'cut',
    op: {
      type: 'from-edge',
      radiusMm: 2,
      edge: 0,
      insetMm: 12,
      along: { from: 'middle', offsetMm: 0 },
    },
  });
  const free = flap({
    kind: 'shape',
    shape: { type: 'circle', centre: { x: 88, y: 30 }, radius: 2 },
  });
  const sceneOf = (project: Project, preset: keyof typeof EXPORT_PRESETS) =>
    buildExportScene(evaluate(project), project.name, EXPORT_PRESETS[preset]);
  expect(sceneOf(placed, 'template-print')).toEqual(sceneOf(free, 'template-print'));
  expect(exportDxf(sceneOf(placed, 'laser-cut')).text).toBe(
    exportDxf(sceneOf(free, 'laser-cut')).text,
  );
});

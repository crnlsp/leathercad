import { DEFAULT_SETTINGS, type Feature, type Project } from '@leathercad/domain';
import { PathOps, uniformRadii } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { edgeLight } from './edgeLight.js';

/** A 100 × 60 panel from the origin. */
function panel(radius = 0): Project {
  const outline: Feature = {
    id: 'outline',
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
        radii: uniformRadii(radius),
        rotation: 0,
      },
    },
  };
  return {
    id: 'p',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part-1', name: 'Panel', quantity: 1, features: [outline] }],
  };
}

function lit(project: Project, edge: number, featureId = 'outline') {
  const [item] = edgeLight(project, { featureId, edge }).items;
  return item?.kind === 'path' ? { ...item, box: PathOps.bbox(item.path) } : null;
}

describe('an edge lit on the board (9.24b)', () => {
  it('is the whole of that edge and nothing else, the last one round to the first corner', () => {
    expect(lit(panel(), 0)?.box).toEqual({ minX: 100, maxX: 100, minY: 0, maxY: 60 });
    expect(lit(panel(), 1)?.box).toEqual({ minX: 0, maxX: 100, minY: 60, maxY: 60 });
    expect(lit(panel(), 2)?.box).toEqual({ minX: 0, maxX: 0, minY: 0, maxY: 60 });
    expect(lit(panel(), 3)?.box).toEqual({ minX: 0, maxX: 100, minY: 0, maxY: 0 });
  });

  it('runs into its roundings, as far as the middle of each corner', () => {
    const { box, path } = lit(panel(10), 1)!;
    expect(path.segments.map(({ kind }) => kind)).toEqual(['arc', 'line', 'arc']);
    const cut = 10 * (1 - Math.SQRT1_2);
    expect(box?.minX).toBeCloseTo(cut, 9);
    expect(box?.maxX).toBeCloseTo(100 - cut, 9);
  });

  it('is nothing where there is no such edge, or no such outline', () => {
    expect(lit(panel(), 4)).toBeNull();
    expect(lit(panel(), 0, 'gone')).toBeNull();
  });
});

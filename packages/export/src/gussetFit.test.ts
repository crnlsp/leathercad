import {
  DEFAULT_SETTINGS,
  evaluate,
  gussetReading,
  type Part,
  type Project,
  type SeamGusset,
} from '@leathercad/domain';
import { PathOps, uniformRadii, type CornerRadii } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { exportDxf } from './dxf/writer.js';
import { EXPORT_PRESETS } from './presets.js';
import { buildExportScene, type ExportPart } from './scene.js';
import { exportSvg } from './svg/writer.js';

const shown = { visible: true, locked: false } as const;

/** A rectangle stitched 3 mm in from one of its corners to another, with a mark every 5 holes. */
function piece(
  id: string,
  y: number,
  [width, height]: readonly [number, number],
  radii: CornerRadii,
  [fromAnchor, toAnchor]: readonly [number, number],
  leatherThicknessMm: number,
): Part {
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
          shape: { type: 'rect', origin: { x: 0, y }, width, height, radii, rotation: 0 },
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
          op: {
            type: 'offset',
            distanceMm: 3,
            side: 'inward',
            run: { kind: 'between', fromAnchor, toAnchor },
          },
        },
      },
      {
        ...shown,
        id: `${id}-holes`,
        kind: 'stitch-hole-set',
        name: 'Stitch holes',
        source: {
          kind: 'derived',
          sourceId: `${id}-stitch`,
          op: { type: 'stitch-holes', pitchMm: 4, mode: 'fit-whole', corners: 'continuous' },
        },
      },
    ],
  };
}

/** A front with rounded bottom corners and the strip that runs round it. */
function bag(fit: SeamGusset['fit'], frontMm = 2): Project {
  const stretch = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
  return {
    id: 'bag',
    name: 'Bag',
    settings: DEFAULT_SETTINGS,
    parts: [
      piece(
        'Front',
        0,
        [160, 120],
        { bottomLeft: 20, bottomRight: 20, topRight: 0, topLeft: 0 },
        [2, 1],
        frontMm,
      ),
      piece('Gusset', -60, [360, 40], uniformRadii(0), [3, 0], 1.6),
    ],
    seams: [
      {
        id: 'seam',
        a: { holeSetId: 'Gusset-holes', stretch },
        b: { holeSetId: 'Front-holes', stretch },
        marks: { kind: 'every', n: 10 },
        gusset: { side: 'a', joint: 'round-panel', ...(fit === undefined ? {} : { fit }) },
      },
    ],
  };
}

const sceneOf = (project: Project, roles?: Parameters<typeof buildExportScene>[2]) =>
  buildExportScene(evaluate(project), project.name, roles);

const cutWidth = (part: ExportPart): number => {
  const box = PathOps.bbox(part.paths.find((path) => path.role === 'cut')!.path)!;
  return box.maxX - box.minX;
};

describe('a fitted gusset on paper (9.1c)', () => {
  it('prints and cuts the strip as long as its seam needs, and the panel as it was', () => {
    const drawn = bag(undefined);
    const reading = gussetReading(drawn, drawn.seams![0]!);
    if (reading?.kind !== 'reading') throw new Error('no reading');
    for (const roles of [undefined, EXPORT_PRESETS['laser-cut']]) {
      const [front, gusset] = sceneOf(bag('end'), roles).parts;
      const [drawnFront, drawnGusset] = sceneOf(drawn, roles).parts;
      expect(cutWidth(gusset!)).toBeCloseTo(cutWidth(drawnGusset!) + reading.differenceMm, 9);
      // The hand figure of docs/geometry.md §9b, the strip being drawn edge to edge.
      expect(cutWidth(gusset!)).toBeCloseTo(320 + 20.8 * Math.PI, 9);
      expect(front!.paths.filter((p) => p.role === 'cut')).toEqual(
        drawnFront!.paths.filter((p) => p.role === 'cut'),
      );
    }
  });

  it('is drawn again when the panel changes, though nothing on the gusset does', () => {
    // The ink of a part is kept by its features, which a panel elsewhere leaves alone.
    const before = bag('end');
    const width = cutWidth(sceneOf(before).parts[1]!);
    const front = before.parts[0]!;
    const [cut, ...rest] = front.features;
    const wider = {
      ...before,
      parts: [
        {
          ...front,
          features: [
            {
              ...cut!,
              source: {
                kind: 'shape',
                shape: { ...(cut!.source as { shape: object }).shape, width: 170 },
              },
            },
            ...rest,
          ],
        },
        before.parts[1]!,
      ],
    } as Project;
    expect(cutWidth(sceneOf(wider).parts[1]!)).toBeCloseTo(width + 10, 9);
  });

  it('writes one closed outline to a cutter, with no join where it was made longer', () => {
    const scene = sceneOf(bag('end'), EXPORT_PRESETS['laser-cut']);
    const cuts = scene.parts[1]!.paths.filter((path) => path.role === 'cut');
    expect(cuts).toHaveLength(1);
    expect(cuts[0]!.path.closed).toBe(true);
    expect(cuts[0]!.path.segments).toHaveLength(4);
    expect(exportDxf(scene).text).not.toBe('');
  });

  it('writes the SVG of the fitted bag as it always has (golden)', async () => {
    await expect(exportSvg(sceneOf(bag('end'))).text).toMatchFileSnapshot(
      '../__golden__/gusset-fit-bag.svg',
    );
  });
});

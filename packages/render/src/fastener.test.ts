import {
  DEFAULT_SETTINGS,
  evaluate,
  type Fastener,
  type Feature,
  type Project,
} from '@leathercad/domain';
import { PathOps, Shapes } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { buildDisplayList } from './buildDisplayList.js';
import { ROLE_STROKES, type DisplayItem } from './displayList.js';
import { CANVAS, FASTENER_LINE } from './theme/index.js';

const LINE_24: Fastener = { name: 'Line 24 snap', widthMm: 14.3 };
const base = { visible: true, locked: false } as const;

/** A snap at (20, 30), its mirror about x = 50, and five holes along y = 5. */
function flap(snap: { fastener?: Fastener; visible?: boolean }, row?: Fastener): Project {
  const features: Feature[] = [
    {
      ...base,
      id: 'cut',
      name: 'Outline',
      kind: 'cut-contour',
      role: 'outer',
      source: { kind: 'path', path: Shapes.rect({ x: 0, y: 0 }, 100, 60) },
    },
    {
      ...base,
      id: 'snap',
      name: 'Snap',
      kind: 'hardware-hole',
      hardwareType: 'snap',
      source: { kind: 'shape', shape: { type: 'circle', centre: { x: 20, y: 30 }, radius: 2 } },
      ...snap,
    },
    {
      ...base,
      id: 'pair',
      name: 'Snap mirrored',
      kind: 'hardware-hole',
      hardwareType: 'snap',
      source: {
        kind: 'derived',
        sourceId: 'snap',
        op: {
          type: 'mirror',
          axis: { kind: 'line', origin: { x: 50, y: 0 }, angleRad: Math.PI / 2 },
          glideMm: 0,
        },
      },
    },
    {
      ...base,
      id: 'mark',
      name: 'Marking',
      kind: 'marking-line',
      purpose: 'other',
      source: {
        kind: 'path',
        path: PathOps.polyline(
          [
            { x: 0, y: 5 },
            { x: 100, y: 5 },
          ],
          false,
        ),
      },
    },
    {
      ...base,
      id: 'row',
      name: 'Row of holes',
      kind: 'hole-row',
      source: {
        kind: 'derived',
        sourceId: 'mark',
        op: { type: 'hole-row', pitchMm: 25, radiusMm: 1.5 },
      },
      ...(row === undefined ? {} : { fastener: row }),
    },
  ];
  return {
    id: 'p',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part', name: 'Flap', quantity: 1, features }],
  };
}

const drawn = (project: Project, pxPerMm: number = CANVAS.bands.workingPxPerMm) =>
  buildDisplayList(evaluate(project), { pxPerMm }).items;

/** Circles in the hardware role this wide, by where they are. */
function circles(items: readonly DisplayItem[], widthMm: number) {
  return items.flatMap((item) => {
    if (item.kind !== 'path' || item.role !== 'hardware') return [];
    const box = PathOps.bbox(item.path)!;
    return Math.abs(box.maxX - box.minX - widthMm) < 1e-9
      ? [{ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, item }]
      : [];
  });
}

describe('how wide hardware is, on the board (9.3a)', () => {
  it('is a circle at its true size round its hole, at every zoom', () => {
    for (const zoom of [CANVAS.bands.overviewBelowPxPerMm / 4, 1, 3.78, 40]) {
      const items = drawn(flap({ fastener: LINE_24 }), zoom);
      const caps = circles(items, 14.3);
      expect(caps, String(zoom)).toMatchObject([
        { x: expect.closeTo(20, 9), y: expect.closeTo(30, 9) },
        // The mirrored hole reads its original's.
        { x: expect.closeTo(80, 9), y: expect.closeTo(30, 9) },
      ]);
      // Beside the holes, which are what they were.
      expect(circles(items, 4)).toHaveLength(2);
    }
  });

  it('is a thin, solid line in the hardware role’s colour, thinner than the hole’s', () => {
    const [cap] = circles(drawn(flap({ fastener: LINE_24 })), 14.3);
    expect(cap!.item).toMatchObject({
      stroke: { colour: ROLE_STROKES.hardware.colour, widthPx: FASTENER_LINE.widthPx, dashMm: [] },
    });
    expect(FASTENER_LINE.widthPx).toBeLessThan(ROLE_STROKES.hardware.widthPx);
  });

  it('is round every hole of a row', () => {
    const caps = circles(drawn(flap({}, { name: 'Rivet 9 mm', widthMm: 9 })), 9);
    expect(caps.map(({ x }) => x)).toEqual([0, 25, 50, 75, 100].map((x) => expect.closeTo(x, 9)));
  });

  it('adds nothing where no hardware is said, or its hole is hidden', () => {
    expect(circles(drawn(flap({})), 14.3)).toEqual([]);
    // The pair is shown, and still reads the hidden one's.
    expect(circles(drawn(flap({ fastener: LINE_24, visible: false })), 14.3)).toHaveLength(1);
  });

  it('changes nothing else on the board', () => {
    const caps = new Set(circles(drawn(flap({ fastener: LINE_24 })), 14.3).map(({ item }) => item));
    const with_ = drawn(flap({ fastener: LINE_24 }));
    expect(with_.length - caps.size).toBe(drawn(flap({})).length);
  });
});

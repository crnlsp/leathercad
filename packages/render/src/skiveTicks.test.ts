import { DEFAULT_SETTINGS, evaluate, resolvedFeatures, type Project } from '@leathercad/domain';
import { PathOps, uniformRadii } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { buildDisplayList } from './buildDisplayList.js';
import { skiveTicks } from './skiveTicks.js';
import { SKIVE_HATCH } from './theme/index.js';

/** A 100 × 60 panel skived 8 mm in all round (9.21). */
const panel: Project = {
  id: 'panel',
  name: 'Panel',
  settings: DEFAULT_SETTINGS,
  parts: [
    {
      id: 'part',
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
        {
          id: 'skive',
          kind: 'marking-line',
          purpose: 'skive',
          name: 'Skive',
          visible: true,
          locked: false,
          source: {
            kind: 'derived',
            sourceId: 'cut',
            op: { type: 'skive-band', widthMm: 8, thicknessLeftMm: 0.6, run: { kind: 'whole' } },
          },
        },
      ],
    },
  ],
};

describe('a skive band on the board (9.21)', () => {
  const resolved = evaluate(panel);
  const band = [...resolvedFeatures(resolved)].find((entry) => entry.feature.id === 'skive');

  it('is hatched round its whole run, at most the theme’s step apart', () => {
    if (band === undefined || !band.ok) throw new Error('the band did not resolve');
    // The inner edge is 2 × (84 + 44) = 256 mm round.
    expect(skiveTicks(band, resolved.parts[0]!)).toHaveLength(Math.ceil(256 / SKIVE_HATCH.stepMm));
  });

  it('draws its inner edge and every tick in the marking role, as it prints', () => {
    if (band === undefined || !band.ok) throw new Error('the band did not resolve');
    const marks = buildDisplayList(resolved).items.filter(
      (item) => item.kind === 'path' && item.role === 'mark',
    );
    expect(marks).toHaveLength(1 + skiveTicks(band, resolved.parts[0]!).length);
  });

  it('hatches nothing else', () => {
    const outline = [...resolvedFeatures(resolved)].find((entry) => entry.feature.id === 'cut');
    if (outline === undefined || !outline.ok) throw new Error('the outline did not resolve');
    expect(skiveTicks(outline, resolved.parts[0]!)).toEqual([]);
    expect(PathOps.length(outline.path)).toBeCloseTo(320, 9);
  });

  it('is not hatched where the piece is cut away or punched (9.31)', () => {
    const [part] = panel.parts;
    const base = { visible: true, locked: false };
    const holed = evaluate({
      ...panel,
      parts: [
        {
          ...part!,
          features: [
            ...part!.features,
            {
              ...base,
              id: 'slot',
              kind: 'cut-contour',
              role: 'inner',
              name: 'Slot',
              source: {
                kind: 'shape',
                shape: { type: 'circle', centre: { x: 30, y: 4 }, radius: 3 },
              },
            },
            {
              ...base,
              id: 'rivet',
              kind: 'hardware-hole',
              hardwareType: 'rivet',
              name: 'Rivet',
              source: {
                kind: 'shape',
                shape: { type: 'circle', centre: { x: 70, y: 4 }, radius: 3 },
              },
            },
          ],
        },
      ],
    });
    const found = [...resolvedFeatures(holed)].find((entry) => entry.feature.id === 'skive');
    if (found === undefined || !found.ok) throw new Error('the band did not resolve');
    const near = (x: number) =>
      skiveTicks(found, holed.parts[0]!).map((tick) => PathOps.distanceToPath(tick, { x, y: 4 }));
    for (const x of [30, 70]) expect(Math.min(...near(x))).toBeGreaterThan(3 - 1e-9);
    // Each leaves 1 mm of band on both sides, where the hatching goes on.
    expect(skiveTicks(found, holed.parts[0]!).length).toBeGreaterThan(
      skiveTicks(found, resolved.parts[0]!).length,
    );
  });
});

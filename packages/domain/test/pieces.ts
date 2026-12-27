import { uniformRadii, type Path } from '@leathercad/geometry';

import { evaluate, type ResolvedFeature } from '../src/evaluate.js';
import {
  DEFAULT_SETTINGS,
  type CutContour,
  type Feature,
  type FeatureId,
  type Project,
} from '../src/feature.js';

/**
 * The piece most domain tests are about: a rectangle, `cut-1`; the stitch line
 * inset from it, `stitch-1`; and the holes along that, `holes-1`. A test that
 * needs one with a difference of its own spreads over these, so what is written
 * in the test is the difference.
 */

/** What every feature carries, whatever it is. */
export const base = (id: string, name: string) => ({ id, name, visible: true, locked: false });

/** A project of one piece, `part-1`. */
export function project(...features: Feature[]): Project {
  return {
    id: 'p',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part-1', name: 'Panel', quantity: 1, features }],
  };
}

/** A project of several pieces, `part-0` on, each given by its features. */
export function projectOf(...parts: Feature[][]): Project {
  return {
    id: 'proj',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: parts.map((features, i) => ({
      id: `part-${i}`,
      name: `Part ${i}`,
      quantity: 1,
      features,
    })),
  };
}

/** `cut-1`: a rectangle with a corner at the origin. */
export function rectOutline(width: number, height: number, radius = 0): CutContour {
  return {
    ...base('cut-1', 'Outline'),
    kind: 'cut-contour',
    role: 'outer',
    source: {
      kind: 'shape',
      shape: {
        type: 'rect',
        origin: { x: 0, y: 0 },
        width,
        height,
        radii: uniformRadii(radius),
        rotation: 0,
      },
    },
  };
}

/** `stitch-1`: a stitch line all the way round, inset from an outline. */
export function insetStitch(distanceMm = 3.5, sourceId: FeatureId = 'cut-1'): Feature {
  return {
    ...base('stitch-1', 'Stitch line'),
    kind: 'stitch-line',
    source: {
      kind: 'derived',
      sourceId,
      op: { type: 'offset', distanceMm, side: 'inward', run: { kind: 'whole' } },
    },
  };
}

/** `holes-1`: holes along a stitch line. */
export function holeSet(sourceId: FeatureId = 'stitch-1', pitchMm = 3.85): Feature {
  return {
    ...base('holes-1', 'Stitch holes'),
    kind: 'stitch-hole-set',
    source: {
      kind: 'derived',
      sourceId,
      op: { type: 'stitch-holes', pitchMm, mode: 'fit-whole', corners: 'continuous' },
    },
  };
}

/** `hw-1`: a rivet hole far off any piece here. */
export const strayHole = (): Feature => ({
  ...base('hw-1', 'Rivet'),
  kind: 'hardware-hole',
  hardwareType: 'rivet',
  source: { kind: 'shape', shape: { type: 'circle', centre: { x: 400, y: 300 }, radius: 2 } },
});

/** One feature of a project, evaluated: whether it resolved, and to what. */
export function entryOf(project: Project, id: FeatureId): ResolvedFeature {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((e) => e.feature.id === id);
  if (entry === undefined) throw new Error(`the project has no feature ${id}`);
  return entry;
}

/** What a feature draws. One that does not resolve fails here, saying why. */
export function pathOf(project: Project, id: FeatureId): Path {
  const entry = entryOf(project, id);
  if (!entry.ok) throw new Error(`${id} did not resolve: ${JSON.stringify(entry.problem)}`);
  return entry.path;
}

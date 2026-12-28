import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  addPart,
  addSeam,
  addStitchHoles,
  addStitchLine,
  emptyDocument,
  fitGusset,
  mirrorFeatures,
  rectShape,
  rectanglePart,
  setDerivation,
  setPartThickness,
  setSeamGusset,
  type Command,
} from '@leathercad/document';
import type { Feature, Project } from '@leathercad/domain';
import { loadProject } from '@leathercad/persist';

/** The sample wallet, as Help opens it: Outer, Lining, and a Card pocket cut twice. */
export function sample(...commands: Command[]): Project {
  return commands.reduce((document, command) => command.apply(document), {
    project: fixture('bifold-wallet'),
  }).project;
}

/**
 * A strip fitted to the back of a bag, 300 mm made 352.93, and sewn to corners of it that only
 * show while the front it mirrors is there: two roundings of 60 use up its 120 mm side.
 */
export function bagWithMirroredBack(): Project {
  const front = {
    ...rectShape({ x: 0, y: 0 }, 160, 120),
    radii: { bottomLeft: 20, bottomRight: 60, topRight: 60, topLeft: 0 },
  };
  const commands = [
    addPart(rectanglePart('front', 'front-cut', 'Front', front as ReturnType<typeof rectShape>)),
    mirrorFeatures(
      ['front-cut'],
      ['back-cut'],
      { origin: { x: 200, y: 0 }, angleRad: Math.PI / 2 },
      ['back'],
    ),
    addStitchLine('back', 'back-line', 'back-cut', 3),
    addStitchHoles('back', 'back-holes', 'back-line'),
    setPartThickness('back', 2),
    addPart(rectanglePart('strip', 'strip-cut', 'Gusset', rectShape({ x: 0, y: 200 }, 300, 40))),
    addStitchLine('strip', 'strip-line', 'strip-cut', 3),
    setDerivation('strip-line', {
      type: 'offset',
      distanceMm: 3,
      side: 'inward',
      run: { kind: 'between', fromAnchor: 3, toAnchor: 0 },
    }),
    addStitchHoles('strip', 'strip-holes', 'strip-line'),
    setPartThickness('strip', 1.6),
    addSeam({
      id: 'seam',
      a: {
        holeSetId: 'strip-holes',
        stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
      },
      b: { holeSetId: 'back-holes', stretch: { kind: 'between', fromAnchor: 2, toAnchor: 1 } },
    }),
    setSeamGusset('seam', { side: 'a', joint: 'round-panel' }),
    fitGusset('seam'),
  ];
  return commands.reduce((document, command) => command.apply(document), emptyDocument('bag'))
    .project;
}

/** A feature that has to be there. */
export function feature(project: Project, id: string): Feature {
  const found = project.parts.flatMap((part) => part.features).find((f) => f.id === id);
  if (found === undefined) throw new Error(`No feature ${id}.`);
  return found;
}

/** A project kept in `fixtures/projects/`. */
export function fixture(name: string): Project {
  const file = resolve(import.meta.dirname, `../../../../../fixtures/projects/${name}.lcp`);
  return loadProject(new Uint8Array(readFileSync(file))).project;
}

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { setFeatureVisible, setFoldHardware, translateFeatures } from '@leathercad/document';
import { evaluate, productionSummary, type Project } from '@leathercad/domain';
import { loadProject } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import { leatherWidthAt, sayingOfRing } from './foldRing.js';

const D_RING = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };

describe('saying what a fold goes round (9.39)', () => {
  it('waits for a name and both sizes, in whatever order they are typed', () => {
    const { name, insideMm, thicknessMm } = D_RING;
    const first = sayingOfRing({}, { name });
    expect(first).toEqual({ said: { name }, whole: null });
    const second = sayingOfRing(first.said, { thicknessMm });
    expect(second).toEqual({ said: { name, thicknessMm }, whole: null });
    expect(sayingOfRing(second.said, { insideMm }).whole).toEqual(D_RING);
  });

  it('changes one thing of a whole, keeping what else a file has in it', () => {
    const newer = { ...D_RING, finish: 'brass' };
    expect(sayingOfRing(newer, { insideMm: 30 }).whole).toEqual({ ...newer, insideMm: 30 });
  });
});

describe('the leather’s width where a kept project folds', () => {
  const kept = (id: string): Project => {
    const file = resolve(import.meta.dirname, `../../../../../fixtures/projects/${id}.lcp`);
    return loadProject(new Uint8Array(readFileSync(file))).project;
  };

  it('is the bag’s ring tab, the belt across its slot, and the watch strap folded either side of one', () => {
    expect(leatherWidthAt(kept('bag'), 'tab-fold')).toBeCloseTo(24, 9);
    expect(leatherWidthAt(kept('belt'), 'strap-fold')).toBeCloseTo(38, 9);
    expect(leatherWidthAt(kept('watch-strap'), 'buckle-end-fold-lower')).toBeCloseTo(16, 9);
  });

  it('is not read of a fold moved off its piece, nor of what is no fold', () => {
    const bag = kept('bag');
    const off = translateFeatures(['tab-fold'], { x: 0, y: 400 }).apply({ project: bag });
    expect(leatherWidthAt(off.project, 'tab-fold')).toBeNull();
    expect(leatherWidthAt(bag, 'gone')).toBeNull();
  });

  it('the bag’s ring tab, cut twice, needs two', () => {
    const bag = kept('bag');
    const folds = bag.parts.flatMap((part) =>
      part.features.filter((f) => f.kind === 'fold-line' && f.name === 'Fold round the ring'),
    );
    const said = folds.reduce(
      (document, fold) => setFoldHardware(fold.id, D_RING).apply(document),
      { project: bag },
    );
    const rings = (project: Project) =>
      productionSummary(evaluate(project)).hardware.filter((line) => 'insideMm' in line);
    expect(rings(bag)).toEqual([]);
    expect(rings(said.project)).toEqual([{ ...D_RING, holes: 0, pieces: 2 }]);
    const hidden = setFeatureVisible([folds[0]!.id], false).apply(said);
    expect(rings(hidden.project)).toEqual([]);
  });
});

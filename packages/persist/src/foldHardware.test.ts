import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { foldRings, type Feature, type FoldHardware, type Project } from '@leathercad/domain';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  InvalidProjectFileError,
  loadProject,
  readManifest,
  saveProject,
  writeUnchecked,
} from './lcp.js';
import { CURRENT_FORMAT_VERSION } from './migrations/index.js';
// Frozen verbatim from leathercad-v1.6.0:packages/persist/src/schema.ts.
import { ProjectSchema as ReleasedSchema } from './test/schema-v1.6.0.js';

const options = { applicationVersion: '1.9.0', now: () => new Date('2026-12-28T00:00:00.000Z') };
const D_RING: FoldHardware = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };

const fixture = resolve(import.meta.dirname, '../../../fixtures/projects/key-fob.lcp');
const FOB = loadProject(readFileSync(fixture)).project;

/** The key fob, its strap's fold saying this of what it goes round. */
const withRing = (holds: unknown): Project => ({
  ...FOB,
  parts: FOB.parts.map((part) => ({
    ...part,
    features: part.features.map((feature) =>
      feature.id === 'strap-fold' ? ({ ...feature, holds } as Feature) : feature,
    ),
  })),
});

const documentOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['document.json']!);

describe('the ring or buckle a fold goes round, kept as metadata (9.39)', () => {
  it('round-trips byte for byte, a field it does not know in it too, at the format there was', () => {
    for (const holds of [D_RING, { ...D_RING, finish: 'brass' }]) {
      const project = withRing(holds);
      const bytes = saveProject(project, options);
      const loaded = loadProject(bytes).project;
      expect(loaded).toEqual(project);
      expect(saveProject(loaded, options)).toEqual(bytes);
      // It says nothing of what is drawn, cut or printed, so it bumped nothing (§4.5 rule 3).
      expect(readManifest(bytes).formatVersion).toBe(CURRENT_FORMAT_VERSION);
      const fold = loaded.parts.flatMap((p) => p.features).find((f) => f.id === 'strap-fold')!;
      expect(foldRings(loaded)(fold)).toEqual(holds);
    }
  });

  it('survives open, edit and save in a build that has never heard of it', () => {
    const old = ReleasedSchema.parse(
      JSON.parse(documentOf(saveProject(withRing(D_RING), options))),
    );
    const edited = { ...old, name: 'Edited in 1.6' } as Project;
    expect(loadProject(saveProject(edited, options)).project).toEqual({
      ...withRing(D_RING),
      name: 'Edited in 1.6',
    });
  });

  it.each([
    [{ ...D_RING, name: '' }, /name/],
    [{ ...D_RING, name: ' \u0007\u202e' }, /name/],
    [{ insideMm: 25, thicknessMm: 4 }, /name/],
    [{ ...D_RING, insideMm: 0 }, /insideMm/],
    [{ ...D_RING, insideMm: 0.000_01 }, /insideMm/],
    [{ ...D_RING, insideMm: 100_001 }, /insideMm/],
    [{ name: 'D-ring', thicknessMm: 4 }, /insideMm/],
    [{ ...D_RING, thicknessMm: -4 }, /thicknessMm/],
    [{ name: 'D-ring', insideMm: 25 }, /thicknessMm/],
    ['D-ring', /holds/],
  ])('refuses %j, on save and on open', (bad, where) => {
    expect(() => saveProject(withRing(bad), options)).toThrow(where);
    const bytes = writeUnchecked(withRing(bad), options);
    expect(() => loadProject(bytes)).toThrow(InvalidProjectFileError);
    expect(() => loadProject(bytes)).toThrow(where);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { type Fastener, type Feature, type Project } from '@leathercad/domain';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  InvalidProjectFileError,
  loadProject,
  readManifest,
  saveProject,
  writeUnchecked,
} from './lcp.js';
import { fixtureProjectV20 } from './makeFixture.js';
import { CURRENT_FORMAT_VERSION } from './migrations/index.js';
// Frozen verbatim from leathercad-v1.6.0:packages/persist/src/schema.ts.
import { ProjectSchema as ReleasedSchema } from './test/schema-v1.6.0.js';

const options = { applicationVersion: '1.9.0', now: () => new Date('2026-12-25T00:00:00.000Z') };

type Kind = 'hardware-hole' | 'hole-row';
const KINDS = ['hardware-hole', 'hole-row'] as const;

/** The v20 fixture, its hardware hole or its row of holes for this hardware. */
function withFastener(kind: Kind, fastener: unknown, own: object = {}): Project {
  const project = fixtureProjectV20();
  return {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      features: part.features.map((feature) =>
        feature.kind === kind ? ({ ...feature, ...own, fastener } as Feature) : feature,
      ),
    })),
  };
}

const LINE_24: Fastener = { name: 'Line 24 snap', widthMm: 14.3 };

describe('a hole that knows its hardware, format 21 (9.3a)', () => {
  it.each(KINDS)('keeps it on a %s, and a field it does not know in it, byte for byte', (kind) => {
    for (const fastener of [LINE_24, { ...LINE_24, zPostMm: 6 }]) {
      const project = withFastener(kind, fastener);
      const bytes = saveProject(project, options);
      const loaded = loadProject(bytes);
      expect(loaded.project).toEqual(project);
      expect(saveProject(loaded.project, options)).toEqual(bytes);
      expect(readManifest(bytes).formatVersion).toBeGreaterThan(20);
      const raw = strFromU8(unzipSync(bytes)['document.json']!);
      expect(raw.match(/"fastener"/g)).toHaveLength(1);
    }
  });

  it('keeps a hole for a stud', () => {
    const project = withFastener('hardware-hole', LINE_24, { hardwareType: 'stud' });
    expect(loadProject(saveProject(project, options)).project).toEqual(project);
  });

  it.each(KINDS)(
    'refuses a %s’s hardware with no name or no width, on save and on open',
    (kind) => {
      for (const [bad, where] of [
        [{ name: '', widthMm: 9 }, /name/],
        [{ name: ' ', widthMm: 9 }, /name/],
        [{ name: '\u0007\u202e', widthMm: 9 }, /name/],
        [{ widthMm: 9 }, /name/],
        [{ name: 'Rivet', widthMm: 0 }, /widthMm/],
        // Nothing once stored to the quantum, and past the coordinate limit.
        [{ name: 'Rivet', widthMm: 0.000_01 }, /widthMm/],
        [{ name: 'Rivet', widthMm: 100_001 }, /widthMm/],
        [{ name: 'Rivet' }, /widthMm/],
        ['Rivet', /fastener/],
      ] as const) {
        expect(() => saveProject(withFastener(kind, bad), options)).toThrow(where);
        const bytes = writeUnchecked(withFastener(kind, bad), options);
        expect(() => loadProject(bytes)).toThrow(InvalidProjectFileError);
        expect(() => loadProject(bytes)).toThrow(where);
      }
    },
  );
});

describe('a hole counted with another, kept as metadata (9.38)', () => {
  const ticked = (value: unknown = true) =>
    withFastener('hardware-hole', LINE_24, { countedElsewhere: value });
  const documentOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['document.json']!);

  it('round-trips byte for byte, at the format version there was', () => {
    const bytes = saveProject(ticked(), options);
    const loaded = loadProject(bytes).project;
    expect(loaded).toEqual(ticked());
    expect(saveProject(loaded, options)).toEqual(bytes);
    // It says nothing of what is drawn, cut or printed, so it bumped nothing (§4.5 rule 3).
    expect(readManifest(bytes).formatVersion).toBe(CURRENT_FORMAT_VERSION);
    expect(documentOf(bytes).match(/"countedElsewhere": ?true/g)).toHaveLength(1);
  });

  it('survives open, edit and save in a build that has never heard of it', () => {
    // The key fob: its rivet, and the hole across the fold that reads it.
    const file = resolve(import.meta.dirname, '../../../fixtures/projects/key-fob.lcp');
    const { project } = loadProject(readFileSync(file));
    const fob: Project = {
      ...project,
      parts: project.parts.map((part) => ({
        ...part,
        features: part.features.map((f) =>
          f.id === 'strap-rivet-a' ? ({ ...f, countedElsewhere: true } as Feature) : f,
        ),
      })),
    };
    expect(fob).not.toEqual(project);

    const old = ReleasedSchema.parse(JSON.parse(documentOf(saveProject(fob, options))));
    const edited = { ...old, name: 'Edited in 1.6' } as Project;
    expect(loadProject(saveProject(edited, options)).project).toEqual({
      ...fob,
      name: 'Edited in 1.6',
    });
  });

  it.each([false, 'yes', 1])(
    'refuses %j, on save and on open: a tick is there or is not',
    (bad) => {
      expect(() => saveProject(ticked(bad), options)).toThrow(/countedElsewhere/);
      const bytes = writeUnchecked(ticked(bad), options);
      expect(() => loadProject(bytes)).toThrow(InvalidProjectFileError);
      expect(() => loadProject(bytes)).toThrow(/countedElsewhere/);
    },
  );
});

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

const options = { applicationVersion: '1.9.0', now: () => new Date('2026-12-25T00:00:00.000Z') };

/** The v20 fixture, its hardware hole and its row of holes for this hardware. */
function withFastener(fastener: unknown, own: object = {}): Project {
  const project = fixtureProjectV20();
  return {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      features: part.features.map((feature) =>
        feature.kind === 'hardware-hole' || feature.kind === 'hole-row'
          ? ({ ...feature, ...own, fastener } as Feature)
          : feature,
      ),
    })),
  };
}

const LINE_24: Fastener = { name: 'Line 24 snap', widthMm: 14.3 };

describe('a hole that knows its hardware, format 21 (9.3a)', () => {
  it('keeps it on a hole and on a row, and a field it does not know in it, byte for byte', () => {
    for (const fastener of [LINE_24, { ...LINE_24, zPostMm: 6 }]) {
      const project = withFastener(fastener);
      const bytes = saveProject(project, options);
      const loaded = loadProject(bytes);
      expect(loaded.project).toEqual(project);
      expect(saveProject(loaded.project, options)).toEqual(bytes);
      expect(readManifest(bytes).formatVersion).toBeGreaterThan(20);
      const raw = strFromU8(unzipSync(bytes)['document.json']!);
      expect(raw.match(/"fastener"/g)).toHaveLength(2);
    }
  });

  it('keeps a hole for a stud', () => {
    const project = withFastener(LINE_24, { hardwareType: 'stud' });
    expect(loadProject(saveProject(project, options)).project).toEqual(project);
  });

  it('refuses hardware with no name or no width, on save and on open', () => {
    for (const [bad, where] of [
      [{ name: '', widthMm: 9 }, /name/],
      [{ widthMm: 9 }, /name/],
      [{ name: 'Rivet', widthMm: 0 }, /widthMm/],
      [{ name: 'Rivet' }, /widthMm/],
      ['Rivet', /fastener/],
    ] as const) {
      expect(() => saveProject(withFastener(bad), options)).toThrow(where);
      const bytes = writeUnchecked(withFastener(bad), options);
      expect(() => loadProject(bytes)).toThrow(InvalidProjectFileError);
      expect(() => loadProject(bytes)).toThrow(where);
    }
  });
});

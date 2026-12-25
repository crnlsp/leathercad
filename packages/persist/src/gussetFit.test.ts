import type { Project } from '@leathercad/domain';
import { describe, expect, it } from 'vitest';

import {
  InvalidProjectFileError,
  loadProject,
  readManifest,
  saveProject,
  writeUnchecked,
} from './lcp.js';
import { fixtureProjectV20 } from './makeFixture.js';

const options = { applicationVersion: '1.8.0', now: () => new Date('2026-12-24T00:00:00.000Z') };

/** The v20 fixture, its seam saying `gusset` instead. */
function sewn(gusset: unknown): Project {
  const project = fixtureProjectV20();
  return {
    ...project,
    seams: project.seams!.map((seam) => (seam.id === 'seam-gusset' ? { ...seam, gusset } : seam)),
  } as unknown as Project;
}

describe('a gusset fitted to its seam, format 20 (9.1c)', () => {
  it('round-trips byte-identically, whatever has been said of it', () => {
    for (const gusset of [
      { side: 'a' },
      { side: 'b', joint: 'turned' },
      { side: 'a', joint: 'on-panel' },
      { side: 'a', joint: 'round-panel', fit: 'start' },
      { side: 'a', joint: 'turned', fit: 'end' },
    ]) {
      const project = sewn(gusset);
      const bytes = saveProject(project, options);
      const loaded = loadProject(bytes);
      expect(loaded.project).toEqual(project);
      expect(saveProject(loaded.project, options)).toEqual(bytes);
      expect(readManifest(bytes).formatVersion).toBeGreaterThan(19);
    }
  });

  it('refuses a side, a joint or an end that is not one, on save and on open', () => {
    for (const [bad, where] of [
      [sewn({ side: 'c' }), /side/],
      [sewn({ side: 'a', joint: 'glued' }), /joint/],
      [sewn({ side: 'a', joint: 'turned', fit: 'middle' }), /fit/],
      [sewn('a'), /gusset/],
    ] as const) {
      expect(() => saveProject(bad, options)).toThrow(where);
      expect(() => loadProject(writeUnchecked(bad, options))).toThrow(InvalidProjectFileError);
      expect(() => loadProject(writeUnchecked(bad, options))).toThrow(where);
    }
  });
});

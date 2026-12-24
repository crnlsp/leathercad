import type { AppliedFoldAllowance, Project } from '@leathercad/domain';
import { describe, expect, it } from 'vitest';

import {
  InvalidProjectFileError,
  loadProject,
  readManifest,
  saveProject,
  writeUnchecked,
} from './lcp.js';
import { fixtureProjectV19 } from './makeFixture.js';

const options = { applicationVersion: '1.8.0', now: () => new Date('2026-12-24T00:00:00.000Z') };

/** The v19 fixture, its outline's allowance saying `allowance` instead. */
function shell(allowance: unknown): Project {
  const project = fixtureProjectV19();
  return {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      features: part.features.map((f) =>
        f.id === 'shell-cut' ? { ...f, foldAllowance: allowance } : f,
      ),
    })),
  } as unknown as Project;
}

describe('an outline opened at its fold, format 19 (9.1b)', () => {
  it('round-trips byte-identically, either side out', () => {
    for (const side of ['left', 'right'] as const) {
      const project = shell({ foldId: 'shell-fold', side } satisfies AppliedFoldAllowance);
      const bytes = saveProject(project, options);
      const loaded = loadProject(bytes);
      expect(loaded.project).toEqual(project);
      expect(saveProject(loaded.project, options)).toEqual(bytes);
      expect(readManifest(bytes).formatVersion).toBeGreaterThan(18);
    }
  });

  it('refuses a side that is not one and a fold that is not named, on save and on open', () => {
    for (const [bad, where] of [
      [shell({ foldId: 'shell-fold', side: 'up' }), /side/],
      [shell({ foldId: '', side: 'left' }), /foldId/],
      [shell('shell-fold'), /foldAllowance/],
    ] as const) {
      expect(() => saveProject(bad, options)).toThrow(where);
      expect(() => loadProject(writeUnchecked(bad, options))).toThrow(InvalidProjectFileError);
      expect(() => loadProject(writeUnchecked(bad, options))).toThrow(where);
    }
  });
});

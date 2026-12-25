import type { Project } from '@leathercad/domain';
import { strFromU8, unzipSync } from 'fflate';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  InvalidProjectFileError,
  loadProject,
  readManifest,
  saveProject,
  writeUnchecked,
} from './lcp.js';
import { fixtureProjectV18 } from './makeFixture.js';

const options = { applicationVersion: '1.8.0', now: () => new Date('2026-12-22T00:00:00.000Z') };

/** The v18 fixture, its shell `thickness` thick, with `between` in its fold. */
function shell(thickness: unknown, between: unknown = 0, other: unknown = 'part-panel'): Project {
  const project = fixtureProjectV18();
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.id !== 'part-shell'
        ? part
        : {
            ...part,
            leatherThicknessMm: thickness,
            features: part.features.map((f) =>
              f.id === 'shell-fold'
                ? { ...f, nesting: { layer: 'outer', otherPartId: other, betweenMm: between } }
                : f,
            ),
          },
    ),
  } as unknown as Project;
}

describe('a piece’s thickness and what its fold folds round, format 18 (9.1a)', () => {
  it('round-trip byte-identically, at any size on the storage grid', () => {
    const size = (min: number) => fc.integer({ min, max: 200_000 }).map((n) => n / 10_000);
    fc.assert(
      fc.property(size(1), size(0), (thickness, between) => {
        const project = shell(thickness, between);
        const bytes = saveProject(project, options);
        const loaded = loadProject(bytes);
        expect(loaded.project).toEqual(project);
        expect(saveProject(loaded.project, options)).toEqual(bytes);
      }),
      { numRuns: 25 },
    );
  });

  it('refuse leather with no thickness and less than nothing between, on save and on open', () => {
    for (const [bad, where] of [
      [shell(0), /leatherThicknessMm/],
      [shell(-1), /leatherThicknessMm/],
      [shell('1.2'), /leatherThicknessMm/],
      [shell(1.2, -1), /betweenMm/],
      [shell(1.2, 0, ''), /otherPartId/],
    ] as const) {
      expect(() => saveProject(bad, options)).toThrow(where);
      expect(() => loadProject(writeUnchecked(bad, options))).toThrow(InvalidProjectFileError);
      expect(() => loadProject(writeUnchecked(bad, options))).toThrow(where);
    }
  });

  it('open with the other piece gone, for the fold to report', () => {
    const project = shell(1.2, 0, 'part-deleted');
    expect(loadProject(saveProject(project, options)).project).toEqual(project);
  });

  it('are a format of their own, with the thickness on no fold', () => {
    const bytes = saveProject(shell(1.2), options);
    expect(readManifest(bytes).formatVersion).toBeGreaterThan(17);
    expect(strFromU8(unzipSync(bytes)['document.json']!)).not.toContain('materialThicknessMm');
  });
});

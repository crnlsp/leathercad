import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Project } from '@leathercad/domain';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { InvalidProjectFileError, loadProject, readManifest, saveProject } from './lcp.js';
import { fixtureProjectV15, fixtureProjectV16 } from './makeFixture.js';
import { CURRENT_FORMAT_VERSION } from './migrations/index.js';
// Frozen verbatim from leathercad-v1.6.0:packages/persist/src/schema.ts.
import { ProjectSchema as ReleasedSchema } from './test/schema-v1.6.0.js';

const options = { applicationVersion: '1.8.0', now: () => new Date('2026-12-12T00:00:00.000Z') };

/** The v16 fixture with its panel's grain said as `value`. */
function grained(value: unknown): Project {
  const project = fixtureProjectV16();
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.id === 'part-panel' ? { ...part, grainDeg: value } : part,
    ),
  } as unknown as Project;
}

describe('a piece’s grain, format 16 (9.22)', () => {
  it('round-trips any grain in [0, 180), byte-identically', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_799_999 }), (tenThousandths) => {
        const project = grained(tenThousandths / 10_000);
        const bytes = saveProject(project, options);
        const loaded = loadProject(bytes);
        expect(loaded.manifest.formatVersion).toBe(CURRENT_FORMAT_VERSION);
        expect(loaded.project).toEqual(project);
        expect(saveProject(loaded.project, options)).toEqual(bytes);
      }),
      { numRuns: 25 },
    );
  });

  it('refuses a grain outside [0, 180), or one that is not a number, on save and on open', () => {
    const valid = saveProject(fixtureProjectV16(), options);
    const doc = JSON.parse(strFromU8(unzipSync(valid)['document.json']!)) as {
      parts: { id: string; grainDeg?: unknown }[];
    };
    for (const value of [-1, 180, 360, 'north', null]) {
      expect(() => saveProject(grained(value), options)).toThrow(/grainDeg/);
      const bad = {
        ...doc,
        parts: doc.parts.map((part) =>
          part.id === 'part-panel' ? { ...part, grainDeg: value } : part,
        ),
      };
      const files = unzipSync(valid);
      files['document.json'] = strToU8(JSON.stringify(bad));
      expect(() => loadProject(zipSync(files))).toThrow(InvalidProjectFileError);
      expect(() => loadProject(zipSync(files))).toThrow(/grainDeg/);
    }
  });

  it('stores the angle, never the arrow (§3.3)', () => {
    const raw = strFromU8(unzipSync(saveProject(fixtureProjectV16(), options))['document.json']!);
    const parts = (JSON.parse(raw) as { parts: { id: string; grainDeg?: unknown }[] }).parts;
    expect(parts.filter((part) => part.grainDeg !== undefined)).toEqual([
      expect.objectContaining({ id: 'part-panel', grainDeg: 90 }),
    ]);
    expect(raw).not.toMatch(/arrow/i);
  });

  it('is a format of its own: a format-15 build refuses it, and 1.6 would print no arrow', () => {
    const bytes = saveProject(fixtureProjectV16(), options);
    expect(readManifest(bytes).formatVersion).toBeGreaterThan(15);
    // Why it is a version (§4.5 rule 2): the released schema carries the angle
    // as unknown data, so a build that did not refuse would print no arrow.
    const json: unknown = JSON.parse(strFromU8(unzipSync(bytes)['document.json']!));
    expect(ReleasedSchema.safeParse(json).success).toBe(true);
  });

  it('opens every older file with no grain said', () => {
    const v15 = readFileSync(resolve(import.meta.dirname, '../../../fixtures/format/v15.lcp'));
    const loaded = loadProject(v15).project;
    expect(loaded).toEqual(fixtureProjectV15());
    expect(loaded.parts.some((part) => part.grainDeg !== undefined)).toBe(false);
  });
});

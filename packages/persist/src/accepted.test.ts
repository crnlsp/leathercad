import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acceptance, diagnose, type Cause, type Feature, type Project } from '@leathercad/domain';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { InvalidProjectFileError, loadProject, saveProject, writeUnchecked } from './lcp.js';
// Frozen verbatim from leathercad-v1.6.0:packages/persist/src/schema.ts.
import { ProjectSchema as ReleasedSchema } from './test/schema-v1.6.0.js';

const options = { applicationVersion: '1.7.0', now: () => new Date('2026-11-19T00:00:00.000Z') };

/** The card holder, its pocket asked to hold a passport: a DR8 warning, accepted. */
function accepted(): Project {
  const p = loadProject(
    readFileSync(resolve(import.meta.dirname, '../../../fixtures/projects/card-holder.lcp')),
  ).project;
  const holds = { content: { kind: 'size', widthMm: 125, heightMm: 88 }, easeMm: 2, fully: false };
  const asking: Project = {
    ...p,
    parts: p.parts.map((part) => ({
      ...part,
      features: part.features.map((f) =>
        f.id === 'pocket-stitch' ? ({ ...f, holds } as Feature) : f,
      ),
    })),
  };
  const narrow = diagnose(asking).find((d) => d.problem.code === 'POCKET_TOO_NARROW');
  if (narrow === undefined) throw new Error('the passport does not fit the card holder');
  return { ...asking, acceptedWarnings: [acceptance(asking, narrow)] };
}

const isAccepted = (p: Project) =>
  diagnose(p).find((d) => d.problem.code === 'POCKET_TOO_NARROW')?.accepted === true;

describe('accepted warnings in the file (9.16)', () => {
  it('round-trip, and the warning stays accepted after reopening', () => {
    const project = accepted();
    const reopened = loadProject(saveProject(project, options)).project;
    expect(reopened.acceptedWarnings).toEqual(project.acceptedWarnings);
    expect(isAccepted(reopened)).toBe(true);
  });

  it('change no format version: the released 1.6 schema carries them through open, edit and save', () => {
    const bytes = saveProject(accepted(), options);
    const old = ReleasedSchema.parse(JSON.parse(strFromU8(unzipSync(bytes)['document.json']!)));
    const reopened = loadProject(
      saveProject({ ...old, name: 'Edited in 1.6' } as Project, options),
    ).project;
    expect(reopened.acceptedWarnings).toEqual(accepted().acceptedWarnings);
  });

  it('on a mirrored piece hold through a save, and an older file’s are read and said once more', () => {
    const p = loadProject(
      readFileSync(resolve(import.meta.dirname, '../../../fixtures/projects/card-holder.lcp')),
    ).project;
    const punched = { type: 'circle', centre: { x: 3.3, y: 30 }, radius: 2 };
    const hole = {
      ...{ id: 'rivet', name: 'Rivet', visible: true, locked: false },
      ...{ kind: 'hardware-hole', hardwareType: 'rivet' },
      source: { kind: 'shape', shape: punched },
    } as Feature;
    const axis = { kind: 'line', origin: { x: -20.1, y: 7 / 3 }, angleRad: 1 / 3 };
    const op = { type: 'mirror', axis, glideMm: 10 / 7 };
    const outline = p.parts[0]!.features.find((f) => f.kind === 'cut-contour')!;
    const left = { ...p.parts[0]!, features: [outline, hole] };
    const features = left.features.map(
      (f) =>
        ({ ...f, id: `${f.id}-2`, source: { kind: 'derived', sourceId: f.id, op } }) as Feature,
    );
    const pair: Project = { ...p, parts: [left, { ...left, id: 'right', features }] };
    const said = (project: Project) => diagnose(project).find((d) => d.featureId === 'rivet-2')!;
    const entry = acceptance(pair, said(pair));
    const reopened = (acceptedWarnings: Project['acceptedWarnings'] & object) =>
      said(loadProject(saveProject({ ...pair, acceptedWarnings }, options)).project);
    expect(reopened([entry]).accepted).toBe(true);

    // As 1.7 and 1.8 wrote it: the counterpart's own two features, and no original.
    const [cut, rivet] = features.map(({ id, kind, source }) => ({ id, kind, source }));
    const old = { problemKey: entry.problemKey, cause: [rivet, cut] as unknown as Cause };
    expect(reopened([old]).accepted).toBeUndefined();
  });

  it('refuse an entry without a key', () => {
    const project = { ...accepted(), acceptedWarnings: [{ cause: null }] } as unknown as Project;
    expect(() => loadProject(writeUnchecked(project, options))).toThrow(InvalidProjectFileError);
  });
});

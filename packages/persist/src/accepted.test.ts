import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RESOURCE_LIMITS, ResourceLimitError } from '@leathercad/core';
import { acceptance, diagnose, type Cause, type Feature, type Project } from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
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

  /** A 500-segment piece, each number as a tracing gives it, with holes this near its edge. */
  function traced(holes: number): Project {
    const { settings } = accepted();
    const at = (turn: number, r: number) => ({
      x: 300 + r * Math.cos(turn * 2 * Math.PI),
      y: 300 + r * Math.sin(turn * 2 * Math.PI),
    });
    const drawn = Array.from({ length: 500 }, (_, i) => at(i / 500, 290));
    const of = { visible: true, locked: false, name: 'Drawn' };
    const outline = { ...of, id: 'cut', kind: 'cut-contour', role: 'outer' };
    const rivet = { ...of, kind: 'hardware-hole', hardwareType: 'rivet' };
    const features = [
      { ...outline, source: { kind: 'path', path: PathOps.polyline(drawn, true) } },
      ...Array.from({ length: holes }, (_, i) => {
        const shape = { type: 'circle', centre: at(i / holes, 287), radius: 2 };
        return { ...rivet, id: `rivet-${i}`, source: { kind: 'shape', shape } };
      }),
    ] as Feature[];
    const part = { id: 'part', name: 'Traced', quantity: 1, features };
    return { id: 'traced', name: 'Traced', settings, parts: [part] };
  }

  it('of a large outline save and open again, a hundred and more of them', () => {
    const project = traced(150);
    const warnings = diagnose(project).filter((d) => d.severity === 'warning');
    expect(warnings).toHaveLength(150);
    const all = warnings.map((warning) => acceptance(project, warning));
    const { project: opened } = loadProject(
      saveProject({ ...project, acceptedWarnings: all }, options),
    );
    expect(diagnose(opened).filter((d) => d.accepted === true)).toHaveLength(150);
  });

  /** `project` with every warning accepted, as 1.7 and 1.8 stored it: the outline in full in each. */
  const asIn18 = (project: Project): Project => {
    const [cut, ...rivets] = project.parts[0]!.features.map(({ id, kind, source }) => ({
      ...{ id, kind, source },
    }));
    const acceptedWarnings = rivets.map((rivet) => ({
      problemKey: `HOLE_TOO_CLOSE_TO_EDGE:${rivet.id}`,
      cause: [rivet, cut] as unknown as Cause,
    }));
    return { ...project, acceptedWarnings };
  };
  const reopened = (project: Project) => loadProject(saveProject(project, options)).project;
  const holding = (project: Project) =>
    diagnose(project).filter((d) => d.severity === 'warning' && d.accepted === true).length;

  it('that 1.8 saved past what a file opens with open again, still accepted', () => {
    const file = writeUnchecked(asIn18(traced(150)), options);
    const { project } = loadProject(file);
    expect(project.parts).toEqual(reopened(traced(150)).parts);
    expect(holding(project)).toBe(150);
    // And from then on it is an ordinary file.
    expect(holding(reopened(project))).toBe(150);
  });

  it('in 1.8’s form are written as now by a save they would be too much for', () => {
    const project = asIn18(traced(150));
    expect(holding(reopened(project))).toBe(150);
    // While they fit, a file is written as it is.
    const few = asIn18(traced(3));
    const [entry] = reopened(few).acceptedWarnings!;
    expect(JSON.stringify(entry)).toContain('"kind":"line"');
  });

  it.each([
    ['too many', `[${'0,'.repeat(RESOURCE_LIMITS.nodes)}0]`],
    ['too deep', `${'['.repeat(RESOURCE_LIMITS.nodes)}${']'.repeat(RESOURCE_LIMITS.nodes)}`],
  ])('that are still %s are left out, and the design opens', (_, cause) => {
    const entries = unzipSync(writeUnchecked({ ...traced(2), acceptedWarnings: [] }, options));
    const none = '"acceptedWarnings": []';
    const document = strFromU8(entries['document.json']!);
    expect(document).toContain(none);
    const full = `"acceptedWarnings": [{"problemKey":"A:b","cause":${cause}}]`;
    const bytes = zipSync({ ...entries, 'document.json': strToU8(document.replace(none, full)) });
    expect(loadProject(bytes).project).toEqual(reopened(traced(2)));
  });

  it('never let in a design too large in itself', () => {
    const extra = Array.from({ length: RESOURCE_LIMITS.nodes }, () => 0);
    const project = { ...asIn18(traced(3)), extra };
    expect(() => loadProject(writeUnchecked(project, options))).toThrow(ResourceLimitError);
  });

  it('refuse an entry without a key', () => {
    const project = { ...accepted(), acceptedWarnings: [{ cause: null }] } as unknown as Project;
    expect(() => loadProject(writeUnchecked(project, options))).toThrow(InvalidProjectFileError);
  });
});

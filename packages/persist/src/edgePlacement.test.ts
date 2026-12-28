import type { Derivation, FeatureSource, HardwareHole, Project } from '@leathercad/domain';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  InvalidProjectFileError,
  loadProject,
  readManifest,
  saveProject,
  writeUnchecked,
} from './lcp.js';
import { fixtureProjectV21 } from './makeFixture.js';
import { CURRENT_FORMAT_VERSION } from './migrations/index.js';

const options = { applicationVersion: '1.9.0', now: () => new Date('2026-12-28T00:00:00.000Z') };

const PLACE = {
  type: 'from-edge',
  radiusMm: 2,
  edge: 0,
  insetMm: 12,
  along: { from: 'middle', offsetMm: -3.5 },
} as const satisfies Derivation;

/** The v21 fixture's clasp, with one more hole in it. */
function withHole(
  op: unknown,
  sourceId = 'clasp-cut',
  kind = 'hardware-hole',
  more: Partial<HardwareHole> = {},
): Project {
  const project = fixtureProjectV21();
  const hole = {
    id: 'placed',
    kind,
    hardwareType: 'snap',
    name: 'Snap 4 mm',
    visible: true,
    locked: false,
    source: { kind: 'derived', sourceId, op } as FeatureSource,
    ...more,
  } as HardwareHole;
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.id === 'part-clasp' ? { ...part, features: [...part.features, hole] } : part,
    ),
  };
}

describe('a hole placed from an edge, format 22 (9.24a)', () => {
  it.each([
    ['from the middle of its side', PLACE],
    ['from an edge beside it', { ...PLACE, along: { from: 'side', side: 'after', insetMm: 20 } }],
    [
      'past the edge',
      { ...PLACE, insetMm: -1, along: { from: 'side', side: 'before', insetMm: 0 } },
    ],
    // A later build's fields, which this one must hand back (§4.3).
    ['with what it does not know', { ...PLACE, zTurn: 1, along: { ...PLACE.along, zSnap: true } }],
  ])('is kept as it was said, %s, byte for byte', (_, op) => {
    const project = withHole(op);
    const bytes = saveProject(project, options);
    const loaded = loadProject(bytes);
    expect(loaded.project).toEqual(project);
    expect(saveProject(loaded.project, options)).toEqual(bytes);
    expect(readManifest(bytes).formatVersion).toBeGreaterThan(21);
  });

  it('keeps its hardware, and that it is counted with another hole (9.38), at that version', () => {
    const project = withHole(PLACE, undefined, undefined, {
      fastener: { name: 'Line 24 snap', widthMm: 14.3 },
      countedElsewhere: true,
    });
    const bytes = saveProject(project, options);
    expect(loadProject(bytes).project).toEqual(project);
    expect(saveProject(loadProject(bytes).project, options)).toEqual(bytes);
    expect(readManifest(bytes).formatVersion).toBe(CURRENT_FORMAT_VERSION);
  });

  it('is its distances in the file, and never where they put it', () => {
    const raw = strFromU8(unzipSync(saveProject(withHole(PLACE), options))['document.json']!);
    const { parts } = JSON.parse(raw) as Project;
    const placed = parts.flatMap((part) => part.features).find(({ id }) => id === 'placed');
    expect(placed?.source).toEqual({ kind: 'derived', sourceId: 'clasp-cut', op: PLACE });
  });

  it.each([
    ['no edge', { ...PLACE, edge: undefined }, /edge/],
    ['an edge that is no whole number', { ...PLACE, edge: 0.5 }, /edge/],
    ['an edge before the first', { ...PLACE, edge: -1 }, /edge/],
    ['no size', { ...PLACE, radiusMm: undefined }, /radiusMm/],
    ['a size below nothing', { ...PLACE, radiusMm: -2 }, /radiusMm/],
    ['no distance', { ...PLACE, insetMm: null }, /insetMm/],
    ['a distance off any leather', { ...PLACE, insetMm: 100_001 }, /insetMm/],
    ['no way along', { ...PLACE, along: undefined }, /along/],
    ['a way along nobody knows', { ...PLACE, along: { from: 'corner', offsetMm: 1 } }, /along/],
    [
      'an end it does not have',
      { ...PLACE, along: { from: 'side', side: 'left', insetMm: 1 } },
      /side/,
    ],
    ['an end and no distance', { ...PLACE, along: { from: 'side', side: 'after' } }, /insetMm/],
  ])('is refused with %s, on save and on open', (_, op, where) => {
    expect(() => saveProject(withHole(op), options)).toThrow(where);
    const bytes = writeUnchecked(withHole(op), options);
    expect(() => loadProject(bytes)).toThrow(InvalidProjectFileError);
    expect(() => loadProject(bytes)).toThrow(where);
  });

  it.each([
    ['a hole from a fold', 'clasp-fold', 'hardware-hole'],
    ['a hole from another hole', 'clasp-snap', 'hardware-hole'],
    ['a marking line', 'clasp-cut', 'marking-line'],
  ])('is refused for %s, which the table of derivations has no row for', (_, sourceId, kind) => {
    const bytes = writeUnchecked(withHole(PLACE, sourceId, kind), options);
    expect(() => loadProject(bytes)).toThrow(InvalidProjectFileError);
  });

  it('opens with an edge its outline does not have, for the drawing to say so', () => {
    const project = withHole({ ...PLACE, edge: 7 });
    expect(loadProject(saveProject(project, options)).project).toEqual(project);
  });
});

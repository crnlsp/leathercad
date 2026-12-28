import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  alignmentMarks,
  evaluate,
  foldAllowance,
  gussetReading,
  hardwareOriginals,
  type Feature,
  type Project,
} from '@leathercad/domain';

import { PathOps } from '@leathercad/geometry';

import { loadProject, readManifest, saveProject } from './lcp.js';
import {
  fixtureProject,
  fixtureProjectV2,
  fixtureProjectV3,
  fixtureProjectV4,
  fixtureProjectV5,
  fixtureProjectV6,
  fixtureProjectV7,
  fixtureProjectV8,
  fixtureProjectV9,
  fixtureProjectV10,
  fixtureProjectV11,
  fixtureProjectV12,
  fixtureProjectV13,
  fixtureProjectV14,
  fixtureProjectV15,
  fixtureProjectV16,
  fixtureProjectV17,
  fixtureProjectV18,
  fixtureProjectV19,
  fixtureProjectV20,
  fixtureProjectV21,
  fixtureProjectV22,
} from './makeFixture.js';
import { CURRENT_FORMAT_VERSION } from './migrations/index.js';

const FIXTURE = resolve(import.meta.dirname, '../../../fixtures/format/v1.lcp');
const FIXTURE_V2 = resolve(import.meta.dirname, '../../../fixtures/format/v2.lcp');
const FIXTURE_V3 = resolve(import.meta.dirname, '../../../fixtures/format/v3.lcp');
const FIXTURE_V4 = resolve(import.meta.dirname, '../../../fixtures/format/v4.lcp');
const FIXTURE_V5 = resolve(import.meta.dirname, '../../../fixtures/format/v5.lcp');
const FIXTURE_V6 = resolve(import.meta.dirname, '../../../fixtures/format/v6.lcp');
const FIXTURE_V7 = resolve(import.meta.dirname, '../../../fixtures/format/v7.lcp');
const FIXTURE_V8 = resolve(import.meta.dirname, '../../../fixtures/format/v8.lcp');
const FIXTURE_V10 = resolve(import.meta.dirname, '../../../fixtures/format/v10.lcp');
const FIXTURE_V9 = resolve(import.meta.dirname, '../../../fixtures/format/v9.lcp');
const FIXTURE_V11 = resolve(import.meta.dirname, '../../../fixtures/format/v11.lcp');
const FIXTURE_V12 = resolve(import.meta.dirname, '../../../fixtures/format/v12.lcp');
const FIXTURE_V13 = resolve(import.meta.dirname, '../../../fixtures/format/v13.lcp');
const FIXTURE_V14 = resolve(import.meta.dirname, '../../../fixtures/format/v14.lcp');
const FIXTURE_V15 = resolve(import.meta.dirname, '../../../fixtures/format/v15.lcp');
const FIXTURE_V16 = resolve(import.meta.dirname, '../../../fixtures/format/v16.lcp');
const FIXTURE_V17 = resolve(import.meta.dirname, '../../../fixtures/format/v17.lcp');
const FIXTURE_V17_FOLDS = resolve(
  import.meta.dirname,
  '../../../fixtures/format/v17-fold-thickness.lcp',
);
const FIXTURE_V18 = resolve(import.meta.dirname, '../../../fixtures/format/v18.lcp');
const FIXTURE_V19 = resolve(import.meta.dirname, '../../../fixtures/format/v19.lcp');
const FIXTURE_V20 = resolve(import.meta.dirname, '../../../fixtures/format/v20.lcp');
const FIXTURE_V21 = resolve(import.meta.dirname, '../../../fixtures/format/v21.lcp');
const FIXTURE_V22 = resolve(import.meta.dirname, '../../../fixtures/format/v22.lcp');

// Fixed, so regenerating an unchanged fixture produces no diff and a real
// change to the format is visible in review.
const OPTIONS = {
  applicationVersion: '0.0.0',
  now: () => new Date('2026-09-04T00:00:00.000Z'),
};

/**
 * The format corpus (docs/file-format.md §4.2 rule 4).
 *
 * `fixtures/format/v1.lcp` is a real file from the current writer holding one
 * of every parametric shape. Whatever the migration chain grows to, it must
 * still open this file and produce this project — that is the only thing that
 * proves the chain works, and it costs one file per version.
 *
 * Regenerate with `UPDATE_FIXTURES=1 pnpm test packages/persist`, which is
 * appropriate only while version 1 is genuinely still changing. Once something
 * has shipped, a change here means a new version instead.
 */
describe('the format baseline fixture', () => {
  if (process.env.UPDATE_FIXTURES === '1') {
    it('regenerates the current version from the current writer', () => {
      // Only the *current* version's fixture is ever regenerated. v1 to v4 are
      // real old files, and rewriting any of them would delete the only proof
      // that a file from that version still opens.
      mkdirSync(dirname(FIXTURE_V22), { recursive: true });
      writeFileSync(FIXTURE_V22, saveProject(fixtureProjectV22(), OPTIONS));
      expect(existsSync(FIXTURE_V22)).toBe(true);
    });
  }

  it('exists — the corpus is not optional', () => {
    expect(existsSync(FIXTURE)).toBe(true);
  });

  it('is still a version 1 file, and the current format has moved past it', () => {
    // The point of the corpus. This file was written by the version 1 writer
    // and must not be regenerated: it is the only thing proving that a real
    // old file still opens once the chain has grown a link.
    expect(readManifest(readFileSync(FIXTURE)).formatVersion).toBe(1);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(1);
  });

  it('runs through the migration chain on the way to the current version', () => {
    // v1 -> v2 added derived features, which no v1 document contains, so the
    // migration is an identity and the project comes back unchanged. When the
    // second bump lands and this stops being an identity, this test is what
    // notices.
    expect(loadProject(readFileSync(FIXTURE)).project).toEqual(fixtureProject());
  });

  it('produces exactly the project it was written from', () => {
    const loaded = loadProject(readFileSync(FIXTURE));

    expect(loaded.project).toEqual(fixtureProject());
  });

  it('opens a rectangle written before `rotation` existed, as unrotated', () => {
    // This file predates slice 3.7. The schema defaults `rotation` to 0, and
    // that is the only thing keeping older projects readable — which is why
    // this fixture must NOT be regenerated: rewriting it with the current
    // writer would add the field and quietly delete this test's subject.
    const raw = JSON.parse(
      strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE)))['document.json']!),
    ) as { parts: { features: { source: { shape?: Record<string, unknown> } }[] }[] };

    const storedRect = raw.parts
      .flatMap((part) => part.features)
      .map((feature) => feature.source.shape)
      .find((shape) => shape?.['type'] === 'rect');

    expect(storedRect).toBeDefined();
    expect(storedRect).not.toHaveProperty('rotation');

    const loaded = loadProject(readFileSync(FIXTURE));
    const source = loaded.project.parts[0]?.features[0]?.source;
    expect(source?.kind === 'shape' && source.shape.type === 'rect' && source.shape.rotation).toBe(
      0,
    );
  });

  it('still opens a version 2 file, now that the chain has grown a second link', () => {
    // v2 stopped being the current version when hardware holes arrived. It is
    // an old file now, and like v1 it must never be regenerated — it is the
    // only proof that a file written before `hardware-hole` existed still
    // loads, through a migration that has to be a no-op and had better be one.
    expect(readManifest(readFileSync(FIXTURE_V2)).formatVersion).toBe(2);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(2);
    expect(loadProject(readFileSync(FIXTURE_V2)).project).toEqual(fixtureProjectV2());
  });

  it('still opens a version 3 file, now that features can be frozen', () => {
    // v3 stopped being current when `frozenFrom` arrived (slice 4.2b). Like v1
    // and v2 it is an old file now, never regenerated, proving a file written
    // before frozen features existed still loads through an identity migration.
    expect(readManifest(readFileSync(FIXTURE_V3)).formatVersion).toBe(3);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(3);
    expect(loadProject(readFileSync(FIXTURE_V3)).project).toEqual(fixtureProjectV3());
  });

  it('still opens a version 4 file, now that labels exist', () => {
    // v4 stopped being current when text labels arrived (slice 4.11b). Like the
    // three before it, it is an old file now and is never regenerated: it is
    // the only proof that a file written before labels existed still loads, and
    // that its frozen feature survives the trip.
    expect(readManifest(readFileSync(FIXTURE_V4)).formatVersion).toBe(4);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(4);

    const loaded = loadProject(readFileSync(FIXTURE_V4));
    expect(loaded.project).toEqual(fixtureProjectV4());
    expect(loaded.project.parts[0]!.features.find((f) => f.id === 'frozen-1')?.frozenFrom).toBe(
      'Outline',
    );
  });

  it('still opens a version 5 file, now that mirrors exist', () => {
    // v5 stopped being current when the mirror derivation arrived (slice 4.8a).
    // Never regenerated: it is the only proof that a file written before
    // counterparts existed still loads.
    expect(readManifest(readFileSync(FIXTURE_V5)).formatVersion).toBe(5);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(5);
    expect(loadProject(readFileSync(FIXTURE_V5)).project).toEqual(fixtureProjectV5());
  });

  it('still opens a version 6 file, and migrates its mirror axis', () => {
    // **The first migration that is not an identity.** v6 stored a mirror axis
    // as a bare line; v7 discriminates it, because a fold axis carries a
    // reference instead of numbers. This file is never regenerated: it is the
    // only proof the chain can carry a real change rather than only new shapes
    // old files happen not to contain.
    expect(readManifest(readFileSync(FIXTURE_V6)).formatVersion).toBe(6);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(6);
    expect(loadProject(readFileSync(FIXTURE_V6)).project).toEqual(fixtureProjectV6());
  });

  it('adds the discriminant to a real version 6 axis, rather than to a hand-made one', () => {
    // Read the bytes: the stored axis has no `kind`, and the loaded one does.
    const raw = JSON.parse(
      strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V6)))['document.json']!),
    ) as { parts: { features: { source: { op?: Record<string, unknown> } }[] }[] };

    const storedAxis = raw.parts
      .flatMap((part) => part.features)
      .map((feature) => feature.source.op)
      .find((op) => op?.['type'] === 'mirror')?.['axis'] as Record<string, unknown> | undefined;

    expect(storedAxis).toBeDefined();
    expect(storedAxis).not.toHaveProperty('kind');

    const migrated = loadProject(readFileSync(FIXTURE_V6))
      .project.parts.flatMap((part) => part.features)
      .find((feature) => feature.id === 'mirror-1');

    expect(
      migrated?.source.kind === 'derived' &&
        migrated.source.op.type === 'mirror' &&
        migrated.source.op.axis.kind,
    ).toBe('line');
  });

  it('still opens a version 7 file, now that dimensions exist', () => {
    expect(readManifest(readFileSync(FIXTURE_V7)).formatVersion).toBe(7);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(7);
    expect(loadProject(readFileSync(FIXTURE_V7)).project).toEqual(fixtureProjectV7());
  });

  it('holds a dimension, one version back now', () => {
    expect(readManifest(readFileSync(FIXTURE_V8)).formatVersion).toBe(8);
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(8);
    expect(loadProject(readFileSync(FIXTURE_V8)).project).toEqual(fixtureProjectV8());
  });

  it('names its paper at version 9', () => {
    const loaded = loadProject(readFileSync(FIXTURE_V9));

    expect(readManifest(readFileSync(FIXTURE_V9)).formatVersion).toBe(9);
    expect(loaded.project).toEqual(fixtureProjectV9());
  });

  it('opens every file written before paper could be chosen as A4 portrait', () => {
    // **The regression this version exists for.** Until version 9 nobody could
    // choose: `exportPdf` fell back to `DEFAULT_PAGE_SETUP`, so every project
    // ever saved printed A4 portrait. A migration that filled in anything else
    // would change what comes out of the printer for a pattern someone may
    // already have cut from — so every fixture in the corpus is checked, not
    // just the most recent one.
    for (const fixture of [
      FIXTURE,
      FIXTURE_V2,
      FIXTURE_V3,
      FIXTURE_V4,
      FIXTURE_V5,
      FIXTURE_V6,
      FIXTURE_V7,
      FIXTURE_V8,
    ]) {
      const { settings } = loadProject(readFileSync(fixture)).project;

      expect(settings.paper, fixture).toBe('A4');
      expect(settings.orientation, fixture).toBe('portrait');
    }
  });

  it('stores the paper by name, so a sheet size has one definition', () => {
    // A stored 210 x 297 would be a second definition of A4, free to drift
    // from the one in the domain.
    const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V9)))['document.json']!);
    const stored = (JSON.parse(raw) as { settings: Record<string, unknown> }).settings;

    expect(stored['paper']).toBe('A4');
    expect(stored['orientation']).toBe('portrait');
    expect(JSON.stringify(stored)).not.toContain('297');
  });

  it('stores a dimension as two references and no value at all (X6)', () => {
    // The point of a dimension over a typed label: the number is read from the
    // model every time, so the file cannot hold a stale one.
    const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V8)))['document.json']!);
    const stored = (JSON.parse(raw) as { parts: { features: { id: string }[] }[] }).parts
      .flatMap((part) => part.features)
      .find((feature) => feature.id === 'shell-width');

    expect(stored).toMatchObject({
      source: {
        kind: 'measurement',
        measure: 'horizontal',
        a: { kind: 'anchor', featureId: 'shell-cut', anchor: 1 },
        b: { kind: 'anchor', featureId: 'shell-cut', anchor: 2 },
      },
    });
    // The shell is 190 wide; nothing in the stored dimension says so.
    expect(JSON.stringify(stored)).not.toContain('190');
  });

  it('stores a fold-tracked mirror as a reference, not as a line', () => {
    // The first `references` edge in the format: what is written is *which
    // fold*, never where that fold happens to be. Move the fold in a later
    // session and the counterpart moves with it.
    const mirror = loadProject(readFileSync(FIXTURE_V7))
      .project.parts.flatMap((part) => part.features)
      .find((feature) => feature.id === 'shell-slot-mirrored');

    expect(mirror?.source).toEqual({
      kind: 'derived',
      sourceId: 'shell-slot',
      op: { type: 'mirror', axis: { kind: 'fold', foldId: 'shell-fold' }, glideMm: 0 },
    });
  });

  it('stores a counterpart as a relationship, never as its reflected shape', () => {
    // Derived geometry is never persisted (file-format.md §3.3). A mirror is an
    // axis and a glide; the counterpart's outline is recomputed on load, which
    // is what makes editing the original in a later session still move it.
    const mirror = loadProject(readFileSync(FIXTURE_V6))
      .project.parts.flatMap((part) => part.features)
      .find((feature) => feature.id === 'mirror-1');

    expect(mirror?.source).toEqual({
      kind: 'derived',
      sourceId: 'cut-1',
      op: {
        type: 'mirror',
        axis: { kind: 'line', origin: { x: 0, y: -10 }, angleRad: 0 },
        glideMm: 5,
      },
    });
  });

  it('stores a mirror axis angle to six decimals, as it does every other angle', () => {
    // `stableJson` rounds every number on the way out, angles included — a
    // rectangle's `rotation` has always been stored this way. For a mirror
    // axis 1e-6 rad is 0.0002 mm over a 200 mm span, which is two orders below
    // anything printable, so it is accepted rather than special-cased. Pinned
    // here because it is the kind of thing that is only noticed when a test
    // compares an axis for exact equality and quietly fails.
    const base = fixtureProjectV6();
    const mirrorPart = base.parts.find((part) => part.id === 'part-mirror')!;
    const counterpart = mirrorPart.features[0]!;

    const saved = saveProject(
      {
        ...base,
        parts: base.parts.map((part) =>
          part.id !== 'part-mirror'
            ? part
            : {
                ...part,
                features: [
                  {
                    ...counterpart,
                    source: {
                      kind: 'derived',
                      sourceId: 'cut-1',
                      op: {
                        type: 'mirror',
                        axis: {
                          kind: 'line' as const,
                          origin: { x: 0, y: -10 },
                          angleRad: Math.PI / 2,
                        },
                        glideMm: 5,
                      },
                    },
                  } as Feature,
                ],
              },
        ),
      },
      OPTIONS,
    );

    const mirror = loadProject(saved)
      .project.parts.flatMap((part) => part.features)
      .find((feature) => feature.id === 'mirror-1');

    const angle =
      mirror?.source.kind === 'derived' &&
      mirror.source.op.type === 'mirror' &&
      mirror.source.op.axis.kind === 'line'
        ? mirror.source.op.axis.angleRad
        : null;

    expect(angle).toBe(1.570796);
    expect(Math.abs(angle! - Math.PI / 2)).toBeLessThan(1e-6);
  });

  it('brings a label back as words, a place and a size — never as outlines', () => {
    // Derived geometry is never persisted (file-format.md §3.3). What is stored
    // is what the user typed; the glyphs are regenerated by the typeface, so an
    // improvement to the typesetting improves this file too.
    const label = loadProject(readFileSync(FIXTURE_V7))
      .project.parts.flatMap((part) => part.features)
      .find((feature) => feature.kind === 'text-label');

    expect(label?.source).toEqual({
      kind: 'text',
      text: 'Fold przed szyciem',
      at: { x: 12, y: 30 },
      sizeMm: 3,
      rotationRad: 0,
    });
  });

  it('brings a 4 mm hole back as a 4 mm hole', () => {
    const loaded = loadProject(readFileSync(FIXTURE_V3));
    const hole = loaded.project.parts
      .flatMap((part) => part.features)
      .find((feature) => feature.kind === 'hardware-hole');

    // `stableJson` rounds every number to six decimals on the way out, which
    // is sub-quantum for millimetres — but a punch size is the number the user
    // is going to reach for a tool by, so it is worth pinning exactly.
    expect(hole?.source.kind === 'shape' && hole.source.shape.type === 'circle').toBe(true);
    expect(
      hole?.source.kind === 'shape' && hole.source.shape.type === 'circle'
        ? hole.source.shape.radius * 2
        : null,
    ).toBe(4);
  });

  it('keeps a partial run through a save and reopen', () => {
    const loaded = loadProject(readFileSync(FIXTURE_V2));
    const source = loaded.project.parts[1]?.features[1]?.source;

    expect(source?.kind).toBe('derived');
    if (source?.kind !== 'derived' || source.op.type !== 'offset') return;
    expect(source.op.run).toEqual({ kind: 'between', fromAnchor: 0, toAnchor: 3 });
  });

  it('still holds an arc, a circle and a rectangle after a load', () => {
    const loaded = loadProject(readFileSync(FIXTURE));
    const shapes = loaded.project.parts
      .flatMap((part) => part.features)
      .map((feature) => (feature.source.kind === 'shape' ? feature.source.shape.type : 'path'));

    expect(new Set(shapes)).toEqual(new Set(['rect', 'circle', 'arc']));
  });
});

it('keeps the guides and their exact angles in the version 10 fixture', () => {
  // v10 stopped being current when rows of holes arrived (4.14). Never
  // regenerated: it is the proof a file from before them still opens.
  expect(readManifest(readFileSync(FIXTURE_V10)).formatVersion).toBe(10);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(10);
  expect(loadProject(readFileSync(FIXTURE_V10)).project).toEqual(fixtureProjectV10());
});

it('holds a row of holes in the version 11 fixture', () => {
  // v11 stopped being current when overall dimensions arrived (Q15). Never
  // regenerated: it is the proof a file from before them still opens.
  expect(readManifest(readFileSync(FIXTURE_V11)).formatVersion).toBe(11);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(11);
  expect(loadProject(readFileSync(FIXTURE_V11)).project).toEqual(fixtureProjectV11());
});

it('stores a row of holes as its pitch and radius, never as holes (§3.3)', () => {
  // Five holes at 25 mm along a line from x = 20 to 120: none of their
  // centres is written down, so an improved placement improves this file.
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V11)))['document.json']!);
  const stored = (JSON.parse(raw) as { parts: { features: { id: string }[] }[] }).parts
    .flatMap((part) => part.features)
    .find((feature) => feature.id === 'belt-holes');

  expect(stored).toEqual({
    id: 'belt-holes',
    kind: 'hole-row',
    locked: false,
    name: 'Row of holes',
    source: {
      kind: 'derived',
      op: { pitchMm: 25, radiusMm: 2, type: 'hole-row' },
      sourceId: 'belt-line',
    },
    visible: true,
  });
  expect(raw).not.toContain('"x":45');
});

it('holds a piece’s overall size in the version 12 fixture', () => {
  // v12 stopped being current when alignment marks arrived (9.13). Never
  // regenerated: it is the proof a file from before them still opens.
  expect(readManifest(readFileSync(FIXTURE_V12)).formatVersion).toBe(12);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(12);
  expect(loadProject(readFileSync(FIXTURE_V12)).project).toEqual(fixtureProjectV12());
});

it('holds a seam’s alignment marks in the version 13 fixture', () => {
  // v13 stopped being current when the iron's tooth arrived (9.26). Never
  // regenerated: it is the proof a file from before teeth still opens.
  expect(readManifest(readFileSync(FIXTURE_V13)).formatVersion).toBe(13);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(13);
  const project = loadProject(readFileSync(FIXTURE_V13)).project;
  expect(project).toEqual(fixtureProjectV13());
  // The seam walks, and its marks fall at every fifth pair on both pieces.
  const pairs = alignmentMarks(evaluate(project)).map((mark) => `${mark.holeSetId}:${mark.pair}`);
  expect(pairs.length).toBeGreaterThan(0);
  expect(new Set(pairs.map((pair) => Number(pair.split(':')[1]) % 5))).toEqual(new Set([0]));
});

it('stores which pairs are marked, never where the marks are (§3.3)', () => {
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V13)))['document.json']!);
  const stored = (JSON.parse(raw) as { seams: unknown[] }).seams;

  expect(stored).toEqual([
    {
      a: {
        holeSetId: 'holes-2',
        stretch: { fromAnchor: 'start', kind: 'between', toAnchor: 'end' },
      },
      b: { holeSetId: 'holes-1', stretch: { anchor: 0, kind: 'from', toward: 'next' } },
      id: 'seam-1',
      marks: { kind: 'every', n: 5 },
    },
  ]);
});

it('holds a slit and a round tooth in the version 14 fixture', () => {
  // v14 stopped being current when a piece could be cut as a mirrored pair
  // (Q21). Never regenerated: it is the proof a file from before pairs opens.
  expect(readManifest(readFileSync(FIXTURE_V14)).formatVersion).toBe(14);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(14);
  const project = loadProject(readFileSync(FIXTURE_V14)).project;
  expect(project).toEqual(fixtureProjectV14());
  const teeth = evaluate(project)
    .parts.flatMap((part) => part.features)
    .flatMap((entry) =>
      entry.ok && entry.holes?.tooth !== undefined ? [entry.holes.tooth.kind] : [],
    );
  expect(teeth.sort()).toEqual(['round', 'slit']);
});

it('holds a mirrored pair in the version 15 fixture, as a flag and never its caption', () => {
  // v15 stopped being current when a piece could say its grain (9.22). Never
  // regenerated: it is the proof a file from before grain opens.
  expect(readManifest(readFileSync(FIXTURE_V15)).formatVersion).toBe(15);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(15);
  expect(loadProject(readFileSync(FIXTURE_V15)).project).toEqual(fixtureProjectV15());
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V15)))['document.json']!);
  const parts = (JSON.parse(raw) as { parts: { id: string; mirroredPair?: unknown }[] }).parts;
  expect(parts.filter((part) => part.mirroredPair !== undefined)).toMatchObject([
    { id: 'part-pocket', mirroredPair: true },
  ]);
  expect(raw).not.toMatch(/turn|template over/i);
});

it('holds a piece’s grain in the version 16 fixture, as an angle and never its arrow', () => {
  // v16 stopped being current when a skive band could be derived (9.21).
  // Never regenerated: it is the proof a file from before skive bands opens.
  expect(readManifest(readFileSync(FIXTURE_V16)).formatVersion).toBe(16);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(16);
  expect(loadProject(readFileSync(FIXTURE_V16)).project).toEqual(fixtureProjectV16());
});

it('holds a skive band in the version 17 fixture, as its parameters and never its edges', () => {
  // v17 stopped being current when a piece took its folds' thickness (9.1a).
  // Never regenerated: it is the proof a file from before that opens.
  expect(readManifest(readFileSync(FIXTURE_V17)).formatVersion).toBe(17);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(17);
  expect(loadProject(readFileSync(FIXTURE_V17)).project).toEqual(fixtureProjectV17());
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V17)))['document.json']!);
  const band = (
    JSON.parse(raw) as { parts: { features: { id: string; source: unknown }[] }[] }
  ).parts
    .flatMap((part) => part.features)
    .find((feature) => feature.id === 'skive-1');
  expect(band?.source).toEqual({
    kind: 'derived',
    sourceId: 'cut-1',
    op: {
      type: 'skive-band',
      widthMm: 8,
      thicknessLeftMm: 0.6,
      run: { kind: 'between', fromAnchor: 0, toAnchor: 1 },
    },
  });
});

it('holds a thickness and what a fold folds round in the version 18 fixture, never its allowance', () => {
  // v18 stopped being current when an outline could be opened at a fold (9.1b).
  // Never regenerated: it is the proof a file from before that opens.
  expect(readManifest(readFileSync(FIXTURE_V18)).formatVersion).toBe(18);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(18);
  const { project, notes } = loadProject(readFileSync(FIXTURE_V18));
  expect(project).toEqual(fixtureProjectV18());
  expect(notes).toEqual([]);
  // π · (0.6 + 0.4 + 3), read on open and stored nowhere (§3.3).
  expect(foldAllowance(project, 'shell-fold')).toMatchObject({
    kind: 'reading',
    allowanceMm: Math.PI * 4,
  });
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V18)))['document.json']!);
  expect(raw).not.toMatch(/allowance|12\.56/i);
});

it('opens an outline at its fold in the version 19 fixture, and stores it only as drawn', () => {
  // v19 stopped being current when a gusset could be fitted to its seam (9.1c).
  // Never regenerated: it is the proof a file from before that opens.
  expect(readManifest(readFileSync(FIXTURE_V19)).formatVersion).toBe(19);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(19);
  const { project, notes } = loadProject(readFileSync(FIXTURE_V19));
  expect(project).toEqual(fixtureProjectV19());
  expect(notes).toEqual([]);

  const width = (of: Project) => {
    const { features } = evaluate(of).parts.find(({ part }) => part.id === 'part-shell')!;
    const cut = features.find((entry) => entry.feature.id === 'shell-cut')!;
    if (!cut.ok) throw new Error(cut.problem.code);
    const box = PathOps.bbox(cut.path)!;
    return box.maxX - box.minX;
  };
  // Longer by its fold's reading, where the version 18 file, which reads the
  // same, is as long as it was drawn.
  const reading = foldAllowance(project, 'shell-fold');
  if (reading?.kind !== 'reading') throw new Error('no reading');
  expect(width(project)).toBeCloseTo(190 + reading.allowanceMm, 9);
  expect(width(loadProject(readFileSync(FIXTURE_V18)).project)).toBeCloseTo(190, 9);

  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V19)))['document.json']!);
  const cut = (JSON.parse(raw) as { parts: { features: { id: string }[] }[] }).parts
    .flatMap((part) => part.features)
    .find((feature) => feature.id === 'shell-cut');
  expect(cut).toMatchObject({
    source: { kind: 'shape', shape: { width: 190 } },
    foldAllowance: { foldId: 'shell-fold', side: 'right' },
  });
  expect(raw).not.toMatch(/allowanceMm|"opened"/);
});

it('fits a gusset to its seam in the version 20 fixture, and stores it only as drawn', () => {
  // v20 stopped being current when a hole could say its hardware (9.3a).
  // Never regenerated: it is the proof a file from before that opens.
  expect(readManifest(readFileSync(FIXTURE_V20)).formatVersion).toBe(20);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(20);
  const { project, notes } = loadProject(readFileSync(FIXTURE_V20));
  expect(project).toEqual(fixtureProjectV20());
  expect(notes).toEqual([]);

  const seam = project.seams!.find(({ id }) => id === 'seam-gusset')!;
  // By hand (docs/geometry.md §9b): down one side, along the bottom and up the
  // other of the stitch line, two quarters of 17 mm, and the strip's middle
  // 3.8 mm further out round them.
  expect(gussetReading(project, seam)).toMatchObject({
    kind: 'reading',
    panelMm: expect.closeTo(320 + 17 * Math.PI, 9),
    neededMm: expect.closeTo(320 + 20.8 * Math.PI, 9),
    differenceMm: expect.closeTo(0, 9),
  });

  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V20)))['document.json']!);
  const stored = JSON.parse(raw) as { parts: { features: { id: string }[] }[]; seams: object[] };
  expect(stored.seams.at(-1)).toMatchObject({
    gusset: { side: 'a', joint: 'round-panel', fit: 'end' },
  });
  expect(stored.parts.flatMap((p) => p.features).find((f) => f.id === 'strip-cut')).toMatchObject({
    source: { kind: 'shape', shape: { width: 360 } },
  });
  // Neither a length nor how far it moved is in the file (§3.3).
  expect(raw).not.toMatch(/changeMm|neededMm|differenceMm|385\.3/);
});

it('says what a hole is for in the version 21 fixture, once for a mirrored pair', () => {
  // v21 stopped being current when a hole could be placed from an edge (9.24a).
  // Never regenerated: it is the proof a file from before that opens.
  expect(readManifest(readFileSync(FIXTURE_V21)).formatVersion).toBe(21);
  expect(CURRENT_FORMAT_VERSION).toBeGreaterThan(21);
  const { project, notes } = loadProject(readFileSync(FIXTURE_V21));
  expect(project).toEqual(fixtureProjectV21());
  expect(notes).toEqual([]);

  const snap = { name: 'Line 24 snap', widthMm: 14.3 };
  const originalOf = hardwareOriginals(project);
  const said = project.parts
    .flatMap((part) => part.features)
    .flatMap((f) =>
      f.kind === 'hardware-hole' || f.kind === 'hole-row' ? [[f.id, originalOf(f).fastener]] : [],
    );
  expect(Object.fromEntries(said)).toEqual({
    'hardware-1': undefined,
    'belt-holes': { name: 'Rivet 9 mm', widthMm: 9 },
    'clasp-snap': snap,
    'clasp-snap-2': snap,
    'clasp-stud': undefined,
  });

  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V21)))['document.json']!);
  // Values and no list's id, held by the original alone; nothing worked out.
  expect(raw.match(/"fastener"/g)).toHaveLength(2);
  expect(raw).not.toMatch(/fastenerId|hardwareId|hardwareRefId/);
});

it('places holes from an edge in the version 22 fixture, and stores only which and how far', () => {
  expect(readManifest(readFileSync(FIXTURE_V22)).formatVersion).toBe(CURRENT_FORMAT_VERSION);
  const { project, notes } = loadProject(readFileSync(FIXTURE_V22));
  expect(project).toEqual(fixtureProjectV22());
  expect(notes).toEqual([]);

  const flap = evaluate(project).parts.find((part) => part.part.id === 'part-flap');
  const boxes = (flap?.features ?? []).flatMap((entry) =>
    entry.ok && entry.feature.kind === 'hardware-hole'
      ? [[entry.feature.id, PathOps.bbox(entry.path)] as const]
      : [],
  );
  const centres = boxes.map(([id, box]) => {
    if (box === null) throw new Error(`${id} draws nothing`);
    return [id, [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]];
  });
  // Measured to the corners the edges would meet at, whatever their roundings;
  // from the cut-out, out into the leather.
  expect(Object.fromEntries(centres)).toEqual({
    'flap-snap': [108, 730],
    'flap-corner-snap': [15, 750],
    'flap-rivet': [66, 726],
  });

  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V22)))['document.json']!);
  expect(raw.match(/"from-edge"/g)).toHaveLength(3);
  const saved = JSON.parse(raw) as Project;
  const snap = saved.parts.flatMap((part) => part.features).find((f) => f.id === 'flap-snap');
  expect(Object.keys(snap?.source ?? {}).sort()).toEqual(['kind', 'op', 'sourceId']);
});

it('moves a version 17 file’s fold thicknesses to its pieces, and says where two disagreed', () => {
  // Saved by the version 17 writer, before the field moved, and never to be
  // regenerated: no later writer can put a thickness on a fold.
  const bytes = readFileSync(FIXTURE_V17_FOLDS);
  expect(readManifest(bytes).formatVersion).toBe(17);
  expect(strFromU8(unzipSync(new Uint8Array(bytes))['document.json']!)).toContain(
    'materialThicknessMm',
  );

  const { project, notes } = loadProject(bytes);
  expect(project.parts.map((part) => [part.name, part.leatherThicknessMm])).toEqual([
    ['Outer', 1.2],
    ['Inner', 1.6],
    ['Divider', 1],
    ['Lining', undefined],
  ]);
  expect(notes).toEqual([
    {
      kind: 'fold-thickness-differed',
      partId: 'part-differ',
      partName: 'Inner',
      saidMm: [0.8, 1.6],
      keptMm: 1.6,
    },
  ]);

  // Reported once: saved again, there is nothing left to disagree.
  const saved = saveProject(project, OPTIONS);
  expect(strFromU8(unzipSync(saved)['document.json']!)).not.toContain('materialThicknessMm');
  expect(loadProject(saved)).toMatchObject({ project, notes: [] });
});

it('stores a tooth as its values, never its outlines or a style (§3.3, D25)', () => {
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V14)))['document.json']!);
  const ops = (JSON.parse(raw) as { parts: { features: { source: { op?: unknown } }[] }[] }).parts
    .flatMap((part) => part.features)
    .flatMap((feature) => {
      const op = feature.source.op as { type?: string } | undefined;
      return op?.type === 'stitch-holes' ? [op] : [];
    });

  expect(ops.map((op) => (op as { tooth?: unknown }).tooth)).toEqual([
    { kind: 'slit', lengthMm: 2.387, slantDeg: -45, widthMm: 0.4 },
    { diameterMm: 1.2, kind: 'round' },
  ]);
  expect(raw).not.toMatch(/japanese|french|style/i);
});

it('stores an overall dimension as which corners of the box, never its size (§3.3)', () => {
  const raw = strFromU8(unzipSync(new Uint8Array(readFileSync(FIXTURE_V12)))['document.json']!);
  const stored = (JSON.parse(raw) as { parts: { features: { id: string }[] }[] }).parts
    .flatMap((part) => part.features)
    .find((feature) => feature.id === 'belt-width');

  expect(stored).toMatchObject({
    source: {
      kind: 'measurement',
      a: { kind: 'extent', featureId: 'belt-cut', x: 'min', y: 'max' },
      b: { kind: 'extent', featureId: 'belt-cut', x: 'max', y: 'max' },
    },
  });
  expect(raw).not.toContain('140.0');
});

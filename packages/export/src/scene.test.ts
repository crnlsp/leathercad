import {
  DEFAULT_SETTINGS,
  LAYER_ROLES,
  evaluate,
  type Feature,
  type Part,
  type Project,
} from '@leathercad/domain';
import { PathOps, uniformRadii } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildExportScene, type ExportScene } from './scene.js';

/**
 * What a revision of a project shares with the one before it (PERF-001).
 *
 * The scene is built for every revision the window shows, and history keeps
 * two hundred of them. A part whose geometry did not change prints from the
 * same ink, so a rename costs a caption and not a new circle for every hole.
 */

const base = (id: string) => ({ id, name: id, visible: true, locked: false });

const outline = (width: number): Feature => ({
  ...base('outline'),
  kind: 'cut-contour',
  role: 'outer',
  source: {
    kind: 'shape',
    shape: {
      type: 'rect',
      origin: { x: 0, y: 0 },
      width,
      height: 40,
      radii: uniformRadii(0),
      rotation: 0,
    },
  },
});

const label: Feature = {
  ...base('label'),
  kind: 'text-label',
  source: { kind: 'text', text: 'Glue', at: { x: 5, y: 5 }, sizeMm: 4, rotationRad: 0 },
};

/**
 * Two parts, the second following the first: its stitch line is inset from
 * the panel's outline — a seam spanning two pieces — and its holes sit on it.
 * Moving the outline moves them, with the second part's features untouched.
 */
function seam(width = 80): Project {
  const panel: Part = {
    id: 'panel',
    name: 'Panel',
    quantity: 1,
    features: [outline(width), label],
  };
  const welt: Part = {
    id: 'welt',
    name: 'Welt',
    quantity: 1,
    features: [
      {
        ...base('stitch'),
        kind: 'stitch-line',
        source: {
          kind: 'derived',
          sourceId: 'outline',
          op: { type: 'offset', distanceMm: 3.5, side: 'inward', run: { kind: 'whole' } },
        },
      },
      {
        ...base('holes'),
        kind: 'stitch-hole-set',
        source: {
          kind: 'derived',
          sourceId: 'stitch',
          op: { type: 'stitch-holes', pitchMm: 3.85, mode: 'fit-whole', corners: 'hole-at-corner' },
        },
      },
    ],
  };
  return { id: 'p', name: 'Seam', settings: DEFAULT_SETTINGS, parts: [panel, welt] };
}

/** One part edited as a command edits it: the rest of the project shared. */
function withPart(project: Project, id: string, edit: (part: Part) => Part): Project {
  return { ...project, parts: project.parts.map((part) => (part.id === id ? edit(part) : part)) };
}

const renamed = (project: Project, id: string, name: string): Project =>
  withPart(project, id, (part) => ({ ...part, name }));

const resized = (project: Project, width: number): Project =>
  withPart(project, 'panel', (part) => ({
    ...part,
    features: part.features.map((feature) => (feature.id === 'outline' ? outline(width) : feature)),
  }));

const sceneOf = (project: Project, roles = LAYER_ROLES): ExportScene =>
  buildExportScene(evaluate(project), project.name, roles);

const captionOf = (scene: ExportScene, id: string): string | undefined =>
  scene.parts.find((part) => part.id === id)?.texts.find((text) => text.role === 'annotation')
    ?.source;

describe('a revision shares what it did not change (PERF-001)', () => {
  it('prints a renamed part from the same paths, under its new name', () => {
    const before = seam();
    const after = renamed(before, 'welt', 'Gusset');

    const [panelBefore, weltBefore] = sceneOf(before).parts;
    const [panelAfter, weltAfter] = sceneOf(after).parts;

    expect(panelAfter).toBe(panelBefore);
    expect(weltAfter!.paths).toBe(weltBefore!.paths);
    expect(captionOf(sceneOf(after), 'welt')).toBe('Gusset');
  });

  it('prints the old name again when the rename is undone', () => {
    const before = seam();
    sceneOf(renamed(before, 'welt', 'Gusset'));

    expect(captionOf(sceneOf(before), 'welt')).toBe('Welt');
  });

  it("redraws a part whose stitch line follows another part's outline when that outline moves", () => {
    const before = seam(80);
    const after = resized(before, 120);
    // The welt's features are the same objects in both: only its geometry moved.
    expect(after.parts[1]!.features).toBe(before.parts[1]!.features);

    const weltBefore = sceneOf(before).parts[1]!;
    const weltAfter = sceneOf(after).parts[1]!;

    expect(weltAfter.paths).not.toBe(weltBefore.paths);
    expect(weltAfter.boundsMm.maxX).toBeGreaterThan(weltBefore.boundsMm.maxX + 39);
  });

  it('builds after any run of edits the scene a project sharing nothing builds', () => {
    type Edit =
      | { readonly kind: 'rename'; readonly id: string; readonly name: string }
      | { readonly kind: 'quantity'; readonly id: string; readonly quantity: number }
      | { readonly kind: 'resize'; readonly width: number }
      | { readonly kind: 'hide-holes'; readonly hidden: boolean };
    const arbId = fc.constantFrom('panel', 'welt');
    const arbEdit: fc.Arbitrary<Edit> = fc.oneof(
      fc.record({
        kind: fc.constant('rename' as const),
        id: arbId,
        name: fc.constantFrom('', 'Welt', 'Gusset', 'Panel'),
      }),
      fc.record({
        kind: fc.constant('quantity' as const),
        id: arbId,
        quantity: fc.integer({ min: 1, max: 3 }),
      }),
      fc.record({ kind: fc.constant('resize' as const), width: fc.integer({ min: 20, max: 160 }) }),
      fc.record({ kind: fc.constant('hide-holes' as const), hidden: fc.boolean() }),
    );
    const apply = (project: Project, edit: Edit): Project => {
      switch (edit.kind) {
        case 'rename':
          return renamed(project, edit.id, edit.name);
        case 'quantity':
          return withPart(project, edit.id, (part) => ({ ...part, quantity: edit.quantity }));
        case 'resize':
          return resized(project, edit.width);
        case 'hide-holes':
          return withPart(project, 'welt', (part) => ({
            ...part,
            features: part.features.map((feature) =>
              feature.id === 'holes' ? { ...feature, visible: !edit.hidden } : feature,
            ),
          }));
      }
    };

    fc.assert(
      fc.property(
        fc.array(fc.tuple(arbEdit, fc.subarray([...LAYER_ROLES])), { minLength: 1, maxLength: 8 }),
        (steps) => {
          let project = seam();
          sceneOf(project);
          for (const [edit, roles] of steps) {
            project = apply(project, edit);
            // Built warm, from whatever the revisions before left behind,
            // against a copy that shares no object with any of them.
            expect(sceneOf(project, roles)).toEqual(sceneOf(structuredClone(project), roles));
            expect(sceneOf(project)).toEqual(sceneOf(structuredClone(project)));
          }
        },
      ),
    );
  });
});

describe('a piece’s size on paper (9.37)', () => {
  const captionOver = (width: number, name = 'Keeper') => {
    const part: Part = { id: 'p', name, quantity: 1, features: [outline(width)] };
    const project: Project = { id: 'x', name: 'Test', settings: DEFAULT_SETTINGS, parts: [part] };
    return sceneOf(project).parts[0]!.texts[0]!;
  };

  it('follows the name over a piece as wide as the two, and leaves a narrower one its name', () => {
    expect(captionOver(60).source).toMatch(/^Keeper · 60 × \d+ mm$/);
    expect(captionOver(15).source).toBe('Keeper');
  });

  it('never takes a sheet’s room the piece did not: the words end over it, or are the name', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 5, max: 200, noNaN: true }),
        fc.constantFrom('Keeper', 'A', 'Front card pocket'),
        (width, name) => {
          const { source, glyphs } = captionOver(width, name);
          if (source === name) return;
          const right = Math.max(...glyphs.flatMap((glyph) => PathOps.bbox(glyph)?.maxX ?? []));
          expect(right).toBeLessThanOrEqual(width);
        },
      ),
    );
  });

  it('is its original’s on a mirrored piece, and never the one an edit to that left behind', () => {
    // The original's outline, 5 mm round a stitch line turned `rotation`.
    const stitched = (rotation: number): Feature[] => {
      const { source } = outline(90) as Extract<Feature, { kind: 'cut-contour' }>;
      if (source.kind !== 'shape' || source.shape.type !== 'rect')
        throw new Error('not a rectangle');
      return [
        {
          ...base('stitch'),
          kind: 'stitch-line',
          source: { kind: 'shape', shape: { ...source.shape, rotation } },
        },
        {
          ...outline(90),
          source: {
            kind: 'derived',
            sourceId: 'stitch',
            op: { type: 'offset', distanceMm: 5, side: 'outward', run: { kind: 'whole' } },
          },
        } as Feature,
      ];
    };
    const mirrored: Part = {
      id: 'mirrored',
      name: 'B',
      quantity: 1,
      features: [
        {
          ...outline(90),
          id: 'counterpart',
          source: {
            kind: 'derived',
            sourceId: 'outline',
            op: {
              type: 'mirror',
              axis: { kind: 'line', origin: { x: 200, y: 0 }, angleRad: Math.PI / 2 },
              glideMm: 0,
            },
          },
        } as Feature,
      ],
    };
    const captions = (features: readonly Feature[]) => {
      const original: Part = { id: 'original', name: 'A', quantity: 1, features };
      const parts = [original, mirrored];
      const scene = sceneOf({ id: 'x', name: 'Test', settings: DEFAULT_SETTINGS, parts });
      return [captionOf(scene, 'original'), captionOf(scene, 'mirrored')];
    };

    expect(captions(stitched(0))).toEqual(['A · 100 × 50 mm', 'B · 100 × 50 mm']);
    expect(captions(stitched(Math.PI / 6))).toEqual(['A · 100 × 50 mm', 'B · 100 × 50 mm']);

    // The stitch line deleted and the outline kept as drawn: the same path,
    // with no rectangle to be read along any more. The counterpart's features
    // are the objects they were, and so is all it is drawn from.
    const turned = stitched(Math.PI / 6);
    expect(captions(turned)).toEqual(['A · 100 × 50 mm', 'B · 100 × 50 mm']);
    const alone: Part = { id: 'original', name: 'A', quantity: 1, features: turned };
    const { parts } = evaluate({
      id: 'x',
      name: 'Test',
      settings: DEFAULT_SETTINGS,
      parts: [alone],
    });
    const entry = parts[0]!.features[1]!;
    if (!entry.ok) throw new Error('the outline failed');
    const kept = { ...entry.feature, source: { kind: 'path', path: entry.path } } as Feature;
    const [a, b] = captions([kept]);
    expect(a).not.toBe('A · 100 × 50 mm');
    expect(b).toBe(a!.replace('A', 'B'));
  });
});

import {
  DEFAULT_SETTINGS,
  type FromEdge,
  type Part,
  type Project,
  type Tooth,
} from '@leathercad/domain';
import { polyline, uniformRadii, type CornerRadii, type Vec2 } from '@leathercad/geometry';

/**
 * The project behind `fixtures/format/v1.lcp`.
 *
 * One of every parametric shape and one drawn path, so the fixture exercises
 * each branch of the persisted union. It is the baseline for format version 1:
 * whatever the migration chain grows to, it must still open this file and
 * produce this project.
 *
 * Regenerate with `UPDATE_FIXTURES=1 pnpm test packages/persist`. Regenerating
 * changes what version 1 *means*, so do it only when version 1 genuinely
 * changes — which, once something has shipped, is never (docs/file-format.md
 * §4.2 rule 1).
 */
/**
 * The project behind `fixtures/format/v2.lcp`.
 *
 * Version 2's addition is the derivation chain, so the fixture holds one: a
 * panel, the stitch line that follows it, and the holes that follow that. The
 * chain is what a v2 reader must be able to reconstruct, and the holes
 * themselves are *not* in the file — evaluation recomputes them.
 */
export function fixtureProjectV2(): Project {
  return {
    id: 'fixture-v2',
    name: 'Format baseline v2',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        id: 'part-panel',
        name: 'Panel',
        quantity: 1,
        features: [
          {
            id: 'cut-1',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width: 105,
                height: 75,
                radii: uniformRadii(8),
                rotation: 0,
              },
            },
          },
          {
            id: 'stitch-1',
            kind: 'stitch-line',
            name: 'Stitch line',
            visible: true,
            locked: false,
            source: {
              kind: 'derived',
              sourceId: 'cut-1',
              op: {
                type: 'offset',
                distanceMm: 3.5,
                side: 'inward',
                run: { kind: 'whole' },
              },
            },
          },
          {
            id: 'holes-1',
            kind: 'stitch-hole-set',
            name: 'Stitch holes',
            visible: true,
            locked: false,
            source: {
              kind: 'derived',
              sourceId: 'stitch-1',
              op: {
                type: 'stitch-holes',
                pitchMm: 3.85,
                mode: 'fit-whole',
                corners: 'hole-at-corner',
                ironLabel: 'KS Blade 3.85 mm',
              },
            },
          },
        ],
      },
      {
        id: 'part-pocket',
        name: 'Pocket',
        quantity: 2,
        features: [
          {
            id: 'cut-2',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width: 95,
                height: 60,
                radii: uniformRadii(4),
                rotation: 0,
              },
            },
          },
          {
            id: 'stitch-2',
            kind: 'stitch-line',
            name: 'Stitch line',
            visible: true,
            locked: false,
            source: {
              kind: 'derived',
              sourceId: 'cut-2',
              op: {
                // Three sides: the top edge of a pocket is left open. This is
                // the ordinary seam, and it is why runs exist.
                type: 'offset',
                distanceMm: 3.5,
                side: 'inward',
                run: { kind: 'between', fromAnchor: 0, toAnchor: 3 },
              },
            },
          },
        ],
      },
    ],
  };
}

export function fixtureProject(): Project {
  return {
    id: 'fixture-project',
    name: 'Format baseline',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        id: 'part-rect',
        name: 'Panel',
        quantity: 2,
        features: [
          {
            id: 'feat-rect',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width: 105,
                height: 75,
                radii: uniformRadii(8),
                rotation: 0,
              },
            },
          },
        ],
      },
      {
        id: 'part-circle',
        name: 'Rivet hole',
        quantity: 4,
        features: [
          {
            id: 'feat-circle',
            kind: 'cut-contour',
            role: 'inner',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: { type: 'circle', centre: { x: 20, y: 20 }, radius: 2.5 },
            },
          },
        ],
      },
      {
        id: 'part-arc',
        name: 'Strap curve',
        quantity: 1,
        features: [
          {
            id: 'feat-arc',
            kind: 'marking-line',
            purpose: 'alignment',
            name: 'Line',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'arc',
                centre: { x: 50, y: 30 },
                radius: 18,
                startAngle: 0,
                // A round number of radians on purpose: the serialiser rounds
                // every number to six decimals, so an angle like PI/3 comes
                // back very slightly different and the corpus could then only
                // assert approximate equality. See `arcs round-trip` in
                // lcp.test.ts for the behaviour that applies to real arcs.
                sweepAngle: 1.5,
              },
            },
          },
        ],
      },
    ],
  };
}

/**
 * The project behind `fixtures/format/v3.lcp`.
 *
 * Everything version 2 held, plus the hardware hole that is the reason the
 * version moved. Built *from* `fixtureProjectV2` rather than restated, so
 * "one of every persisted kind" cannot drift between the two — a kind added
 * to the v2 baseline is automatically in this one.
 *
 * Note the hole's geometry: a `circle` shape, a variant version 2 already
 * understood. The format grew by a feature kind, not by a new way of holding
 * a position, which is why `v2_to_v3` is an identity.
 */
export function fixtureProjectV3(): Project {
  const previous = fixtureProjectV2();
  const [panel, ...rest] = previous.parts;

  return {
    ...previous,
    id: 'fixture-v3',
    name: 'Format baseline v3',
    parts: [
      {
        ...panel!,
        features: [
          ...panel!.features,
          {
            id: 'hardware-1',
            kind: 'hardware-hole',
            hardwareType: 'rivet',
            name: 'Rivet 4 mm',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              // A 4 mm punch: the record holds the radius.
              shape: { type: 'circle', centre: { x: 12, y: 12 }, radius: 2 },
            },
          },
        ],
      },
      ...rest,
    ],
  };
}

/**
 * The project behind `fixtures/format/v4.lcp`.
 *
 * Everything version 3 held, plus a frozen stitch line: the reason the version
 * moved (slice 4.2b, ADR 0009). Built from `fixtureProjectV3` so "one of every
 * persisted kind" cannot drift between versions.
 */
export function fixtureProjectV4(): Project {
  const previous = fixtureProjectV3();
  const [panel, ...rest] = previous.parts;

  return {
    ...previous,
    id: 'fixture-v4',
    name: 'Format baseline v4',
    parts: [
      {
        ...panel!,
        features: [
          ...panel!.features,
          {
            id: 'frozen-1',
            kind: 'stitch-line',
            name: 'Stitch line',
            visible: true,
            locked: false,
            frozenFrom: 'Outline',
            source: {
              kind: 'path',
              path: polyline(
                [
                  { x: 10, y: 10 },
                  { x: 95, y: 10 },
                  { x: 95, y: 65 },
                  { x: 10, y: 65 },
                ],
                true,
              ),
            },
          },
        ],
      },
      ...rest,
    ],
  };
}

/**
 * Version 5: everything version 4 held, plus a text label.
 *
 * The reason the version moved (slice 4.11b): free words the user typed, with
 * their position and size but never their outlines — those are regenerated by
 * the vendored typeface on load.
 */
export function fixtureProjectV5(): Project {
  const previous = fixtureProjectV4();
  const [panel, ...rest] = previous.parts;

  return {
    ...previous,
    id: 'fixture-v5',
    name: 'Format baseline v5',
    parts: [
      {
        ...panel!,
        features: [
          ...panel!.features,
          {
            id: 'label-1',
            kind: 'text-label',
            name: 'Fold przed szyciem',
            visible: true,
            locked: false,
            source: {
              kind: 'text',
              // Polish on purpose: the characters that could not be exported at
              // all before slice 4.11a have to survive a round trip too.
              text: 'Fold przed szyciem',
              at: { x: 12, y: 30 },
              sizeMm: 3,
              rotationRad: 0,
            },
          },
        ],
      },
      ...rest,
    ],
  };
}

/**
 * Version 6 — a mirrored counterpart.
 *
 * The v5 baseline with a second part whose outline is `cut-1` reflected across
 * a vertical axis and slid along it. What this fixture proves is that the
 * counterpart's **placement** survives a round trip while its **geometry**
 * does not exist in the file at all: a mirror is a relationship, and the shape
 * is recomputed on load like every other derived feature (file-format.md §3.3).
 */
export function fixtureProjectV6(): Project {
  const previous = fixtureProjectV5();

  return {
    ...previous,
    id: 'fixture-v6',
    name: 'Format baseline v6',
    parts: [
      ...previous.parts,
      {
        id: 'part-mirror',
        name: 'Panel mirrored',
        quantity: 1,
        features: [
          {
            id: 'mirror-1',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline mirrored',
            visible: true,
            locked: false,
            source: {
              kind: 'derived',
              sourceId: 'cut-1',
              op: {
                type: 'mirror',
                // A horizontal axis: the wallet case, one piece either side of
                // a fold. Chosen over a vertical one so every number here
                // survives the writer's six-decimal rounding exactly, which
                // keeps this fixture an equality check rather than a
                // near-equality one. What the rounding does to an angle is
                // pinned separately in `fixture.test.ts`.
                // `kind` is what `v6_to_v7` adds. This function describes the
                // project a v6 file **loads as**, which until that migration
                // was the same thing as what the v6 writer wrote — the first
                // time the two have differed.
                axis: { kind: 'line' as const, origin: { x: 0, y: -10 }, angleRad: 0 },
                glideMm: 5,
              },
            },
          },
        ],
      },
    ],
  };
}

/**
 * Version 7 — a mirror that tracks a fold.
 *
 * The v6 baseline plus the shape 4.8b added: a part with a fold line down it
 * and a cut-out mirrored **across that fold** rather than across a captured
 * line. So the corpus holds both arms of the axis union, not one.
 *
 * What it proves on reload: the fold reference survives, and the counterpart's
 * geometry is still recomputed from two inputs rather than stored.
 */
export function fixtureProjectV7(): Project {
  const previous = fixtureProjectV6();

  return {
    ...previous,
    id: 'fixture-v7',
    name: 'Format baseline v7',
    parts: [
      ...previous.parts,
      {
        id: 'part-shell',
        name: 'Shell',
        quantity: 1,
        features: [
          {
            id: 'shell-cut',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width: 190,
                height: 95,
                radii: uniformRadii(6),
                rotation: 0,
              },
            },
          },
          {
            id: 'shell-fold',
            kind: 'fold-line',
            direction: 'valley',
            name: 'Fold',
            visible: true,
            locked: false,
            source: {
              kind: 'path',
              path: polyline(
                [
                  { x: 95, y: 0 },
                  { x: 95, y: 95 },
                ],
                false,
              ),
            },
          },
          {
            id: 'shell-slot',
            kind: 'cut-contour',
            role: 'inner',
            name: 'Card slot',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 12, y: 20 },
                width: 70,
                height: 6,
                radii: uniformRadii(3),
                rotation: 0,
              },
            },
          },
          {
            id: 'shell-slot-mirrored',
            kind: 'cut-contour',
            role: 'inner',
            name: 'Card slot mirrored',
            visible: true,
            locked: false,
            source: {
              kind: 'derived',
              sourceId: 'shell-slot',
              op: { type: 'mirror', axis: { kind: 'fold', foldId: 'shell-fold' }, glideMm: 0 },
            },
          },
        ],
      },
    ],
  };
}

/**
 * Version 8 — a dimension.
 *
 * The v7 baseline plus a measurement between two corners of the shell's
 * outline. What it proves on reload is that the **references** survive and the
 * **value does not exist**: the number is read from the model, so an improved
 * layout or a resized panel changes what a reader sees without the file
 * changing at all.
 */
export function fixtureProjectV8(): Project {
  const previous = fixtureProjectV7();

  return {
    ...previous,
    id: 'fixture-v8',
    name: 'Format baseline v8',
    parts: previous.parts.map((part) =>
      part.id !== 'part-shell'
        ? part
        : {
            ...part,
            features: [
              ...part.features,
              {
                id: 'shell-width',
                kind: 'measurement',
                name: 'Width',
                visible: true,
                locked: false,
                source: {
                  kind: 'measurement',
                  measure: 'horizontal',
                  a: { kind: 'anchor', featureId: 'shell-cut', anchor: 1 },
                  b: { kind: 'anchor', featureId: 'shell-cut', anchor: 2 },
                  offsetMm: 10,
                  precision: 1,
                },
              },
            ],
          },
    ),
  };
}

/**
 * Version 9 — the project says which paper it prints on.
 *
 * Same drawing as version 8. What is new is two fields in `settings`, which is
 * the whole point of the version: the fixture's job is to prove that a file
 * written before the choice existed still opens and still prints A4 portrait.
 */
export function fixtureProjectV9(): Project {
  const previous = fixtureProjectV8();

  return {
    ...previous,
    id: 'fixture-v9',
    name: 'Format baseline v9',
    settings: { ...previous.settings, paper: 'A4', orientation: 'portrait' },
  };
}

/** Version 10 keeps horizontal, vertical and diagonal construction guides. */
export function fixtureProjectV10(): Project {
  return {
    ...fixtureProjectV9(),
    id: 'fixture-v10',
    name: 'Format baseline v10',
    guides: [
      { id: 'guide-horizontal', origin: { x: 0, y: 15 }, angleRad: 0 },
      { id: 'guide-vertical', origin: { x: 40, y: 0 }, angleRad: Math.PI / 2 },
      { id: 'guide-diagonal', origin: { x: 10, y: 20 }, angleRad: Math.PI / 4 },
    ],
  };
}

/**
 * Version 11 — a row of holes along a marking line (4.14).
 *
 * A belt end with its adjustment holes: an outline, a line down its middle,
 * and the row that follows it. What the file holds is the pitch and the
 * radius; the five holes are not in it, and evaluation places them.
 */
export function fixtureProjectV11(): Project {
  const previous = fixtureProjectV10();
  const base = { visible: true, locked: false };

  return {
    ...previous,
    id: 'fixture-v11',
    name: 'Format baseline v11',
    parts: [
      ...previous.parts,
      {
        id: 'part-belt',
        name: 'Belt end',
        quantity: 1,
        features: [
          {
            ...base,
            id: 'belt-cut',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width: 140,
                height: 30,
                radii: uniformRadii(0),
                rotation: 0,
              },
            },
          },
          {
            ...base,
            id: 'belt-line',
            kind: 'marking-line',
            purpose: 'alignment',
            name: 'Alignment',
            source: {
              kind: 'path',
              path: polyline(
                [
                  { x: 20, y: 15 },
                  { x: 120, y: 15 },
                ],
                false,
              ),
            },
          },
          {
            ...base,
            id: 'belt-holes',
            kind: 'hole-row',
            name: 'Row of holes',
            source: {
              kind: 'derived',
              sourceId: 'belt-line',
              op: { type: 'hole-row', pitchMm: 25, radiusMm: 2 },
            },
          },
        ],
      },
    ],
  };
}

/**
 * Version 12 — a piece's overall size (Q15).
 *
 * The belt end's width and height, each between two corners of the box its
 * outline fills. What the file holds is which corners; the 140 and the 30
 * are read from the outline on every load.
 */
export function fixtureProjectV12(): Project {
  const previous = fixtureProjectV11();
  const overall = (
    id: string,
    measure: 'horizontal' | 'vertical',
    a: { x: 'min' | 'max'; y: 'min' | 'max' },
    b: { x: 'min' | 'max'; y: 'min' | 'max' },
  ) => ({
    id,
    kind: 'measurement' as const,
    name: 'Dimension',
    visible: true,
    locked: false,
    source: {
      kind: 'measurement' as const,
      measure,
      a: { kind: 'extent' as const, featureId: 'belt-cut', ...a },
      b: { kind: 'extent' as const, featureId: 'belt-cut', ...b },
      offsetMm: 8,
      precision: 1 as const,
    },
  });

  return {
    ...previous,
    id: 'fixture-v12',
    name: 'Format baseline v12',
    parts: previous.parts.map((part) =>
      part.id !== 'part-belt'
        ? part
        : {
            ...part,
            features: [
              ...part.features,
              overall('belt-width', 'horizontal', { x: 'min', y: 'max' }, { x: 'max', y: 'max' }),
              overall('belt-height', 'vertical', { x: 'min', y: 'min' }, { x: 'min', y: 'max' }),
            ],
          },
    ),
  };
}

/**
 * Version 13 — alignment marks (9.13).
 *
 * The pocket's stitching gets its holes and is sewn to the panel's, with a
 * mark at every fifth pair. What the file holds is which pairs; where the
 * marks fall is read from the holes on every load.
 */
export function fixtureProjectV13(): Project {
  const previous = fixtureProjectV12();
  return {
    ...previous,
    id: 'fixture-v13',
    name: 'Format baseline v13',
    parts: previous.parts.map((part) =>
      part.id !== 'part-pocket'
        ? part
        : {
            ...part,
            features: [
              ...part.features,
              {
                id: 'holes-2',
                kind: 'stitch-hole-set' as const,
                name: 'Stitch holes',
                visible: true,
                locked: false,
                source: {
                  kind: 'derived' as const,
                  sourceId: 'stitch-2',
                  op: {
                    type: 'stitch-holes' as const,
                    pitchMm: 3.85,
                    mode: 'fit-whole' as const,
                    corners: 'hole-at-corner' as const,
                  },
                },
              },
            ],
          },
    ),
    seams: [
      {
        id: 'seam-1',
        a: {
          holeSetId: 'holes-2',
          stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
        },
        b: { holeSetId: 'holes-1', stretch: { kind: 'from', anchor: 0, toward: 'next' } },
        marks: { kind: 'every', n: 5 },
      },
    ],
  };
}

/**
 * Version 14 — the iron's tooth (9.26).
 *
 * The panel's holes are pricked by an inverse Japanese iron, a slit, and the
 * pocket's by a round prong. What the file holds is the tooth's values; the
 * outlines a laser cuts are drawn from them on every export.
 */
export function fixtureProjectV14(): Project {
  const previous = fixtureProjectV13();
  const teeth: Readonly<Record<string, Tooth>> = {
    'holes-1': { kind: 'slit', lengthMm: 2.387, widthMm: 0.4, slantDeg: -45 },
    'holes-2': { kind: 'round', diameterMm: 1.2 },
  };
  return {
    ...previous,
    id: 'fixture-v14',
    name: 'Format baseline v14',
    parts: previous.parts.map((part) => ({
      ...part,
      features: part.features.map((feature) => {
        const tooth = teeth[feature.id];
        if (tooth === undefined || feature.kind !== 'stitch-hole-set') return feature;
        const { source } = feature;
        if (source.kind !== 'derived' || source.op.type !== 'stitch-holes') return feature;
        return { ...feature, source: { ...source, op: { ...source.op, tooth } } };
      }),
    })),
  };
}

/**
 * Version 15 — a piece cut as a mirrored pair (Q21).
 *
 * The pocket, cut twice, is a left and a right: one with the template turned
 * over. What the file holds is the flag; the caption that says so is worded on
 * every print.
 */
export function fixtureProjectV15(): Project {
  const previous = fixtureProjectV14();
  return {
    ...previous,
    id: 'fixture-v15',
    name: 'Format baseline v15',
    parts: previous.parts.map((part) =>
      part.id === 'part-pocket' ? { ...part, mirroredPair: true as const } : part,
    ),
  };
}

/**
 * Version 16 — a piece's grain (9.22).
 *
 * The panel's grain runs up it, across the fold: what the file holds is the
 * angle; the arrow is drawn on every evaluation.
 */
export function fixtureProjectV16(): Project {
  const previous = fixtureProjectV15();
  return {
    ...previous,
    id: 'fixture-v16',
    name: 'Format baseline v16',
    parts: previous.parts.map((part) =>
      part.id === 'part-panel' ? { ...part, grainDeg: 90 } : part,
    ),
  };
}

/**
 * Version 17 — a skive band (9.21).
 *
 * The panel is skived 8 mm in along the short side from corner 0 to corner 1,
 * down to 0.6 mm: the file holds the width, the thickness left and the run;
 * the band's inner edge and its hatching are drawn on every evaluation.
 */
export function fixtureProjectV17(): Project {
  const previous = fixtureProjectV16();
  return {
    ...previous,
    id: 'fixture-v17',
    name: 'Format baseline v17',
    parts: previous.parts.map((part) =>
      part.id === 'part-panel'
        ? {
            ...part,
            features: [
              ...part.features,
              {
                id: 'skive-1',
                kind: 'marking-line',
                purpose: 'skive',
                name: 'Skive',
                visible: true,
                locked: false,
                source: {
                  kind: 'derived',
                  sourceId: 'cut-1',
                  op: {
                    type: 'skive-band',
                    widthMm: 8,
                    thicknessLeftMm: 0.6,
                    run: { kind: 'between', fromAnchor: 0, toAnchor: 1 },
                  },
                },
              },
            ],
          }
        : part,
    ),
  };
}

/**
 * Version 18 — a piece's thickness, and what a fold folds round (9.1a).
 *
 * The shell is 1.2 mm leather and folds round the panel, 0.8 mm, with 3 mm of
 * notes between them: the file holds those three numbers and which piece is
 * which; the allowance is read from them on every evaluation.
 */
export function fixtureProjectV18(): Project {
  const previous = fixtureProjectV17();
  const thickness: Readonly<Record<string, number>> = { 'part-shell': 1.2, 'part-panel': 0.8 };
  return {
    ...previous,
    id: 'fixture-v18',
    name: 'Format baseline v18',
    parts: previous.parts.map((part) => {
      const leatherThicknessMm = thickness[part.id];
      return {
        ...part,
        ...(leatherThicknessMm === undefined ? {} : { leatherThicknessMm }),
        features: part.features.map((feature) =>
          feature.id === 'shell-fold' && feature.kind === 'fold-line'
            ? {
                ...feature,
                nesting: { layer: 'outer', otherPartId: 'part-panel', betweenMm: 3 },
              }
            : feature,
        ),
      };
    }),
  };
}

/**
 * Version 19 — an outline opened at its fold by the fold's allowance (9.1b).
 *
 * The file says which fold and which side moves out, beside the 190 mm outline
 * as it was drawn; what it is cut to is worked out on every evaluation.
 */
export function fixtureProjectV19(): Project {
  const previous = fixtureProjectV18();
  return {
    ...previous,
    id: 'fixture-v19',
    name: 'Format baseline v19',
    parts: previous.parts.map((part) => ({
      ...part,
      features: part.features.map((feature) =>
        feature.id === 'shell-cut' && feature.kind === 'cut-contour'
          ? { ...feature, foldAllowance: { foldId: 'shell-fold', side: 'right' } }
          : feature,
      ),
    })),
  };
}

/**
 * Version 20 — a gusset fitted to its seam (9.1c).
 *
 * A front with rounded bottom corners, and a strip drawn 360 mm long that runs
 * round its cut edge. The file says that much; what the strip is cut to is
 * worked out on every evaluation, from the front's stitching and the strip's
 * 1.6 mm.
 */
export function fixtureProjectV20(): Project {
  const previous = fixtureProjectV19();
  return {
    ...previous,
    id: 'fixture-v20',
    name: 'Format baseline v20',
    parts: [
      ...previous.parts,
      stitchedPart(
        'front',
        'Front',
        { x: 0, y: 300 },
        { width: 160, height: 120 },
        { bottomLeft: 20, bottomRight: 20, topRight: 0, topLeft: 0 },
        { from: 2, to: 1 },
        2,
      ),
      stitchedPart(
        'strip',
        'Gusset',
        { x: 0, y: 500 },
        { width: 360, height: 40 },
        uniformRadii(0),
        { from: 3, to: 0 },
        1.6,
      ),
    ],
    seams: [
      ...(previous.seams ?? []),
      {
        id: 'seam-gusset',
        a: {
          holeSetId: 'strip-holes',
          stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
        },
        b: {
          holeSetId: 'front-holes',
          stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' },
        },
        gusset: { side: 'a', joint: 'round-panel', fit: 'end' },
      },
    ],
  };
}

/** A rectangle stitched 3 mm in, from one of its corners to another. */
function stitchedPart(
  id: string,
  name: string,
  origin: Vec2,
  size: { readonly width: number; readonly height: number },
  radii: CornerRadii,
  run: { readonly from: number; readonly to: number },
  leatherThicknessMm: number,
): Part {
  const common = { visible: true, locked: false } as const;
  return {
    id: `part-${id}`,
    name,
    quantity: 1,
    leatherThicknessMm,
    features: [
      {
        id: `${id}-cut`,
        kind: 'cut-contour',
        role: 'outer',
        name: 'Outline',
        ...common,
        source: { kind: 'shape', shape: { type: 'rect', origin, ...size, radii, rotation: 0 } },
      },
      {
        id: `${id}-line`,
        kind: 'stitch-line',
        name: 'Stitch line',
        ...common,
        source: {
          kind: 'derived',
          sourceId: `${id}-cut`,
          op: {
            type: 'offset',
            distanceMm: 3,
            side: 'inward',
            run: { kind: 'between', fromAnchor: run.from, toAnchor: run.to },
          },
        },
      },
      {
        id: `${id}-holes`,
        kind: 'stitch-hole-set',
        name: 'Stitch holes',
        ...common,
        source: {
          kind: 'derived',
          sourceId: `${id}-line`,
          op: {
            type: 'stitch-holes',
            pitchMm: 3.85,
            mode: 'fit-whole',
            corners: 'continuous',
            ironLabel: 'KS Blade 3.85 mm',
          },
        },
      },
    ],
  };
}

/**
 * Version 21 — holes that know their hardware (9.3a).
 *
 * A clasp with a snap mirrored across its fold, whose counterpart says no
 * hardware of its own, and a stud: a kind no older file has. The belt's row of
 * holes says its rivets.
 */
export function fixtureProjectV21(): Project {
  const previous = fixtureProjectV20();
  const base = { visible: true, locked: false } as const;
  return {
    ...previous,
    id: 'fixture-v21',
    name: 'Format baseline v21',
    parts: [
      ...previous.parts.map((part) => ({
        ...part,
        features: part.features.map((feature) =>
          feature.id === 'belt-holes' && feature.kind === 'hole-row'
            ? {
                ...feature,
                name: 'Row of holes (Rivet 9 mm)',
                fastener: { name: 'Rivet 9 mm', widthMm: 9 },
              }
            : feature,
        ),
      })),
      {
        id: 'part-clasp',
        name: 'Clasp',
        quantity: 1,
        features: [
          {
            ...base,
            id: 'clasp-cut',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 600 },
                width: 120,
                height: 40,
                radii: uniformRadii(4),
                rotation: 0,
              },
            },
          },
          {
            ...base,
            id: 'clasp-fold',
            kind: 'fold-line',
            direction: 'valley',
            name: 'Fold (valley)',
            source: {
              kind: 'path',
              path: polyline(
                [
                  { x: 60, y: 600 },
                  { x: 60, y: 640 },
                ],
                false,
              ),
            },
          },
          {
            ...base,
            id: 'clasp-snap',
            kind: 'hardware-hole',
            hardwareType: 'snap',
            name: 'Line 24 snap',
            fastener: { name: 'Line 24 snap', widthMm: 14.3 },
            source: {
              kind: 'shape',
              shape: { type: 'circle', centre: { x: 20, y: 620 }, radius: 2 },
            },
          },
          {
            ...base,
            id: 'clasp-snap-2',
            kind: 'hardware-hole',
            hardwareType: 'snap',
            name: 'Line 24 snap mirrored',
            source: {
              kind: 'derived',
              sourceId: 'clasp-snap',
              op: { type: 'mirror', axis: { kind: 'fold', foldId: 'clasp-fold' }, glideMm: 0 },
            },
          },
          {
            ...base,
            id: 'clasp-stud',
            kind: 'hardware-hole',
            hardwareType: 'stud',
            name: 'Stud 3 mm',
            source: {
              kind: 'shape',
              shape: { type: 'circle', centre: { x: 45, y: 620 }, radius: 1.5 },
            },
          },
        ],
      },
    ],
  };
}

/**
 * Version 22 — holes placed from an edge (9.24a).
 *
 * A flap with a snap in the middle of its rounded end and one in from two edges
 * that meet at a corner, and a cut-out with a rivet beside it, measured out into
 * the leather. One of the snaps says its hardware.
 */
export function fixtureProjectV22(): Project {
  const previous = fixtureProjectV21();
  const base = { visible: true, locked: false } as const;
  const placed = (sourceId: string, op: FromEdge) =>
    ({ kind: 'hardware-hole', source: { kind: 'derived', sourceId, op } }) as const;
  return {
    ...previous,
    id: 'fixture-v22',
    name: 'Format baseline v22',
    parts: [
      ...previous.parts,
      {
        id: 'part-flap',
        name: 'Flap',
        quantity: 1,
        features: [
          {
            ...base,
            id: 'flap-cut',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 700 },
                width: 120,
                height: 60,
                radii: { bottomLeft: 0, bottomRight: 20, topRight: 12, topLeft: 0 },
                rotation: 0,
              },
            },
          },
          {
            ...base,
            id: 'flap-window',
            kind: 'cut-contour',
            role: 'inner',
            name: 'Cut-out',
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 30, y: 720 },
                width: 30,
                height: 20,
                radii: uniformRadii(0),
                rotation: 0,
              },
            },
          },
          {
            ...base,
            id: 'flap-snap',
            hardwareType: 'snap',
            name: 'Line 24 snap',
            fastener: { name: 'Line 24 snap', widthMm: 14.3 },
            ...placed('flap-cut', {
              type: 'from-edge',
              radiusMm: 2,
              edge: 0,
              insetMm: 12,
              along: { from: 'middle', offsetMm: 0 },
            }),
          },
          {
            ...base,
            id: 'flap-corner-snap',
            hardwareType: 'snap',
            name: 'Snap 4 mm',
            ...placed('flap-cut', {
              type: 'from-edge',
              radiusMm: 2,
              edge: 1,
              insetMm: 10,
              along: { from: 'side', side: 'after', insetMm: 15 },
            }),
          },
          {
            ...base,
            id: 'flap-rivet',
            hardwareType: 'rivet',
            name: 'Rivet 3 mm',
            ...placed('flap-window', {
              type: 'from-edge',
              radiusMm: 1.5,
              edge: 0,
              insetMm: 6,
              along: { from: 'middle', offsetMm: -4 },
            }),
          },
        ],
      },
    ],
  };
}

import { DEFAULT_SETTINGS, evaluate, toothOfStyle } from '@leathercad/domain';
import type {
  Diagnostic,
  Feature,
  LayerRole,
  Part,
  Project,
  ResolvedPart,
  ResolvedProject,
  Tooth,
} from '@leathercad/domain';
import { PathOps, SegmentOps, Shapes, uniformRadii, type Path } from '@leathercad/geometry';
import { FONT, layoutText, placedText } from '@leathercad/typography';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DIAGNOSTIC_COLOURS,
  buildDisplayList,
  type BuildOptions,
  type Caption,
} from './buildDisplayList.js';
import { ROLE_STROKES, type DisplayItem } from './displayList.js';
import { CANVAS, DIMENSION_MARKS, GROUND, NOMINAL_IRON } from './theme/index.js';
import { TRUE_SIZE_CSS_PX_PER_MM, type ViewportView } from './view.js';

/** The piece fills: the leather itself (R-02). */
const isPieceFill = (item: DisplayItem): boolean =>
  item.kind === 'fill' &&
  (item.colour === GROUND.pieceFill || item.colour === GROUND.pieceFillSelected);

/** Everything except the part caption and the piece's fill, which every part now carries. */
const drawing = (items: readonly DisplayItem[]): DisplayItem[] =>
  items.filter((item) => item.kind !== 'document-text' && !isPieceFill(item));

const outline: Feature = {
  id: 'cut-1',
  kind: 'cut-contour',
  role: 'outer',
  name: 'Outline',
  visible: true,
  locked: false,
  source: { kind: 'path', path: Shapes.rect({ x: 0, y: 0 }, 100, 60) },
};

const stitchLine: Feature = {
  id: 'stitch-1',
  kind: 'stitch-line',
  name: 'Stitch line',
  visible: true,
  locked: false,
  source: {
    kind: 'derived',
    sourceId: 'cut-1',
    op: { type: 'offset', distanceMm: 60, side: 'inward', run: { kind: 'whole' } },
  },
};

const failedAt = PathOps.polyline(
  [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ],
  false,
);

function resolved(features: Feature[], failed: string[] = [], override?: Part): ResolvedProject {
  const part: Part = override ?? { id: 'part-1', name: 'Panel', quantity: 1, features };
  return {
    project: {
      id: 'p',
      name: 'Test',
      settings: DEFAULT_SETTINGS,
      parts: [part],
    },
    parts: [
      {
        part,
        features: features.map((feature) =>
          failed.includes(feature.id)
            ? {
                ok: false,
                feature,
                problem: {
                  code: 'OFFSET_COLLAPSED',
                  facts: {
                    featureId: feature.id,
                    featureName: feature.name,
                    distanceMm: 60,
                    side: 'inward',
                  },
                },
              }
            : {
                ok: true,
                feature,
                role: feature.kind === 'cut-contour' ? 'cut' : 'stitch',
                path: Shapes.rect({ x: 0, y: 0 }, 100, 60),
                anchors: [],
              },
        ),
      },
    ],
  };
}

const collapse: Diagnostic = {
  problem: {
    code: 'OFFSET_COLLAPSED',
    facts: { featureId: 'stitch-1', featureName: 'Stitch line', distanceMm: 60, side: 'inward' },
  },
  severity: 'error',
  partId: 'part-1',
  featureId: 'stitch-1',
  related: [],
  location: { kind: 'path', path: failedAt },
};

const crossings: Diagnostic = {
  problem: {
    code: 'CONTOUR_SELF_INTERSECTS',
    facts: { featureId: 'cut-1', featureName: 'Outline', crossings: 1 },
  },
  severity: 'error',
  partId: 'part-1',
  featureId: 'cut-1',
  related: [],
  location: { kind: 'points', points: [{ x: 25, y: 25 }] },
};

describe('diagnostics on the canvas', () => {
  // UI Foundations §8.5 (F.5): a failure marks the failure, not its source.
  // It used to redraw the healthy outline dashed in red, so the one feature
  // that was fine turned red and the one that had failed was invisible.
  const markers = (items: readonly DisplayItem[]) => items.filter((i) => i.kind === 'marker');

  it('draws nothing extra when nothing is wrong', () => {
    expect(drawing(buildDisplayList(resolved([outline])).items)).toHaveLength(1);
  });

  it('marks a failure with a marker, and leaves its healthy source alone', () => {
    const list = buildDisplayList(resolved([outline, stitchLine], ['stitch-1']), {
      diagnostics: [collapse],
    });

    // The outline draws as an outline — no second copy in the severity colour.
    const paths = list.items.filter((i) => i.kind === 'path');
    expect(paths).toHaveLength(1);
    if (paths[0]!.kind === 'path') expect(paths[0]!.stroke.colour).toBe(ROLE_STROKES.cut.colour);

    const [marker] = markers(list.items);
    expect(marker).toMatchObject({
      kind: 'marker',
      glyph: 'error',
      colour: DIAGNOSTIC_COLOURS.error,
    });
    // Pinned to the evidence: halfway along the geometry it failed on.
    if (marker?.kind === 'marker') {
      expect(marker.at.x).toBeCloseTo(50, 9);
      expect(marker.at.y).toBeCloseTo(0, 9);
    }
  });

  it('marks where an outline crosses itself, with the crossing itself shown', () => {
    const list = buildDisplayList(resolved([outline]), { diagnostics: [crossings] });

    expect(markers(list.items)).toEqual([
      expect.objectContaining({ at: { x: 25, y: 25 }, glyph: 'error' }),
    ]);
    const dots = list.items.find((i) => i.kind === 'dots');
    expect(dots).toMatchObject({ points: [{ x: 25, y: 25 }], fill: DIAGNOSTIC_COLOURS.error });
  });

  it('gives each severity its own shape, so colour is never the only carrier', () => {
    const glyphFor = (severity: Diagnostic['severity']) =>
      markers(
        buildDisplayList(resolved([outline]), { diagnostics: [{ ...crossings, severity }] }).items,
      )[0];
    expect(glyphFor('error')).toMatchObject({ glyph: 'error' });
    expect(glyphFor('warning')).toMatchObject({ glyph: 'warning' });
    expect(glyphFor('info')).toMatchObject({ glyph: 'info' });
  });

  it('draws markers over the geometry, never under it', () => {
    const list = buildDisplayList(resolved([outline]), { diagnostics: [crossings] });
    expect(list.items[list.items.length - 1]!.kind).toBe('marker');
  });

  it('marks nothing for a warning the maker accepted (9.16)', () => {
    const accepted = { ...crossings, severity: 'warning' as const, accepted: true as const };
    const list = buildDisplayList(resolved([outline]), { diagnostics: [accepted] });
    expect(markers(list.items)).toEqual([]);
  });

  it('says nothing about a feature the user has hidden', () => {
    const list = buildDisplayList(resolved([{ ...outline, visible: false }]), {
      diagnostics: [crossings],
    });
    expect(list.items).toEqual([]);
  });
});

describe('pieces read as pieces (R-02)', () => {
  const fills = (items: readonly DisplayItem[]) => items.filter((item) => item.kind === 'fill');

  it('fills a piece with the paper-pale piece colour, before anything else in it', () => {
    const list = buildDisplayList(resolved([outline]));
    expect(fills(list.items)).toEqual([
      expect.objectContaining({ colour: GROUND.pieceFill, paths: [expect.anything()] }),
    ]);
    expect(list.items.findIndex((item) => item.kind === 'fill')).toBeLessThan(
      list.items.findIndex((item) => item.kind === 'path'),
    );
  });

  it('fills the piece being worked on in the selected colour', () => {
    const list = buildDisplayList(resolved([outline]), { selected: new Set(['cut-1']) });
    expect(fills(list.items)[0]).toMatchObject({ colour: GROUND.pieceFillSelected });
  });

  it('warms the piece when any of its features is selected, not only its outline', () => {
    const list = buildDisplayList(resolved([outline, stitchLine]), {
      selected: new Set(['stitch-1']),
    });
    expect(fills(list.items)).toEqual([
      expect.objectContaining({ colour: GROUND.pieceFillSelected }),
    ]);
  });

  it('leaves the piece pale while something else is selected, or hovered', () => {
    const list = buildDisplayList(resolved([outline]), {
      selected: new Set(['another-part']),
      hovered: 'cut-1',
    });
    expect(fills(list.items)).toEqual([expect.objectContaining({ colour: GROUND.pieceFill })]);
  });

  it('fills nothing for a hidden outline, or an outline that did not resolve', () => {
    expect(fills(buildDisplayList(resolved([{ ...outline, visible: false }])).items)).toEqual([]);
    expect(fills(buildDisplayList(resolved([outline], ['cut-1'])).items)).toEqual([]);
  });
});

describe('selection', () => {
  // UI Foundations §8.4 (F.5): selection adds a halo beneath; it never
  // repaints. A selected stitch line used to turn amber and stop looking like
  // a stitch line — exactly when the maker was about to work on it.
  it('keeps the role colour and dash, and lays a halo beneath the line', () => {
    const list = buildDisplayList(resolved([outline]), { selected: new Set(['cut-1']) });
    const [halo, line] = drawing(list.items);

    expect(halo).toMatchObject({ kind: 'path', stroke: { colour: CANVAS.halo.selected } });
    if (halo?.kind === 'path') expect(halo.stroke.widthPx).toBe(CANVAS.halo.widthPx);
    expect(line).toMatchObject({ kind: 'path', stroke: ROLE_STROKES.cut });
  });

  it('halos a hole set along its line, and leaves the holes as they are', () => {
    const holes = { ...stitchLine, id: 'holes-1', kind: 'stitch-hole-set' } as unknown as Feature;
    const project = resolved([outline]);
    const line = Shapes.rect({ x: 5, y: 5 }, 90, 50);
    const withHoles: ResolvedProject = {
      ...project,
      parts: [
        {
          ...project.parts[0]!,
          features: [
            ...project.parts[0]!.features,
            {
              ok: true,
              feature: holes,
              role: 'stitch-holes',
              path: line,
              anchors: [],
              holes: {
                holes: [
                  { point: { x: 5, y: 5 }, tangent: { x: 1, y: 0 } },
                  { point: { x: 9, y: 5 }, tangent: { x: 1, y: 0 } },
                ],
                achievedPitchMm: 4,
              },
            } as never,
          ],
        },
      ],
    };

    const list = buildDisplayList(withHoles, { selected: new Set(['holes-1']), pxPerMm: 4 });
    const halo = list.items.find(
      (i) => i.kind === 'path' && i.stroke.colour === CANVAS.halo.selected,
    );
    expect(halo).toMatchObject({ path: line });
    const slits = list.items.find((i) => i.kind === 'slits');
    expect(slits).toMatchObject({ stroke: { colour: ROLE_STROKES['stitch-holes'].colour } });
  });

  it('puts the halo on the marker of a selected feature that failed, not on its source', () => {
    const list = buildDisplayList(resolved([outline, stitchLine], ['stitch-1']), {
      diagnostics: [collapse],
      selected: new Set(['stitch-1']),
    });
    expect(
      list.items.some((i) => i.kind === 'path' && i.stroke.colour === CANVAS.halo.selected),
    ).toBe(false);
    expect(list.items.find((i) => i.kind === 'marker')).toMatchObject({ selected: true });
  });
});

describe('hover, selected and locked read apart (U.22)', () => {
  const halos = (items: readonly DisplayItem[]) =>
    items.filter(
      (i) =>
        i.kind === 'path' &&
        [CANVAS.halo.hover, CANVAS.halo.selected, CANVAS.halo.locked].includes(i.stroke.colour),
    );
  const lockFills = (items: readonly DisplayItem[]) =>
    items.filter((i) => i.kind === 'fill' && i.colour === CANVAS.lock.colour);
  /** The padlock's body: its one filled shape. */
  const lockBody = (items: readonly DisplayItem[]) => {
    const [fill] = lockFills(items);
    return fill?.kind === 'fill' && fill.paths[0] !== undefined
      ? PathOps.bbox(fill.paths[0])
      : null;
  };

  it('halos a hovered line in a band broader than selection’s, so width tells them apart', () => {
    const [hover] = halos(buildDisplayList(resolved([outline]), { hovered: 'cut-1' }).items);
    const [chosen] = halos(
      buildDisplayList(resolved([outline]), { selected: new Set(['cut-1']) }).items,
    );
    expect(hover).toMatchObject({ stroke: { colour: CANVAS.halo.hover } });
    expect(chosen).toMatchObject({ stroke: { colour: CANVAS.halo.selected } });
    if (hover?.kind !== 'path' || chosen?.kind !== 'path') throw new Error('halo missing');
    expect(hover.stroke.widthPx).toBe(CANVAS.halo.hoverWidthPx);
    expect(hover.stroke.widthPx).toBeGreaterThanOrEqual(chosen.stroke.widthPx * 1.5);
  });

  it('shows selection, not hover, on a line that is both', () => {
    const list = buildDisplayList(resolved([outline]), {
      selected: new Set(['cut-1']),
      hovered: 'cut-1',
    });
    expect(halos(list.items)).toEqual([
      expect.objectContaining({
        stroke: expect.objectContaining({ colour: CANVAS.halo.selected }),
      }),
    ]);
  });

  it('halos a hovered locked line in the neutral ink, with a padlock beside it', () => {
    const locked = { ...outline, locked: true };
    const list = buildDisplayList(resolved([locked]), { hovered: 'cut-1', pxPerMm: 4 });
    expect(halos(list.items)).toEqual([
      expect.objectContaining({ stroke: expect.objectContaining({ colour: CANVAS.halo.locked }) }),
    ]);
    // One padlock, clear of the line's top-right corner (100, 60).
    expect(lockFills(list.items)).toHaveLength(1);
    const body = lockBody(list.items);
    expect(body?.minX).toBeGreaterThan(100);
    expect(body?.minY).toBeGreaterThan(60);
  });

  it('draws no padlock for a locked line nobody points at, or one that is selected', () => {
    const locked = { ...outline, locked: true };
    expect(lockFills(buildDisplayList(resolved([locked])).items)).toEqual([]);
    expect(
      lockFills(
        buildDisplayList(resolved([locked]), { selected: new Set(['cut-1']), hovered: 'cut-1' })
          .items,
      ),
    ).toEqual([]);
  });

  it('keeps the padlock the same size on screen at any zoom', () => {
    const locked = { ...outline, locked: true };
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 40, noNaN: true }), (pxPerMm) => {
        const body = lockBody(
          buildDisplayList(resolved([locked]), { hovered: 'cut-1', pxPerMm }).items,
        );
        expect((body!.maxX - body!.minX) * pxPerMm).toBeCloseTo(CANVAS.lock.widthPx, 6);
        expect((body!.maxY - body!.minY) * pxPerMm).toBeCloseTo(CANVAS.lock.heightPx, 6);
      }),
    );
  });
});

describe('zoom bands', () => {
  // UI Foundations §9.3 (F.5): the meaning is constant, the detail adapts.
  // Zoomed out, a hole set stops being hundreds of specks and renders as its
  // stitch line, in stitch blue.
  const holesProject = (): ResolvedProject => {
    const project = resolved([outline]);
    const holes = { ...stitchLine, id: 'holes-1', kind: 'stitch-hole-set' } as unknown as Feature;
    const line = Shapes.rect({ x: 5, y: 5 }, 90, 50);
    return {
      ...project,
      parts: [
        {
          ...project.parts[0]!,
          features: [
            ...project.parts[0]!.features,
            {
              ok: true,
              feature: holes,
              role: 'stitch-holes',
              path: line,
              anchors: [],
              holes: {
                holes: [{ point: { x: 5, y: 5 }, tangent: { x: 1, y: 0 } }],
                achievedPitchMm: 4,
              },
            } as never,
          ],
        },
      ],
    };
  };

  it('draws the holes at a working zoom', () => {
    const list = buildDisplayList(holesProject(), { pxPerMm: CANVAS.bands.overviewBelowPxPerMm });
    expect(list.items.some((i) => i.kind === 'slits')).toBe(true);
  });

  it('draws the set as its stitch line in the overview band', () => {
    const list = buildDisplayList(holesProject(), {
      pxPerMm: CANVAS.bands.overviewBelowPxPerMm / 2,
    });
    expect(list.items.some((i) => i.kind === 'slits')).toBe(false);
    const asLine = list.items.filter((i) => i.kind === 'path' && i.role === 'stitch-holes');
    expect(asLine).toEqual([
      expect.objectContaining({
        stroke: expect.objectContaining({ colour: ROLE_STROKES.stitch.colour }),
      }),
    ]);
  });
});

describe('text labels', () => {
  const label: Feature = {
    id: 'label-1',
    kind: 'text-label',
    name: 'Glue here',
    visible: true,
    locked: false,
    source: { kind: 'text', text: 'Glue here', at: { x: 5, y: 5 }, sizeMm: 4, rotationRad: 0 },
  };

  /** What evaluation would hand the renderer for that label. */
  const withLabel = (): ResolvedProject => {
    const part: Part = { id: 'part-1', name: 'Panel', quantity: 1, features: [label] };
    return {
      project: {
        id: 'p',
        name: 'Test',
        settings: DEFAULT_SETTINGS,
        parts: [part],
      },
      parts: [
        {
          part,
          features: [
            {
              ok: true,
              feature: label,
              role: 'annotation',
              path: Shapes.rect({ x: 5, y: 5 }, 20, 4),
              text: placedText('Glue here', 4, { x: 5, y: 5 }),
              anchors: [],
            },
          ],
        },
      ],
    };
  };

  it('draws the words, not the box they sit in', () => {
    const items = buildDisplayList(withLabel()).items.filter(
      (item) => item.kind === 'document-text',
    );

    // The label and the part caption; no path item for the box, which exists
    // for selection rather than for drawing.
    expect(items.map((item) => item.kind === 'document-text' && item.placed.layout.text)).toContain(
      'Glue here',
    );
    expect(buildDisplayList(withLabel()).items.some((item) => item.kind === 'path')).toBe(false);
  });

  it('draws the layout evaluation produced, rather than laying it out again', () => {
    const resolved = withLabel();
    const drawn = buildDisplayList(resolved).items.find(
      (item) => item.kind === 'document-text' && item.placed.layout.text === 'Glue here',
    );

    const expected = resolved.parts[0]!.features[0]!;
    expect(drawn?.kind === 'document-text' && drawn.placed).toBe(expected.ok && expected.text);
  });
});

/** The board's own words: captions, dimension values, readouts. */
const texts = (list: { readonly items: readonly DisplayItem[] }) =>
  list.items.filter(
    (item): item is Extract<DisplayItem, { kind: 'overlay-text' }> => item.kind === 'overlay-text',
  );

/** A camera at this many CSS px per mm, looking at `centreMm` on an 800 × 600 CSS px canvas. */
const looking = (css: number, centreMm = { x: 50, y: 30 }, dpr = 1): ViewportView => ({
  centreMm,
  scale: css * dpr,
  widthPx: 800 * dpr,
  heightPx: 600 * dpr,
  dpr,
});

/** What the app says a piece is called: the words are its own (ADR 0018). */
const words = (part: ResolvedPart): Caption => ({
  name: `${part.part.name} ×2`,
  size: '100 × 60 mm',
  detail: '52 holes · 3.85 mm',
});

/** A 30 × 50 panel, `measure`d along its top edge 8 mm out — or its left edge. */
function dimensioned(measure: 'horizontal' | 'vertical' = 'horizontal'): Project {
  const outlineOf: Feature = {
    id: 'outline',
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
        width: 30,
        height: 50,
        radii: uniformRadii(0),
        rotation: 0,
      },
    },
  };
  const width: Feature = {
    id: 'width',
    kind: 'measurement',
    name: 'Width',
    visible: true,
    locked: false,
    source: {
      kind: 'measurement',
      measure,
      // Corners are numbered after each edge: 2 is the top left, 1 the top
      // right, 3 the bottom left.
      a: { kind: 'anchor', featureId: 'outline', anchor: 2 },
      b: { kind: 'anchor', featureId: 'outline', anchor: measure === 'horizontal' ? 1 : 3 },
      offsetMm: 8,
      precision: 1,
    },
  };
  return {
    id: 'p',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part-1', name: 'Panel', quantity: 1, features: [outlineOf, width] }],
  };
}

const atPercent = (percent: number): number => (percent / 100) * TRUE_SIZE_CSS_PX_PER_MM;

describe('part captions on the board (R-01)', () => {
  it('says nothing of its own: without the app’s words, no caption', () => {
    expect(texts(buildDisplayList(resolved([outline])))).toEqual([]);
    expect(
      buildDisplayList(resolved([outline])).items.some((item) => item.kind === 'document-text'),
    ).toBe(false);
  });

  it('asks the app for the words of each piece it captions', () => {
    const asked: string[] = [];
    buildDisplayList(resolved([outline]), {
      caption: (part) => {
        asked.push(part.part.id);
        return words(part);
      },
    });
    expect(asked).toEqual(['part-1']);
  });

  it('leaves an empty part uncaptioned, having nothing to caption', () => {
    expect(buildDisplayList(resolved([]), { caption: words }).items).toEqual([]);
  });

  it('names the piece over its detail, 12 px at every zoom, each on a halo of the ground', () => {
    const halo = { colour: GROUND.ground, widthPx: 4 };
    for (const percent of [23, 60, 160, 300]) {
      const zoom = atPercent(percent);
      const [name, detail, ...rest] = texts(
        buildDisplayList(resolved([outline]), { caption: words, pxPerMm: zoom }),
      );
      expect(rest).toEqual([]);
      expect(name).toMatchObject({
        text: 'Panel ×2',
        sizePx: 12,
        weight: 600,
        colour: GROUND.ink,
        halo,
      });
      if (percent < 40) {
        // Zoomed out, the name alone (R-01).
        expect(detail).toBeUndefined();
        continue;
      }
      expect(detail).toMatchObject({
        text: '52 holes · 3.85 mm',
        sizePx: 12,
        weight: 400,
        colour: GROUND.label,
        halo,
      });
      // Left-aligned on the piece's left edge, one 16 px line apart, and the
      // detail's baseline 7.5 px above the piece's top (Y is up): 4 px of gap
      // and the 3.5 px of its line below the baseline.
      expect(name!.at.x).toBeCloseTo(0, 9);
      expect(detail!.at.x).toBeCloseTo(0, 9);
      expect((name!.at.y - detail!.at.y) * zoom).toBeCloseTo(16, 9);
      expect((detail!.at.y - 60) * zoom).toBeCloseTo(7.5, 9);
    }
  });

  it('says the name alone below 40 %, and the detail too from 40 %', () => {
    const lines = (percent: number): number =>
      texts(buildDisplayList(resolved([outline]), { caption: words, pxPerMm: atPercent(percent) }))
        .length;
    expect(lines(39.9)).toBe(1);
    expect(lines(40)).toBe(2);
  });

  it('says the size after the name, quietly, on its line', () => {
    const [name] = texts(
      buildDisplayList(resolved([outline]), { caption: words, pxPerMm: atPercent(60) }),
    );
    expect(name!.then).toEqual({
      text: '100 × 60 mm',
      weight: 400,
      colour: GROUND.label,
      gapPx: 8,
    });
  });

  it('keeps the size below 40 % only over a piece as wide as the words', () => {
    // An overview has the sizes with room for them, and is no more crowded
    // than by the names: 100 mm is 151 px at 40 %, and 57 px at 15 %.
    const said = (percent: number) =>
      texts(
        buildDisplayList(resolved([outline]), { caption: words, pxPerMm: atPercent(percent) }),
      )[0]!.then?.text;
    expect(said(39.9)).toBe('100 × 60 mm');
    expect(said(15)).toBeUndefined();
  });

  it('says no size where the app has none to give', () => {
    const [name] = texts(
      buildDisplayList(resolved([outline]), {
        caption: (part) => ({ name: part.part.name, size: null, detail: null }),
      }),
    );
    expect(name!.then).toBeUndefined();
  });

  it('says the name alone when the app has no detail to give', () => {
    const list = buildDisplayList(resolved([outline]), {
      caption: (part) => ({ name: part.part.name, size: null, detail: null }),
    });
    expect(texts(list).map((text) => text.text)).toEqual(['Panel']);
  });

  it('reads the zoom from the camera, the same on any display', () => {
    for (const dpr of [1, 2]) {
      const [name, detail] = texts(
        buildDisplayList(resolved([outline]), {
          caption: words,
          view: looking(atPercent(60), { x: 50, y: 30 }, dpr),
        }),
      );
      expect(name!.sizePx).toBe(12);
      expect((detail!.at.y - 60) * atPercent(60)).toBeCloseTo(7.5, 9);
    }
  });

  describe('pinned while its piece’s top is off the canvas', () => {
    // At 4 px/mm, 800 × 600 CSS px show 200 × 150 mm; the rulers take 22 px
    // off the top and 34 px off the left.
    const zoom = 4;
    const area = (centre: { x: number; y: number }) => ({
      minX: centre.x - 100 + 34 / zoom,
      maxY: centre.y + 75 - 22 / zoom,
    });
    const captionAt = (centre: { x: number; y: number }) =>
      texts(buildDisplayList(resolved([outline]), { caption: words, view: looking(zoom, centre) }));

    it('stays above its piece while it fits on the canvas there', () => {
      for (const centre of [
        { x: 50, y: 30 },
        // The panel's top 36 px under the ruler: room for both lines and the gap.
        { x: 110, y: 60 + 36 / zoom - 75 + 22 / zoom },
      ]) {
        const [name] = captionAt(centre);
        expect(name!.at.x).toBeCloseTo(0, 9);
        expect((name!.at.y - 60) * zoom).toBeCloseTo(23.5, 9);
      }
    });

    it('pins once it would run under the ruler, before the piece’s top does', () => {
      // The top 20 px under the ruler: the name would be hidden by it, and a
      // name the maker cannot read is what R-01 is for.
      const centre = { x: 110, y: 60 + 20 / zoom - 75 + 22 / zoom };
      const [name] = captionAt(centre);
      expect(name!.at.x).toBeCloseTo(area(centre).minX + 12 / zoom, 9);
      expect((area(centre).maxY - name!.at.y) * zoom).toBeCloseTo(24.5, 9);
    });

    it('pins to the canvas’s top-left, 12 px in, once the top is off it', () => {
      // Looking at the panel's lower right: its top (y = 60) is above the
      // canvas, its left edge (x = 0) left of it.
      const centre = { x: 110, y: -30 };
      const [name, detail] = captionAt(centre);
      expect(name!.at.x).toBeCloseTo(area(centre).minX + 12 / zoom, 9);
      // The name's line starts 12 px under the ruler, and its baseline is
      // 12.5 px down that line.
      expect((area(centre).maxY - name!.at.y) * zoom).toBeCloseTo(24.5, 9);
      expect((name!.at.y - detail!.at.y) * zoom).toBeCloseTo(16, 9);
    });

    it('pins to the canvas’s left even when the piece’s left edge is on the canvas', () => {
      const centre = { x: 60, y: -30 };
      const [name] = captionAt(centre);
      expect(area(centre).minX).toBeLessThan(0);
      expect(name!.at.x).toBeCloseTo(area(centre).minX + 12 / zoom, 9);
    });

    it('goes with the piece once the piece has left the canvas', () => {
      // The panel entirely above the canvas: its caption stays above it, off
      // the canvas too.
      const [name] = captionAt({ x: 50, y: -200 });
      expect((name!.at.y - 60) * zoom).toBeCloseTo(23.5, 9);
    });

    it('stacks two pinned captions rather than writing one over the other', () => {
      const second: Part = { id: 'part-2', name: 'Lining', quantity: 1, features: [outline] };
      const project = resolved([outline]);
      const both: ResolvedProject = {
        ...project,
        parts: [...project.parts, { ...project.parts[0]!, part: second }],
      };
      const [first, , other] = texts(
        buildDisplayList(both, { caption: words, view: looking(zoom, { x: 90, y: -30 }) }),
      );
      expect(other!.text).toBe('Lining ×2');
      expect(other!.at.x).toBeCloseTo(first!.at.x, 9);
      // Two lines of 16 px and a 4 px gap under the first.
      expect((first!.at.y - other!.at.y) * zoom).toBeCloseTo(36, 9);
    });
  });

  it('never sets the board’s words below 12 px, at any zoom on any display', () => {
    const project = evaluate(dimensioned());
    fc.assert(
      fc.property(
        fc.double({ min: 0.05, max: 400, noNaN: true }),
        fc.constantFrom(1, 1.5, 2, 3),
        (css, dpr) => {
          const drawn = texts(
            buildDisplayList(project, {
              caption: words,
              view: looking(css, { x: 15, y: 25 }, dpr),
            }),
          );
          expect(drawn.length).toBeGreaterThan(1);
          for (const text of drawn) expect(text.sizePx).toBeGreaterThanOrEqual(CANVAS.text.minPx);
        },
      ),
    );
  });
});

describe('a dimension’s value on the board (R-01)', () => {
  const valueIn = (project: ResolvedProject, options: BuildOptions = {}) =>
    texts(buildDisplayList(project, options)).find((item) => item.text === '30.0');

  it('is 12 px in the measuring colour, centred on its line, on a halo of the ground', () => {
    const resolved = evaluate(dimensioned());
    // From 4 px/mm the 30 mm line has room for its number (see below for 1).
    for (const zoom of [4, 12]) {
      const number = valueIn(resolved, { pxPerMm: zoom });
      expect(number).toMatchObject({
        sizePx: 12,
        weight: 500,
        colour: ROLE_STROKES.annotation.colour,
        align: 'center',
        halo: { colour: GROUND.ground, widthPx: 4 },
      });
      // The line runs at y = 58 from x 0 to 30. The number is centred on its
      // middle with its baseline half a capital below it, so the figures sit
      // on the line and their halo breaks it.
      expect(number!.at.x).toBeCloseTo(15, 9);
      expect((58 - number!.at.y) * zoom).toBeCloseTo((FONT.capHeight / FONT.unitsPerEm) * 6, 9);
      expect(number!.rotationRad ?? 0).toBe(0);
    }
  });

  it('goes beside its line, past the far arrowhead, when the line is too short for it', () => {
    // At 1 px/mm the 30 mm line is 30 px, and "30.0" with its halo is wider:
    // drafting sets it outside, clear of the arrowhead turned out at x = 30.
    const zoom = 1;
    const number = valueIn(evaluate(dimensioned()), { pxPerMm: zoom })!;
    const room = layoutText('30.0', 12 / zoom).widthMm + (2 * CANVAS.text.haloPx) / zoom;
    expect(room).toBeGreaterThan(30);

    expect(number.at.x).toBeCloseTo(30 + DIMENSION_MARKS.arrow.lengthPx / zoom + room / 2, 9);
    expect((58 - number.at.y) * zoom).toBeCloseTo((FONT.capHeight / FONT.unitsPerEm) * 6, 9);
  });

  it('reads along a vertical line, as the printed one does', () => {
    const resolved = evaluate(dimensioned('vertical'));
    const printed = resolved.parts[0]!.features.find((entry) => entry.feature.id === 'width');
    const number = texts(buildDisplayList(resolved))[0];
    expect(printed?.ok && printed.text !== undefined).toBe(true);
    if (!printed?.ok || printed.text === undefined) return;
    expect(number!.text).toBe('50.0');
    expect(number!.rotationRad).toBeCloseTo(printed.text.rotationRad, 9);
    expect(Math.abs(number!.rotationRad!)).toBeCloseTo(Math.PI / 2, 9);
  });

  it('no longer draws the printed number’s glyphs on screen', () => {
    const list = buildDisplayList(evaluate(dimensioned()));
    expect(list.items.some((item) => item.kind === 'document-text')).toBe(false);
  });

  it('keeps the caption clear of a number above the piece, at any zoom', () => {
    // The number counts towards the piece's extent at its size on screen,
    // halo and all, so the caption sits above it, as the printed one does.
    const resolved = evaluate(dimensioned());
    fc.assert(
      fc.property(fc.double({ min: 1.6, max: 60, noNaN: true }), (zoom) => {
        const drawn = texts(
          buildDisplayList(resolved, {
            pxPerMm: zoom,
            caption: (part) => ({ name: part.part.name, size: null, detail: 'detail' }),
          }),
        );
        const number = drawn.find((item) => item.text === '30.0')!;
        const detail = drawn.find((item) => item.text === 'detail')!;
        // The number's line box tops out 12.5 px above its baseline and its
        // halo 4 px beyond; the detail's line box ends 3.5 px under its own.
        expect(detail.at.y - 3.5 / zoom).toBeGreaterThan(number.at.y + (12.5 + 4) / zoom);
      }),
    );
  });
});

describe('a dimension’s value in the unit the maker reads (9.32)', () => {
  const read = (options: Parameters<typeof buildDisplayList>[1]) =>
    texts(buildDisplayList(evaluate(dimensioned()), options)).map((item) => item.text);

  it('names inches, so it is never taken for the bare millimetres that print', () => {
    expect(read({ lengthUnit: 'in' })).toEqual(['1.18 in']);
  });

  it('is the number that prints, in millimetres', () => {
    const resolved = evaluate(dimensioned());
    expect(buildDisplayList(resolved, { lengthUnit: 'mm' })).toEqual(buildDisplayList(resolved));
    expect(read({})).toEqual(['30.0']);
  });
});

describe('a dimension drawn like drafting on the board (4.10b)', () => {
  const resolved = evaluate(dimensioned());
  /** The dimension's arrowheads, and the pieces of line at its height, y = 58. */
  const marksAt = (zoom: number) => {
    const items = buildDisplayList(resolved, { pxPerMm: zoom }).items;
    const heads = items.filter(
      (item): item is Extract<DisplayItem, { kind: 'fill' }> =>
        item.kind === 'fill' && item.role === 'annotation',
    );
    const pieces = items.filter(
      (item): item is Extract<DisplayItem, { kind: 'path' }> =>
        item.kind === 'path' &&
        item.role === 'annotation' &&
        item.path.segments.every((segment) => {
          const box = SegmentOps.bbox(segment);
          return Math.abs(box.minY - 58) < 1e-9 && Math.abs(box.maxY - 58) < 1e-9;
        }),
    );
    return { heads: heads.flatMap((item) => item.paths), pieces };
  };

  it('puts a filled arrowhead on each end, in the measuring colour', () => {
    const items = buildDisplayList(resolved, { pxPerMm: 4 }).items;
    const fill = items.find((item) => item.kind === 'fill' && item.role === 'annotation');
    expect(fill).toMatchObject({ colour: ROLE_STROKES.annotation.colour });
    const tips = marksAt(4).heads.map((head) => SegmentOps.start(head.segments[0]!));
    expect(tips.map((tip) => [tip.x, tip.y])).toEqual([
      [0, 58],
      [30, 58],
    ]);
  });

  it('keeps the arrowheads the same size on screen at every zoom', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 60, noNaN: true }), (zoom) => {
        for (const head of marksAt(zoom).heads) {
          const box = PathOps.bbox(head)!;
          expect((box.maxX - box.minX) * zoom).toBeCloseTo(DIMENSION_MARKS.arrow.lengthPx, 6);
          expect((box.maxY - box.minY) * zoom).toBeCloseTo(DIMENSION_MARKS.arrow.widthPx, 6);
        }
      }),
    );
  });

  it('breaks the line where the number and its halo sit', () => {
    // At 4 px/mm the 30 mm line is 120 px: room for both arrowheads and "30.0".
    const { pieces } = marksAt(4);
    const number = texts(buildDisplayList(resolved, { pxPerMm: 4 })).find(
      (item) => item.text === '30.0',
    )!;
    const half = (layoutText('30.0', 12 / 4).widthMm + (2 * CANVAS.text.haloPx) / 4) / 2;
    const ends = pieces
      .map((piece) => PathOps.bbox(piece.path)!)
      .map((box) => [box.minX, box.maxX]);

    expect(ends).toHaveLength(2);
    expect(ends[0]![1]).toBeCloseTo(number.at.x - half, 9);
    expect(ends[1]![0]).toBeCloseTo(number.at.x + half, 9);
  });
});

describe('leather-specific treatment (F.7)', () => {
  const at = (x: number, y: number) => ({ x, y });
  const base = { visible: true, locked: false } as const;

  const drawnOutline: Feature = {
    ...base,
    id: 'outline',
    kind: 'cut-contour',
    role: 'outer',
    name: 'Outline',
    source: { kind: 'path', path: Shapes.rect(at(0, 0), 100, 60) },
  };
  const followingStitch: Feature = {
    ...base,
    id: 'stitch',
    kind: 'stitch-line',
    name: 'Stitch line',
    source: {
      kind: 'derived',
      sourceId: 'outline',
      op: { type: 'offset', distanceMm: 4, side: 'inward', run: { kind: 'whole' } },
    },
  };
  const holeSet: Feature = {
    ...base,
    id: 'holes',
    kind: 'stitch-hole-set',
    name: 'Stitch holes',
    source: {
      kind: 'derived',
      sourceId: 'stitch',
      op: {
        type: 'stitch-holes',
        pitchMm: 3.85,
        mode: 'fit-whole',
        corners: 'hole-at-corner',
        ironLabel: 'KS Blade 3.85 mm',
      },
    },
  };
  const drawnStitch: Feature = {
    ...base,
    id: 'opening',
    kind: 'stitch-line',
    name: 'Stitch line',
    source: { kind: 'path', path: Shapes.rect(at(4, 4), 92, 52) },
  };
  const allowanceEdge: Feature = {
    ...base,
    id: 'edge',
    kind: 'cut-contour',
    role: 'outer',
    name: 'Outline',
    source: {
      kind: 'derived',
      sourceId: 'opening',
      op: { type: 'offset', distanceMm: 4, side: 'outward', run: { kind: 'whole' } },
    },
  };
  const cutOut: Feature = {
    ...base,
    id: 'slot',
    kind: 'cut-contour',
    role: 'inner',
    name: 'Cut-out',
    source: { kind: 'path', path: Shapes.rect(at(10, 10), 20, 8) },
  };
  const mirroredSlot: Feature = {
    ...base,
    id: 'slot-2',
    kind: 'cut-contour',
    role: 'inner',
    name: 'Cut-out',
    source: {
      kind: 'derived',
      sourceId: 'slot',
      op: {
        type: 'mirror',
        axis: { kind: 'line', origin: at(50, 0), angleRad: Math.PI / 2 },
        glideMm: 0,
      },
    },
  };
  const frozenSlot: Feature = {
    ...base,
    id: 'slot-3',
    kind: 'cut-contour',
    role: 'inner',
    name: 'Cut-out',
    frozenFrom: 'Cut-out',
    source: { kind: 'path', path: Shapes.rect(at(70, 40), 20, 8) },
  };
  const fold = (direction: 'valley' | 'mountain'): Feature => ({
    ...base,
    id: 'fold',
    kind: 'fold-line',
    name: 'Fold line',
    direction,
    source: { kind: 'path', path: PathOps.polyline([at(50, 0), at(50, 60)], false) },
  });

  const roleFor: Record<Feature['kind'], LayerRole> = {
    'cut-contour': 'cut',
    'stitch-line': 'stitch',
    'stitch-hole-set': 'stitch-holes',
    'fold-line': 'fold',
    'marking-line': 'mark',
    'hardware-hole': 'hardware',
    'hole-row': 'hardware',
    'text-label': 'annotation',
    measurement: 'annotation',
  };

  /** What evaluation carries on a hole set's holes: its iron's pitch and tooth (9.26). */
  const ironOf = (feature: Feature) =>
    feature.source.kind === 'derived' && feature.source.op.type === 'stitch-holes'
      ? {
          pitchMm: feature.source.op.pitchMm,
          ...(feature.source.op.tooth === undefined ? {} : { tooth: feature.source.op.tooth }),
        }
      : {};

  /** `holeSet`, pricked by this tooth. */
  const toothed = (tooth: Tooth): Feature =>
    holeSet.source.kind === 'derived' && holeSet.source.op.type === 'stitch-holes'
      ? { ...holeSet, source: { ...holeSet.source, op: { ...holeSet.source.op, tooth } } }
      : holeSet;

  /** Each feature resolved to the path given, as evaluation would hand it over. */
  function scene(entries: [Feature, Path][], name = 'Panel'): ResolvedProject {
    const features = entries.map(([feature]) => feature);
    const part: Part = { id: 'part-1', name, quantity: 1, features };
    return {
      project: { id: 'p', name: 'Test', settings: DEFAULT_SETTINGS, parts: [part] },
      parts: [
        {
          part,
          features: entries.map(([feature, path]) => ({
            ok: true,
            feature,
            role: roleFor[feature.kind],
            path,
            anchors: [],
            ...(feature.kind === 'stitch-hole-set'
              ? {
                  holes: {
                    holes: [
                      { point: at(4, 4), tangent: at(1, 0), runIndex: 0, ordinal: 0, alongMm: 0 },
                      {
                        point: at(7.85, 4),
                        tangent: at(1, 0),
                        runIndex: 0,
                        ordinal: 1,
                        alongMm: 3.85,
                      },
                      {
                        point: at(96, 30),
                        tangent: at(0, 1),
                        runIndex: 1,
                        ordinal: 0,
                        alongMm: 118,
                      },
                    ],
                    count: 88,
                    achievedPitchMm: 3.84,
                    runs: [],
                    // The iron rides on the holes, as evaluation hands it over.
                    ...ironOf(feature),
                  },
                }
              : {}),
          })),
        },
      ],
    };
  }

  const outlinePath = Shapes.rect(at(0, 0), 100, 60);
  const stitchPath = Shapes.rect(at(4, 4), 92, 52);
  const stitched = (): ResolvedProject =>
    scene([
      [drawnOutline, outlinePath],
      [followingStitch, stitchPath],
      [holeSet, stitchPath],
    ]);

  const ofKind = <K extends DisplayItem['kind']>(items: readonly DisplayItem[], kind: K) =>
    items.filter((i): i is Extract<DisplayItem, { kind: K }> => i.kind === kind);

  describe('stitch holes as slits', () => {
    it('draws each hole as a slit in stitch blue, not as a dot', () => {
      const list = buildDisplayList(stitched(), { pxPerMm: 4 });
      expect(ofKind(list.items, 'dots')).toEqual([]);
      const [slits] = ofKind(list.items, 'slits');
      expect(slits?.role).toBe('stitch-holes');
      expect(slits?.slits).toHaveLength(3);
      expect(slits?.stroke.colour).toBe(ROLE_STROKES['stitch-holes'].colour);
    });

    it('sizes the slit from the iron’s nominal pitch, not the achieved spacing', () => {
      const [slits] = ofKind(buildDisplayList(stitched(), { pxPerMm: 10 }).items, 'slits');
      const [a, b] = slits!.slits[0]!;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(NOMINAL_IRON.toothPerPitch * 3.85, 9);
      // Detail band: as wide as the blade.
      expect(slits!.stroke.widthPx).toBeCloseTo(NOMINAL_IRON.bladeMm * 10, 9);
    });

    it('draws a Japanese tooth at its length and slant, and an inverse one leaning the other way (9.26)', () => {
      const slitOf = (tooth: Tooth) => {
        const list = buildDisplayList(
          scene([
            [drawnOutline, outlinePath],
            [followingStitch, stitchPath],
            [toothed(tooth), stitchPath],
          ]),
          { pxPerMm: 10 },
        );
        const [a, b] = ofKind(list.items, 'slits')[0]!.slits[0]!;
        return { length: Math.hypot(b.x - a.x, b.y - a.y), rise: (b.y - a.y) * (b.x - a.x) };
      };
      const japanese = toothOfStyle('japanese', 3.85);
      if (japanese.kind !== 'slit') throw new Error('a Japanese tooth is a slit');

      expect(slitOf(japanese).length).toBeCloseTo(2.387, 9);
      // The first hole runs along +X: `/` rises, `\\` falls.
      expect(slitOf(japanese).rise).toBeGreaterThan(0);
      expect(slitOf({ ...japanese, slantDeg: -45 }).rise).toBeLessThan(0);
    });

    it('draws a round tooth as a circle of its diameter at each hole, and no slits (9.26)', () => {
      const list = buildDisplayList(
        scene([
          [drawnOutline, outlinePath],
          [followingStitch, stitchPath],
          [toothed({ kind: 'round', diameterMm: 1.2 }), stitchPath],
        ]),
        { pxPerMm: 10 },
      );
      expect(ofKind(list.items, 'slits')).toEqual([]);
      const circles = ofKind(list.items, 'path').filter((item) => item.role === 'stitch-holes');
      expect(circles).toHaveLength(3);
      for (const circle of circles) {
        const box = PathOps.bbox(circle.path)!;
        expect(box.maxX - box.minX).toBeCloseTo(1.2, 9);
      }
    });

    it('sizes a mirrored set’s slits from its source’s pitch, which its holes carry (9.26)', () => {
      const mirroredSet: Feature = {
        ...holeSet,
        source: {
          kind: 'derived',
          sourceId: 'holes',
          op: {
            type: 'mirror',
            axis: { kind: 'line', origin: at(0, 0), angleRad: Math.PI / 2 },
            glideMm: 0,
          },
        },
      };
      const resolved = scene([
        [drawnOutline, outlinePath],
        [followingStitch, stitchPath],
        [mirroredSet, stitchPath],
      ]);
      const carried: ResolvedProject = {
        ...resolved,
        parts: resolved.parts.map((part) => ({
          ...part,
          features: part.features.map((entry) =>
            entry.ok && entry.holes !== undefined
              ? { ...entry, holes: { ...entry.holes, pitchMm: 3.85 } }
              : entry,
          ),
        })),
      };
      const [slits] = ofKind(buildDisplayList(carried, { pxPerMm: 10 }).items, 'slits');
      const [a, b] = slits!.slits[0]!;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(NOMINAL_IRON.toothPerPitch * 3.85, 9);
    });
  });

  describe('the seam allowance as a band', () => {
    const allowance = (): ResolvedProject =>
      scene([
        [drawnStitch, stitchPath],
        [allowanceEdge, outlinePath],
      ]);
    const bands = (items: readonly DisplayItem[]) =>
      ofKind(items, 'fill').filter((fill) => fill.colour === CANVAS.allowance);

    it('fills between the edge and the stitch line it grew from', () => {
      const [band] = bands(buildDisplayList(allowance()).items);
      expect(band).toMatchObject({ colour: CANVAS.allowance, paths: [outlinePath, stitchPath] });
    });

    it('fills the piece to its edge, beneath the band (R-02)', () => {
      // The edge grown from the stitching is the part's outline: the one
      // outer contour S5 allows. The piece is filled to it, and the band is
      // drawn over the fill, so the allowance still shows.
      const items = buildDisplayList(allowance()).items;
      const piece = ofKind(items, 'fill').find(isPieceFill);
      expect(piece).toMatchObject({ colour: GROUND.pieceFill, paths: [outlinePath] });
      expect(items.indexOf(piece!)).toBeLessThan(items.indexOf(bands(items)[0]!));
    });

    it('lies beneath every line of its part', () => {
      const items = buildDisplayList(allowance()).items;
      const band = items.findIndex((i) => i.kind === 'fill');
      const firstLine = items.findIndex((i) => i.kind === 'path');
      expect(band).toBeGreaterThanOrEqual(0);
      expect(band).toBeLessThan(firstLine);
    });

    it('is not drawn for an ordinary outline and the stitching inset from it', () => {
      expect(bands(buildDisplayList(stitched()).items)).toEqual([]);
    });
  });

  describe('the piece fill (R-02)', () => {
    const slot = Shapes.rect(at(10, 10), 20, 8);

    it('leaves a cut-out open, as a hole in the leather, and keeps its hatch', () => {
      const items = buildDisplayList(
        scene([
          [drawnOutline, outlinePath],
          [cutOut, slot],
        ]),
      ).items;
      // Even-odd: the slot is the fill's second path, so the ground shows
      // through it.
      expect(ofKind(items, 'fill')).toEqual([
        expect.objectContaining({ colour: GROUND.pieceFill, paths: [outlinePath, slot] }),
      ]);
      expect(ofKind(items, 'hatch')).toHaveLength(1);
      expect(items.findIndex((i) => i.kind === 'fill')).toBeLessThan(
        items.findIndex((i) => i.kind === 'hatch'),
      );
    });

    it('fills over a hidden cut-out: hidden, it is not shown as a hole either', () => {
      const items = buildDisplayList(
        scene([
          [drawnOutline, outlinePath],
          [{ ...cutOut, visible: false }, slot],
        ]),
      ).items;
      expect(ofKind(items, 'fill')).toEqual([expect.objectContaining({ paths: [outlinePath] })]);
    });

    it('fills nothing for an outline that is not closed, or a part with no outline', () => {
      const open = PathOps.polyline([at(0, 0), at(100, 0), at(100, 60)], false);
      expect(ofKind(buildDisplayList(scene([[drawnOutline, open]])).items, 'fill')).toEqual([]);
      expect(ofKind(buildDisplayList(scene([[cutOut, slot]])).items, 'fill')).toEqual([]);
    });

    it('never hides another piece: every fill lies beneath every line on the board', () => {
      // Two pieces laid over each other, as a pocket is offered up to the
      // panel it is sewn to: both outlines and both stitch lines stay in view.
      const panel = scene([
        [drawnOutline, outlinePath],
        [followingStitch, stitchPath],
      ]);
      const pocket = scene([[{ ...drawnOutline, id: 'pocket' }, Shapes.rect(at(20, 20), 40, 30)]]);
      const both: ResolvedProject = {
        ...panel,
        parts: [
          ...panel.parts,
          { ...pocket.parts[0]!, part: { ...pocket.parts[0]!.part, id: 'p2' } },
        ],
      };
      const items = buildDisplayList(both).items;
      const lastFill = items.findLastIndex((i) => i.kind === 'fill');
      const firstLine = items.findIndex((i) => i.kind === 'path');
      expect(ofKind(items, 'fill')).toHaveLength(2);
      expect(lastFill).toBeLessThan(firstLine);
    });
  });

  describe('cut-outs hatched inward', () => {
    it('hatches a cut-out beneath its line, and never an outline', () => {
      const items = buildDisplayList(
        scene([
          [drawnOutline, outlinePath],
          [cutOut, Shapes.rect(at(10, 10), 20, 8)],
        ]),
      ).items;
      const hatches = ofKind(items, 'hatch');
      expect(hatches).toHaveLength(1);
      expect(hatches[0]!.path).toEqual(Shapes.rect(at(10, 10), 20, 8));
      expect(hatches[0]!.colour).toBe(CANVAS.hatch.colour);
      expect(items.indexOf(hatches[0]!)).toBeLessThan(items.findIndex((i) => i.kind === 'path'));
    });
  });

  describe('folds that say which way they fold', () => {
    it('ticks a valley with V and a mountain with Λ, on the line', () => {
      for (const direction of ['valley', 'mountain'] as const) {
        const line = PathOps.polyline([at(50, 0), at(50, 60)], false);
        const ticks = ofKind(
          buildDisplayList(scene([[fold(direction), line]]), { pxPerMm: 4 }).items,
          'fold-tick',
        );
        expect(ticks.length).toBeGreaterThan(0);
        expect(ticks.every((t) => t.fold === direction && t.at.x === 50)).toBe(true);
        expect(ticks[0]!.colour).toBe(ROLE_STROKES.fold.colour);
      }
    });
  });

  describe('the derived link tick', () => {
    const ticksOf = (project: ResolvedProject) =>
      ofKind(buildDisplayList(project).items, 'link-tick');

    it('marks a stitch line that follows an edge, in its own colour at 60 %', () => {
      const ticks = ticksOf(stitched());
      // The stitch line only: the outline is drawn, and the holes are always
      // derived, so a tick on them would say nothing.
      expect(ticks).toHaveLength(1);
      expect(ticks[0]).toMatchObject({ role: 'stitch', colour: `${ROLE_STROKES.stitch.colour}99` });
      // The middle of its longest side: 92 mm along the top or bottom.
      expect(ticks[0]!.at.x).toBeCloseTo(50, 9);
    });

    it('marks a seam-allowance edge and a mirrored counterpart', () => {
      expect(
        ticksOf(
          scene([
            [drawnStitch, stitchPath],
            [allowanceEdge, outlinePath],
          ]),
        ),
      ).toHaveLength(1);
      expect(
        ticksOf(
          scene([
            [cutOut, Shapes.rect(at(10, 10), 20, 8)],
            [mirroredSlot, Shapes.rect(at(70, 10), 20, 8)],
          ]),
        ),
      ).toEqual([expect.objectContaining({ role: 'cut' })]);
    });

    it('does not mark drawn geometry, or a feature frozen into it', () => {
      expect(
        ticksOf(
          scene([
            [drawnOutline, outlinePath],
            [frozenSlot, Shapes.rect(at(70, 40), 20, 8)],
          ]),
        ),
      ).toEqual([]);
    });
  });
});
describe('captions of stacked pieces (U17)', () => {
  /** A piece called `name`: a `width` × `height` outline from `origin`. */
  const piece = (
    name: string,
    origin: { x: number; y: number },
    width: number,
    height: number,
  ): Part => ({
    id: `part-${name}`,
    name,
    quantity: 1,
    features: [
      {
        ...outline,
        id: `cut-${name}`,
        source: { kind: 'path', path: Shapes.rect(origin, width, height) },
      },
    ],
  });
  const project = (parts: Part[]): ResolvedProject =>
    evaluate({ id: 'p', name: 'Test', settings: DEFAULT_SETTINGS, parts });
  const named = (part: ResolvedPart): Caption => ({
    name: part.part.name,
    size: '10 × 10 mm',
    detail: `${part.part.name} holes`,
  });
  /** Each caption's reach, bottom to top, in mm: its line boxes, 3.5 px under a baseline and 12.5 px over it. */
  const captionSpans = (list: { readonly items: readonly DisplayItem[] }, zoom: number) => {
    const spans = new Map<string, { bottom: number; top: number }>();
    for (const text of texts(list)) {
      const name = text.text.replace(/ holes$/, '');
      const bottom = text.at.y - 3.5 / zoom;
      const top = text.at.y + 12.5 / zoom;
      const known = spans.get(name);
      spans.set(name, {
        bottom: Math.min(bottom, known?.bottom ?? bottom),
        top: Math.max(top, known?.top ?? top),
      });
    }
    return [...spans.values()];
  };

  it('writes a pocket’s caption above its back panel’s, not over the panel', () => {
    const zoom = 4;
    const list = buildDisplayList(
      project([piece('Back', { x: 0, y: 0 }, 100, 60), piece('Pocket', { x: 0, y: 0 }, 100, 40)]),
      { caption: named, pxPerMm: zoom },
    );
    const [back, , pocket] = texts(list);
    expect(back!.text).toBe('Back');
    expect(pocket!.text).toBe('Pocket');
    // The panel's caption sits where it always did, above its top at y = 60;
    // the pocket's two lines and a 4 px gap above that.
    expect((back!.at.y - 60) * zoom).toBeCloseTo(23.5, 9);
    expect((pocket!.at.y - back!.at.y) * zoom).toBeCloseTo(36, 9);
  });

  it('keeps every caption of pieces laid on one another apart, and above them all, at any zoom', () => {
    const arbPocket = fc.record({
      x: fc.double({ min: 0, max: 99, noNaN: true }),
      y: fc.double({ min: 0, max: 59, noNaN: true }),
      width: fc.double({ min: 1, max: 80, noNaN: true }),
      height: fc.double({ min: 1, max: 80, noNaN: true }),
    });
    fc.assert(
      fc.property(
        fc.array(arbPocket, { minLength: 1, maxLength: 5 }),
        fc.double({ min: 1.6, max: 60, noNaN: true }),
        (pockets, zoom) => {
          const parts = [
            piece('Back', { x: 0, y: 0 }, 100, 60),
            ...pockets.map((at, index) =>
              piece(`Pocket ${String(index)}`, at, at.width, at.height),
            ),
          ];
          const highest = Math.max(60, ...pockets.map((at) => at.y + at.height));
          const spans = captionSpans(
            buildDisplayList(project(parts), { caption: named, pxPerMm: zoom }),
            zoom,
          ).sort((a, b) => a.bottom - b.bottom);
          expect(spans).toHaveLength(parts.length);
          expect(spans[0]!.bottom).toBeGreaterThan(highest);
          for (let index = 1; index < spans.length; index++) {
            expect(spans[index]!.bottom).toBeGreaterThan(spans[index - 1]!.top);
          }
        },
      ),
    );
  });

  it('leaves the captions of pieces lying apart where they were, above each piece', () => {
    const zoom = 4;
    const [left, , right] = texts(
      buildDisplayList(
        project([piece('Left', { x: 0, y: 0 }, 40, 60), piece('Right', { x: 50, y: 0 }, 40, 30)]),
        { caption: named, pxPerMm: zoom },
      ),
    );
    expect((left!.at.y - 60) * zoom).toBeCloseTo(23.5, 9);
    expect((right!.at.y - 30) * zoom).toBeCloseTo(23.5, 9);
  });
});

describe('a number in a caption is whole or not there (9.37)', () => {
  const piece = (index: number, box: { x: number; y: number; w: number; h: number }): Part => ({
    id: `part-${String(index)}`,
    name: String(index),
    quantity: 1,
    features: [
      {
        ...outline,
        id: `cut-${String(index)}`,
        source: { kind: 'path', path: Shapes.rect(box, box.w, box.h) },
      },
    ],
  });
  /** A dimension over a piece's top, `offsetMm` out. */
  const width = (index: number): Feature => ({
    id: `width-${String(index)}`,
    kind: 'measurement',
    name: 'Width',
    visible: true,
    locked: false,
    source: {
      kind: 'measurement',
      measure: 'horizontal',
      a: { kind: 'extent', featureId: `cut-${String(index)}`, x: 'min', y: 'max' },
      b: { kind: 'extent', featureId: `cut-${String(index)}`, x: 'max', y: 'max' },
      offsetMm: 8,
      precision: 1,
    },
  });
  const project = (parts: Part[]): ResolvedProject =>
    evaluate({ id: 'p', name: 'Test', settings: DEFAULT_SETTINGS, parts });

  /** A straight strap 30 mm wide, and another beside it, 5 mm off. */
  const strap = piece(0, { x: 0, y: 0, w: 30, h: 150 });
  const beside = piece(1, { x: 35, y: 0, w: 30, h: 150 });
  const side = (part: ResolvedPart): Caption => ({
    name: part.part.name === '0' ? 'Side' : 'Gusset',
    size: '30 × 150 mm',
    detail: '86 holes · pitch 3.85 mm',
  });
  const sizesAt = (parts: Part[], options: BuildOptions) =>
    texts(buildDisplayList(project(parts), { caption: side, ...options })).map(({ text, then }) => [
      text,
      then?.text,
    ]);

  it('drops a size and a detail a neighbour’s name would be written over', () => {
    // At 67 % "Side  30 × 150 mm" is wider than the 35 mm to the next strap:
    // its last digits went under the next name, and it read 30 × 15.
    expect(sizesAt([strap, beside], { pxPerMm: atPercent(67) })).toEqual([
      ['Side', undefined],
      ['Gusset', '30 × 150 mm'],
      ['86 holes · pitch 3.85 mm', undefined],
    ]);
  });

  it('says both over a narrow strap with nothing beside it', () => {
    expect(sizesAt([strap], { pxPerMm: atPercent(67) })).toEqual([
      ['Side', '30 × 150 mm'],
      ['86 holes · pitch 3.85 mm', undefined],
    ]);
  });

  it('drops what would run off the canvas', () => {
    const zoom = atPercent(67);
    // The canvas ends 60 px right of the strap's left edge.
    const at = (px: number) => looking(zoom, { x: (px - 400) / zoom, y: 75 });
    expect(sizesAt([strap], { view: at(60) })).toEqual([['Side', undefined]]);
    expect(sizesAt([strap], { view: at(200) })).toHaveLength(2);
  });

  describe('one thing in the way at a time', () => {
    const zoom = 4;
    const size = '30 × 150 mm';
    const px = (words: string): number => layoutText(words, 12).widthMm;
    /** Piece 0 at the origin, called `name`; piece 1 where `at` says, in CSS px, called B. */
    const withB = (
      name: string,
      at: { x: number; y: number },
      {
        detail = null,
        dimensioned: dimension = false,
      }: { detail?: string | null; dimensioned?: boolean } = {},
    ) => {
      const b = piece(1, { x: at.x / zoom, y: at.y / zoom - 10, w: 20, h: 10 });
      return texts(
        buildDisplayList(
          project([
            piece(0, { x: 0, y: -10, w: 2, h: 10 }),
            dimension ? { ...b, features: [...b.features, width(1)] } : b,
          ]),
          {
            pxPerMm: zoom,
            caption: (part) =>
              part.part.name === '0'
                ? { name, size, detail: null }
                : { name: 'B', size: null, detail },
          },
        ),
      );
    };
    const sizeOfA = (drawn: ReturnType<typeof withB>) =>
      drawn.find(({ then }) => then !== undefined)?.then?.text;
    /** Where A's size ends, its name as wide as SemiBold can set it. */
    const end = (name: string): number =>
      px(name) * CANVAS.text.semiBoldWiderBy + CANVAS.caption.sizeGapPx + px(size);

    it('keeps the next name’s halo, not only its letters, off the last digit', () => {
      expect(sizeOfA(withB('A', { x: end('A') + 3, y: 0 }))).toBeUndefined();
      expect(sizeOfA(withB('A', { x: end('A') + 5, y: 0 }))).toBe(size);
    });

    it('allows for a name set wider than it was measured', () => {
      // "Illicit little fillet" is 81.8 px in Regular and 86.7 in the SemiBold
      // it is drawn in, and the size after it starts, and ends, that much on.
      const name = 'Illicit little fillet';
      const asMeasured = px(name) + CANVAS.caption.sizeGapPx + px(size);
      expect(sizeOfA(withB(name, { x: asMeasured + 5, y: 0 }))).toBeUndefined();
    });

    it('gives a drawn size its place: a neighbour’s detail does not run through it', () => {
      // B starts past A's name, two px higher: its name clears A's line, and
      // its detail starts on A's size.
      const drawn = withB('A', { x: px('A') + 20, y: 2 }, { detail: '86 holes · pitch 3.85 mm' });
      expect(sizeOfA(drawn)).toBe(size);
      expect(drawn.map(({ text }) => text)).toEqual(['A', 'B']);
    });

    it('stays off a dimension’s number', () => {
      // B's dimension, 8 mm over its top, at the height of A's words: its
      // number is in the middle of the size, and B's own name over both.
      const at = { x: 20, y: 12 - 8 * zoom };
      const drawn = withB('A', at, { dimensioned: true });
      expect(drawn.map(({ text }) => text).sort()).toEqual(['20.0', 'A', 'B']);
      expect(sizeOfA(drawn)).toBeUndefined();
      expect(sizeOfA(withB('A', at))).toBe(size);
    });
  });

  it('keeps a size off a warning’s marker', () => {
    // On the strap's top right corner: its glyph is drawn over the words.
    const marked = {
      code: 'HOLE_OUTSIDE_PART',
      severity: 'warning',
      location: { kind: 'points', points: [{ x: 30, y: 150 }] },
    } as unknown as Diagnostic;
    const [[, size], detail] = sizesAt([strap], {
      pxPerMm: atPercent(67),
      diagnostics: [marked],
    }) as [string[], string[] | undefined];
    expect([size, detail]).toEqual(['30 × 150 mm', undefined]);
  });

  it('holds with any pieces, words and camera', () => {
    const arbBox = fc.record({
      x: fc.double({ min: -200, max: 200, noNaN: true }),
      y: fc.double({ min: -100, max: 100, noNaN: true }),
      w: fc.double({ min: 2, max: 300, noNaN: true }),
      h: fc.double({ min: 2, max: 200, noNaN: true }),
    });
    const arbWords = fc.record({
      // Names a maker gives, some in a script the board's typeface lacks.
      name: fc.constantFrom(
        'A',
        'Side',
        'Front card pocket ×2',
        'Illicit fillet',
        'ремешок',
        '前袋',
      ),
      size: fc.constantFrom(null, '30 × 150 mm', '1100 × 38 mm', '11.81 × 5.91 in'),
      detail: fc.constantFrom(
        null,
        '86 holes · pitch 3.85 mm',
        '204 отверстия · номинальный шаг 3.38 mm',
      ),
      dimensioned: fc.boolean(),
    });
    /** Where a run of words is, a line box high; CJK an em wide, SemiBold up to a tenth over Regular. */
    const box = (text: string, sizePx: number, x: number, y: number, zoom: number) => {
      const { glyphs, widthMm } = layoutText(text, sizePx / zoom);
      const fallback = glyphs.filter((glyph) => glyph.missing);
      const missing = fallback.reduce((sum, glyph) => sum + sizePx / zoom - glyph.advanceMm, 0);
      return { minX: x, maxX: x + widthMm + missing, minY: y - 3 / zoom, maxY: y + 12 / zoom };
    };

    fc.assert(
      fc.property(
        fc.array(fc.tuple(arbBox, arbWords), { minLength: 1, maxLength: 6 }),
        fc.double({ min: 0.4, max: 12, noNaN: true }),
        fc.option(
          fc.record({
            x: fc.double({ min: -200, max: 200, noNaN: true }),
            y: fc.double({ min: -100, max: 100, noNaN: true }),
          }),
        ),
        (given, zoom, centre) => {
          const parts = given.map(([at, { dimensioned: withWidth }], index) => {
            const part = piece(index, at);
            return withWidth ? { ...part, features: [...part.features, width(index)] } : part;
          });
          const view = centre === null ? undefined : looking(zoom, centre);
          const drawn = texts(
            buildDisplayList(project(parts), {
              caption: (part) => given[Number(part.part.name)]![1],
              ...(view === undefined ? { pxPerMm: zoom } : { view }),
            }),
          );
          const halo = CANVAS.text.haloPx / zoom;
          const names = new Set<string>(given.map(([, { name }]) => name));
          const runs = drawn.flatMap((item, of) => {
            const { text, at, sizePx, then, align } = item;
            const words = box(text, sizePx, at.x, at.y, zoom);
            const left = align === 'center' ? (words.maxX - words.minX) / 2 : 0;
            const first = {
              of,
              // A dimension's own number is not a caption's to keep whole.
              number: !names.has(text) && align !== 'center',
              ...words,
              minX: words.minX - left,
              maxX: words.maxX - left,
            };
            if (then === undefined) return [first];
            const x = words.maxX + then.gapPx / zoom;
            return [first, { of, number: true, ...box(then.text, sizePx, x, at.y, zoom) }];
          });
          for (const run of runs.filter(({ number }) => number)) {
            for (const other of runs) {
              if (other.of === run.of) continue;
              const over =
                other.minX - halo < run.maxX &&
                other.maxX + halo > run.minX &&
                other.minY < run.maxY &&
                other.maxY > run.minY;
              expect(over, 'written over').toBe(false);
            }
            if (centre === null) continue;
            expect(run.minX).toBeGreaterThan(centre.x + (-400 + 34) / zoom - halo);
            expect(run.maxX).toBeLessThan(centre.x + 400 / zoom + halo);
          }
        },
      ),
    );
  });
});

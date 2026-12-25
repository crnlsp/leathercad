import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NO_CORRECTION, type ScaleCorrection } from '@leathercad/core';
import {
  DEFAULT_SETTINGS,
  ORIENTATIONS,
  PAPER_NAMES,
  alignmentMarks,
  evaluate,
  type Orientation,
  type Project,
  type ProjectSettings,
} from '@leathercad/domain';
import { PathOps, RectOps, SegmentOps, uniformRadii } from '@leathercad/geometry';
import { DIMENSION_MARKS } from '@leathercad/render';
import {
  PDFArray,
  PDFDocument,
  PDFName,
  decodePDFRawStream,
  type PDFDict,
  type PDFPage,
  type PDFRawStream,
} from 'pdf-lib';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PAGE_SETUP,
  PAPER_SIZES,
  contentAreaMm,
  mmToPt,
  pageSetupFor,
  sheetSizeMm,
  verificationLayout,
  type PageSetup,
} from '../paper.js';
import { sewnProject } from '../../test/scenes.js';
import { PRINT_STYLES, buildExportScene } from '../scene.js';
import { sheetInk } from '../sheetInk.js';
import { calibrationPage } from '../calibrationPage.js';
import { planSheets } from '../sheetPlan.js';

import { exportCalibrationPdf, exportPdf, type PdfExportOptions } from './writer.js';

const FIXED_NOW = (): Date => new Date('2026-09-04T12:00:00.000Z');

/** A panel, its derived stitch line, and the holes along it. */
function projectWithStitching(
  widthMm: number,
  heightMm: number,
  insetMm: number,
  pitchMm: number,
): Project {
  const base = projectWithRect(widthMm, heightMm);
  const part = base.parts[0]!;

  return {
    ...base,
    parts: [
      {
        ...part,
        features: [
          ...part.features,
          {
            id: 'stitch-1',
            kind: 'stitch-line',
            name: 'Stitch line',
            // Hidden so the measurement sees only the holes. The dashed line
            // runs through the same pixels they sit on, and its 2 mm dashes
            // are close enough in size to a hole marker to be mistaken for
            // one. A hidden feature still derives; it just does not print.
            visible: false,
            locked: false,
            source: {
              kind: 'derived',
              sourceId: 'feat-1',
              op: { type: 'offset', distanceMm: insetMm, side: 'inward', run: { kind: 'whole' } },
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
                pitchMm,
                mode: 'fit-whole',
                corners: 'hole-at-corner',
              },
            },
          },
        ],
      },
    ],
  };
}

function projectWithRect(widthMm: number, heightMm: number, radius = 0): Project {
  return {
    id: 'p',
    name: 'Test pattern',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        id: 'part-1',
        name: 'Panel',
        quantity: 1,
        features: [
          {
            id: 'feat-1',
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
                width: widthMm,
                height: heightMm,
                radii: uniformRadii(radius),
                rotation: 0,
              },
            },
          },
        ],
      },
    ],
  };
}

async function pdfFor(
  project: Project,
  options: Pick<PdfExportOptions, 'upright' | 'correction'> = {},
): Promise<Uint8Array> {
  const scene = buildExportScene(evaluate(project), project.name);
  // What the application passes: the plan for the project's own paper.
  const { bytes } = await exportPdf(planSheets(scene, pageSetupFor(project.settings)), {
    now: FIXED_NOW,
    applicationVersion: 'test',
    ...options,
  });
  return bytes;
}

/** What Print sends (7.6b): every sheet upright on its paper. */
const printFormOf = (project: Project) => pdfFor(project, { upright: true });

/** The same project, printed on different paper. */
function on(project: Project, paper: ProjectSettings['paper'], orientation: Orientation): Project {
  return { ...project, settings: { ...project.settings, paper, orientation } };
}

describe('text on paper', () => {
  /** The name of every part in the project, and the project itself, renamed. */
  function renamed(project: Project, name: string): Project {
    return {
      ...project,
      name,
      parts: project.parts.map((part) => ({ ...part, name })),
    };
  }

  it('exports a part named in Polish, which is why typography was vendored', async () => {
    // The live defect ADR 0011 was written for: pdf-lib's standard fonts are
    // WinAnsi, which has no ł, so `page.drawText` threw and the user could not
    // export their project at all. Outlines have no encoding to fall outside.
    const project = renamed(projectWithRect(80, 50), 'Przegroda główna');

    await expect(pdfFor(project)).resolves.toBeInstanceOf(Uint8Array);
  });

  it.each(['Pasek zapięcia', 'Łódź', 'Ćwiek', 'Żabka'])('exports a part named %s', async (name) => {
    await expect(pdfFor(renamed(projectWithRect(60, 40), name))).resolves.toBeInstanceOf(
      Uint8Array,
    );
  });

  it('embeds no font at all, in any page', async () => {
    // Every string is filled outlines. A cutter program that mishandles
    // embedded fonts has nothing to mishandle. pdf-lib gives every page an
    // empty /Font dictionary of its own accord; what matters is that nothing
    // is ever put in it.
    const bytes = await pdfFor(renamed(projectWithRect(80, 50), 'Przegroda główna'));
    const document = await PDFDocument.load(bytes);

    expect(document.getPages()).not.toHaveLength(0);
    for (const page of document.getPages()) {
      const fonts = page.node.Resources()?.get(PDFName.of('Font'));
      expect(fonts === undefined || (fonts as PDFDict).entries().length === 0).toBe(true);
    }
  });

  it('writes the caption as filled paths, so it is visibly on the page', async () => {
    const plain = await pdfFor(projectWithRect(80, 50));
    const longer = await pdfFor(renamed(projectWithRect(80, 50), 'A very much longer caption'));

    // More letters, more outlines, so a longer name makes a larger content
    // stream — the caption really is being drawn rather than dropped.
    expect(longer.byteLength).toBeGreaterThan(plain.byteLength);
  });
});

describe('a dimension on paper', () => {
  /**
   * A panel with one edge dimensioned — by default a 100 × 50 panel with its
   * bottom edge dimensioned, 8 mm below it.
   */
  function dimensioned(
    widthMm = 100,
    // A rectangle's sharp corners are numbered after each edge: 0 is the
    // bottom right, 1 the top right, 2 the top left and 3 the bottom left.
    [a, b]: readonly [number, number] = [3, 0],
    offsetMm = -8,
  ): Project {
    const base = projectWithRect(widthMm, 50);
    const part = base.parts[0]!;
    return {
      ...base,
      parts: [
        {
          ...part,
          features: [
            ...part.features,
            {
              id: 'dim-1',
              kind: 'measurement',
              name: 'Width',
              visible: true,
              locked: false,
              source: {
                kind: 'measurement',
                measure: 'horizontal',
                a: { kind: 'anchor', featureId: 'feat-1', anchor: a },
                b: { kind: 'anchor', featureId: 'feat-1', anchor: b },
                offsetMm,
                precision: 1,
              },
            },
          ],
        },
      ],
    };
  }

  it('prints the dimension line with its value, not the value alone', () => {
    // Regression, found preparing the 7.7 print test: the scene took the
    // measurement for a text label — whose path is only a selection box — and
    // dropped its path, so the paper showed a bare "100.0" with nothing to
    // say what it measured.
    const scene = buildExportScene(evaluate(dimensioned()), 'Test');
    const annotations = scene.parts[0]!.paths.filter((path) => path.role === 'annotation');
    expect(scene.parts[0]!.texts.map((text) => text.source)).toContain('100.0');
    expect(annotations.length).toBeGreaterThan(0);

    // The dimension spans the edge it measures, 8 mm below it.
    const span = RectOps.unionAll(annotations.map((path) => PathOps.bbox(path.path)!))!;
    expect(RectOps.width(span)).toBeCloseTo(100, 6);
  });

  it('prints it like drafting: true-size filled arrowheads on its ends, its line broken by its number', () => {
    const part = buildExportScene(evaluate(dimensioned()), 'Test').parts[0]!;
    const marks = part.paths.filter((path) => path.role === 'annotation');
    const heads = marks.filter((path) => path.filled === true);
    // The line, 8 mm below the edge: the pieces of it, without the extension lines.
    const pieces = marks
      .filter((path) => path.filled !== true)
      .map((path) => PathOps.bbox(path.path)!)
      .filter((box) => RectOps.height(box) < 1e-9);
    const number = part.texts.find((text) => text.source === '100.0')!;
    const ink = RectOps.unionAll(number.glyphs.flatMap((glyph) => PathOps.bbox(glyph) ?? []))!;

    expect(heads.map((head) => SegmentOps.start(head.path.segments[0]!))).toEqual([
      { x: 0, y: -8 },
      { x: 100, y: -8 },
    ]);
    for (const head of heads) {
      const box = PathOps.bbox(head.path)!;
      expect(RectOps.width(box)).toBeCloseTo(DIMENSION_MARKS.arrow.lengthMm, 9);
      expect(RectOps.height(box)).toBeCloseTo(DIMENSION_MARKS.arrow.widthMm, 9);
    }
    // Two pieces, and the number in the break between them, across the line.
    expect(pieces).toHaveLength(2);
    const [left, right] = pieces.sort((a, b) => a.minX - b.minX);
    expect(left!.maxX).toBeLessThan(ink.minX);
    expect(right!.minX).toBeGreaterThan(ink.maxX);
    expect(ink.minY).toBeLessThan(-8);
    expect(ink.maxY).toBeGreaterThan(-8);
  });

  it('prints a number too wide for its line beside it, past the far arrowhead', () => {
    // A 5 mm piece: "5.0" and 1 mm either side of it do not fit, so the
    // arrowheads turn out, the line is whole, and the number sits past the
    // arrowhead at x = 5, 1 mm clear of it, across the line.
    const part = buildExportScene(evaluate(dimensioned(5)), 'Test').parts[0]!;
    const number = part.texts.find((text) => text.source === '5.0')!;
    const ink = RectOps.unionAll(number.glyphs.flatMap((glyph) => PathOps.bbox(glyph) ?? []))!;
    const pieces = part.paths
      .filter((path) => path.role === 'annotation' && path.filled !== true)
      .map((path) => PathOps.bbox(path.path)!)
      .filter((box) => RectOps.height(box) < 1e-9);
    const clear = 5 + DIMENSION_MARKS.arrow.lengthMm + DIMENSION_MARKS.clearanceMm;

    expect(pieces.map((box) => [box.minX, box.maxX])).toEqual([[0, 5]]);
    // The figures' ink starts a little inside their advance, never before it.
    expect(ink.minX).toBeGreaterThanOrEqual(clear - 1e-9);
    expect(ink.minX).toBeLessThan(clear + 0.5);
    expect(ink.minY).toBeLessThan(-8);
    expect(ink.maxY).toBeGreaterThan(-8);
  });

  it('fills the arrowheads on the page, in the measuring grey', async () => {
    const bytes = await pdfFor(dimensioned());
    const document = await PDFDocument.load(bytes);
    const content = contentOf(document.getPage(0));
    // A fill in the annotation's grey, which nothing else on the sheet uses.
    expect(content).toMatch(
      new RegExp(`${String(PRINT_STYLES.annotation.grey)} g[\\s\\S]*?\\nf\\n`),
    );
  });

  it('keeps the part’s caption clear of a dimension along its top edge', () => {
    // Regression: once the dimension line counted towards the part's bounds,
    // the caption moved up to sit just above that line, in the band where the
    // number is set, so on a narrow part the name and "30.0" could collide.
    const part = buildExportScene(evaluate(dimensioned(30, [2, 1], 8)), 'Test').parts[0]!;
    const inkOf = (source: string) => {
      const text = part.texts.find((candidate) => candidate.source === source)!;
      return RectOps.unionAll(text.glyphs.flatMap((glyph) => PathOps.bbox(glyph) ?? []))!;
    };
    const number = inkOf('30.0');
    const caption = inkOf(part.texts[0]!.source);

    // The number is inside what the paginator places, so nothing lands on it…
    expect(RectOps.containsRect(part.boundsMm, number)).toBe(true);
    // …and the caption, which sits above the bounds, is above the number.
    expect(caption.minY).toBeGreaterThan(number.maxY);
  });

  it('still does not print a text label’s selection box', () => {
    // The distinction the fix keeps: a label's path is where it can be
    // clicked, not something drawn.
    const base = projectWithRect(80, 50);
    const part = base.parts[0]!;
    const project: Project = {
      ...base,
      parts: [
        {
          ...part,
          features: [
            ...part.features,
            {
              id: 'label-1',
              kind: 'text-label',
              name: 'Fold',
              visible: true,
              locked: false,
              source: {
                kind: 'text',
                text: 'Fold',
                at: { x: 10, y: 20 },
                sizeMm: 4,
                rotationRad: 0,
              },
            },
          ],
        },
      ],
    };
    const paths = buildExportScene(evaluate(project), 'Test').parts[0]!.paths;
    expect(paths.filter((path) => path.role === 'annotation')).toHaveLength(0);
  });
});

describe('text labels on paper', () => {
  function withLabel(text: string): Project {
    const base = projectWithRect(80, 50);
    const part = base.parts[0]!;
    return {
      ...base,
      parts: [
        {
          ...part,
          features: [
            ...part.features,
            {
              id: 'label-1',
              kind: 'text-label',
              name: text,
              visible: true,
              locked: false,
              source: { kind: 'text', text, at: { x: 10, y: 20 }, sizeMm: 4, rotationRad: 0 },
            },
          ],
        },
      ],
    };
  }

  it('puts a label in the scene as outlines, beside the part caption', () => {
    const scene = buildExportScene(evaluate(withLabel('Zszyć tutaj')), 'Test');
    const texts = scene.parts[0]!.texts;

    expect(texts.map((t) => t.source)).toEqual(['Panel · 80 × 50 mm', 'Zszyć tutaj']);
    expect(texts[1]!.glyphs.length).toBeGreaterThan(0);
    expect(texts[1]!.sizeMm).toBe(4);
  });

  it('prints it, and prints more of it for more words', async () => {
    const short = await pdfFor(withLabel('Fold'));
    const long = await pdfFor(withLabel('Fold before stitching, then glue'));

    expect(long.byteLength).toBeGreaterThan(short.byteLength);
  });

  it('does not put a hidden label on the sheet', async () => {
    const shown = withLabel('Fold');
    const hidden: Project = {
      ...shown,
      parts: shown.parts.map((part) => ({
        ...part,
        features: part.features.map((f) =>
          f.kind === 'text-label' ? { ...f, visible: false } : f,
        ),
      })),
    };

    const scene = buildExportScene(evaluate(hidden), 'Test');
    expect(scene.parts[0]!.texts.map((t) => t.source)).toEqual(['Panel · 80 × 50 mm']);
  });
});

describe('document structure', () => {
  it('sets the MediaBox to A4 in points, exactly', () => {
    // If this is wrong, everything downstream is wrong and nothing else can
    // detect it.
    return pdfFor(projectWithRect(100, 50)).then(async (bytes) => {
      const document = await PDFDocument.load(bytes);
      const [page] = document.getPages();
      expect(page!.getWidth()).toBeCloseTo(mmToPt(210), 4);
      expect(page!.getHeight()).toBeCloseTo(mmToPt(297), 4);
    });
  });

  it("prints on the paper the project names, not on the exporter's fallback", async () => {
    // The end of the chain that slice 5.5 exists for. Before it, every export
    // in the product was A4 portrait because `exportPdf` fell back to
    // `DEFAULT_PAGE_SETUP` and nothing ever passed one — so this asserts the
    // stored choice reaches the page, which is the only place it is visible.
    const project = projectWithRect(100, 50);

    for (const [paper, orientation, widthMm, heightMm] of [
      ['A5', 'portrait', 148, 210],
      ['A4', 'portrait', 210, 297],
      ['A4', 'landscape', 297, 210],
      ['A3', 'portrait', 297, 420],
      ['Letter', 'portrait', 215.9, 279.4],
    ] as const) {
      const document = await PDFDocument.load(await pdfFor(on(project, paper, orientation)));
      const [page] = document.getPages();

      expect(page!.getWidth(), `${paper} ${orientation}`).toBeCloseTo(mmToPt(widthMm), 4);
      expect(page!.getHeight(), `${paper} ${orientation}`).toBeCloseTo(mmToPt(heightMm), 4);
    }
  });

  it('produces one page for a pattern that fits', async () => {
    const document = await PDFDocument.load(await pdfFor(projectWithRect(100, 50)));
    expect(document.getPageCount()).toBe(1);
  });

  it('records the project name and a fixed creation date', async () => {
    const document = await PDFDocument.load(await pdfFor(projectWithRect(100, 50)));
    expect(document.getTitle()).toBe('Test pattern');
    expect(document.getCreationDate()?.toISOString()).toBe('2026-09-04T12:00:00.000Z');
  });

  it('asks viewers not to scale when printing', async () => {
    // One of three independent defences. The app never drives a printer, so
    // the file has to look after itself in someone else's viewer.
    //
    // Read back through the parser rather than grepping the bytes: pdf-lib
    // writes the catalog into a Flate-compressed object stream, so the name
    // never appears as plain text.
    const document = await PDFDocument.load(await pdfFor(projectWithRect(100, 50)));
    const preferences = document.catalog.getOrCreateViewerPreferences();
    expect(String(preferences.getPrintScaling())).toContain('None');
  });

  it('still writes a page for an empty project', async () => {
    const empty: Project = { id: 'p', name: 'Empty', settings: DEFAULT_SETTINGS, parts: [] };
    const document = await PDFDocument.load(await pdfFor(empty));
    expect(document.getPageCount()).toBe(1);
  });

  it('writes no transform at all into a file, on any paper (printing.md §6.1)', async () => {
    // *Export PDF*: the sheet as chosen, a landscape one as a landscape page,
    // and every coordinate already in points. Nothing for a viewer to undo.
    for (const paper of PAPER_NAMES) {
      for (const orientation of ORIENTATIONS) {
        const project = on(projectWithRect(275, 100), paper, orientation);
        const document = await PDFDocument.load(await pdfFor(project));
        const sheet = sheetSizeMm(pageSetupFor(project.settings));
        for (const page of document.getPages()) {
          expect(transformsOn(page), `${paper} ${orientation}`).toEqual([]);
          expect(page.getWidth()).toBeCloseTo(mmToPt(sheet.widthMm), 4);
          expect(page.getHeight()).toBeCloseTo(mmToPt(sheet.heightMm), 4);
        }
      }
    }
  });

  it('adds pages rather than shrinking when parts overflow', async () => {
    const project = projectWithRect(180, 120);
    const many: Project = {
      ...project,
      parts: Array.from({ length: 4 }, (_, i) => ({
        ...project.parts[0]!,
        id: `part-${i}`,
        features: [{ ...project.parts[0]!.features[0]!, id: `feat-${i}` }],
      })),
    };
    const document = await PDFDocument.load(await pdfFor(many));
    expect(document.getPageCount()).toBeGreaterThan(1);
  });

  it('writes on each sheet of a taped strap the holes that reach it, not the whole strap (PERF-002)', async () => {
    // 1.2 m of strap on A4 is taped across seven sheets. Each used to carry
    // every hole of it under its clip; `reach.test.ts` holds which are kept,
    // and the pixels of every sheet were compared with the old output.
    const project = projectWithStitching(1200, 40, 3.5, 3.85);
    const scene = buildExportScene(evaluate(project), project.name);
    const document = await PDFDocument.load(await pdfFor(project));
    const strokes = document.getPages().map((page) => contentOf(page).match(/^S$/gm)?.length ?? 0);

    expect(strokes).toHaveLength(7);
    for (const count of strokes) expect(count).toBeLessThan(scene.parts[0]!.paths.length / 3);
  });
});

describe('alignment marks on paper (9.13)', () => {
  it('strokes one tick a mark, in the marking role’s grey, and nothing else changes', async () => {
    const strokesOf = async (project: Project) =>
      (await PDFDocument.load(await pdfFor(project)))
        .getPages()
        .map((page) => contentOf(page).match(/^S$/gm)?.length ?? 0)
        .reduce((a, b) => a + b, 0);
    const marks = alignmentMarks(evaluate(sewnProject({ kind: 'ends' })));

    expect(marks).toHaveLength(4);
    expect(await strokesOf(sewnProject({ kind: 'ends' }))).toBe(
      (await strokesOf(sewnProject())) + marks.length,
    );
    const page = (await PDFDocument.load(await pdfFor(sewnProject({ kind: 'ends' })))).getPage(0);
    expect(contentOf(page)).toContain(`${PRINT_STYLES.mark.grey} G`);
  });
});

/** A page's content stream, decompressed, as the text of its operators. */
function contentOf(page: PDFPage): string {
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => page.node.context.lookup(ref))
      : [contents];
  return streams
    .map((stream) => new TextDecoder().decode(decodePDFRawStream(stream as PDFRawStream).decode()))
    .join('\n');
}

/** Every `cm` on a page — the operator that sets a transform — as its six numbers. */
function transformsOn(page: PDFPage): number[][] {
  return [...contentOf(page).matchAll(/((?:-?[\d.]+\s+){6})cm\b/g)].map((match) =>
    match[1]!.trim().split(/\s+/).map(Number),
  );
}

describe('the print form: every sheet upright on its paper (7.6b)', () => {
  // What *Print* sends. Printers take paper upright, and CUPS cannot turn a
  // landscape page onto it without shrinking it — with scaling off it cuts it
  // off instead — so every page is upright, and a landscape sheet lies on it
  // turned a quarter (printing.md §6.1, §13).
  const everySheet = PAPER_NAMES.flatMap((paper) =>
    ORIENTATIONS.map((orientation) => [paper, orientation] as const),
  );

  it.each(everySheet)(
    'puts every sheet of %s %s upright, and unrotated',
    async (paper, orientation) => {
      const project = on(projectWithRect(275, 100), paper, orientation);
      const plan = planSheets(
        buildExportScene(evaluate(project), project.name),
        pageSetupFor(project.settings),
      );
      const document = await PDFDocument.load(await printFormOf(project));

      // The sheets of the plan, in its order: the count the maker was shown.
      expect(document.getPageCount()).toBe(plan.sheets.length);
      for (const page of document.getPages()) {
        expect(page.getWidth()).toBeCloseTo(mmToPt(PAPER_SIZES[paper].widthMm), 4);
        expect(page.getHeight()).toBeCloseTo(mmToPt(PAPER_SIZES[paper].heightMm), 4);
        // A page /Rotate is how a viewer would show it the right way up, and
        // CUPS reads it as a landscape page again: cut off, or shrunk.
        expect(page.getRotation().angle).toBe(0);
      }
    },
  );

  it.each(PAPER_NAMES)(
    'turns a landscape sheet of %s with one quarter turn: a rotation, determinant 1, no scale',
    async (paper) => {
      const project = on(projectWithRect(275, 100), paper, 'landscape');
      const document = await PDFDocument.load(await printFormOf(project));

      for (const page of document.getPages()) {
        const transforms = transformsOn(page);
        expect(transforms).toHaveLength(1);
        const [a, b, c, d, e, f] = transforms[0]!;
        // (x, y) → (−y, x): a quarter turn counter-clockwise, every coefficient
        // 0 or ±1, so nothing is rounded…
        expect([a, b, c, d]).toEqual([0, 1, -1, 0]);
        // …whose determinant is 1 and whose columns are unit length: lengths
        // and angles kept, nothing scaled, nothing mirrored…
        expect(a! * d! - b! * c!).toBe(1);
        expect(Math.hypot(a!, b!)).toBe(1);
        expect(Math.hypot(c!, d!)).toBe(1);
        // …then across the paper's width, so the sheet lands on it.
        expect(e).toBeCloseTo(mmToPt(PAPER_SIZES[paper].widthMm), 6);
        expect(f).toBe(0);
        // Before anything is drawn, so everything on the sheet turns with it.
        expect(contentOf(page).trimStart()).toMatch(/^0 1 -1 0 [\d.]+ 0 cm\b/);
      }
    },
  );

  it.each(PAPER_NAMES)(
    'leaves a portrait sheet of %s as the file has it, byte for byte',
    async (paper) => {
      const project = on(projectWithRect(100, 50), paper, 'portrait');
      const printed = await printFormOf(project);

      for (const page of (await PDFDocument.load(printed)).getPages()) {
        expect(transformsOn(page)).toEqual([]);
      }
      expect(printed).toEqual(await pdfFor(project));
    },
  );
});

/**
 * Where a point of the content lands on the paper, in points, through every
 * `cm` on its page. A later `cm` acts on the content first: the first one on
 * the page is the last applied.
 */
function onPaper(transforms: readonly number[][], x: number, y: number): [number, number] {
  let point: [number, number] = [x, y];
  for (const [a, b, c, d, e, f] of [...transforms].reverse()) {
    const [px, py] = point;
    point = [a! * px + c! * py + e!, b! * px + d! * py + f!];
  }
  return point;
}

describe('a printer’s correction, on the print form (7.5)', () => {
  // Calibration (printing.md §8.2): a scale on the PDF's content stream, for
  // the printer it was measured on. Only Print passes one.
  const everySheet = PAPER_NAMES.flatMap((paper) =>
    ORIENTATIONS.map((orientation) => [paper, orientation] as const),
  );
  const allowed = fc.double({ min: 0.98, max: 1.02, noNaN: true });

  it.each(everySheet)(
    'changes nothing at all for no correction, on %s %s, byte for byte',
    async (paper, orientation) => {
      const project = on(projectWithRect(275, 100), paper, orientation);
      for (const upright of [false, true]) {
        expect(await pdfFor(project, { upright, correction: NO_CORRECTION })).toEqual(
          await pdfFor(project, { upright }),
        );
      }
    },
  );

  it('scales a page by exactly the correction, about its middle, before anything is drawn', async () => {
    const correction = { x: 1.005, y: 0.995 };
    const document = await PDFDocument.load(
      await pdfFor(projectWithRect(100, 50), { upright: true, correction }),
    );
    for (const page of document.getPages()) {
      const transforms = transformsOn(page);
      expect(transforms).toHaveLength(1);
      const [a, b, c, d, e, f] = transforms[0]!;
      expect([a, b, c, d]).toEqual([1.005, 0, 0, 0.995]);
      // The middle of the paper stays where it is, so the margins shrink
      // evenly on either side — by 0.5 % of half the paper at most.
      const [mx, my] = onPaper(transforms, page.getWidth() / 2, page.getHeight() / 2);
      expect(mx).toBeCloseTo(page.getWidth() / 2, 6);
      expect(my).toBeCloseTo(page.getHeight() / 2, 6);
      expect(e! / page.getWidth()).toBeCloseTo(-0.0025, 9);
      expect(f! / page.getHeight()).toBeCloseTo(0.0025, 9);
      expect(contentOf(page).trimStart()).toMatch(/^1\.005 0 0 0\.995 [-\d.]+ [-\d.]+ cm\b/);
    }
  });

  it('makes every length on the paper the drawn length times the paper axis’s correction', async () => {
    // A landscape sheet lies turned on its paper: the sheet's width runs
    // along the paper, so the gauge's 100 mm takes the paper's y correction.
    await fc.assert(
      fc.asyncProperty(allowed, allowed, fc.constantFrom(...ORIENTATIONS), async (x, y, way) => {
        const project = on(projectWithRect(100, 50), 'A4', way);
        const document = await PDFDocument.load(
          await pdfFor(project, { upright: true, correction: { x, y } }),
        );
        const transforms = transformsOn(document.getPages()[0]!);
        const [x0, y0] = onPaper(transforms, 0, 0);
        const [x1, y1] = onPaper(transforms, mmToPt(100), 0);
        const along = way === 'portrait' ? x : y;
        expect(Math.hypot(x1 - x0, y1 - y0) / mmToPt(100)).toBeCloseTo(along, 9);
      }),
      { numRuns: 25 },
    );
  });

  it('cancels the printer it was measured on: printed lengths come back as drawn', async () => {
    // A printer that prints r of every length, measured on the calibration
    // page and corrected, prints the corrected PDF at the drawn size.
    const { drawnMm } = calibrationPage(PAPER_SIZES.A4, FIXED_NOW());
    const ratio = fc.double({ min: 0.985, max: 1.015, noNaN: true });
    await fc.assert(
      fc.asyncProperty(ratio, ratio, async (rx, ry) => {
        const correction = { x: drawnMm.x / (drawnMm.x * rx), y: drawnMm.y / (drawnMm.y * ry) };
        const document = await PDFDocument.load(
          await pdfFor(projectWithRect(100, 50), { upright: true, correction }),
        );
        const transforms = transformsOn(document.getPages()[0]!);
        const [x0, y0] = onPaper(transforms, 0, 0);
        const [x1] = onPaper(transforms, mmToPt(drawnMm.x), 0);
        const [, y1] = onPaper(transforms, 0, mmToPt(drawnMm.y));
        expect(((x1 - x0) * rx) / mmToPt(drawnMm.x)).toBeCloseTo(1, 9);
        expect(((y1 - y0) * ry) / mmToPt(drawnMm.y)).toBeCloseTo(1, 9);
      }),
      { numRuns: 25 },
    );
  });

  it('refuses a correction beyond ±2 %: 1.03 is a print setting, not a printer', async () => {
    for (const correction of [
      { x: 1.03, y: 1 },
      { x: 1, y: 0.97 },
      { x: Number.NaN, y: 1 },
    ] satisfies ScaleCorrection[]) {
      await expect(pdfFor(projectWithRect(100, 50), { upright: true, correction })).rejects.toThrow(
        RangeError,
      );
    }
  });

  it('says on every sheet that it was corrected', async () => {
    const project = projectWithRect(100, 50);
    const plan = planSheets(
      buildExportScene(evaluate(project), project.name),
      pageSetupFor(project.settings),
    );
    const corrected = await pdfFor(project, { upright: true, correction: { x: 1.005, y: 1 } });
    const plain = await pdfFor(project, { upright: true });
    // The strip's words are filled outlines, so a sheet that says something
    // else is a different page; sheetInk's own test reads the words.
    expect(sheetInk(plan, 0, FIXED_NOW(), { x: 1.005, y: 1 }).texts[2]!.source).toContain(
      'corrected for its printer',
    );
    expect(corrected.length).not.toBe(plain.length);
  });
});

describe('the calibration page’s PDF (7.5)', () => {
  it.each(PAPER_NAMES)(
    'is one upright %s page with no transform at all, whatever the printer',
    async (paper) => {
      const { bytes } = await exportCalibrationPdf(PAPER_SIZES[paper], { now: FIXED_NOW });
      const document = await PDFDocument.load(bytes);
      expect(document.getPageCount()).toBe(1);
      const page = document.getPages()[0]!;
      expect(page.getWidth()).toBeCloseTo(mmToPt(PAPER_SIZES[paper].widthMm), 4);
      expect(page.getHeight()).toBeCloseTo(mmToPt(PAPER_SIZES[paper].heightMm), 4);
      expect(page.getRotation().angle).toBe(0);
      expect(transformsOn(page)).toEqual([]);
    },
  );
});

/**
 * Rasterises the PDF and measures the result in pixels.
 *
 * The strongest check available short of a steel rule: it renders through
 * poppler — a real, independent PDF implementation — and measures what a
 * printer would actually be sent. Parsing our own numbers back out only proves
 * we wrote what we meant to write; this proves the file means what we think.
 *
 * 254 dpi is exactly 10 pixels per millimetre, which keeps the arithmetic
 * honest.
 */
const DPI = 254;
const PX_PER_MM = DPI / 25.4;

/**
 * Whether poppler is installed.
 *
 * The rasterised checks are the strongest ones here, so CI installs
 * poppler-utils to make sure they run. A contributor without it still gets
 * every other test rather than a wall of failures.
 *
 * That skip is right on a laptop and wrong in CI: if the install step ever
 * breaks, the checks that prove a 100 mm line measures 100 mm would stop
 * running and the build would still report green. CI therefore sets
 * LEATHERCAD_REQUIRE_POPPLER, which turns the absence into a failure.
 */
const HAS_POPPLER = ((): boolean => {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    if (process.env['LEATHERCAD_REQUIRE_POPPLER'] !== undefined) {
      throw new Error(
        'LEATHERCAD_REQUIRE_POPPLER is set but pdftoppm was not found, so the ' +
          'rasterised print measurements cannot run. Install poppler-utils, or ' +
          'unset the variable to skip them.',
      );
    }
    return false;
  }
})();

interface Gray {
  width: number;
  height: number;
  pixels: Uint8Array;
}

/** Parses a binary PGM (P5). Chosen over PNG because it needs no decoder. */
function parsePgm(bytes: Buffer): Gray {
  let offset = 0;
  const token = (): string => {
    while (
      bytes[offset] === 0x20 ||
      bytes[offset] === 0x0a ||
      bytes[offset] === 0x0d ||
      bytes[offset] === 0x09
    ) {
      offset++;
    }
    if (bytes[offset] === 0x23) {
      while (bytes[offset] !== 0x0a) offset++;
      return token();
    }
    const start = offset;
    while (offset < bytes.length && bytes[offset]! > 0x20) offset++;
    return bytes.subarray(start, offset).toString('ascii');
  };

  const magic = token();
  if (magic !== 'P5') throw new Error(`expected a binary PGM, got ${magic}`);
  const width = Number(token());
  const height = Number(token());
  token(); // maxval
  offset++; // the single whitespace byte before the data

  return { width, height, pixels: new Uint8Array(bytes.subarray(offset, offset + width * height)) };
}

function render(bytes: Uint8Array, pageNumber = 1): Gray {
  const directory = mkdtempSync(join(tmpdir(), 'leathercad-pdf-'));
  try {
    const pdfPath = join(directory, 'out.pdf');
    writeFileSync(pdfPath, bytes);
    execFileSync('pdftoppm', [
      '-r',
      String(DPI),
      '-gray',
      '-f',
      String(pageNumber),
      '-l',
      String(pageNumber),
      pdfPath,
      join(directory, 'page'),
    ]);
    return parsePgm(readFileSync(join(directory, `page-${String(pageNumber)}.pgm`)));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * A page of the print form turned a quarter clockwise, as a maker turns the
 * paper to read a landscape sheet on it. Whole pixels move; none is
 * resampled, so a length measured here is the length on the page.
 */
function turnedBack(image: Gray): Gray {
  const width = image.height;
  const pixels = new Uint8Array(image.width * image.height);
  for (let y = 0; y < image.width; y++) {
    for (let x = 0; x < width; x++) {
      pixels[y * width + x] = image.pixels[(image.height - 1 - x) * image.width + y]!;
    }
  }
  return { width, height: image.width, pixels };
}

/**
 * The image rows covering the printable area.
 *
 * Derived from the page setup rather than guessed, so the scan follows the
 * layout instead of silently including the verification block.
 */
function contentRows(setup: PageSetup = DEFAULT_PAGE_SETUP): [number, number] {
  const area = contentAreaMm(setup);
  const sheet = sheetSizeMm(setup);
  // Image rows run downward from the top of the page; millimetres run up.
  return [
    Math.floor((sheet.heightMm - (area.y + area.heightMm)) * PX_PER_MM),
    Math.ceil((sheet.heightMm - area.y) * PX_PER_MM),
  ];
}

/** Bounding box of dark pixels within a horizontal band of the image. */
/**
 * The x centres of the hole markers along one stitch run.
 *
 * Finds the row crossing the most holes, then projects a thin band around it
 * onto the columns: a hole is a circle *outline*, so a single row crosses it
 * twice and at a different width depending on where it cuts. Collapsing a band
 * into columns makes each hole one contiguous cluster whatever its height,
 * and the cluster's middle is its centre.
 */
function holeCentresAlongRow(image: Gray): number[] {
  const bandHalf = Math.round(0.4 * PX_PER_MM);
  let best: number[] = [];

  for (let y = bandHalf; y < image.height - bandHalf; y++) {
    const centres = clusterCentres(image, y - bandHalf, y + bandHalf);
    // Evenness is what identifies a stitch run. Without it the densest band on
    // the page is the footer text, which is also a row of millimetre-wide
    // marks — just not equally spaced ones.
    if (centres.length > best.length && evenlySpaced(centres)) best = centres;
  }

  return best;
}

function evenlySpaced(centres: readonly number[]): boolean {
  if (centres.length < 8) return false;

  const gaps: number[] = [];
  for (let i = 1; i < centres.length; i++) gaps.push(centres[i]! - centres[i - 1]!);

  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;

  return gaps.every((gap) => Math.abs(gap - median) < 0.15 * PX_PER_MM);
}

/** Contiguous dark columns in a row band, as centres, ignoring thin strokes. */
function clusterCentres(image: Gray, fromRow: number, toRow: number): number[] {
  const centres: number[] = [];
  let runStart = -1;

  for (let x = 0; x <= image.width; x++) {
    let dark = false;
    if (x < image.width) {
      for (let y = fromRow; y <= toRow && !dark; y++) {
        if (image.pixels[y * image.width + x]! < 128) dark = true;
      }
    }

    if (dark && runStart < 0) runStart = x;
    if (!dark && runStart >= 0) {
      const width = x - runStart;
      // A 1 mm hole marker. The outline is a 0.25 mm stroke and the stitch
      // line a dashed 0.15 mm one — both far narrower, and a long horizontal
      // edge is far wider.
      if (width > 0.5 * PX_PER_MM && width < 2 * PX_PER_MM) {
        centres.push(runStart + width / 2);
      }
      runStart = -1;
    }
  }

  return centres;
}

function darkBounds(
  image: Gray,
  fromRow: number,
  toRow: number,
  fromColumn = 0,
  toColumn = image.width,
) {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let y = fromRow; y < Math.min(toRow, image.height); y++) {
    for (let x = fromColumn; x < Math.min(toColumn, image.width); x++) {
      if (image.pixels[y * image.width + x]! < 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, maxX, minY, maxY, found: maxX >= minX };
}

describe.skipIf(!HAS_POPPLER)('rendered output', () => {
  it('renders an A4 page at exactly the right pixel size', async () => {
    const image = render(await pdfFor(projectWithRect(100, 50)));
    // 210 mm and 297 mm at 10 px/mm. Poppler rounds the canvas up by a pixel,
    // which says nothing about the geometry inside it.
    expect(Math.abs(image.width - 210 * PX_PER_MM)).toBeLessThanOrEqual(1);
    expect(Math.abs(image.height - 297 * PX_PER_MM)).toBeLessThanOrEqual(1);
  });

  it('draws a 100 mm line as 100 mm on the page', async () => {
    // The product promise, measured. A scaling transform anywhere in the
    // pipeline shows up here and nowhere else.
    const image = render(await pdfFor(projectWithRect(100, 50)));

    const bounds = darkBounds(image, ...contentRows());
    expect(bounds.found).toBe(true);

    const widthMm = (bounds.maxX - bounds.minX) / PX_PER_MM;
    // Within a fifth of a millimetre, which is the stroke width plus one pixel.
    expect(widthMm).toBeGreaterThan(99.8);
    expect(widthMm).toBeLessThan(100.4);
  });

  /** The ink around where the layout puts the gauge: the gauge, and what is written in it. */
  const gaugeOn = (image: Gray, setup: PageSetup) => {
    const { gauge, gaugeWidthMm, gaugeHeightMm } = verificationLayout(setup);
    const sheet = sheetSizeMm(setup);
    return darkBounds(
      image,
      Math.floor((sheet.heightMm - (gauge.y + gaugeHeightMm + 1)) * PX_PER_MM),
      Math.ceil((sheet.heightMm - gauge.y + 1) * PX_PER_MM),
      Math.round((gauge.x - 1) * PX_PER_MM),
      Math.round((gauge.x + gaugeWidthMm + 1) * PX_PER_MM),
    );
  };
  const expectGauge = (bounds: ReturnType<typeof darkBounds>) => {
    // Ink, so the line's width wider than the 100 × 5 mm between its centres.
    expect(bounds.found).toBe(true);
    expect((bounds.maxX - bounds.minX) / PX_PER_MM).toBeGreaterThan(99.8);
    expect((bounds.maxX - bounds.minX) / PX_PER_MM).toBeLessThan(100.4);
    expect((bounds.maxY - bounds.minY) / PX_PER_MM).toBeGreaterThan(4.8);
    expect((bounds.maxY - bounds.minY) / PX_PER_MM).toBeLessThan(5.4);
  };

  it('draws a 100 × 5 mm gauge that measures 100 × 5 mm (7.8)', async () => {
    // The maker's backstop against a scaled print, so it had better be exact.
    // Its words beside it reach no lower and no higher than it does.
    expectGauge(gaugeOn(render(await pdfFor(projectWithRect(100, 50))), DEFAULT_PAGE_SETUP));
  });

  it.each(
    PAPER_NAMES.flatMap((paper) =>
      ORIENTATIONS.map((orientation) => [paper, orientation] as const),
    ),
  )('prints the gauge on %s %s, where the layout puts it', async (paper, orientation) => {
    // Regression, from the 50 mm square before it: on A5 portrait the square
    // was skipped, on a page that still told the maker to measure it.
    // Measured through poppler on every sheet a maker can choose.
    const project = on(projectWithRect(100, 50), paper, orientation);
    expectGauge(gaugeOn(render(await pdfFor(project)), pageSetupFor(project.settings)));
  });

  it('draws a 100 mm line as 100 mm on a landscape sheet turned onto upright paper (7.6b)', async () => {
    // What Print sends. On the paper the line runs up the page; turned back
    // as the maker reads it, it is where the landscape layout put it.
    const project = on(projectWithRect(100, 50), 'A4', 'landscape');
    const page = render(await printFormOf(project));
    expect(Math.abs(page.width - 210 * PX_PER_MM)).toBeLessThanOrEqual(1);
    expect(Math.abs(page.height - 297 * PX_PER_MM)).toBeLessThanOrEqual(1);

    const bounds = darkBounds(turnedBack(page), ...contentRows(pageSetupFor(project.settings)));
    expect(bounds.found).toBe(true);
    const lengthMm = (bounds.maxX - bounds.minX) / PX_PER_MM;
    expect(lengthMm).toBeGreaterThan(99.8);
    expect(lengthMm).toBeLessThan(100.4);
  });

  it.each(PAPER_NAMES)(
    'prints the gauge 100 × 5 mm on %s landscape turned onto upright paper (7.6b)',
    async (paper) => {
      // The gauge, its words and the mark turn with the sheet: whole, inside
      // the paper's margins, and read the right way when the paper is turned.
      const project = on(projectWithRect(100, 50), paper, 'landscape');
      const page = turnedBack(render(await printFormOf(project)));
      expectGauge(gaugeOn(page, pageSetupFor(project.settings)));
    },
  );

  it('prints a strap too long for the sheet on two, halves that add up to its length (7.2a)', async () => {
    // A 275 mm strap on A4 portrait, too long for it either way. Measured on
    // paper only, through poppler: on each sheet, from the strap's end to the
    // dashed join line the two sheets share. Laid together on that line, the
    // halves must be the strap — at 1:1, with nothing lost in the overlap.
    const project = projectWithRect(275, 100);
    const scene = buildExportScene(evaluate(project), project.name);
    const plan = planSheets(scene, pageSetupFor(project.settings));
    const { bytes } = await exportPdf(plan, { now: FIXED_NOW, applicationVersion: 'test' });
    const { pagination } = plan;
    expect(pagination.pages).toHaveLength(2);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);

    const sheet = sheetSizeMm(DEFAULT_PAGE_SETUP);
    /** Black (the strap's edge) and grey (the join line) columns on one row of one sheet. */
    const scan = (pageNumber: number) => {
      const image = render(bytes, pageNumber);
      const placement = pagination.pages[pageNumber - 1]!.placements[0]!;
      // 20 mm up the strap: clear of its name, and of the crosses at the middle.
      const row = Math.round((sheet.heightMm - (placement.offsetMm.y + 20)) * PX_PER_MM);
      const black: number[] = [];
      const grey: number[] = [];
      for (let x = 0; x < image.width; x++) {
        // Five rows, so a gap in the dashes cannot hide the join.
        const darkest = Math.min(
          ...[-2, -1, 0, 1, 2].map((dy) => image.pixels[(row + dy) * image.width + x]!),
        );
        if (darkest < 60) black.push(x);
        else if (darkest < 200) grey.push(x);
      }
      return { black, grey };
    };

    const first = scan(1);
    const second = scan(2);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    // Sheet 1: the strap's left end, then the join. Sheet 2: the join, then its right end.
    const leftEnd = Math.min(...first.black);
    const rightEnd = Math.max(...second.black);
    const onFirst = (mean(first.grey) - leftEnd) / PX_PER_MM;
    const onSecond = (rightEnd - mean(second.grey)) / PX_PER_MM;

    // Within half a millimetre: two strokes and two join lines of pixels.
    expect(Math.abs(onFirst + onSecond - 275)).toBeLessThan(0.5);
    // The join is in the overlap: both halves are more than a sheet's worth apart.
    expect(onFirst).toBeGreaterThan(100);
    expect(onSecond).toBeGreaterThan(50);
  });

  it('prints the edge arrow’s sheet where sheetInk puts it, over the tile (7.2)', async () => {
    const project = projectWithRect(275, 100);
    const plan = planSheets(
      buildExportScene(evaluate(project), project.name),
      pageSetupFor(project.settings),
    );
    const { bytes } = await exportPdf(plan, { now: FIXED_NOW, applicationVersion: 'test' });
    const [label] = sheetInk(plan, 0, FIXED_NOW()).clippedTexts;
    expect(label!.source).toBe('Sheet 2');
    const box = RectOps.unionAll(label!.glyphs.map((g) => PathOps.bbox(g)!))!;
    const image = render(bytes, 1);
    const sheet = sheetSizeMm(DEFAULT_PAGE_SETUP);
    let dark = 0;
    for (let y = box.minY; y <= box.maxY; y += 0.1) {
      for (let x = box.minX; x <= box.maxX; x += 0.1) {
        const px = Math.round(x * PX_PER_MM);
        const py = Math.round((sheet.heightMm - y) * PX_PER_MM);
        if (image.pixels[py * image.width + px]! < 128) dark++;
      }
    }
    expect(dark).toBeGreaterThan(50);
  });

  it('prints a grid’s assembly sheet first, with its gauge true (7.2)', async () => {
    // 400 × 300 on A4 portrait: taped 2 × 3, after its map.
    const project = projectWithRect(400, 300);
    const bytes = await pdfFor(project);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(7);
    expectGauge(gaugeOn(render(bytes, 1), pageSetupFor(project.settings)));
  });

  it('prints the gauge on every tiled sheet', async () => {
    const project = projectWithRect(275, 100);
    const bytes = await pdfFor(project);
    const setup = pageSetupFor(project.settings);
    for (const pageNumber of [1, 2]) expectGauge(gaugeOn(render(bytes, pageNumber), setup));
  });

  it('keeps the pattern clear of the verification strip', () => {
    // Regression: the square once ran from 18 mm to 68 mm above the page
    // bottom while the content area began at 36 mm, so a part could be
    // printed straight over the thing that proves the scale is right.
    const area = contentAreaMm(DEFAULT_PAGE_SETUP);
    const { gauge, gaugeHeightMm } = verificationLayout(DEFAULT_PAGE_SETUP);
    expect(area.y).toBeGreaterThan(gauge.y + gaugeHeightMm);
  });

  it('scales a 200 mm pattern to 200 mm, not to the page', async () => {
    // A pattern nearly filling the width is where a "fit to page" bug would
    // be most tempting and least visible.
    const image = render(await pdfFor(projectWithRect(180, 100)));
    const bounds = darkBounds(image, ...contentRows());
    const widthMm = (bounds.maxX - bounds.minX) / PX_PER_MM;
    expect(widthMm).toBeGreaterThan(179.8);
    expect(widthMm).toBeLessThan(180.4);
  });

  it('prints stitch holes at the pitch they were generated for', async () => {
    // The measurement that matters for stitching: it is not enough that the
    // model says 3.85 mm, the holes have to land 3.85 mm apart on the paper.
    // Rasterising asks an independent renderer what a printer would be sent.
    const project = projectWithStitching(100, 60, 3.5, 4);
    const image = render(await pdfFor(project));

    // A horizontal band through the middle of the bottom stitch run, clear of
    // the outline and of the corner holes at either end.
    const holes = holeCentresAlongRow(image);
    expect(holes.length).toBeGreaterThan(15);

    const gaps: number[] = [];
    for (let i = 1; i < holes.length; i++) gaps.push((holes[i]! - holes[i - 1]!) / PX_PER_MM);

    const mean = gaps.reduce((total, gap) => total + gap, 0) / gaps.length;
    // The run divides evenly at close to the nominal pitch, and every gap is
    // within a tenth of a millimetre of its neighbours.
    expect(mean).toBeGreaterThan(3.7);
    expect(mean).toBeLessThan(4.1);
    for (const gap of gaps) expect(Math.abs(gap - mean)).toBeLessThan(0.1);
  });

  it('renders a rounded corner as an arc, not a mitre', async () => {
    // PDF has no arc primitive, so this exercises the tolerance-driven
    // arc-to-cubic conversion all the way through to pixels.
    const image = render(await pdfFor(projectWithRect(100, 50, 10)));
    const bounds = darkBounds(image, ...contentRows());

    // Measured along the bottom edge: the part's printed name sits above the
    // shape, so the top of the dark bounds is the label, not the outline.
    //
    // With a 10 mm radius the extreme corner is blank while the middle of the
    // edge is inked. A mitred corner would ink both.
    const corner = image.pixels[(bounds.maxY - 2) * image.width + bounds.minX + 2]!;
    const midEdge =
      image.pixels[(bounds.maxY - 1) * image.width + Math.round((bounds.minX + bounds.maxX) / 2)]!;
    expect(corner).toBeGreaterThan(200);
    expect(midEdge).toBeLessThan(128);
  });
});

describe.skipIf(!HAS_POPPLER)('a printer’s correction, rendered (7.5)', () => {
  it('prints geometry 0.5 % larger for a 1.005 correction (printing.md §14)', async () => {
    // Everything above the strip, which the correction moves too.
    const [, stripTop] = contentRows();
    const measure = async (options: Pick<PdfExportOptions, 'correction'>) => {
      const bytes = await pdfFor(projectWithRect(180, 100), { upright: true, ...options });
      const bounds = darkBounds(render(bytes), 0, stripTop);
      return {
        widthMm: (bounds.maxX - bounds.minX) / PX_PER_MM,
        heightMm: (bounds.maxY - bounds.minY) / PX_PER_MM,
      };
    };
    const plain = await measure({});
    const corrected = await measure({ correction: { x: 1.005, y: 1.005 } });
    // 0.5 % of 180 and of 100 mm, within a pixel and the stroke's edge.
    expect(Math.abs(corrected.widthMm - plain.widthMm - 0.9)).toBeLessThan(0.2);
    expect(Math.abs(corrected.heightMm - plain.heightMm - 0.5)).toBeLessThan(0.2);
  });

  it.each(PAPER_NAMES)(
    'prints the calibration page’s lines on %s as long as it says they are',
    async (paper) => {
      const size = PAPER_SIZES[paper];
      const { bytes } = await exportCalibrationPdf(size, { now: FIXED_NOW });
      const image = render(bytes);
      const { drawnMm } = calibrationPage(size, FIXED_NOW());
      // The horizontal line's row, 20 mm under the top margin, and the
      // vertical line's column, on the left margin: a band either side of
      // each, clear of the words, holds the line and its end ticks.
      const row = Math.round((10 + 20) * PX_PER_MM);
      const across = darkBounds(image, row - 2, row + 3);
      const column = Math.round(10 * PX_PER_MM);
      const down = darkBounds(image, row + 10 * PX_PER_MM, image.height, column - 2, column + 3);
      // Between the end ticks' outer edges: the length and one 0.2 mm stroke.
      for (const [inkPx, drawn] of [
        [across.maxX - across.minX, drawnMm.x],
        [down.maxY - down.minY, drawnMm.y],
      ] as const) {
        expect(inkPx / PX_PER_MM).toBeGreaterThan(drawn - 0.1);
        expect(inkPx / PX_PER_MM).toBeLessThan(drawn + 0.4);
      }
    },
  );
});

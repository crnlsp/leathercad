import { emptyProject, rectShape, rectanglePart } from '@leathercad/document';
import type { Project } from '@leathercad/domain';
import type { PartPrintStatus, TiledPart } from '@leathercad/export';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import {
  describeChoice,
  describeNotPrinted,
  describePrintStatus,
  describeSheetContents,
  describeSheetNumbers,
  describeSheetNumbersOnly,
  sheetsWords,
  describeSheets,
  describeTaped,
  describeTapedAcross,
  describeTiled,
} from './sheetWords.js';
import { sheetContents } from './sheetContents.js';
import { printStatusFor, sheetPlanFor } from './sheets.js';

/**
 * The sheet plan in English (ADR 0018): the words the export used to put it
 * in, unchanged now that the app says them.
 */

const i18n = createI18n('en');
const { t } = i18n;

/** A project of rectangles, each `[name, width, height]`, on the paper named. */
function project(
  parts: readonly [string, number, number][],
  settings: Partial<Project['settings']> = {},
): Project {
  const base = emptyProject('p', 'Test');
  return {
    ...base,
    settings: { ...base.settings, ...settings },
    parts: parts.map(([name, width, height], index) =>
      rectanglePart(`part-${String(index)}`, `cut-${String(index)}`, name, {
        ...rectShape({ x: 0, y: 0 }, width, height),
      }),
    ),
  };
}

/** The print test's three pieces: one of them longer than an A4 sheet either way. */
const PRINT_TEST: [string, number, number][] = [
  ['Outer panel', 100, 78],
  ['Pocket', 96, 60],
  ['Strap', 275, 25],
];

describe('a piece cut twice', () => {
  it('is named in the interface without the paper’s English (QA-8)', () => {
    const once = project([
      ['Pocket', 96, 60],
      ['Strap', 275, 25],
    ]);
    const plan = sheetPlanFor({
      ...once,
      parts: once.parts.map((part) => ({ ...part, quantity: 2 })),
    });
    const said = [
      ...sheetContents(plan).map((sheet) => describeSheetContents(sheet, i18n)),
      describeTaped(plan, i18n) ?? '',
      ...plan.pagination.tiled.map((entry) => describeTiled(entry, t)),
    ].join(' ');
    expect(said).toContain('Pocket');
    expect(said).toContain('Strap taped');
    expect(said).not.toContain('cut 2');
  });
});

describe('the pieces that will not be on the paper', () => {
  const hiding = (...names: string[]): Project => {
    const all = project(PRINT_TEST);
    return {
      ...all,
      parts: all.parts.map((part) => ({
        ...part,
        features: part.features.map((each) => ({ ...each, visible: !names.includes(part.name) })),
      })),
    };
  };

  const notPrinted = (of: Project, on?: 'file') =>
    describeNotPrinted(of.parts, printStatusFor(of), i18n, on);

  it('names each that is left off', () => {
    expect(notPrinted(hiding())).toBeNull();
    expect(notPrinted(hiding('Pocket'))).toBe("Pocket isn't printed.");
    expect(notPrinted(hiding('Pocket', 'Strap'))).toBe("Pocket and Strap aren't printed.");
  });

  it('says it of a file for a cutter, which is not printed', () => {
    expect(notPrinted(hiding('Pocket'), 'file')).toBe("Pocket isn't in the file.");
    expect(notPrinted(hiding('Pocket', 'Strap'), 'file')).toBe(
      "Pocket and Strap aren't in the file.",
    );
  });

  it('counts them once there are too many to read', () => {
    const many = project(['A', 'B', 'C', 'D', 'E'].map((name) => [name, 10, 10]));
    const hidden = {
      ...many,
      parts: many.parts.map((part) => ({
        ...part,
        features: part.features.map((each) => ({ ...each, visible: false })),
      })),
    };
    expect(notPrinted(hidden)).toBe("5 parts aren't printed.");
    expect(notPrinted(hidden, 'file')).toBe("5 parts aren't in the file.");
  });
});

describe('the sheet plan, in English', () => {
  it('says what is on each sheet, and names the piece an assembly map is of (U.29)', () => {
    const on = (parts: readonly [string, number, number][]) =>
      sheetContents(sheetPlanFor(project(parts))).map((sheet) =>
        describeSheetContents(sheet, i18n),
      );
    expect(on(PRINT_TEST)).toEqual(['Outer panel, Pocket', 'Strap', 'Strap']);
    expect(on([['Gusset', 400, 300]]).slice(0, 2)).toEqual(['Assembly map of Gusset', 'Gusset']);
    expect(on([])).toEqual(['No pieces']);
  });

  it('counts sheets of a paper, as a maker says it', () => {
    expect(describeSheets(sheetPlanFor(project(PRINT_TEST)), t)).toBe('3 sheets of A4, portrait');
    expect(describeSheets(sheetPlanFor(project(PRINT_TEST, { orientation: 'landscape' })), t)).toBe(
      '1 sheet of A4, landscape',
    );
    expect(describeSheets(sheetPlanFor(project([])), t)).toBe(
      '1 sheet of A4, portrait, scale check only',
    );
  });

  it('names what is taped, and counts it past two', () => {
    expect(describeTaped(sheetPlanFor(project(PRINT_TEST)), i18n)).toBe('Strap taped');
    expect(describeChoice(sheetPlanFor(project(PRINT_TEST)), i18n)).toBe(
      '3 sheets of A4, portrait (Strap taped)',
    );
    const long = project([
      ['a', 400, 20],
      ['b', 400, 20],
    ]);
    expect(describeTaped(sheetPlanFor(long), i18n)).toBe('a and b taped');
    const longer = project([
      ['a', 400, 20],
      ['b', 400, 20],
      ['c', 400, 20],
    ]);
    expect(describeTaped(sheetPlanFor(longer), i18n)).toBe('3 pieces taped');
    expect(describeTaped(sheetPlanFor(project([['a', 50, 50]])), i18n)).toBeNull();
  });

  it('numbers sheets, a run as a range, alone and in a sentence', () => {
    expect(describeSheetNumbers([1], i18n)).toBe('Sheet 1');
    expect(describeSheetNumbers([2, 3], i18n)).toBe('Sheets 2–3');
    expect(describeSheetNumbers([2, 4], i18n)).toBe('Sheets 2, 4');
    expect(describeTapedAcross('Strap', [2, 3], i18n)).toBe('Strap is taped across sheets 2–3.');
    expect(describeTapedAcross('Strap', [2, 4], i18n)).toBe('Strap is taped across sheets 2, 4.');
  });

  it('says where a part prints, and what of it does not', () => {
    const status = (over: Partial<PartPrintStatus>): PartPrintStatus => ({
      partId: 'p',
      sheets: { partId: 'p', sheets: [1], taped: false, turned: false, rows: 1, columns: 1 },
      notPrinted: null,
      hiddenFeatures: 0,
      failedFeatures: 0,
      ...over,
    });
    expect(describePrintStatus(status({}), i18n)).toEqual({ label: 'Sheet 1', note: null });
    expect(
      describePrintStatus(
        status({
          sheets: { partId: 'p', sheets: [2, 3], taped: true, turned: false, rows: 1, columns: 2 },
        }),
        i18n,
      ),
    ).toEqual({ label: 'Sheets 2–3, taped', note: null });
    // Turned on the paper to save a sheet (7.8): said, since the board shows it as drawn.
    expect(
      describePrintStatus(
        status({
          sheets: { partId: 'p', sheets: [1], taped: false, turned: true, rows: 1, columns: 1 },
        }),
        i18n,
      ),
    ).toEqual({ label: 'Sheet 1, turned', note: null });
    expect(describePrintStatus(status({ sheets: null, notPrinted: 'hidden' }), i18n)).toEqual({
      label: 'Not printed',
      note: 'It is hidden.',
    });
    expect(describePrintStatus(status({ hiddenFeatures: 1, failedFeatures: 1 }), i18n)).toEqual({
      label: 'Sheet 1',
      note: "1 hidden feature and 1 feature with a problem aren't printed.",
    });
    expect(describePrintStatus(status({ hiddenFeatures: 2 }), i18n).note).toBe(
      "2 hidden features aren't printed.",
    );
  });

  it('says what was tiled, and which paper would hold it whole', () => {
    const tiled = (fitsOn: TiledPart['fitsOn']): TiledPart =>
      ({
        part: { title: 'Panel' },
        widthMm: 250,
        heightMm: 180,
        pieceMm: { widthMm: 250, heightMm: 180 },
        rows: 1,
        columns: 2,
        on: { paper: { name: 'A4' }, orientation: 'portrait' },
        fitsOn,
      }) as unknown as TiledPart;
    expect(describeTiled(tiled([{ paper: { name: 'A3' }, orientation: 'portrait' }]), t)).toBe(
      '"Panel" is 250.0 × 180.0 mm, larger than A4 portrait: printed on 2 sheets, 1 × 2. It fits whole on A3 portrait.',
    );
    expect(describeTiled(tiled([]), t)).toBe(
      '"Panel" is 250.0 × 180.0 mm, larger than A4 portrait: printed on 2 sheets, 1 × 2. No supported paper holds it whole.',
    );
    // A dimension beside it is not leather, and can be why it does not fit.
    const panel = { ...tiled([]), pieceMm: { widthMm: 185, heightMm: 180 } };
    expect(describeTiled(panel, t)).toBe(
      '"Panel" is 185.0 × 180.0 mm (250.0 × 180.0 mm with what is drawn round it), larger than A4 portrait: printed on 2 sheets, 1 × 2. No supported paper holds it whole.',
    );
  });
});

describe('the Sheets view in English (U.9)', () => {
  it('words a sheet by its number and its pieces, and a taped piece by its sheets', () => {
    const words = sheetsWords(i18n);
    expect(words.sheet(1, 2, 2)).toBe('Sheet 1 of 2 · 2 pieces');
    expect(words.sheet(2, 2, 1)).toBe('Sheet 2 of 2 · 1 piece');
    expect(words.sheet(1, 1, 0)).toBe('Sheet 1 of 1 · No pieces');
    expect(words.turned(['Outer'])).toBe('Outer, turned 90°');
    expect(words.turned(['Outer', 'Pocket'])).toBe('Outer and Pocket, turned 90°');
    expect(words.taped('Strap', [2, 3])).toBe('Strap · Sheets 2–3, taped');
    expect(words.taped('Strap', [2])).toBe('Strap · Sheet 2, taped');
    expect(words.assembly(2, 4, 'Strap')).toBe('Sheet 2 of 4 · Assembly map of Strap');
  });

  it('says the numbers alone for a labelled field', () => {
    expect(describeSheetNumbersOnly([1], i18n)).toBe('1');
    expect(describeSheetNumbersOnly([2, 3], i18n)).toBe('2–3');
    expect(describeSheetNumbersOnly([2, 4], i18n)).toBe('2, 4');
  });
});

import { formatMm, formatNumber, type Mm } from '@leathercad/core';
import type { Part } from '@leathercad/domain';
import {
  isContiguous,
  isScaleCheckOnly,
  type PartPrintStatus,
  type SheetPlan,
  type SheetsWords,
  type TiledPart,
} from '@leathercad/export';

import type { I18n, Translate } from '../../shared/i18n.js';
import type { SheetContents } from './sheetContents.js';

/**
 * The sheet plan in the interface's words (7.4a–7.4d, ADR 0018): what the
 * paper list, Parts, the Sheets view's summary and the export notice say about
 * paper. The export decides what prints; this only says it.
 *
 * What is printed *on* the paper — a sheet's footer, a part's caption — is the
 * export's own, and stays in the paper's language.
 */

/** `3 sheets of A4, portrait`, and `, scale check only` when no part prints. */
export function describeSheets(plan: SheetPlan, t: Translate): string {
  const sheets = t('sheets.count', {
    count: plan.sheets.length,
    paper: plan.setup.paper.name,
    orientation: t(`sheets.orientation.${plan.setup.orientation}`),
  });
  return isScaleCheckOnly(plan) ? t('sheets.scaleCheckOnly', { sheets }) : sheets;
}

/** More than this many pieces are counted, not named. */
const MOST_NAMED = 4;

/**
 * `Pocket isn't printed.`, `Pocket and Strap aren't printed.`: the pieces that
 * reach no sheet, or no file for a cutter, whichever is being made. Null when
 * all do. The two leave out the same pieces, whatever layers are chosen: a
 * scene drops a piece with no line to draw before it looks at its layers.
 */
export function describeNotPrinted(
  parts: readonly Part[],
  statuses: ReadonlyMap<string, PartPrintStatus>,
  i18n: I18n,
  on: 'paper' | 'file' = 'paper',
): string | null {
  const { t } = i18n;
  const paper = on === 'paper';
  const names = parts
    .filter((part) => statuses.get(part.id)?.sheets === null)
    .map((part) => part.name);
  if (names.length === 0) return null;
  if (names.length === 1) {
    return t(paper ? 'sheets.partNotPrinted' : 'sheets.partNotInFile', { name: names[0]! });
  }
  if (names.length <= MOST_NAMED) {
    return t(paper ? 'sheets.namedNotPrinted' : 'sheets.namedNotInFile', {
      names: i18n.list(names),
    });
  }
  return t(paper ? 'sheets.partsNotPrinted' : 'sheets.partsNotInFile', { count: names.length });
}

/** Which pieces are taped across sheets: `Strap taped`, `3 pieces taped`. Null when none is. */
export function describeTaped(plan: SheetPlan, i18n: I18n): string | null {
  const names = plan.pagination.tiled.map((entry) => entry.part.title);
  if (names.length === 0) return null;
  return names.length <= 2
    ? i18n.t('sheets.taped', { names: i18n.list(names) })
    : i18n.t('sheets.tapedPieces', { count: names.length });
}

/** What one paper choice comes to: `3 sheets of A4, portrait (Strap taped)`. */
export function describeChoice(plan: SheetPlan, i18n: I18n): string {
  const sheets = describeSheets(plan, i18n.t);
  const taped = describeTaped(plan, i18n);
  return taped === null ? sheets : i18n.t('sheets.choiceTaped', { sheets, taped });
}

/** `Sheet 2`, `Sheets 2–3`, `Sheets 2, 4`: the sheets a part prints on. */
export function describeSheetNumbers(sheets: readonly number[], i18n: I18n): string {
  if (sheets.length === 1) return i18n.t('sheetNumbers.one', { number: sheets[0]! });
  return isContiguous(sheets)
    ? i18n.t('sheetNumbers.range', { first: sheets[0]!, last: sheets[sheets.length - 1]! })
    : i18n.t('sheetNumbers.list', { numbers: i18n.list(sheets.map(String), 'unit') });
}

/** The numbers alone — `2`, `2–3`, `2, 4` — for a field that is already labelled. */
export function describeSheetNumbersOnly(sheets: readonly number[], i18n: I18n): string {
  if (sheets.length === 1) return String(sheets[0]!);
  return isContiguous(sheets)
    ? i18n.t('sheetsView.range', { first: sheets[0]!, last: sheets[sheets.length - 1]! })
    : i18n.list(sheets.map(String), 'unit');
}

/** The same, inside a sentence: `Strap is taped across sheets 2–3.` */
export function describeTapedAcross(name: string, sheets: readonly number[], i18n: I18n): string {
  if (sheets.length === 1) return i18n.t('tapedAcross.one', { name, number: sheets[0]! });
  return isContiguous(sheets)
    ? i18n.t('tapedAcross.range', { name, first: sheets[0]!, last: sheets[sheets.length - 1]! })
    : i18n.t('tapedAcross.list', { name, numbers: i18n.list(sheets.map(String), 'unit') });
}

/** What is on one sheet: `Pocket, Outer panel`, `Assembly map of Strap`, `No pieces`. */
export function describeSheetContents(sheet: SheetContents, i18n: I18n): string {
  if (sheet.assemblyOf !== null) return i18n.t('sheetsView.assembly', { name: sheet.assemblyOf });
  return sheet.pieces.length === 0
    ? i18n.t('sheetsView.noPieces')
    : i18n.list(
        sheet.pieces.map((piece) => piece.name),
        'unit',
      );
}

/**
 * A part's print status as Parts shows it: a short `label` — `Sheet 1`,
 * `Sheets 2–3, taped`, `Sheet 1, turned`, `Not printed` — and a `note` when something the maker
 * can see on the board will not be on the paper.
 */
export function describePrintStatus(
  status: PartPrintStatus,
  i18n: I18n,
): { label: string; note: string | null } {
  const { t } = i18n;
  if (status.sheets === null) {
    return { label: t('print.notPrinted'), note: t(`print.reason.${status.notPrinted!}`) };
  }

  const sheets = describeSheetNumbers(status.sheets.sheets, i18n);
  const left = [
    ...(status.hiddenFeatures > 0 ? [t('print.hidden', { count: status.hiddenFeatures })] : []),
    ...(status.failedFeatures > 0 ? [t('print.failed', { count: status.failedFeatures })] : []),
  ];
  return {
    label: status.sheets.taped
      ? t('print.taped', { sheets })
      : status.sheets.turned
        ? t('print.turned', { sheets })
        : sheets,
    note:
      left.length === 0
        ? null
        : t('print.leftOff', {
            count: status.hiddenFeatures + status.failedFeatures,
            features: i18n.list(left),
          }),
  };
}

/**
 * A part printed across sheets, for the export notice: its size, the paper it
 * outgrew, its grid, and the paper that would hold it whole. A dimension beside
 * the piece takes paper too, and can be why it is taped, so both sizes are said.
 */
export function describeTiled(entry: TiledPart, t: Translate): string {
  const sizeOf = (of: { readonly widthMm: Mm; readonly heightMm: Mm }) =>
    `${formatNumber(of.widthMm, 1)} × ${formatMm(of.heightMm, 1)}`;
  const [piece, onPaper] = [sizeOf(entry.pieceMm), sizeOf(entry)];
  const printed = t('exportNotice.tiled', {
    name: entry.part.title,
    size: piece === onPaper ? piece : t('exportNotice.tiledDrawn', { piece, onPaper }),
    paper: entry.on.paper.name,
    orientation: t(`sheets.orientation.${entry.on.orientation}`),
    count: entry.rows * entry.columns,
    rows: entry.rows,
    columns: entry.columns,
  });
  const best = entry.fitsOn[0];
  return best === undefined
    ? t('exportNotice.tiledNoPaper', { printed })
    : t('exportNotice.tiledFits', {
        printed,
        paper: best.paper.name,
        orientation: t(`sheets.orientation.${best.orientation}`),
      });
}

/**
 * The Sheets view's labels in the interface's words (U.9, ADR 0018): a sheet's
 * number and what is on it, a taped piece's name, and a piece turned to save a
 * sheet. The paper keeps its own: "Sheet 2 of 3" in the PDF's footer.
 */
export function sheetsWords(i18n: I18n): SheetsWords {
  const { t } = i18n;
  return {
    sheet: (number, count, pieces) =>
      t('sheetsView.sheetHeading', {
        sheet: t('status.sheetOf', { number, count }),
        pieces: pieces === 0 ? t('sheetsView.noPieces') : t('parts.count', { count: pieces }),
      }),
    turned: (names) => t('sheetsView.pieceTurned', { names: i18n.list(names) }),
    taped: (name, sheets) =>
      // Parts' own words for it — "Sheets 2–3, taped" — after the name.
      t('sheetsView.tapedLabel', {
        name,
        sheets: t('print.taped', { sheets: describeSheetNumbers(sheets, i18n) }),
      }),
    assembly: (number, count, name) =>
      t('sheetsView.sheetHeading', {
        sheet: t('status.sheetOf', { number, count }),
        pieces: t('sheetsView.assembly', { name }),
      }),
  };
}

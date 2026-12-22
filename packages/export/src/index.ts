/**
 * @leathercad/export — turning a project into files people can use.
 *
 * Runs headless: no canvas, no DOM, no editor. See docs/printing.md.
 */

export type { Margins, Orientation, PageSetup, PaperName, PaperSize } from './paper.js';
export {
  DEFAULT_MARGINS,
  DEFAULT_PAGE_SETUP,
  pageSetupFor,
  pageSetupOf,
  MM_TO_PT,
  PAPER_SIZES,
  contentAreaMm,
  mmToPt,
  paperOptionsFitting,
  ptToMm,
  sheetSizeMm,
} from './paper.js';

export type { ExportPart, ExportPath, ExportScene, ExportText, PrintStyle } from './scene.js';
export { PRINT_STYLES, STITCH_HOLE_MARKER_DIAMETER_MM, buildExportScene } from './scene.js';
// What a file of some roles holds, and what it measures (6.4).
export type { ExportIntent, ExportRole } from './presets.js';
export { EXPORT_INTENTS, EXPORT_PRESETS, EXPORT_ROLES, intentOf, rolesNamed } from './presets.js';
export { drawingBoundsOf } from './fileScene.js';
// The one place a part's caption is worded and sized, shared with the canvas.
export { CAPTION_GAP_MM, CAPTION_SIZE_MM, describePart } from '@leathercad/render';

export type { Page, PaginationResult, PlacedPart, Tile, TiledPart } from './paginate.js';
export { TILE_OVERLAP_MM, paginate } from './paginate.js';

// The one derived answer to "what will be printed" (7.4a): the PDF writes it,
// and the sheet count, Parts and the Sheets view read it.
export type { PartSheets, SheetPlan } from './sheetPlan.js';
export {
  describeSheetNumbers,
  isContiguous,
  isScaleCheckOnly,
  planEveryPaper,
  planSheets,
  sheetLabel,
} from './sheetPlan.js';

// What of each part reaches paper, from the same plan (7.4b).
export type { NotPrintedReason, PartPrintStatus } from './printStatus.js';
export { printStatusOf } from './printStatus.js';

// The sheet plan drawn on screen: tape joins on the design board (7.4b), and
// the Sheets view (7.4c) — drawn from the same `sheetInk` the PDF prints.
export type {
  SheetsEmphasis,
  SheetsLayer,
  SheetsPage,
  SheetsViewOptions,
  SheetsWords,
} from './sheetsDisplay.js';
export { sheetsLayers, sheetsPages, sheetsView, tapeJoins } from './sheetsDisplay.js';
export type { SheetFrame, SheetGroup, SheetsLayout } from './sheetsLayout.js';
export { layoutSheets, pieceAt, sheetAt } from './sheetsLayout.js';

export type { PdfExportOptions, PdfExportResult } from './pdf/writer.js';
export { exportCalibrationPdf, exportPdf, printableAreaMm } from './pdf/writer.js';

// A printer's calibration (7.5): the page its correction is measured from.
export { calibrationLengths } from './calibrationPage.js';

// The drawing as a file a cutter, a plotter or a vector editor reads (6.2): the
// export scene, where the maker put the pieces, in true millimetres.
export type { SvgExportResult } from './svg/writer.js';
export { exportSvg } from './svg/writer.js';

// The same for a CNC or laser program that reads a DXF (6.5): R12, in millimetres.
export type { DxfExportResult } from './dxf/writer.js';
export { exportDxf } from './dxf/writer.js';

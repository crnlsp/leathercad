import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';

import { parseNumber } from '../packages/core/src/index.js';
import { closeApp } from './closeApp.js';
import { readoutAt } from './cursorReadout.js';
import { caption } from './keyCaption.js';
import { expectNoViolations, launchApp, readPosition } from './launchApp.js';
import { PRINT_TEST } from './printTest.js';
import { choosePaper, fromProjectMenu } from './projectMenu.js';
import { expectPieces, expectSelected } from './counts.js';
import { resizeWindow } from './windowSize.js';
import { choose, shownIn } from './select.js';

/**
 * The sheet workflow (7.4a–7.4d): the maker's question, answered before
 * printing — how many sheets, what goes on each, where a large piece is joined,
 * and what the paper will look like — from the one sheet plan the PDF writes.
 *
 * Every test opens the 7.7 print test: an outer panel and a card pocket that
 * pack onto one sheet of A4 portrait, and a 275 mm strap — too long for it
 * either way — taped across two more.
 */

/** CSS pixels per millimetre at the zoom control's 100 %. */
const PX_PER_MM = 96 / 25.4;

/** The ground the sheets lie on, `SHEET.ground` (#d8d3c9). */
const GROUND = [0xd8, 0xd3, 0xc9];

/** The screen-only furniture colour, `SHEET.furniture` (#c22a8c). */
const FURNITURE = [0xc2, 0x2a, 0x8c] as const;

interface Session {
  readonly app: ElectronApplication;
  readonly window: Page;
  readonly pdf: string;
}

async function withPrintTest(body: (session: Session) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-sheets-'));
  const pdf = join(dir, 'print-test.pdf');
  const app = await launchApp();
  try {
    const window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await expect(window.getByTestId('project-menu')).toBeVisible();
    await app.evaluate(
      ({ dialog, shell, BrowserWindow }, paths) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.project] });
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.pdf });
        // Do not launch a real PDF viewer during a test run.
        shell.openPath = async () => '';
        BrowserWindow.getAllWindows()[0]?.setContentSize(1600, 1000);
      },
      { project: PRINT_TEST, pdf },
    );
    await fromProjectMenu(window, 'open');
    await expectPieces(window, '3');
    await body({ app, window, pdf });
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The Sheets view's Parts row of the piece with this name (U.9): the first, when it is on several sheets. */
function pieceRow(window: Page, name: string): Locator {
  return window
    .getByTestId('sheets-parts')
    .getByRole('button', { name: new RegExp(name) })
    .first();
}

/** How many pixels of a canvas are the not-ink furniture colour. */
async function furniturePixels(canvas: Locator): Promise<number> {
  return canvas.evaluate((element, colour) => {
    const c = element as HTMLCanvasElement;
    const context = c.getContext('2d');
    if (context === null) return 0;
    const { data } = context.getImageData(0, 0, c.width, c.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const d =
        Math.abs(data[i]! - colour[0]) +
        Math.abs(data[i + 1]! - colour[1]) +
        Math.abs(data[i + 2]! - colour[2]);
      if (d < 60) count += 1;
    }
    return count;
  }, FURNITURE);
}

/** Pages in a PDF, as pdfinfo reads them. */
function pageCount(pdf: string): number {
  const info = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' });
  return Number(/Pages:\s+(\d+)/.exec(info)?.[1]);
}

/**
 * Whether any page of a PDF has a coloured pixel: everything LeatherCAD prints
 * is black or grey, so colour on paper means screen furniture leaked.
 */
function hasColour(pdf: string): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-colour-'));
  try {
    execFileSync('pdftoppm', ['-r', '40', pdf, join(dir, 'page')]);
    const pages = execFileSync('ls', [dir], { encoding: 'utf8' }).trim().split('\n');
    return pages.some((file) => {
      const bytes = readFileSync(join(dir, file));
      // P6 header: "P6\n<w> <h>\n255\n", then RGB triples.
      let newlines = 0;
      let start = 0;
      while (newlines < 3) if (bytes[start++] === 0x0a) newlines += 1;
      for (let i = start; i + 2 < bytes.length; i += 3) {
        const r = bytes[i]!;
        const g = bytes[i + 1]!;
        const b = bytes[i + 2]!;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 24) return true;
      }
      return false;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('Parts groups the pieces by sheet, lists what is taped, and says why a part does not print (7.4b, U.9)', async () => {
  await withPrintTest(async ({ window }) => {
    // Where each piece prints is the Sheets view's to say (U.8, U.9).
    await expect(window.getByTestId('sheets-parts')).toHaveCount(0);
    await window.getByTestId('view-sheets').click();
    const parts = window.getByTestId('sheets-parts');
    await expect(parts.getByTestId('parts-count')).toHaveText('3 sheets');
    await expect(parts.getByTestId('sheets-group-1')).toContainText('Sheet 1 of 3');
    await expect(parts.getByTestId('sheets-group-1')).toContainText('2 pieces');
    await expect(parts.getByTestId('sheets-group-1')).toContainText('Outer panel');
    await expect(parts.getByTestId('sheets-group-1')).toContainText('Pocket');
    await expect(parts.getByTestId('sheets-group-2')).toContainText('Strap');
    await expect(parts.getByTestId('sheets-group-3')).toContainText('Strap');
    await expect(parts.getByTestId('sheets-taped')).toContainText('Strap');
    await expect(parts.getByTestId('sheets-taped')).toContainText('Sheets 2–3');

    // Turned, everything fits whole on one sheet, and nothing is taped.
    await choosePaper(window, 'A4', 'landscape');
    await expect(parts.getByTestId('sheets-group-1')).toContainText('3 pieces');
    await expect(parts.getByTestId('sheets-taped-none')).toHaveText(
      'None. Every piece fits on one sheet.',
    );
    // On A5 landscape the pocket shares the panel's sheet only turned a
    // quarter, and Parts says so: the board shows it as drawn (7.8).
    await choosePaper(window, 'A5', 'landscape');
    await expect(
      pieceRow(window, 'Pocket').locator('[data-testid^="sheets-turned-"]'),
    ).toBeVisible();
    await expect(
      pieceRow(window, 'Outer panel').locator('[data-testid^="sheets-turned-"]'),
    ).toHaveCount(0);
    await window.getByTestId('undo').click();
    await window.getByTestId('undo').click();

    // Hidden, the strap is left off the paper, and the count says so too.
    await window.getByTestId('view-design').click();
    const strap = window.getByTestId('parts-list').locator('section', { hasText: 'Strap' });
    await strap.locator('[data-testid^="part-visible-"]').click();
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName('Paper: 1 × A4 portrait');
    // Design says only that it does not print, with the reason in its tooltip.
    await expect(strap.locator('[data-testid^="part-not-printed-"]')).toBeVisible();
    await window.getByTestId('view-sheets').click();
    await expect(parts.getByTestId('sheets-not-printed')).toContainText('Strap');
    await expect(parts.getByTestId('sheets-not-printed')).toContainText('It is hidden.');
    await expect(parts.getByTestId('sheets-taped-none')).toBeVisible();
  });
});

test('the board shows where a taped piece joins, and the joins never reach paper (7.4b)', async () => {
  await withPrintTest(async ({ window, pdf }) => {
    const canvas = window.getByTestId('editor-canvas');
    // A4 portrait tapes the strap: its join is drawn on the board.
    await expect.poll(() => furniturePixels(canvas)).toBeGreaterThan(40);

    // A4 landscape holds it whole: no join, no furniture.
    await choosePaper(window, 'A4', 'landscape');
    await expect.poll(() => furniturePixels(canvas)).toBe(0);

    // Back on A4 portrait, the PDF has the three sheets the plan promised, all
    // ink: the board's magenta join is screen furniture and prints as grey.
    await window.getByTestId('undo').click();
    await expect.poll(() => furniturePixels(canvas)).toBeGreaterThan(40);
    await window.getByTestId('export-pdf').click();
    await expect.poll(() => existsSync(pdf), { timeout: 10_000 }).toBe(true);
    await expect(window.getByTestId('export-notice')).toBeVisible();
    expect(pageCount(pdf)).toBe(3);
    expect(hasColour(pdf)).toBe(false);
  });
});

/** A fingerprint of what the canvas shows. */
async function canvasImage(canvas: Locator): Promise<string> {
  return canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL());
}

test('the Sheets view shows the plan, and changing the paper changes it (7.4c)', async () => {
  await withPrintTest(async ({ window }) => {
    const canvas = window.getByTestId('editor-canvas');
    await window.getByTestId('view-sheets').click();
    await expect(canvas).toHaveAttribute('data-view', 'sheets');
    await expect(window.getByTestId('view-sheets')).toHaveAttribute('aria-selected', 'true');
    await expect(window.getByTestId('sheets-summary')).toHaveText(
      '3 sheets of A4, portrait. Strap is taped across sheets 2–3.',
    );
    await expectNoViolations(window, 'the Sheets view with a taped piece (R15)');
    // No tool acts on paper: Draw as and the tool hint make way for the plan,
    // and no tool rail shows.
    await expect(window.getByTestId('draw-as-outline')).toHaveCount(0);
    await expect(window.getByTestId('tool-rail')).toHaveCount(0);
    // The sheet numbers are drawn, in the not-ink colour.
    await expect.poll(() => furniturePixels(canvas)).toBeGreaterThan(40);

    const before = await canvasImage(canvas);
    await choosePaper(window, 'A4', 'landscape');
    await expect(window.getByTestId('sheets-summary')).toHaveText('1 sheet of A4, landscape.');
    await expect.poll(() => canvasImage(canvas)).not.toBe(before);

    // One undo step brings the three sheets back.
    await window.getByTestId('undo').click();
    await expect(window.getByTestId('sheets-summary')).toHaveText(
      '3 sheets of A4, portrait. Strap is taped across sheets 2–3.',
    );
  });
});

test('the Sheets view has its own hint and Properties, no tool rail, and the paper is edited there (U.9, U.33)', async () => {
  await withPrintTest(async ({ window, pdf }) => {
    await window.getByTestId('view-sheets').click();

    // No tool acts on paper, so no rail and no head of one; the way back is said.
    await expect(window.getByTestId('tool-rail')).toHaveCount(0);
    await expect(window.getByTestId('work-head')).toHaveCount(0);
    await expect(window.getByTestId('design-note')).toHaveText(
      `Drawing tools are in Design · ${caption('Ctrl+1')}`,
    );
    // The status bar says what a click does here; the tool row, the way to every key.
    const hint = window.getByTestId('status-bar').getByTestId('sheets-hint');
    await expect(hint).toContainText('Click a piece to see where it prints');
    await expect(window.getByTestId('all-keys').locator('kbd')).toHaveText('?');

    // Properties: the paper and what it comes to, then the reminder.
    const props = window.getByTestId('sheets-properties');
    // One heading for the paper, and the field under it does not say it again.
    await expect(props.getByRole('heading', { name: 'Paper' })).toHaveCount(1);
    await expect(props.getByText('Paper', { exact: true })).toHaveCount(1);
    await expect(props.getByTestId('sheets-count')).toContainText('3');
    await expect(props.getByTestId('sheets-scale')).toHaveText('Scale100 % · locked');
    await expect(props.getByTestId('sheets-measure')).toHaveText(
      'After printing, measure the 100 × 5 mm box at the foot of a sheet.',
    );
    await expect(props.getByTestId('sheets-piece')).toHaveCount(0);

    // Pick a piece from its row: the sheet, the placement and the fit.
    await pieceRow(window, 'Pocket').click();
    await expect(props.getByTestId('sheets-piece')).toContainText('Pocket');
    await expect(props.getByTestId('sheets-piece-sheet')).toHaveText('Sheet1 of 3');
    await expect(props.getByTestId('sheets-piece-placement')).toHaveText('PlacementAs drawn');
    await expect(props.getByTestId('sheets-piece-fit')).toHaveText('Fits one sheet, no tape');
    await window.getByTestId('view-design').click();
    await expectSelected(window, '1', 'pieces');
    await window.getByTestId('view-sheets').click();

    // The paper is changed here, as in the paper button: one undo step, and
    // the sheets, Parts and the PDF all follow the same plan.
    await choose(props.getByTestId('sheets-paper'), 'A4');
    await props.getByTestId('sheets-paper-landscape').click();
    await expect(props.getByTestId('sheets-count')).toContainText('1');
    await expect(window.getByTestId('sheets-taped-none')).toBeVisible();
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName(
      'Paper: 1 × A4 landscape',
    );
    await window.getByTestId('export-pdf').click();
    await expect.poll(() => existsSync(pdf), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => pageCount(pdf)).toBe(1);
  });
});

test('going to Sheets and back leaves Design as it was, though Sheets has no rail (U.33)', async () => {
  await withPrintTest(async ({ window }) => {
    const rail = window.getByTestId('tool-rail');
    const board = window.getByTestId('editor-canvas');
    await window.getByTestId('rail-toggle').click();
    await expect(rail).toHaveClass(/collapsed/);
    // A piece selected, a little off the board's left edge: the Sheets view's
    // wider board would show all of it, and coming back must not pan to suit.
    await window.getByTestId('parts-list').getByRole('treeitem', { name: /Outer/ }).click();
    await expectSelected(window, '1', 'pieces');
    await window.keyboard.press('ControlOrMeta+0');
    await expect(window.getByTestId('zoom-level')).toHaveText('100 %');
    const box = (await board.boundingBox())!;
    const probe = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const worldX = async (): Promise<number> =>
      parseNumber((await readoutAt(window, probe.x, probe.y)).split(',')[0]!);
    const leftPx = probe.x + ((await readPosition(window, 'Left')) - (await worldX())) * PX_PER_MM;
    await window.mouse.move(probe.x, probe.y);
    await window.mouse.down({ button: 'middle' });
    await window.mouse.move(probe.x + (box.x - 30 - leftPx), probe.y, { steps: 5 });
    await window.mouse.up({ button: 'middle' });
    await window.getByTestId('tool-circle').click();

    const asDesignIs = async (): Promise<unknown> => ({
      at: await readoutAt(window, probe.x, probe.y),
      zoom: await window.getByTestId('zoom-level').textContent(),
      rail: await rail.getAttribute('class'),
      board: await board.boundingBox(),
      parts: await window.getByTestId('parts-list').boundingBox(),
      properties: await window.getByTestId('property-panel').boundingBox(),
      circle: await window.getByTestId('tool-circle').getAttribute('class'),
    });
    const before = await asDesignIs();

    await window.keyboard.press('ControlOrMeta+2');
    await expect(rail).toHaveCount(0);
    // Wider by the rail, and no more: the panels keep their widths.
    await expect.poll(async () => (await board.boundingBox())!.width).toBe(box.width + 56);
    await window.keyboard.press('ControlOrMeta+1');
    await expect(rail).toBeVisible();

    expect(await asDesignIs()).toEqual(before);
    await expectSelected(window, '1', 'pieces');

    // A tool's key still goes back to Design with that tool.
    await window.getByTestId('view-sheets').click();
    await window.keyboard.press('r');
    await expect(window.getByTestId('tool-rectangle')).toHaveClass(/active/);
  });
});

test('the Sheets view first shows the paper fitted to its own, wider board (U.33)', async () => {
  await withPrintTest(async ({ window }) => {
    const board = window.getByTestId('editor-canvas');
    await window.getByTestId('view-sheets').click();
    const still = async (): Promise<Buffer> => {
      await window.mouse.move(0, 0);
      await expect(window.getByTestId('cursor-readout')).toHaveText('—');
      return board.screenshot();
    };
    const entered = await still();
    // A double-click fits: it changes nothing where the framing was right.
    await board.dblclick({ position: { x: 5, y: 5 } });
    expect((await still()).equals(entered)).toBe(true);
  });
});

test('the left panel is Sheets wherever it is named, at every width (U.33)', async () => {
  await withPrintTest(async ({ app, window }) => {
    const chip = window.getByTestId('toggle-parts');
    await expect(chip).toHaveAccessibleName('Parts');
    await window.getByTestId('view-sheets').click();
    await expect(chip).toHaveAccessibleName('Sheets');
    const panel = window.getByRole('complementary', { name: 'Sheets', exact: true });
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Sheets');
    await expect(window.getByTestId('fold-parts')).toHaveAccessibleName('Hide Sheets');
    await expect(window.getByRole('complementary', { name: 'Parts' })).toHaveCount(0);

    await window.keyboard.press('BracketLeft');
    await expect(window.getByTestId('parts-strip')).toHaveAccessibleName(
      'Sheets, folded, 3 pieces',
    );
    await expect(window.getByTestId('unfold-parts')).toHaveAccessibleName('Show Sheets');
    await window.keyboard.press('BracketLeft');

    for (const width of [1100, 860]) {
      await resizeWindow(app, window, width, 700);
      await expect(chip).toHaveAccessibleName('Sheets');
      if (width === 860) await chip.click();
      await expect(panel).toBeVisible();
      await expectNoViolations(window);
    }
    await window.getByTestId('view-design').click();
    await expect(chip).toHaveAccessibleName('Parts');
  });
});

test('the paper is one: changed in the popover, on Sheets or in Print, it changes in all, as one undo step (U.29)', async () => {
  await withPrintTest(async ({ window }) => {
    const button = window.getByTestId('paper-button');
    const undo = window.getByTestId('undo');
    const props = window.getByTestId('sheets-properties');
    const preview = window.getByTestId('print-preview');
    /** What each of the three says, and the one wording of the scale beside it. */
    const expectEverywhere = async (option: string): Promise<void> => {
      await button.click();
      await expect(shownIn(window.getByTestId('paper'))).toHaveText(option);
      await expect(window.getByTestId('scale')).toHaveText('Scale100 % · locked');
      await window.keyboard.press('Escape');
      await expect(shownIn(props.getByTestId('sheets-paper'))).toHaveText(option);
      await expect(props.getByTestId('sheets-scale')).toHaveText('Scale100 % · locked');
      await window.getByTestId('print').click();
      await expect(shownIn(preview.getByTestId('print-paper'))).toHaveText(option);
      await expect(preview.getByTestId('print-scale')).toHaveText('Scale100 % · locked');
      await window.keyboard.press('Escape');
      await expect(preview).toHaveCount(0);
    };
    await window.getByTestId('view-sheets').click();
    await expect(undo).toBeDisabled();
    await expectEverywhere('A4 · 3 sheets');

    // In Print, the control keeps the focus the maker put there, and so its keys.
    await window.getByTestId('print').click();
    await choose(preview.getByTestId('print-paper'), 'A3');
    await expect(preview.getByTestId('print-paper')).toBeFocused();
    await window.keyboard.press('Escape');
    await expectEverywhere('A3 · 1 sheet');
    await undo.click();
    await expect(undo).toBeDisabled();
    await expectEverywhere('A4 · 3 sheets');

    // In the popover, and on Sheets: the same edit.
    await button.click();
    await choose(window.getByTestId('paper'), 'A3');
    await window.keyboard.press('Escape');
    await expectEverywhere('A3 · 1 sheet');
    await undo.click();
    await expect(undo).toBeDisabled();
    await choose(props.getByTestId('sheets-paper'), 'A3');
    await expectEverywhere('A3 · 1 sheet');
    await undo.click();
    await expect(undo).toBeDisabled();
  });
});

test('Design and Sheets each keep their camera, and switching changes nothing (7.4c)', async () => {
  await withPrintTest(async ({ window }) => {
    const canvas = window.getByTestId('editor-canvas');
    await window.getByTestId('tool-select').click();
    const design = await canvasImage(canvas);

    // By shortcut, and back by the switch.
    await window.keyboard.press('ControlOrMeta+2');
    await expect(canvas).toHaveAttribute('data-view', 'sheets');
    await window.getByTestId('view-design').click();
    await expect(canvas).toHaveAttribute('data-view', 'design');
    await expect.poll(() => canvasImage(canvas)).toBe(design);
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');

    // And by the switch to the sheets.
    await window.getByTestId('view-sheets').click();
    await expect(canvas).toHaveAttribute('data-view', 'sheets');
    await window.keyboard.press('ControlOrMeta+1');
    await expect(canvas).toHaveAttribute('data-view', 'design');
  });
});

test('a drawing tool on the Sheets view goes back to the board, and Delete deletes nothing (7.4c)', async () => {
  await withPrintTest(async ({ window }) => {
    const canvas = window.getByTestId('editor-canvas');
    // Something selected, then the sheets.
    await window.locator('[data-testid^="part-heading-"]', { hasText: 'Strap' }).click();
    await window.getByTestId('view-sheets').click();
    await window.keyboard.press('Delete');
    await expect(window.getByTestId('undo')).toBeDisabled();

    // R is the rectangle tool: the board, with the rectangle.
    await window.keyboard.press('r');
    await expect(canvas).toHaveAttribute('data-view', 'design');
    await expect(window.getByTestId('tool-rectangle')).toHaveClass(/active/);
    await expect(window.getByTestId('draw-as-outline')).toBeVisible();
  });
});

/** The status bar's readout: coordinates on the board, the sheet on the Sheets view. */
function readout(window: Page): Locator {
  return window.getByTestId('cursor-readout');
}

/**
 * Where a sheet is on screen, found the way a maker would: by pointing and
 * reading the status bar's "Sheet 2 of 3".
 */
async function sheetBox(
  window: Page,
  label: string,
): Promise<{ left: number; right: number; top: number; bottom: number }> {
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  const on = async (x: number, y: number): Promise<boolean> => {
    await window.mouse.move(x, y);
    return (await readout(window).textContent()) === label;
  };
  // Across the canvas's middle for its sides, then down its middle for its top
  // and bottom: sheets sit in rows, so a row through the middle meets them.
  const xs: number[] = [];
  for (const y of [0.35, 0.5, 0.65].map((f) => box.y + box.height * f)) {
    for (let x = box.x + 8; x < box.x + box.width; x += 12) if (await on(x, y)) xs.push(x);
    if (xs.length > 0) {
      const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
      const ys: number[] = [];
      for (let yy = box.y + 8; yy < box.y + box.height; yy += 6)
        if (await on(middle, yy)) ys.push(yy);
      return {
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      };
    }
  }
  throw new Error(`no point on ${label}`);
}

/** Parses "12.50" and "−3.2 mm" alike. */
function num(text: string): number {
  return Number(text.replace('−', '-').replace(/[^\d.-]/g, ''));
}

/**
 * Where a millimetre of the board lands on screen, read from the status bar.
 *
 * The probes sit in the canvas's empty upper-left: the legend holds its
 * lower-left (U.10) and the zoom control its lower-right (U.4).
 */
async function boardView(window: Page): Promise<(xMm: number, yMm: number) => [number, number]> {
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  const readAt = async (px: number, py: number): Promise<{ x: number; y: number }> => {
    const [x, y] = (await readoutAt(window, box.x + px, box.y + py)).split(',').map(num);
    return { x: x!, y: y! };
  };
  const a = await readAt(20, 20);
  const b = await readAt(220, 220);
  const mmPerPx = (b.x - a.x) / 200;
  return (xMm, yMm) => [box.x + 20 + (xMm - a.x) / mmPerPx, box.y + 20 + (a.y - yMm) / mmPerPx];
}

test('the maker’s journey: design, paper, sheets, and a PDF that is what was shown (7.4d)', async () => {
  await withPrintTest(async ({ app, window, pdf }) => {
    const paper = window.getByTestId('paper-button');
    const summary = window.getByTestId('sheets-summary');
    const strapSection = window.locator('[data-testid^="part-section-"]', { hasText: 'Strap' });
    const strapRow = pieceRow(window, 'Strap');

    // 1. The paper says what it will print, before anything is exported.
    await expect(paper).toHaveAccessibleName('Paper: 3 × A4 portrait');

    // 2. The sheets: the same answer, in pictures and in words — and Parts
    //    says where each piece prints, as Design's no longer does (U.8).
    await window.getByTestId('view-sheets').click();
    await expect(summary).toHaveText('3 sheets of A4, portrait. Strap is taped across sheets 2–3.');
    await expect(window.getByTestId('sheets-taped')).toContainText('Sheets 2–3');

    // 3. Pointing at the strap on sheet 2: the status bar names the sheet,
    //    Parts lights the strap's row, and a click selects the strap.
    const second = await sheetBox(window, 'Sheet 2 of 3');
    const width = second.right - second.left;
    const height = second.bottom - second.top;
    // The strap's tile is centred on the printable area, which on A4 portrait
    // runs from 10 mm below the top to 18.5 mm above the foot: about half way.
    const target = { x: second.left + width * 0.62, y: second.top + height * 0.49 };
    let found = false;
    for (let dy = -12; dy <= 12 && !found; dy += 3) {
      await window.mouse.move(target.x, target.y + dy);
      found = /hovered/.test((await strapRow.getAttribute('class')) ?? '');
      if (found) target.y += dy;
    }
    expect(found, 'the strap on sheet 2 lights its Parts row').toBe(true);
    await expect(readout(window)).toHaveText('Sheet 2 of 3');
    await window.mouse.click(target.x, target.y);
    // Its outline is selected, as a click on the board would select it, Parts
    // lights its row, and Properties says where it prints (U.9).
    await expect(strapRow).toHaveClass(/selected/);
    await expectSelected(window, '1', 'pieces');
    const strapOnPaper = window.getByTestId('sheets-piece');
    await expect(strapOnPaper).toContainText('Strap');
    await expect(window.getByTestId('sheets-piece-sheet')).toHaveText('Sheets2–3 of 3');
    await expect(window.getByTestId('sheets-piece-placement')).toHaveText('PlacementTaped');

    // Dragging it moves nothing, and says why.
    await window.mouse.move(target.x, target.y);
    await window.mouse.down();
    await window.mouse.move(target.x + 40, target.y + 30, { steps: 5 });
    await expect(window.getByTestId('sheets-notice')).toContainText(
      'LeatherCAD places pieces on sheets for you.',
    );
    await window.mouse.up();
    await expect(window.getByTestId('sheets-notice')).toHaveCount(0);
    await expect(summary).toHaveText('3 sheets of A4, portrait. Strap is taped across sheets 2–3.');
    await expect(window.getByTestId('undo')).toBeDisabled();

    // The selection is the board's too.
    await window.getByTestId('view-design').click();
    const strapOutline = strapSection.locator('[data-testid^="feature-row-"]', {
      hasText: 'Outline',
    });
    await expect(strapOutline).toHaveClass(/selected/);
    await expectSelected(window, '1', 'pieces');

    // 4. Moving the strap on the board moves nothing on paper.
    await window.getByTestId('tool-select').click();
    const at = await boardView(window);
    const [sx, sy] = at(200, 0);
    await window.mouse.move(sx, sy);
    await window.mouse.down();
    const [tx, ty] = at(260, -60);
    await window.mouse.move(tx, ty, { steps: 8 });
    await window.mouse.up();
    // A move is an edit: undo has something to undo.
    await expect(window.getByTestId('undo')).toBeEnabled();
    await expect(paper).toHaveAccessibleName('Paper: 3 × A4 portrait');

    // 5. Nor does the window's size.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(1100, 760),
    );
    await window.getByTestId('view-sheets').click();
    await expect(summary).toHaveText('3 sheets of A4, portrait. Strap is taped across sheets 2–3.');
    await expect(window.getByTestId('sheets-taped')).toContainText('Sheets 2–3');

    // 6. Export: the PDF is the plan that was shown — three A4 portrait sheets.
    await window.getByTestId('export-pdf').click();
    await expect.poll(() => existsSync(pdf), { timeout: 10_000 }).toBe(true);
    await expect(window.getByTestId('export-notice')).toBeVisible();
    expect(pageCount(pdf)).toBe(3);
    const info = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' });
    expect(info).toMatch(/Page size:\s+595\.276 x 841\.89 pts/);
    expect(hasColour(pdf)).toBe(false);
  });
});

test('a sheet panned into view is drawn, and its piece is found under the pointer (PERF-003)', async () => {
  await withPrintTest(async ({ window }) => {
    const canvas = window.getByTestId('editor-canvas');
    const strapRow = pieceRow(window, 'Strap');
    await window.getByTestId('view-sheets').click();
    const box = (await canvas.boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    // Close on the first sheet: the others are off the canvas, and are not drawn.
    const first = await sheetBox(window, 'Sheet 1 of 3');
    const at = { x: (first.left + first.right) / 2, y: (first.top + first.bottom) / 2 };
    await window.mouse.move(at.x, at.y);
    for (let i = 0; i < 5; i++) await window.mouse.wheel(0, -300);
    await window.mouse.move(centre.x, centre.y);
    await expect(readout(window)).toHaveText('Sheet 1 of 3');

    // Dragged along to the third. Nothing of it was drawn before it came into
    // view, so what is drawn and what is picked must agree once it has.
    for (let i = 0; i < 12 && (await readout(window).textContent()) !== 'Sheet 3 of 3'; i++) {
      await window.mouse.move(centre.x + 300, centre.y);
      await window.mouse.down();
      await window.mouse.move(centre.x - 300, centre.y, { steps: 6 });
      await window.mouse.up();
      await window.mouse.move(centre.x, centre.y);
    }
    await expect(readout(window)).toHaveText('Sheet 3 of 3');
    // Paper is drawn where the pointer is: not the dimmed ground between sheets.
    const under = await canvas.evaluate(
      (element, [x, y]) => {
        const c = element as HTMLCanvasElement;
        const scale = c.width / c.getBoundingClientRect().width;
        return [...c.getContext('2d')!.getImageData(x! * scale, y! * scale, 1, 1).data];
      },
      [box.width / 2, box.height / 2],
    );
    expect(under.slice(0, 3)).not.toEqual(GROUND);

    // The strap's tile is on this sheet, about half way down: pointing at it
    // lights its Parts row, and a click selects it.
    let found = false;
    for (let dy = -(box.height / 2) + 20; dy < box.height / 2 - 20 && !found; dy += 6) {
      await window.mouse.move(centre.x, centre.y + dy);
      // The move is dispatched, not yet rendered: read the row after the
      // frames that draw this position, not the last one's.
      await window.evaluate(
        () =>
          new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      );
      found = /hovered/.test((await strapRow.getAttribute('class')) ?? '');
      if (found) await window.mouse.click(centre.x, centre.y + dy);
    }
    expect(found, 'the strap on sheet 3 lights its Parts row').toBe(true);
    await expect(strapRow).toHaveClass(/selected/);
    await expectSelected(window, '1', 'pieces');
  });
});

test('what does not print is said, in Parts, in the sheets and in the PDF (7.4d)', async () => {
  await withPrintTest(async ({ window, pdf }) => {
    // Hide the panel's stitch holes: the panel still prints, without them.
    const panel = window.locator('[data-testid^="part-section-"]', { hasText: 'Outer panel' });
    const holes = panel.locator('[data-testid^="feature-row-"]', { hasText: 'Stitch holes' });
    const holesId = ((await holes.getAttribute('data-testid')) ?? '').replace('feature-row-', '');
    await window.getByTestId(`feature-visible-${holesId}`).click();
    await window.getByTestId('view-sheets').click();
    await expect(pieceRow(window, 'Outer panel')).toContainText("1 hidden feature isn't printed.");

    // Hide the strap: it leaves the paper, and the plan shrinks to one sheet.
    // (Showing and hiding is Design's: Parts on the sheets only reads the plan.)
    await window.getByTestId('view-design').click();
    const strap = window.locator('[data-testid^="part-section-"]', { hasText: 'Strap' });
    await strap.locator('[data-testid^="part-visible-"]').click();
    await window.getByTestId('view-sheets').click();
    await expect(window.getByTestId('sheets-summary')).toHaveText(
      "1 sheet of A4, portrait. Strap isn't printed.",
    );
    await window.getByTestId('export-pdf').click();
    await expect.poll(() => existsSync(pdf), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => pageCount(pdf)).toBe(1);
  });
});

test('an empty project is one scale-check sheet, on screen and in the PDF (7.4d)', async () => {
  await withPrintTest(async ({ window, pdf }) => {
    await fromProjectMenu(window, 'new');
    await expectPieces(window, '0');
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName(
      'Paper: 1 × A4 portrait, scale check only',
    );
    await window.getByTestId('view-sheets').click();
    await expect(window.getByTestId('sheets-summary')).toHaveText(
      '1 sheet of A4, portrait, scale check only.',
    );
    await window.getByTestId('export-pdf').click();
    await expect.poll(() => existsSync(pdf), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => pageCount(pdf)).toBe(1);
  });
});

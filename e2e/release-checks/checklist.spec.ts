import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { loadProject } from '../../packages/persist/src/index.js';
import { boardMap } from '../boardMap.js';
import { closeApp, crashApp } from '../closeApp.js';
import { expectPieces } from '../counts.js';
import { fakeCups, ONE_PRINTER } from '../fakeCups.js';
import {
  drawRectangle,
  exportPdfTo,
  featureRow,
  panel,
  saveAs,
  shapePiece,
  size,
  stitchAndPunch,
  enter,
} from '../journeys.js';
import { freshStateHome, openApp, positionField, recoveryCopies } from '../launchApp.js';
import { e2eExecutable } from '../packagedApp.js';
import { piecesInPdf } from '../pdfPieces.js';
import { gaugeOn, openPrintTest, pageCount, PRINT_TEST, render } from '../printTest.js';
import { activeTab, choosePaper, renameProject } from '../projectMenu.js';
import { resizeWindow } from '../windowSize.js';
import { record } from './record.js';
import { choose, expectChosen } from '../select.js';

/**
 * The release checklist (`docs/release-checklist.md`), scripted for R17: each
 * numbered step that needs no paper, on the packaged app, as the checklist
 * words it. `playwright.release.config.ts` runs it beside the whole E2E suite,
 * also against the packaged app, which already scripts many steps; a step it
 * covers is named here and not repeated:
 *
 *   §3   A–H and I–J measured: print-verification.spec.ts; the sheets:
 *        sheets.spec.ts; calibrated and uncorrected: calibration.spec.ts
 *   §8.3 nothing magenta in the PDF: sheets.spec.ts (*the joins never reach paper*)
 *   §9.4 closing with unsaved work asks: unsaved-changes.spec.ts
 *   §15  project tabs: tabs.spec.ts, template-dialog.spec.ts, start-screen.spec.ts
 *
 * What only paper can prove — a gauge on a printed sheet, a pricking iron on
 * printed holes, a taped join — stays the checklist's, by hand. Print itself
 * is never pressed against a printer: where the Print Preview needs one, a
 * stand-in CUPS client answers (`fakeCups.ts`), and on Windows there is none.
 */

/** A stand-in CUPS client first on the app's PATH, off Windows; Windows has no CUPS. */
function cupsEnv(): Record<string, string> {
  if (process.platform === 'win32') return {};
  const cups = fakeCups(ONE_PRINTER);
  return { PATH: `${cups.bin}${delimiter}${process.env['PATH'] ?? ''}` };
}

let dir: string;
test.beforeEach(() => {
  // Its real path: macOS's temp folder is under /var, a link, and Finder
  // names a file by where it really is (a known issue, single-instance.spec.ts).
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'leathercad-checklist-')));
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** A copy of a fixture to open: renaming a project renames its file. */
function copyOf(fixture: string, name = fixture.split(/[\\/]/).pop()!): string {
  const copy = join(dir, name);
  copyFileSync(fixture, copy);
  return copy;
}

/** The sheet count the paper field, the Sheets tab and the Sheets view each say. */
async function sheetCounts(window: Page): Promise<{ field: string; tab: string; view: string }> {
  const field = (await window.getByTestId('paper-button').getAttribute('data-sheets')) ?? '';
  const tab = ((await window.getByTestId('view-sheets').textContent()) ?? '').replace(/\D/g, '');
  await window.getByTestId('view-sheets').click();
  const view = (
    (await window.getByTestId('sheets-parts').getByTestId('parts-count').textContent()) ?? ''
  ).replace(/\D/g, '');
  await window.getByTestId('view-design').click();
  return { field, tab, view };
}

function expectGauge(pdf: string, page: number): void {
  const gauge = gaugeOn(render(pdf, page));
  expect(Math.abs(gauge.widthMm - 100), `gauge width ${gauge.widthMm}`).toBeLessThan(0.2);
  expect(Math.abs(gauge.heightMm - 5), `gauge height ${gauge.heightMm}`).toBeLessThan(0.2);
}

test('§1 start-up: the title, the three rows, and one sheet of A4 portrait', async () => {
  const { app, window } = await openApp();
  try {
    await expect(window).toHaveTitle('Untitled — LeatherCAD');

    // First row, the tab strip: ☰, Undo, Redo and the project's tab.
    const strip = window.getByTestId('tab-strip');
    for (const id of ['project-menu', 'undo', 'redo', 'project-tab']) {
      await expect(strip.getByTestId(id).first(), id).toBeVisible();
    }
    // Second, the project bar: Design | Sheets, the paper field, Export PDF, Print.
    const bar = window.getByTestId('project-bar');
    for (const id of ['view-design', 'view-sheets', 'paper-button', 'export-pdf', 'print']) {
      await expect(bar.getByTestId(id), id).toBeVisible();
    }
    // Third, the tool row: the active tool and, for a drawing tool, Draw as.
    const work = window.getByTestId('work-bar');
    await expect(work.getByTestId('work-head')).toBeVisible();
    await expect(work.getByTestId('draw-as-outline')).toBeVisible();
    const top = async (id: string) => (await window.getByTestId(id).boundingBox())!.y;
    expect(await top('tab-strip')).toBeLessThan(await top('project-bar'));
    expect(await top('project-bar')).toBeLessThan(await top('work-bar'));

    // Print is green only while nothing needs fixing, its second half a check.
    await expect(window.getByTestId('print-problems')).toHaveAttribute('data-state', 'clear');
    await expect
      .poll(() =>
        window.getByTestId('print').evaluate((el) => getComputedStyle(el).backgroundColor),
      )
      .toBe('rgb(74, 222, 128)');

    // ☰ ends with Settings…
    await window.getByTestId('project-menu').click();
    const items = window.getByRole('menu').getByRole('menuitem');
    await expect(items.last()).toHaveText(/Settings…/);
    await window.keyboard.press('Escape');

    // Help is the ? at the status bar's right; the panel chips lead its left.
    const status = window.getByTestId('status-bar');
    const statusBox = (await status.boundingBox())!;
    const help = (await status.getByTestId('help-menu').boundingBox())!;
    expect(help.x + help.width).toBeGreaterThan(statusBox.x + statusBox.width - 60);
    const chips = status.locator('.panel-chip');
    await expect(chips).toHaveText([/^Parts/, /^Focus/, /^Properties/]);
    expect((await chips.first().boundingBox())!.x).toBeLessThan(statusBox.x + 60);

    // One sheet of A4 portrait, on the paper field and the Sheets tab.
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName(
      'Paper: 1 × A4 portrait, scale check only',
    );
    await expect(window.getByTestId('view-sheets')).toHaveText(/1$/);
  } finally {
    await closeApp(app);
  }
});

test('§2 an empty project: one sheet in the preview, the strip alone, 100 % locked, its gauge 100 × 5', async () => {
  const pdf = join(dir, 'empty.pdf');
  const { app, window } = await openApp({ env: cupsEnv() });
  try {
    await window.getByTestId('print').click();
    const preview = window.getByTestId('print-preview');
    await expect(preview.getByTestId('print-sheet')).toHaveCount(1);
    await expect(preview.getByTestId('print-scale')).toHaveText('Scale100 % · locked');
    if (process.platform !== 'win32') {
      await expect(preview.getByTestId('print-no-scaling')).toContainText('No scaling');
    }
    await window.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);

    // The paper half (Print 1 sheet, the gauge on a rule) is the checklist's.
    // The PDF that would be printed carries the gauge, true to size.
    await exportPdfTo(app, window, pdf);
    expect(pageCount(pdf)).toBe(1);
    expectGauge(pdf, 1);
    expect(piecesInPdf(pdf)).toEqual([]);
  } finally {
    await closeApp(app);
  }
});

test('§4 every paper: the field, the Sheets tab, the Sheets view and the PDF count the same sheets', async () => {
  // The checklist's table, on the print test.
  const table = [
    ['A5', 'portrait', 4],
    ['A5', 'landscape', 3],
    ['A4', 'portrait', 3],
    ['A4', 'landscape', 1],
    ['A3', 'portrait', 1],
    ['A3', 'landscape', 1],
    ['Letter', 'portrait', 3],
    ['Letter', 'landscape', 3],
    ['Legal', 'portrait', 1],
    ['Legal', 'landscape', 1],
  ] as const;
  const { app, window } = await openApp({ size: [1440, 900] });
  try {
    await openPrintTest(app, window, join(dir, 'unused.pdf'));
    for (const [paper, way, sheets] of table) {
      await choosePaper(window, paper, way);
      const what = `${paper} ${way}`;
      expect(await sheetCounts(window), what).toEqual({
        field: String(sheets),
        tab: String(sheets),
        view: String(sheets),
      });
      const pdf = join(dir, `${paper}-${way}.pdf`);
      await exportPdfTo(app, window, pdf);
      expect(pageCount(pdf), what).toBe(sheets);
      await window.keyboard.press('Escape');
      // One portrait sheet and one landscape sheet: both gauges 100 × 5.
      if (paper === 'A4') expectGauge(pdf, 1);
    }
    // A5 landscape turns the pocket; Legal portrait the strap.
    await choosePaper(window, 'A5', 'landscape');
    await window.getByTestId('view-sheets').click();
    const turned = (name: string) =>
      window
        .getByTestId('sheets-parts')
        .getByRole('button', { name: new RegExp(name) })
        .first()
        .locator('[data-testid^="sheets-turned-"]');
    await expect(turned('Pocket')).toBeVisible();
    await window.getByTestId('view-design').click();
    await choosePaper(window, 'Legal', 'portrait');
    await window.getByTestId('view-sheets').click();
    await expect(turned('Strap')).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

test('§5 a realistic wallet: turned on A4 portrait, as drawn on landscape, and true to size in the PDF', async () => {
  const { app, window } = await openApp({ size: [1440, 1000] });
  try {
    const fields = panel(window);
    // Three rectangles, apart on the board, then each typed to its size:
    // drawn on a piece, a rectangle would be its cut-out.
    for (const at of [
      [150, 150, 300, 260],
      [450, 150, 600, 260],
      [750, 150, 900, 260],
    ] as const) {
      await drawRectangle(window, at);
    }
    await expectPieces(window, '3');
    // Each piece's outline, its first row in Parts: what has a size.
    const heading = (i: number) =>
      window
        .locator('[data-testid^="part-section-"]')
        .nth(i)
        .locator('[data-testid^="feature-row-"]')
        .first();
    const pieces = [
      { name: 'Outer', width: 200, height: 95, left: 0, bottom: 0 },
      { name: 'Lining', width: 196, height: 91, left: 0, bottom: -110 },
      { name: 'Card pocket', width: 95, height: 60, left: 220, bottom: 0 },
    ];
    for (const [i, piece] of pieces.entries()) {
      await heading(i).click();
      await shapePiece(window, piece);
      await enter(positionField(window, 'Left'), String(piece.left));
      await enter(positionField(window, 'Bottom'), String(piece.bottom));
    }
    await enter(fields.getByRole('textbox', { name: 'Cut, number of pieces' }), '2');
    // The selection bar sits by the selection: everything in view first.
    await window.getByTestId('zoom-fit').click();
    // The outer stitched 3 mm in at the default iron (3.85 mm); the pocket on
    // three sides, open at the top.
    await heading(0).click();
    await stitchAndPunch(window, 3);
    await heading(2).click();
    await stitchAndPunch(window, 3, 'Open at the top');
    await expect(featureRow(window, 'Card pocket', 'Stitch holes')).toBeVisible();

    // A fold line across the outer at 100 mm, snapped to its edges.
    await heading(0).click();
    const board = await boardMap(window);
    await window.getByTestId('tool-line').click();
    await window.getByTestId('draw-as-fold').click();
    await expect(window.getByTestId('draw-as-fold')).toHaveAttribute('aria-pressed', 'true');
    for (const y of [0.3, 94.7]) {
      const at = board({ x: 100, y });
      await window.mouse.click(at.x, at.y);
    }
    await expect(window.getByTestId('parts-list')).toContainText('Fold');
    await window.getByTestId('tool-select').click();

    // 1. On A4 portrait the outer and the lining are turned, whole, on two sheets.
    await window.getByTestId('view-sheets').click();
    const row = (name: string) =>
      window
        .getByTestId('sheets-parts')
        .getByRole('button', { name: new RegExp(name) })
        .first();
    for (const name of ['Outer', 'Lining']) {
      await expect(row(name).locator('[data-testid^="sheets-turned-"]'), name).toBeVisible();
    }
    await window.getByTestId('view-design').click();
    // On A4 landscape they are as drawn.
    await choosePaper(window, 'A4', 'landscape');
    await window.getByTestId('view-sheets').click();
    for (const name of ['Outer', 'Lining']) {
      await expect(row(name).locator('[data-testid^="sheets-turned-"]'), name).toHaveCount(0);
    }
    await window.getByTestId('view-design').click();
    await choosePaper(window, 'A4', 'portrait');

    // 2. The paper field, the Sheets tab, the Sheets view and the PDF agree.
    const counts = await sheetCounts(window);
    expect(new Set(Object.values(counts)).size, JSON.stringify(counts)).toBe(1);
    const pdf = join(dir, 'Wallet.pdf');
    await exportPdfTo(app, window, pdf);
    expect(String(pageCount(pdf))).toBe(counts.field);

    // 3–4. Sizes, read from the PDF's own outlines (turned pieces longer side first).
    const onPaper = piecesInPdf(pdf).map((p) => {
      const [long, short] = [p.widthMm, p.heightMm].sort((a, b) => b - a);
      return size(long!, short!);
    });
    expect(onPaper.sort()).toEqual(['196.000 × 91.000', '200.000 × 95.000', '95.000 × 60.000']);
    // The fold at 100 mm and the pocket cut 2, in the file the PDF came from.
    const project = await saveAs(app, window, join(dir, 'Wallet.lcp'));
    const outer = project.parts.find((part) => part.name === 'Outer')!;
    const fold = outer.features.find((feature) => feature.kind === 'fold-line');
    expect(JSON.stringify(fold)).toMatch(/"x":100\b/);
    expect(project.parts.find((part) => part.name === 'Card pocket')?.quantity).toBe(2);
  } finally {
    await closeApp(app);
  }
});

test('§6 a 300 × 300 panel on A4 portrait: a 2 × 2 group and its map, taped', async () => {
  const { app, window } = await openApp({ size: [1440, 900] });
  try {
    await drawRectangle(window, [200, 150, 400, 350]);
    await shapePiece(window, { name: 'Panel', width: 300, height: 300 });
    await expectPieces(window, '1');
    // Four tiles, and the assembly map that prints before them (7.2).
    const counts = await sheetCounts(window);
    expect(counts).toEqual({ field: '5', tab: '5', view: '5' });
    await window.getByTestId('view-sheets').click();
    const parts = window.getByTestId('sheets-parts');
    await expect(parts.getByTestId('sheets-taped')).toContainText('Panel');
    // The board's *Tape join* labels are canvas paint, held by
    // sheets.spec.ts's furniture check; measuring 300.0 × 300.0 assembled is
    // check J (print-verification.spec.ts), and paper's.
    await window.getByTestId('view-design').click();
  } finally {
    await closeApp(app);
  }
});

test('§7 one sheet again: sheets 1 and 3 unticked, Print offers sheet 2 alone', async () => {
  test.skip(process.platform === 'win32', 'Windows prints through Save PDF…, which has no ticks');
  const { app, window } = await openApp({ env: cupsEnv() });
  try {
    await openPrintTest(app, window, join(dir, 'unused.pdf'));
    await window.getByTestId('print').click();
    const preview = window.getByTestId('print-preview');
    await expectChosen(preview.getByTestId('print-printer'), 'LeatherCAD_Test');
    const include = preview.getByTestId('print-include');
    await expect(include).toHaveCount(3);
    await include.nth(0).uncheck();
    await include.nth(2).uncheck();
    // Not pressed: the job is the whole PDF with `-P 2`, as print-preview.spec.ts
    // shows for `-P 1,3`, so sheet 2 alone is sheet 2 of the first print.
    await expect(preview.getByTestId('print-submit')).toHaveText('Print 1 sheet');
    await window.keyboard.press('Escape');
  } finally {
    await closeApp(app);
  }
});

test('§8 hidden stitch holes are left off the PDF, and a hidden part with them', async () => {
  const pdf = join(dir, 'hidden.pdf');
  const { app, window } = await openApp({ size: [1440, 900] });
  try {
    await openPrintTest(app, window, pdf);
    const holes = featureRow(window, 'Outer panel', 'Stitch holes');
    const id = ((await holes.getAttribute('data-testid')) ?? '').replace('feature-row-', '');
    await window.getByTestId(`feature-visible-${id}`).click();
    await exportPdfTo(app, window, pdf);
    const panelOnPaper = piecesInPdf(pdf).find((p) => p.page === 1 && p.widthMm > 99);
    expect(panelOnPaper?.holes, 'holes on the outer panel').toBe(0);
    await window.keyboard.press('Escape');

    const strap = window.locator('[data-testid^="part-section-"]', { hasText: 'Strap' });
    await strap.locator('[data-testid^="part-visible-"]').click();
    rmSync(pdf);
    await exportPdfTo(app, window, pdf);
    expect(pageCount(pdf), 'the strap’s two sheets gone').toBe(1);
  } finally {
    await closeApp(app);
  }
});

test('§9.1 a paper the printer does not list: the preview says so, and Print is unavailable', async () => {
  test.skip(process.platform === 'win32', 'the app prints on Linux and macOS only');
  const { app, window } = await openApp({ env: cupsEnv() });
  try {
    await openPrintTest(app, window, join(dir, 'unused.pdf'));
    // The stand-in printer takes A4 and Letter.
    await choosePaper(window, 'A3', 'portrait');
    await window.getByTestId('print').click();
    const preview = window.getByTestId('print-preview');
    await expect(preview.getByTestId('print-paper-missing')).toBeVisible();
    await expect(preview.getByTestId('print-submit')).toBeDisabled();
    await window.keyboard.press('Escape');
  } finally {
    await closeApp(app);
  }
});

test('§9.2 long names never hide the window’s controls, at any size; the tooltip says them whole', async () => {
  const long = 'A very long project name for a wallet with six card pockets and a coin purse';
  const { app, window } = await openApp();
  try {
    await renameProject(window, long);
    await drawRectangle(window, [200, 200, 400, 330]);
    await panel(window).getByTestId('part-name').fill(`${long}, outer`);
    await panel(window).getByTestId('part-name').press('Enter');
    for (const [width, height] of [
      [860, 600],
      [1024, 700],
      [1280, 840],
      [1920, 1080],
    ] as const) {
      await resizeWindow(app, window, width, height);
      for (const id of [
        'project-menu',
        'undo',
        'redo',
        'view-design',
        'view-sheets',
        'paper-button',
        'export-pdf',
        'print',
      ]) {
        const control = window.getByTestId(id).first();
        await expect(control, `${id} at ${width}`).toBeVisible();
        const box = (await control.boundingBox())!;
        expect(box.x + box.width, `${id} inside ${width}`).toBeLessThanOrEqual(width);
        // Nothing lies over its middle.
        const onTop = await control.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return hit !== null && (el === hit || el.contains(hit));
        });
        expect(onTop, `${id} uncovered at ${width}`).toBe(true);
      }
    }
    // The name gives way, and its tooltip says it whole.
    await expect(window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      new RegExp(long),
    );
  } finally {
    await closeApp(app);
  }
});

test('§9.3–9.4 Undo takes back a paper change in one step; saved and reopened, the paper is as it was', async () => {
  const file = join(dir, 'Paper kept.lcp');
  let { app, window } = await openApp();
  try {
    await openPrintTest(app, window, join(dir, 'unused.pdf'));
    await choosePaper(window, 'Letter', 'landscape');
    // One change of paper, its way up kept: one step to undo.
    await window.getByTestId('paper-button').click();
    await choose(window.getByTestId('paper-popover').getByTestId('paper'), 'A3');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName(/A3 landscape/);
    await window.getByTestId('undo').click();
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName(/Letter landscape/);
    await saveAs(app, window, file);
    await closeApp(app);
    ({ app, window } = await openApp({ args: [file] }));
    await expectPieces(window, '3');
    await expect(window.getByTestId('paper-button')).toHaveAccessibleName(/Letter landscape/);
    // Reopened, nothing is unsaved, and the file is as it was written.
    await expect(activeTab(window)).not.toHaveClass(/\bunsaved\b/);
    expect(loadProject(readFileSync(file)).project.parts).toHaveLength(3);
  } finally {
    await closeApp(app);
  }
});

/**
 * §11 from a file manager, as Linux and Windows start the app for a
 * double-clicked `.lcp`: the binary again, the file on its command line, which
 * hands it to the running app and ends (8.11). macOS sends the running app
 * `open-file` instead, through Launch Services: `open -a`.
 */
async function openFromFileManager(app: ElectronApplication, file?: string): Promise<void> {
  const executable = e2eExecutable() ?? '';
  const command =
    process.platform === 'darwin'
      ? {
          bin: 'open',
          args: ['-a', resolve(dirname(executable), '..', '..'), ...(file ? [file] : [])],
        }
      : {
          bin: executable,
          // As the first launch was started (Playwright's default): the
          // unpacked app's chrome-sandbox is not setuid, and on Ubuntu a launch
          // without this hangs rather than handing its line over.
          args: [
            ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
            ...(file ? [file] : []),
          ],
        };
  const env = await app.evaluate(() => ({
    XDG_CONFIG_HOME: process.env['XDG_CONFIG_HOME'] ?? '',
    XDG_STATE_HOME: process.env['XDG_STATE_HOME'] ?? '',
  }));
  const code = await new Promise<number | null>((done) => {
    const launch = spawn(command.bin, command.args, {
      env: { ...process.env, ...env },
      stdio: 'ignore',
    });
    const timer = setTimeout(() => launch.kill(), 20_000);
    launch.once('exit', (exit) => {
      clearTimeout(timer);
      done(exit);
    });
  });
  expect(code, `${command.bin} ${command.args.join(' ')}`).toBe(0);
}

test('§11 opened from the file manager: Save writes back, a second file opens beside unsaved work, the window comes forward', async () => {
  test.skip(
    e2eExecutable() === undefined,
    'a second launch of the development build is single-instance.spec.ts',
  );
  const first = copyOf(resolve(PRINT_TEST, '../bifold-wallet.lcp'), 'Wallet from Files.lcp');
  const second = copyOf(resolve(PRINT_TEST, '../coaster.lcp'), 'Coaster from Files.lcp');
  const { app, window } = await openApp({ args: [first] });
  try {
    const title = () => window.getByTestId('project-name').locator('..').getAttribute('title');
    await expect.poll(title).toMatch(/Wallet from Files/);
    await expectPieces(window, '3');

    // Save writes back to it without asking where.
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => {
        throw new Error('Save asked where');
      };
    });
    const before = statSync(first).mtimeMs;
    await window.getByTestId('parts-list').getByText('Lining', { exact: true }).click();
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('ArrowRight');
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect(statSync(first).mtimeMs).toBeGreaterThan(before);

    // Unsaved work, then another file: a tab of its own beside it, one window.
    await window.keyboard.press('ArrowRight');
    await expect(activeTab(window)).toHaveClass(/\bunsaved\b/);
    await openFromFileManager(app, second);
    await expect.poll(title).toMatch(/Coaster from Files/);
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);
    expect(app.windows()).toHaveLength(1);

    // The first again: its tab comes forward, and no second tab opens.
    await openFromFileManager(app, first);
    await expect.poll(title).toMatch(/Wallet from Files/);
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);

    // Minimised, a double-click brings it back to the front. Xvfb has no
    // window manager to minimise to, so there the step is noted, not run.
    const minimised = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMinimized());
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.minimize());
    const canMinimise = await expect
      .poll(minimised, { timeout: 3000 })
      .toBe(true)
      .then(() => true)
      .catch(() => false);
    await openFromFileManager(app, second);
    if (canMinimise) await expect.poll(minimised).toBe(false);
    else {
      record('not run', 'minimise: no window manager on this display (Xvfb)');
    }
    await expect.poll(title).toMatch(/Coaster from Files/);

    // Started from the launcher while it runs: the window comes forward, and
    // nothing else happens.
    await openFromFileManager(app);
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);
    expect(app.windows()).toHaveLength(1);
    expect(existsSync(first) && existsSync(second)).toBe(true);
  } finally {
    await closeApp(app);
  }
});

test('§15.5 Move file to Trash… asks, and the file is in the system’s Trash, where it can be restored', async () => {
  // The suite's tab test catches the call; this one lets it reach the system.
  // On the disk, not in a tmpfs temp folder, which gio will not trash from. On
  // Linux the Trash is the test's own, through gio, which reads XDG_DATA_HOME
  // (a KDE desktop's kioclient is not exercised); off Linux it is the
  // runner's, and the file is looked for where the platform keeps it.
  const where = test.info().outputPath('trash');
  mkdirSync(where, { recursive: true });
  const file = join(where, 'Coaster to trash.lcp');
  copyFileSync(resolve(PRINT_TEST, '../coaster.lcp'), file);
  const data = join(where, 'data');
  const { app, window } = await openApp({
    args: [file],
    env: { XDG_DATA_HOME: data, XDG_CURRENT_DESKTOP: 'GNOME' },
  });
  try {
    await expectPieces(window, '1');
    await activeTab(window).click({ button: 'right' });
    await window.getByTestId('tab-trash').click();
    const dialog = window.getByTestId('trash-dialog');
    await expect(dialog).toContainText('Coaster to trash.lcp');
    await dialog.getByTestId('trash-dialog-confirm').click();
    await expect(window.getByTestId('project-tab')).toHaveCount(0);
    await expect.poll(() => existsSync(file)).toBe(false);
    const trashed =
      process.platform === 'linux'
        ? join(data, 'Trash', 'files', 'Coaster to trash.lcp')
        : process.platform === 'darwin'
          ? join(process.env['HOME'] ?? '', '.Trash', 'Coaster to trash.lcp')
          : undefined;
    if (trashed !== undefined) {
      expect(existsSync(trashed), trashed).toBe(true);
      if (process.platform === 'linux') {
        // What a file manager restores it from: where it came from.
        const info = readFileSync(`${trashed.replace('/files/', '/info/')}.trashinfo`, 'utf8');
        expect(info).toContain(`Path=${encodeURI(file)}`);
      }
    } else {
      record('not checked', 'the Recycle Bin’s contents: the file left its folder');
    }
  } finally {
    await closeApp(app);
  }
});

test('§15.6 two projects’ unsaved work, the app killed: both offered, one after the other, each into a tab', async () => {
  const state = freshStateHome();
  const env = { LEATHERCAD_RECOVERY_INTERVAL_MS: '500' };
  const wallet = copyOf(resolve(PRINT_TEST, '../bifold-wallet.lcp'), 'Wallet.lcp');
  const coaster = copyOf(resolve(PRINT_TEST, '../coaster.lcp'), 'Coaster.lcp');
  const first = await openApp({ args: [wallet], state, env });
  try {
    await expectPieces(first.window, '3');
    await first.app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, coaster);
    for (const [name, pieces] of [
      ['Wallet', '3'],
      ['Coaster', '1'],
    ] as const) {
      if (name === 'Coaster') {
        await first.window.getByTestId('project-menu').click();
        await first.window.getByTestId('open').click();
      }
      await expectPieces(first.window, pieces);
      await first.window.locator('[data-testid^="part-heading-"]').first().click();
      await first.window.getByTestId('editor-canvas').focus();
      await first.window.keyboard.press('ArrowRight');
      await expect(activeTab(first.window)).toHaveClass(/\bunsaved\b/);
    }
    await expect.poll(() => recoveryCopies(state).length).toBe(2);
    await crashApp(first.app);

    const second = await openApp({ state, env, startScreen: true });
    try {
      for (let offered = 0; offered < 2; offered++) {
        const offer = second.window.getByTestId('recovery-dialog');
        await expect(offer).toBeVisible();
        await offer.getByTestId('recovery-recover').click();
      }
      await expect(second.window.getByTestId('recovery-dialog')).toHaveCount(0);
      await expect(second.window.getByTestId('project-tab')).toHaveCount(2);
    } finally {
      await closeApp(second.app);
    }
  } finally {
    await closeApp(first.app);
    rmSync(state, { recursive: true, force: true });
  }
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

import { boardMap } from '../boardMap.js';
import { closeApp } from '../closeApp.js';
import { fromProjectMenu } from '../projectMenu.js';
import { ONE_PRINTER, fakeCups } from '../fakeCups.js';
import { drawAPanel, freshStateHome, usedConfig } from '../launchApp.js';
import { oneErrorFile } from '../oneErrorFile.js';
import { openPrintTest } from '../printTest.js';
import { chooseSvg } from '../svgPatterns.js';
import { expectFeatures, expectPieces, expectSelected, expectNothingSelected } from '../counts.js';
import { choose } from '../select.js';

/**
 * What the app looks like, pixel for pixel. See docs/testing.md §5.2.
 *
 * Kept to scenes whose failure would be a raster problem the SVG snapshots
 * cannot see: hairlines, hole markers, the grid, and the panels' type. Run
 * with `pnpm test:visual`, which pins the container these references were
 * taken in. Update them with `pnpm test:visual --update-snapshots`, and look
 * at every changed image before committing it.
 */

const DESKTOP_DIR = resolve(import.meta.dirname, '../../apps/desktop');

/** The content size every reference is taken at, whatever the display. */
const SIZE = { width: 1280, height: 800 };

async function launch(
  options: {
    /** Stay on the start screen, which is otherwise left for a new project. */
    readonly startScreen?: boolean;
    /** A project to open, as the file association does: no start screen either. */
    readonly file?: string;
    readonly env?: Readonly<Record<string, string>>;
  } = {},
): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({
    args: [
      '.',
      ...(options.file === undefined ? [] : [options.file]),
      // One device pixel per CSS pixel. A HiDPI display would otherwise
      // double every reference.
      '--force-device-scale-factor=1',
      // Chromium's own sandbox needs user namespaces, which Docker's default
      // seccomp profile withholds. The renderer's sandbox (webPreferences)
      // is unaffected.
      ...(process.env['LEATHERCAD_IN_CONTAINER'] === '1' ? ['--no-sandbox'] : []),
    ],
    cwd: DESKTOP_DIR,
    // Homes of its own, as every e2e launch has: the container's HOME is
    // shared, so a scene that opened a project left a session the next launch
    // reopened, past the start screen.
    env: {
      ...process.env,
      ...options.env,
      XDG_CONFIG_HOME: usedConfig(mkdtempSync(join(tmpdir(), 'leathercad-visual-'))),
      XDG_STATE_HOME: freshStateHome(),
    },
  });
  const window = await app.firstWindow();
  await window.waitForLoadState('domcontentloaded');
  // The app starts on its start screen (8.12); the pictures are of a project.
  if (options.startScreen !== true && options.file === undefined) {
    await window.getByTestId('start-new').click();
  }
  await expect(
    window.getByTestId(options.startScreen === true ? 'start-screen' : 'project-menu'),
  ).toBeVisible();
  // The window opens 840 px high, and an opened project is fitted to it once:
  // after that a resize leaves the drawing where it is. So the project first,
  // sized and fitted in one go, then the resize. The other order puts it
  // somewhere else, which failed the Problems picture by 2930 pixels on busy runners.
  if (options.file !== undefined) {
    await expect(window.getByTestId('editor-canvas')).toHaveAttribute('style', /height: \d/);
  }
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, SIZE);
  // Both, or a scene goes on before the window is its height: it opens at the
  // width it is given.
  await expect
    .poll(() => window.evaluate(() => ({ width: innerWidth, height: innerHeight })))
    .toEqual(SIZE);
  return { app, window };
}

/**
 * The version changes on every release. Masking it is not enough: the mask
 * is as wide as the text, and the status bar after it moves with it. So it is
 * blanked at a fixed width. Injected into the page, because the screenshot
 * `style` option does not reach an Electron window.
 */
async function blankVersion(window: Page): Promise<void> {
  await window.addStyleTag({
    content:
      '[data-testid="app-version"] { display: inline-block; width: 4em; visibility: hidden; }',
  });
}

/**
 * The pointer somewhere known. Xvfb starts it wherever it likes, and over the
 * canvas the readout shows coordinates instead of dashes. The first CI run
 * failed on exactly that. Enter the canvas and leave it, so the readout is
 * back to its resting state.
 */
async function pointerAway(window: Page): Promise<void> {
  const box = await window.getByTestId('editor-canvas').boundingBox();
  expect(box).not.toBeNull();
  await window.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await window.mouse.move(0, 0);
  await expect(window.getByTestId('cursor-readout')).toHaveText('— , —');
}

/**
 * The board as it is while the pointer is on it, or holding something.
 * Electron's own capture: a locator screenshot moved the pointer in the
 * container, which took a hover away and pictured a dragged piece somewhere
 * the pointer never took it. A capture is of the last frame drawn, which can
 * be one behind the pointer, so it is taken until two in a row are the same.
 */
async function heldBoard(app: ElectronApplication, window: Page): Promise<Buffer> {
  const box = await window.getByTestId('editor-canvas').boundingBox();
  if (box === null) throw new Error('canvas is missing');
  const rect = {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
  const capture = async (): Promise<string> => {
    await window.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    return app.evaluate(async ({ BrowserWindow }, area) => {
      const page = BrowserWindow.getAllWindows()[0];
      if (page === undefined) throw new Error('app window required');
      return (await page.webContents.capturePage(area)).toPNG().toString('base64');
    }, rect);
  };
  let last = await capture();
  await expect
    .poll(async () => {
      const before = last;
      last = await capture();
      return last === before;
    })
    .toBe(true);
  return Buffer.from(last, 'base64');
}

test('the empty window', async () => {
  const { app, window } = await launch();
  try {
    await pointerAway(window);
    await blankVersion(window);
    await expect(window).toHaveScreenshot('empty-window.png');
  } finally {
    await closeApp(app);
  }
});

test('a diagonal construction guide and its exact controls', async () => {
  const { app, window } = await launch();
  try {
    await window.getByTestId('tool-guide').click();
    await window.getByTestId('guide-add-horizontal').click();
    // Level, it has only a y; turned, an x too (X8). The angle typed again
    // last, so focus ends where it always has.
    for (const [label, value] of [
      ['Bottom', '40'],
      ['Angle', '45'],
      ['Left', '60'],
      ['Angle', '45'],
    ]) {
      if (label === undefined || value === undefined) throw new Error('missing guide field');
      const field = window.getByTestId('guide-editor').getByLabel(label);
      await field.fill(value);
      await field.press('Enter');
    }
    await pointerAway(window);
    await blankVersion(window);
    await expect(window).toHaveScreenshot('diagonal-guide.png');
  } finally {
    await closeApp(app);
  }
});

test('the arrangement controls for independent pieces', async () => {
  const { app, window } = await launch();
  try {
    for (const left of [60, 240, 420]) await drawAPanel(window, { left });
    const box = await window.getByTestId('editor-canvas').boundingBox();
    if (box === null) throw new Error('canvas is missing');
    await window.getByTestId('tool-select').click();
    await window.mouse.move(box.x + 40, box.y + 120);
    await window.mouse.down();
    await window.mouse.move(box.x + 600, box.y + 320, { steps: 5 });
    await window.mouse.up();
    const panel = window.getByTestId('property-panel');
    await expect(window.getByTestId('arrange-panel')).toBeVisible();
    await expect
      .poll(() => panel.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1);
    await pointerAway(window);
    await expect(panel).toHaveScreenshot('arrange-controls.png');
  } finally {
    await closeApp(app);
  }
});

test('a stitched panel on the canvas', async () => {
  const { app, window } = await launch();
  try {
    const canvas = window.getByTestId('editor-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 550, box!.y + 400, { steps: 5 });
    await window.mouse.up();

    const panel = window.getByTestId('property-panel');
    await panel.getByTestId('add-stitch-line').click();
    await panel.getByTestId('add-stitch-holes').click();
    await expectFeatures(window, '3');

    // Nothing selected and the pointer off the canvas, so the picture is the
    // drawing and not the interaction with it. An empty point past the ruler:
    // the legend holds the canvas's bottom-left (U.10, R-09) and the zoom
    // control its bottom-right (U.4).
    await window.getByTestId('tool-select').click();
    await window.mouse.click(box!.x + 60, box!.y + 60);
    await expectNothingSelected(window);
    await pointerAway(window);

    await expect(canvas).toHaveScreenshot('stitched-panel.png');
  } finally {
    await closeApp(app);
  }
});

test('a hole set’s holes as each style of iron cuts them, close up (9.26)', async () => {
  const { app, window } = await launch();
  try {
    const canvas = window.getByTestId('editor-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // A small panel, fitted to the window: the detail band, where a slit is
    // drawn at its tooth's true length and a round hole at its diameter.
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 400, box!.y + 300, { steps: 5 });
    await window.mouse.up();
    const panel = window.getByTestId('property-panel');
    await panel.getByTestId('add-stitch-line').click();
    await panel.getByTestId('add-stitch-holes').click();
    await expectFeatures(window, '3');
    await window.getByTestId('zoom-fit').click();

    const holeSet = window.locator('[data-testid^="feature-row-"]', { hasText: 'Stitch holes' });
    // Its shape is folded away until it is asked for.
    const tooth = panel.getByTestId('tooth-toggle');
    const length = panel.getByRole('textbox', { name: /^Length/ });
    const scenes: [string, () => Promise<void>][] = [
      // The starter iron, a French one: F.7's slit.
      ['tooth-french.png', async () => {}],
      // A Japanese tooth is longer, at the same slant; an inverse one leans `\`.
      [
        'tooth-japanese-inverse.png',
        async () => {
          await tooth.click();
          await length.fill('2.387');
          await length.press('Enter');
          await choose(panel.getByTestId('tooth-lean'), 'inverse');
        },
      ],
      [
        'tooth-round.png',
        async () => {
          await tooth.click();
          await choose(panel.getByTestId('tooth-shape'), 'round');
        },
      ],
    ];
    for (const [name, set] of scenes) {
      await holeSet.click();
      await set();
      // Nothing selected, the pointer off the canvas: the drawing alone.
      // The panel fills the board, so Esc lets the selection go (U.5).
      await window.getByTestId('tool-select').click();
      await canvas.focus();
      await window.keyboard.press('Escape');
      await expectNothingSelected(window);
      await pointerAway(window);
      await expect(canvas).toHaveScreenshot(name);
    }
  } finally {
    await closeApp(app);
  }
});

test('a piece moved into line with another, its smart guide drawn (3.16)', async () => {
  const { app, window } = await launch();
  try {
    // Two panels drawn level, 150 px wide and 210 px apart.
    for (const left of [60, 420]) await drawAPanel(window, { left });
    const canvas = window.getByTestId('editor-canvas');
    const box = await canvas.boundingBox();
    if (box === null) throw new Error('canvas is missing');
    await window.getByTestId('tool-select').click();
    // The second, grabbed by its body and carried a little left and 4 px down:
    // still within the pick radius of level, so the guide holds it there and
    // draws its line, held mid-drag.
    await window.mouse.move(box.x + 495, box.y + 205);
    await window.mouse.down();
    await window.mouse.move(box.x + 470, box.y + 209, { steps: 5 });
    expect(await heldBoard(app, window)).toMatchSnapshot('smart-guide-move.png');
    await window.mouse.up();
  } finally {
    await closeApp(app);
  }
});

test('a rivet carried near the key fob’s edge, its gaps and its clearance read (3.17)', async () => {
  const { app, window } = await launch();
  try {
    await fromProjectMenu(window, 'new-template');
    await window.getByTestId('template-builtin:key-fob').dblclick();
    await expect(window.getByTestId('project-name')).toHaveText('Key fob');
    await window.getByTestId('tool-select').click();
    const board = await boardMap(window);
    const canvas = window.getByTestId('editor-canvas');
    const box = await canvas.boundingBox();
    if (box === null) throw new Error('canvas is missing');
    // Pressed on the rivet's rim at 0°, carried 20 mm right and 10 mm up with
    // Ctrl held: its rim 1 mm under the strap's top edge, warned of.
    const from = board({ x: 16, y: 13 });
    const to = board({ x: 36, y: 23 });
    await window.mouse.move(from.x, from.y);
    await window.mouse.down();
    await window.keyboard.down('Control');
    await window.mouse.move(to.x, to.y, { steps: 5 });
    await expect(window.getByTestId('move-clearance')).toHaveAttribute('data-tone', 'warning');
    expect(await heldBoard(app, window)).toMatchSnapshot('live-distances-move.png');
    await window.mouse.up();
    await window.keyboard.up('Control');
  } finally {
    await closeApp(app);
  }
});

test('a piece hovered, selected, being edited and locked, each its own (U.22)', async () => {
  const { app, window } = await launch();
  try {
    await drawAPanel(window, { left: 250, parts: '1' });
    const canvas = window.getByTestId('editor-canvas');
    const box = await canvas.boundingBox();
    if (box === null) throw new Error('canvas is missing');
    const body = { x: box.x + 325, y: box.y + 205 };
    const empty = { x: box.x + 60, y: box.y + 60 };
    const outline = window.locator('[data-testid^="feature-row-"]', { hasText: 'Outline' });
    await window.getByTestId('tool-select').click();

    // Hovered: the broad, light band, the piece left pale.
    await window.mouse.click(empty.x, empty.y);
    await expectNothingSelected(window);
    await window.mouse.move(body.x, body.y);
    await expect(window.locator('[data-board-hover]')).toHaveCount(1);
    expect(await heldBoard(app, window)).toMatchSnapshot('state-hover.png');

    // Selected: the narrow, dense band and the warmer piece.
    await window.mouse.click(body.x, body.y);
    await expectSelected(window, '1', 'pieces');
    await pointerAway(window);
    await expect(canvas).toHaveScreenshot('state-selected.png');

    // Being edited: a handle on every point of the drawn path.
    await outline.click();
    await window.getByTestId('convert-to-path').click();
    await window.getByTestId('tool-points').click();
    await pointerAway(window);
    await expect(canvas).toHaveScreenshot('state-editing.png');

    // Locked, pointed at: the band in the ground's ink, and the padlock.
    await window.getByTestId('tool-select').click();
    await outline.hover();
    await outline.locator('[data-testid^="feature-locked-"]').click();
    await window.mouse.click(empty.x, empty.y);
    await expectNothingSelected(window);
    await window.mouse.move(body.x, body.y);
    await expect(window.locator('[data-board-hover]')).toHaveCount(1);
    expect(await heldBoard(app, window)).toMatchSnapshot('state-locked.png');
  } finally {
    await closeApp(app);
  }
});

test('the print test on its sheets (7.4c)', async () => {
  const { app, window } = await launch();
  try {
    // The footer is dated, as the PDF's is: fix the day, or the reference
    // would fail tomorrow.
    await window.clock.setFixedTime(new Date('2026-09-24T12:00:00.000Z'));
    await app.evaluate(
      ({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      },
      resolve(import.meta.dirname, '../../fixtures/projects/print-test.lcp'),
    );
    await fromProjectMenu(window, 'open');
    await expectPieces(window, '3');

    await window.getByTestId('view-sheets').click();
    await expect(window.getByTestId('sheets-summary')).toHaveText(
      '3 sheets of A4, portrait. Strap is taped across sheets 2–3.',
    );
    // The pointer off the canvas: no piece haloed, no sheet named.
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.mouse.move(box!.x + 5, box!.y + 5);
    await window.mouse.move(0, 0);
    await expect(window.getByTestId('cursor-readout')).toHaveText('—');

    await expect(window.getByTestId('editor-canvas')).toHaveScreenshot('print-test-sheets.png');
  } finally {
    await closeApp(app);
  }
});

test('an SVG pattern’s import preview (9.20b)', async () => {
  const { app, window } = await launch();
  try {
    await chooseSvg(app, 'cardHolder');
    await window.getByTestId('project-menu').click();
    await window.getByTestId('import-svg').click();
    const dialog = window.getByTestId('svg-import-dialog');
    await expect(dialog.getByTestId('svg-import-size')).toHaveText('100.0 × 60.0 mm');
    await expect(dialog).toHaveScreenshot('svg-import-preview.png');
  } finally {
    await closeApp(app);
  }
});

test('a rectangle’s corners numbered while a corner field has focus (Q48)', async () => {
  const { app, window } = await launch();
  try {
    const panel = window.getByTestId('property-panel');
    await drawAPanel(window, { parts: '1' });
    // Properties folds away at this width; the corner field is in it.
    const toggle = window.getByTestId('toggle-properties');
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
    for (const [label, value] of [
      ['Width', '100'],
      ['Height', '60'],
    ] as const) {
      await panel.getByLabel(label).fill(value);
      await panel.getByLabel(label).press('Enter');
    }
    await window.getByTestId('selection-bar-step').click();
    await choose(panel.getByTestId('stitch-run'), { label: 'Open at the top' });
    await pointerAway(window);
    await panel.getByLabel('From corner', { exact: true }).focus();
    await blankVersion(window);
    await expect(window).toHaveScreenshot('corner-numbers.png');
  } finally {
    await closeApp(app);
  }
});

test('the start screen, blank first and the templates as cards (U.23)', async () => {
  const { app, window } = await launch({ startScreen: true });
  try {
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(
      window.getByTestId('start-card-builtin:bifold-wallet').locator('img'),
    ).toBeVisible();
    await window.mouse.move(0, 0);
    // The start screen's status bar says the version (MS.3).
    await blankVersion(window);
    await expect(window).toHaveScreenshot('start-screen.png');
  } finally {
    await closeApp(app);
  }
});

test('the template picker with a template chosen (U.24b)', async () => {
  const { app, window } = await launch();
  try {
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    await window.getByTestId('template-builtin:key-fob').click();
    await expect(window.getByTestId('template-builtin:key-fob')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await window.mouse.move(0, 0);
    await expect(dialog).toHaveScreenshot('template-picker.png');
  } finally {
    await closeApp(app);
  }
});

test('Problems open on a piece with one error (U.24e)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-r15-'));
  const { app, window } = await launch({ file: oneErrorFile(dir) });
  try {
    await window.getByTestId('problems-toggle').click();
    await expect(window.getByTestId('problems-panel').getByTestId('problem-row')).toHaveCount(1);
    await pointerAway(window);
    await blankVersion(window);
    await expect(window).toHaveScreenshot('problems-open.png');
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the export dialog as Export PDF opens it (U.30)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-u30-'));
  const { app, window } = await launch();
  try {
    await openPrintTest(app, window, join(dir, 'out.pdf'));
    await window.getByTestId('export-pdf').click();
    const dialog = window.getByTestId('export-dialog');
    await expect(window.getByTestId('export-go')).toBeFocused();
    await window.mouse.move(0, 0);
    await expect(dialog).toHaveScreenshot('export-dialog-pdf.png');
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the export dialog for a DXF (U.24)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-r15-'));
  const { app, window } = await launch();
  try {
    await openPrintTest(app, window, join(dir, 'out.dxf'));
    await window.getByTestId('export-more').click();
    await window.getByTestId('export-dxf').click();
    const dialog = window.getByTestId('export-dialog');
    await expect(dialog).toBeVisible();
    await window.mouse.move(0, 0);
    await expect(dialog).toHaveScreenshot('export-dialog.png');
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Print with a printer found, on the taped piece’s sheet (U.29)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-u29-'));
  const cups = fakeCups(ONE_PRINTER);
  const { app, window } = await launch({
    env: { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` },
  });
  try {
    // The footer is dated: fix the day.
    await window.clock.setFixedTime(new Date('2026-12-22T12:00:00.000Z'));
    await openPrintTest(app, window, join(dir, 'out.pdf'));
    await window.getByTestId('print').click();
    const preview = window.getByTestId('print-preview');
    await expect(preview.getByTestId('print-submit')).toBeEnabled();
    await preview.getByTestId('print-sheet').nth(1).click();
    await window.mouse.move(0, 0);
    await expect(preview).toHaveScreenshot('print-dialog.png');
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
    rmSync(cups.bin, { recursive: true, force: true });
  }
});

test('the calibration step, empty, for a printer (U.24g)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-r15-'));
  const cups = fakeCups(ONE_PRINTER);
  const { app, window } = await launch({
    env: { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` },
  });
  try {
    await openPrintTest(app, window, join(dir, 'out.pdf'));
    await window.getByTestId('print').click();
    const preview = window.getByTestId('print-preview');
    await preview.getByTestId('print-calibrate').click();
    const step = preview.getByTestId('calibration');
    await expect(step.getByTestId('calibration-save')).toBeDisabled();
    await window.mouse.move(0, 0);
    await expect(step).toHaveScreenshot('calibration-step.png');
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the seam panel while two hole sets are sewn together (9.6b)', async () => {
  const { app, window } = await launch({
    file: resolve(import.meta.dirname, '../../fixtures/regressions/card-holder-1.6.lcp'),
  });
  try {
    await window.getByTestId('feature-row-pocket-holes').click();
    await window.getByTestId('feature-row-outer-holes').click({ modifiers: ['Shift'] });
    await window.getByTestId('sew-together').click();
    const panel = window.getByTestId('seam-panel');
    const sides = panel.getByTestId('seam-side');
    await expect(sides).toHaveCount(2);
    // The two sets chosen by name, as a maker who started from Sew together would.
    await choose(sides.nth(0).getByTestId('seam-holes'), 'pocket-holes');
    await choose(sides.nth(1).getByTestId('seam-holes'), 'outer-holes');
    await expect(panel.getByTestId('seam-verdict')).toContainText('holes');
    await window.mouse.move(0, 0);
    await expect(panel).toHaveScreenshot('seam-panel.png');
  } finally {
    await closeApp(app);
  }
});

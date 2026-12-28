import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { boardMap } from '../boardMap.js';
import { withApp } from '../launchApp.js';
import { labelledField } from '../propertyFields.js';
import { DENSITY, writePicture } from './picture.js';

/**
 * The README's scenes, taken from the real app by `pnpm docs:media` beside the
 * demo (`readme.spec.ts`), of the templates that ship with it:
 *
 * - `hero.png`, the knife sheath on the board, whole window;
 * - `templates.png`, the start screen's template cards;
 * - `stitching.png`, `problems.png`, `seams.png` and `paper.png`, a close-up
 *   for each of *What it does for you*.
 *
 * Not a test of anything, but each waits for the words its caption promises.
 */

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = resolve(ROOT, 'docs/images');

/** Every close-up is this shape, so that they sit in a grid: the board's width beside every panel. */
const CLOSE_UP = { width: 640, height: 400 };

/** Runs `run` with the app in the window the README shows, a template's project open. */
const scene = (run: (window: Page) => Promise<void>, project?: string): Promise<void> =>
  withApp(run, {
    size: [1280, 800],
    args: [
      `--force-device-scale-factor=${DENSITY}`,
      ...(project === undefined ? [] : [resolve(ROOT, `fixtures/projects/${project}.lcp`)]),
    ],
    startScreen: true,
  });

const board = async (window: Page) => (await window.getByTestId('editor-canvas').boundingBox())!;

/** Rests the pointer off the board, over nothing with a tooltip, and lets the window settle. */
async function settle(window: Page): Promise<void> {
  const { x, y, width } = await board(window);
  await window.mouse.move(x + width / 2, y - 15);
  await window.waitForTimeout(800);
}

/** Folds the legend to its chip and frames the whole pattern, as a double-click on the ruler does. */
async function frame(window: Page): Promise<void> {
  const legend = window.getByTestId('canvas-legend-toggle');
  await legend.click();
  await expect(legend).toHaveAttribute('aria-expanded', 'false');
  const { x, y, height } = await board(window);
  await window.mouse.dblclick(x + 12, y + height / 2);
  await settle(window);
}

/** Drags the board by its middle, as a hand would, from one window point to another. */
async function pan(
  window: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await window.mouse.move(from.x, from.y);
  await window.mouse.down({ button: 'middle' });
  await window.mouse.move(to.x, to.y, { steps: 8 });
  await window.mouse.up({ button: 'middle' });
}

const selectFeature = (window: Page, part: string, feature: string): Promise<void> =>
  window
    .getByTestId('parts-list')
    .locator('[data-testid^="part-section-"]', { hasText: part })
    .locator('[data-testid^="feature-row-"]', { hasText: feature })
    .first()
    .click();

test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
});

test('the main picture, and stitching round a curve', async () => {
  await scene(async (window) => {
    await expect(window.getByTestId('problems-panel')).toContainText('Nothing to fix');
    await frame(window);
    await writePicture(resolve(OUT, 'hero.png'), [await window.screenshot()]);

    // Close in on the sheath's toe, and bring it to the middle.
    const { x, y, width, height } = await board(window);
    const toe = (await boardMap(window))({ x: 0, y: 34 });
    await window.mouse.move(toe.x, toe.y);
    await window.mouse.wheel(0, -520);
    await pan(window, toe, { x: x + width / 2, y: y + height / 2 });
    await settle(window);
    const clip = { x, y: y + (height - CLOSE_UP.height) / 2, ...CLOSE_UP };
    await writePicture(resolve(OUT, 'stitching.png'), [await window.screenshot({ clip })]);
  }, 'sheath');
});

test('a problem named before the leather is cut', async () => {
  await scene(async (window) => {
    await frame(window);
    await selectFeature(window, 'Outer', 'Stitch line');
    const margin = labelledField(window, 'Edge margin');
    await margin.fill('1');
    await margin.press('Enter');
    await window.getByTestId('problems-toggle').click();
    const problems = window.getByTestId('problems-panel');
    await expect(problems).toContainText('the leather may tear out');
    const drawer = (await problems.boundingBox())!;
    // The marked holes come down to sit just above the list.
    const { x, y } = (await boardMap(window))({ x: 50, y: 0 });
    await pan(window, { x, y }, { x, y: drawer.y - 14 });
    await settle(window);
    const clip = { x: drawer.x, y: drawer.y + drawer.height - CLOSE_UP.height, ...CLOSE_UP };
    await writePicture(resolve(OUT, 'problems.png'), [await window.screenshot({ clip })]);
  }, 'card-holder');
});

test('two pieces sewn hole to hole', async () => {
  await scene(async (window) => {
    await frame(window);
    await selectFeature(window, 'Pocket', 'Stitch holes');
    const sewn = window.getByTestId('selection-bar-seam').first();
    await expect(sewn).toContainText('12 = 12 holes · drift 0 mm');
    await settle(window);
    const clip = {
      x: (await board(window)).x,
      y: (await sewn.boundingBox())!.y - 90,
      ...CLOSE_UP,
    };
    await writePicture(resolve(OUT, 'seams.png'), [await window.screenshot({ clip })]);
  }, 'card-holder');
});

test('the paper, before it is printed', async () => {
  await scene(async (window) => {
    await window.getByTestId('view-sheets').click();
    await expect(window.getByTestId('sheets-summary')).not.toBeEmpty();
    await settle(window);
    const { x, y, width, height } = await board(window);
    const tall = (width * CLOSE_UP.height) / CLOSE_UP.width;
    const clip = { x, y: y + (height - tall) / 2, width, height: tall };
    await writePicture(resolve(OUT, 'paper.png'), [await window.screenshot({ clip })]);
  }, 'long-wallet');
});

test('the templates', async () => {
  await scene(async (window) => {
    const cards = window.locator('[data-testid^="start-card-"]');
    await expect(cards).toHaveCount(8);
    const shots: Buffer[] = [];
    for (const card of await cards.all()) shots.push(await card.screenshot());
    await writePicture(resolve(OUT, 'templates.png'), shots, 4);
  });
});

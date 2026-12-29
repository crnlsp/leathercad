import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { boardMap } from './boardMap.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp } from './launchApp.js';

/**
 * 9.3a: a hole knows its hardware. The key fob's 4 mm rivet hole, at (14, 13)
 * and mirrored across the fold, is made a *Line 24 snap*, 14.3 mm across:
 * named and drawn as wide as it is, on both layers, and the same once saved
 * and opened again.
 */

const SIZE = [1440, 1000] as const;
const FOB = resolve(import.meta.dirname, '../fixtures/projects/key-fob.lcp');

const panelOf = (window: Page) => window.getByTestId('property-panel');
const widthOf = (window: Page) =>
  panelOf(window)
    .locator('label', { hasText: /^Widest part/ })
    .locator('input');

/** The board's pixels in a square round the hole, `reachMm` each way, as they are now. */
async function pixelsRound(window: Page, reachMm: number) {
  const map = await boardMap(window);
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  // Off the board, so no hover or crosshair is in either picture.
  await window.getByTestId('status-bar').hover();
  const low = map({ x: 14 - reachMm, y: 13 + reachMm });
  const high = map({ x: 14 + reachMm, y: 13 - reachMm });
  const cssPxPerMm = (high.x - low.x) / (2 * reachMm);
  const pixels = await window.getByTestId('editor-canvas').evaluate(
    (element, area) => {
      const canvas = element as HTMLCanvasElement;
      const ratio = canvas.width / canvas.getBoundingClientRect().width;
      const [x, y, w, h] = area.map((value) => Math.round(value * ratio)) as [
        number,
        number,
        number,
        number,
      ];
      return { w, ratio, data: [...canvas.getContext('2d')!.getImageData(x, y, w, h).data] };
    },
    [low.x - box.x, low.y - box.y, high.x - low.x, high.y - low.y],
  );
  return { ...pixels, pxPerMm: cssPxPerMm * pixels.ratio };
}

/** How far across what differs between two pictures of the hole is, in millimetres. */
function widthOfChange(
  a: Awaited<ReturnType<typeof pixelsRound>>,
  b: Awaited<ReturnType<typeof pixelsRound>>,
): number {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < a.data.length; i += 4) {
    if ([0, 1, 2].every((k) => Math.abs(a.data[i + k]! - b.data[i + k]!) < 24)) continue;
    const column = (i / 4) % a.w;
    min = Math.min(min, column);
    max = Math.max(max, column);
  }
  // The line is a pixel wide, about the circle: its middle is what measures.
  return (max - min) / a.pxPerMm;
}

test('a rivet hole becomes a Line 24 snap, 14.3 mm across, and reopens the same (9.3a)', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-9.3a-')), 'Key fob.lcp');
  copyFileSync(FOB, file);
  const before = readFileSync(file);

  const first = await openApp({ args: [file], size: SIZE });
  try {
    const { window } = first;
    const panel = panelOf(window);
    const original = window.getByTestId('feature-row-strap-rivet-a');
    const mirrored = window.getByTestId('feature-row-strap-rivet-b');
    await original.click();
    // As shipped it says a rivet (9.40): taken off, to say one from nothing.
    await panel.getByTestId('remove-fastener').click();
    await expect(original).toContainText('Rivet 4 mm');

    // The first half waits for the other, and says so; nothing is kept yet.
    await panel.getByTestId('fastener-name').fill('Line 24 snap');
    await panel.getByTestId('fastener-name').press('Enter');
    await expect(panel.getByTestId('fastener-waiting')).toContainText('Kept once it has a width');
    await expect(original).toContainText('Rivet 4 mm');

    // Narrower than its hole: Enter says why, and offers the hole's width.
    await widthOf(window).fill('3');
    await widthOf(window).press('Enter');
    await expect(panel).toContainText('The hole is 4 mm, and hardware is at least as wide.');
    await widthOf(window).fill('14.3');
    await widthOf(window).press('Enter');
    await expect(widthOf(window)).toHaveValue('14.3');
    await expect(original).toContainText('Line 24 snap');
    await expect(mirrored).toContainText('Line 24 snap mirrored');
    await expect(panel.getByTestId('fastener-note')).toContainText('never printed or cut');
    await expectNoViolations(window, 'a hole’s hardware in Properties');

    // The hole cannot outgrow it.
    const diameter = panel.locator('label', { hasText: /^Diameter/ }).locator('input');
    await diameter.fill('15');
    await diameter.press('Enter');
    await expect(panel).toContainText('Line 24 snap is 14.3 mm, and its hole is no wider.');
    await diameter.press('Escape');
    await expect(diameter).toHaveValue('4');

    // Drawn 14.3 mm across, whatever the zoom: what undoing it takes off the board.
    await window.getByTestId('tool-select').click();
    const zooms: number[] = [];
    for (const zoomIn of [0, 1]) {
      await window.keyboard.press('ControlOrMeta+0');
      if (zoomIn > 0) {
        // Closer, about the hole itself, so that it stays on the board.
        const hole = (await boardMap(window))({ x: 14, y: 13 });
        await window.mouse.move(hole.x, hole.y);
        await window.mouse.wheel(0, -400);
        await expect(window.getByTestId('zoom-level')).not.toHaveText('100 %');
      }
      await original.click();
      const drawn = await pixelsRound(window, 9);
      await window.getByTestId('undo').click();
      await expect(original).toContainText('Rivet 4 mm');
      const plain = await pixelsRound(window, 9);
      await window.getByTestId('redo').click();
      await expect(original).toContainText('Line 24 snap');
      expect(Math.abs(widthOfChange(drawn, plain) - 14.3)).toBeLessThan(2 / drawn.pxPerMm);
      zooms.push(drawn.pxPerMm);
    }
    expect(zooms[1]! / zooms[0]!).toBeGreaterThan(1.5);

    // Its counterpart reads the same, and is changed at the original.
    await mirrored.click();
    await expect(panel.getByTestId('hardware-reading-name')).toContainText('Line 24 snap');
    await expect(panel.getByTestId('hardware-reading-width')).toContainText('14.3 mm');
    await expect(panel.getByTestId('fastener-name')).toHaveCount(0);

    await window.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => readFileSync(file).equals(before)).toBe(false);
  } finally {
    await closeApp(first.app);
  }

  const again = await openApp({ args: [file], size: SIZE });
  try {
    const { window } = again;
    const panel = panelOf(window);
    await window.getByTestId('feature-row-strap-rivet-a').click();
    await expect(panel.getByTestId('fastener-name')).toHaveValue('Line 24 snap');
    await expect(widthOf(window)).toHaveValue('14.3');
    await expect(window.getByTestId('feature-row-strap-rivet-b')).toContainText(
      'Line 24 snap mirrored',
    );

    // Taken off again, the hole is a 4 mm rivet's, as it was. The button goes with it,
    // the focus stays in the panel, and Ctrl+Z at once brings it back.
    const row = window.getByTestId('feature-row-strap-rivet-a');
    const name = panel.getByTestId('fastener-name');
    await panel.getByTestId('remove-fastener').press('Enter');
    await expect(row).toContainText('Rivet 4 mm');
    await expect(name).toHaveValue('');
    await expect(panel.locator(':focus')).toHaveCount(1);
    await window.keyboard.press('ControlOrMeta+z');
    await expect(name).toHaveValue('Line 24 snap');
    await expect(widthOf(window)).toHaveValue('14.3');
    await expect(panel.locator(':focus')).toHaveCount(1);
    await window.keyboard.press('ControlOrMeta+Shift+z');
    await expect(row).toContainText('Rivet 4 mm');
    await window.keyboard.press('Tab');
    await expect(name).toBeFocused();
  } finally {
    await closeApp(again.app);
  }
});

test('a mirrored hole kept without its original still says its hardware, and is changed there', async () => {
  const { app, window } = await openApp({ args: [FOB], size: SIZE });
  try {
    const panel = panelOf(window);
    await window.getByTestId('feature-row-strap-rivet-a').click();
    await panel.getByTestId('fastener-name').fill('Line 24 snap');
    await panel.getByTestId('fastener-name').press('Enter');
    await widthOf(window).fill('14.3');
    await widthOf(window).press('Enter');
    await panel.getByTestId('counted-elsewhere').click();
    await panel.getByTestId('delete-feature').click();
    await window.getByRole('button', { name: 'Keep 1 as it is' }).click();

    const kept = window.getByTestId('feature-row-strap-rivet-b');
    await kept.click();
    await expect(panel.getByTestId('fastener-name')).toHaveValue('Line 24 snap');
    await expect(widthOf(window)).toHaveValue('14.3');
    await expect(panel.getByTestId('counted-elsewhere')).toBeChecked();

    await panel.getByTestId('counted-elsewhere').click();
    await expect(panel.getByTestId('counted-elsewhere')).not.toBeChecked();
    await panel.getByTestId('remove-fastener').click();
    await expect(kept).toContainText('Rivet 4 mm mirrored');
  } finally {
    await closeApp(app);
  }
});

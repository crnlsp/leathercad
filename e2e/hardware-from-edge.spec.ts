import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { boardMap } from './boardMap.js';
import { drawAPanel, expectNoViolations, readPosition, withApp } from './launchApp.js';
import { field, position, type } from './propertyFields.js';
import { choose, expectChosen, openSelect, shownIn } from './select.js';

/**
 * 9.24b: a hole for hardware kept at its distances from an edge. It is where it
 * was when it is asked for, it is still that far in once the piece is widened,
 * and what moves it by hand changes its distances rather than letting it go.
 */

const ROOM = { size: [1440, 1000] } as const;
const SAVED = resolve(import.meta.dirname, '../fixtures/format/v22.lcp');

const panel = (window: Page) => window.getByTestId('property-panel');
const row = (window: Page, name: string) =>
  window.locator('[data-testid^="feature-row-"]').filter({ hasText: name });
const keep = (window: Page) => position(window).getByTestId('keep-from-edge');
const edge = (window: Page) => position(window).getByTestId('edge');
const measuredFrom = (window: Page) => position(window).getByTestId('edge-measured-from');

/** Draws a 100 × 60 piece from the origin, with a rivet hole punched about (80, 25). */
async function aPieceWithARivet(window: Page) {
  await drawAPanel(window, { parts: '1' });
  await row(window, 'Outline').click();
  await panel(window).getByLabel('Width').fill('100');
  await panel(window).getByLabel('Width').press('Enter');
  await panel(window).getByLabel('Height').fill('60');
  await panel(window).getByLabel('Height').press('Enter');
  await type(window, 'Left', '0');
  await type(window, 'Bottom', '0');
  await window.keyboard.press('ControlOrMeta+0');
  const board = await boardMap(window);
  await window.getByTestId('tool-hardware').click();
  const at = board({ x: 80, y: 25 });
  await window.mouse.click(at.x, at.y);
  await expect(row(window, 'Rivet 4 mm')).toHaveCount(1);
  await window.getByTestId('tool-select').click();
  await row(window, 'Rivet 4 mm').click();
  // Punched where it was pressed, to a pixel; put on the millimetre to be read.
  await type(window, 'Left', '78');
  await type(window, 'Bottom', '23');
  return board;
}

async function widen(window: Page, width: string): Promise<void> {
  await row(window, 'Outline').click();
  await panel(window).getByLabel('Width').fill(width);
  await panel(window).getByLabel('Width').press('Enter');
  await row(window, 'Rivet 4 mm').click();
}

type Point = { readonly x: number; readonly y: number };

/**
 * What the board draws round each of these places in the window. Read from a
 * copy: Chromium takes a canvas read twice off the GPU, and every line on it is
 * then drawn a shade otherwise. CI's Macs have a GPU, and its Linux runners none.
 */
function drawnAt(window: Page, places: readonly Point[]): Promise<string[]> {
  return window.getByTestId('editor-canvas').evaluate((element, places) => {
    const canvas = element as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    const ratio = canvas.width / box.width;
    const [reach, across] = [4, 8].map((px) => Math.round(px * ratio)) as [number, number];
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = [canvas.width, canvas.height];
    const context = copy.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(canvas, 0, 0);
    return places.map(({ x, y }) =>
      context
        .getImageData(
          Math.round((x - box.x) * ratio) - reach,
          Math.round((y - box.y) * ratio) - reach,
          across,
          across,
        )
        .data.join(),
    );
  }, places);
}

test('a rivet kept from an edge stays that far in when the piece is widened (9.24b)', async () => {
  await withApp(async (window) => {
    const board = await aPieceWithARivet(window);

    await keep(window).click();
    // It is where it was, and says how far that is from the edge nearest it.
    await expect(field(window, 'Left')).toHaveValue('78');
    await expect(field(window, 'Bottom')).toHaveValue('23');
    await expect(shownIn(edge(window))).toHaveText('Right');
    await expect(field(window, 'From the edge')).toHaveValue('20');
    await expect(field(window, 'From the middle')).toHaveValue('−5');
    await expectNoViolations(window, 'a hole kept from an edge in Properties');

    await widen(window, '130');
    await expect(field(window, 'Left')).toHaveValue('108');
    await expect(field(window, 'From the edge')).toHaveValue('20');
    await window.screenshot({ path: test.info().outputPath('kept-from-the-edge.png') });

    // One step takes the width back and the hole with it; the next, the edge.
    await window.getByTestId('undo').click();
    await row(window, 'Rivet 4 mm').click();
    await expect(field(window, 'Left')).toHaveValue('78');
    await window.getByTestId('undo').click();
    await expect(keep(window)).toHaveText('Keep from an edge');
    await expect(edge(window)).toHaveCount(0);
    await expect(field(window, 'Left')).toHaveValue('78');
    await window.getByTestId('redo').click();
    await expect(keep(window)).toHaveText('Place freely');

    // Dragged, it goes as far as the pointer and is kept from there.
    const [from, to] = [board({ x: 82, y: 25 }), board({ x: 72, y: 35 })];
    await window.mouse.move(from.x, from.y);
    await window.mouse.down();
    await window.keyboard.down('Control');
    await window.mouse.move(to.x, to.y, { steps: 8 });
    await expect(window.getByTestId('move-clearance')).toContainText('from the edge');
    await window.mouse.up();
    await window.keyboard.up('Control');
    const left = await readPosition(window, 'Left');
    expect(Math.abs(left - 68)).toBeLessThan(0.6);
    const inset = Number(await field(window, 'From the edge').inputValue());
    expect(inset).toBeCloseTo(100 - (left + 2), 1);

    await keep(window).click();
    await expect(keep(window)).toHaveText('Keep from an edge');
    expect(await readPosition(window, 'Left')).toBe(left);
    await widen(window, '150');
    expect(await readPosition(window, 'Left')).toBe(left);
  }, ROOM);
});

test('what it is measured from is chosen without moving it, the edge lit on the board (9.24b)', async () => {
  await withApp(async (window) => {
    const board = await aPieceWithARivet(window);
    await keep(window).click();
    const canvas = window.getByTestId('editor-canvas');
    /** The edges drawn otherwise than before one was asked about, at the middle of each. */
    const sides = {
      Right: board({ x: 100, y: 30 }),
      Top: board({ x: 40, y: 60 }),
      Left: board({ x: 0, y: 30 }),
      Bottom: board({ x: 40, y: 0 }),
    };
    const unlit = await drawnAt(window, Object.values(sides));
    const lit = async () => {
      const now = await drawnAt(window, Object.values(sides));
      return Object.keys(sides).filter((_, i) => now[i] !== unlit[i]);
    };

    const list = await openSelect(edge(window));
    await expect(list.getByRole('option')).toHaveText(['Right', 'Top', 'Left', 'Bottom']);
    await list.getByRole('option', { name: 'Bottom' }).hover();
    await expect.poll(lit).toEqual(['Bottom']);
    await window.screenshot({ path: test.info().outputPath('edge-lit.png') });
    await list.getByRole('option', { name: 'Bottom' }).click();
    await expect(field(window, 'From the edge')).toHaveValue('25');
    await expect(field(window, 'From the middle')).toHaveValue('30');

    // Undo takes the edge back under the field, and the light goes with it.
    await expect.poll(lit).toEqual(['Bottom']);
    await window.keyboard.press('ControlOrMeta+z');
    await expect(shownIn(edge(window))).toHaveText('Right');
    await expect(edge(window)).toBeFocused();
    await expect.poll(lit).toEqual(['Right']);
    await window.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(lit).toEqual(['Bottom']);

    await choose(measuredFrom(window), { label: 'Right' });
    await expect(field(window, 'From the side')).toHaveValue('20');
    await expect(field(window, 'From the middle')).toHaveCount(0);
    await expect(field(window, 'Left')).toHaveValue('78');
    await expect(field(window, 'Bottom')).toHaveValue('23');

    // The neighbour's own distance lights the neighbour, and leaving puts it out.
    await field(window, 'From the side').focus();
    await expect.poll(lit).toEqual(['Right']);
    await type(window, 'From the side', '15');
    await expect(field(window, 'Left')).toHaveValue('83');
    await canvas.focus();
    await expect.poll(lit).toEqual([]);
  }, ROOM);
});

test('an edge at an angle is called by its corners, and a round piece says it has none (9.24b)', async () => {
  await withApp(async (window) => {
    await aPieceWithARivet(window);
    await keep(window).click();
    await row(window, 'Outline').click();
    await panel(window).getByLabel('Turn').fill('30');
    await panel(window).getByLabel('Turn').press('Enter');
    await row(window, 'Rivet 4 mm').click();
    await expect(field(window, 'From the edge')).toHaveValue('20');
    await expect(shownIn(edge(window))).toHaveText('Corners 1–2');
    const left = await field(window, 'Left').inputValue();
    await choose(edge(window), { label: 'Corners 2–3' });
    await expect(field(window, 'From the edge')).toHaveValue('35');
    await expect(field(window, 'Left')).toHaveValue(left);
    await window.screenshot({ path: test.info().outputPath('by-corners.png') });

    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    await window.getByTestId('tool-circle').click();
    await window.mouse.move(box.x + 640, box.y + 640);
    await window.mouse.down();
    await window.mouse.move(box.x + 720, box.y + 640, { steps: 4 });
    await window.mouse.up();
    await window.getByTestId('tool-hardware').click();
    await window.mouse.click(box.x + 660, box.y + 660);
    await window.getByTestId('tool-select').click();
    await row(window, 'Rivet 4 mm').last().click();
    await expect(keep(window)).toHaveAttribute('aria-disabled', 'true');
    await keep(window).hover();
    await expect(window.getByRole('tooltip')).toContainText('No edge shown here is straight');
    await window.screenshot({ path: test.info().outputPath('round.png') });
  }, ROOM);
});

test('a hole is kept from an edge and moved by the keyboard alone (9.24b)', async () => {
  await withApp(async (window) => {
    await aPieceWithARivet(window);
    const { keyboard } = window;

    // The button keeps the focus, so a second press takes the first back.
    await keep(window).focus();
    await keyboard.press('Enter');
    await expect(keep(window)).toHaveText('Place freely');
    await expect(keep(window)).toBeFocused();
    await keyboard.press('Enter');
    await expect(keep(window)).toHaveText('Keep from an edge');
    await keyboard.press('Enter');

    await edge(window).focus();
    await keyboard.press('ArrowDown');
    await keyboard.press('ArrowDown');
    await keyboard.press('Enter');
    await expectChosen(edge(window), '1');
    await expect(edge(window)).toBeFocused();
    await expect(field(window, 'From the edge')).toHaveValue('35');
    await keyboard.press('Tab');
    await expect(field(window, 'From the edge')).toBeFocused();
    await keyboard.insertText('12');
    await keyboard.press('Enter');
    await expect(field(window, 'Bottom')).toHaveValue('46');

    // An arrow moves it a step, and its distances with it.
    await window.getByTestId('editor-canvas').focus();
    await keyboard.press('ArrowUp');
    await expect(field(window, 'From the edge')).toHaveValue('11');
    await expect(keep(window)).toHaveText('Place freely');
    await expect(window.getByTestId('move-announcer')).toContainText('mm from the edge');
  }, ROOM);
});

test('a saved hole says its edge and its distances, and is moved from there (9.24b)', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-9.24b-')), 'Flap.lcp');
  copyFileSync(SAVED, file);
  await withApp(
    async (window) => {
      // 10 mm under the top edge and 15 mm in from the left one.
      await window.getByTestId('feature-row-flap-corner-snap').click();
      await expect(shownIn(edge(window))).toHaveText('Top');
      await expect(shownIn(measuredFrom(window))).toHaveText('Left');
      await expect(field(window, 'From the edge')).toHaveValue('10');
      await expect(field(window, 'From the side')).toHaveValue('15');
      await expect(panel(window).getByLabel('Diameter')).toHaveValue('4');
      await expect(field(window, 'Left')).toHaveValue('13');

      // One of a window's edges is named for the window's own side of it.
      await window.getByTestId('feature-row-flap-rivet').click();
      await expect(shownIn(edge(window))).toHaveText('Right');
      await expect(field(window, 'From the edge')).toHaveValue('6');
      const left = await field(window, 'Left').inputValue();
      await choose(measuredFrom(window), { label: 'Top' });
      await expect(field(window, 'From the side')).toHaveValue('14');
      await expect(field(window, 'Left')).toHaveValue(left);
      await window.screenshot({ path: test.info().outputPath('saved-hole.png') });
      await window.getByTestId('undo').click();
      await expect(field(window, 'From the middle')).toHaveValue('−4');
    },
    { ...ROOM, args: [file] },
  );
});

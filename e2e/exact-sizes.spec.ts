import { expect, test } from '@playwright/test';
import { readNumber, readoutAt } from './cursorReadout.js';
import { placeAt, positionField, withApp } from './launchApp.js';
import { expectFeatures, expectSelected, expectNothingSelected } from './counts.js';
import { stitchedPanel } from './stitchedPanel.js';

/** Sizes typed in Properties, and read back from the drawing. */

test('draw roughly, then type exact millimetres', async () => {
  // The reason to build this rather than use a vector editor: a panel is
  // 105 mm because it was typed, not because it was dragged carefully.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    expect(box).not.toBeNull();

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 270, { steps: 5 });
    await window.mouse.up();

    const panel = window.getByTestId('property-panel');
    await expect(panel).toBeVisible();

    const setField = async (label: string, value: string): Promise<void> => {
      const input = panel.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');
      await input.fill(value);
      await input.press('Enter');
    };

    await placeAt(window, 'Left', 0);
    await placeAt(window, 'Bottom', 0);
    await setField('Width', '105');
    await setField('Height', '75');
    for (const corner of [
      'Top-left corner radius',
      'Top-right corner radius',
      'Bottom-left corner radius',
      'Bottom-right corner radius',
    ])
      await setField(corner, '8');

    // 2(105-16) + 2(75-16) + 2·pi·8 = 346.2655, computed by the geometry
    // engine rather than by the panel.
    await expect(panel.locator('.readout').first()).toContainText('346.27 mm');
    await expect(panel.locator('.readout').nth(1)).toContainText('78.20 cm²');

    // Typing is undoable like anything else.
    await window.getByTestId('undo').click();
    await expect(panel.locator('.readout').first()).not.toContainText('346.27 mm');
  });
});

test('a negative reads with a true minus, and can be typed with either', async () => {
  // F.0. U+2212 is as wide as a digit, so a column of signed numbers lines up;
  // the hyphen is narrower and does not. What is typed is a keyboard's hyphen,
  // or the minus copied from the panel itself — both have to be read back.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 270, { steps: 5 });
    await window.mouse.up();

    const x = positionField(window, 'Left');
    await x.fill('-12.5');
    await x.press('Enter');
    await expect(x).toHaveValue('−12.5');

    await x.fill('−7');
    await x.press('Enter');
    await expect(x).toHaveValue('−7');
  });
});

test('the parts list selects what the canvas cannot reach', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 320, box!.y + 250, { steps: 4 });
    await window.mouse.up();

    await expect(window.getByTestId('parts-list')).toContainText('Panel');

    await window.getByTestId('tool-select').click();
    await window.getByTestId('editor-canvas').click({ position: { x: 600, y: 450 } });
    await expectNothingSelected(window);

    await window
      .getByTestId('parts-list')
      .getByRole('treeitem', { name: /Outline/ })
      .click();
    await expectSelected(window, '1', 'pieces');
  });
});

test('the panel measures what a feature has, and reads a dimension (F.1)', async () => {
  // A line has a length and no area; a hole set's numbers are its count and
  // spacing; a dimension's value is in the panel as well as on the drawing.
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);
    await expect(panel.getByText('Perimeter')).toBeVisible();
    await expect(panel.getByText('Area')).toBeVisible();

    await window.getByTestId('parts-list').getByText('Stitch line').click();
    await expect(panel.getByText('Length')).toBeVisible();
    await expect(panel.getByText('Area')).toHaveCount(0);

    await window.getByTestId('parts-list').getByText('Stitch holes').click();
    await expect(panel.getByTestId('hole-count')).toBeVisible();
    await expect(panel.getByText('Measured')).toHaveCount(0);

    // Type the outline to a known size, then dimension its right-hand edge.
    await window.getByTestId('parts-list').getByText('Outline').click();
    await placeAt(window, 'Left', 0);
    await placeAt(window, 'Bottom', 0);
    for (const [label, value] of [
      ['Width', '105'],
      ['Height', '75'],
    ] as const) {
      const input = panel.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');
      await input.fill(value);
      await input.press('Enter');
    }
    await window.getByTestId('tool-measure').click();
    const canvas = (await window.getByTestId('editor-canvas').boundingBox())!;
    // Where the typed millimetres land on screen, read from the app itself.
    // Probed in the canvas's empty top-left: near geometry the readout snaps
    // to it, and a snapped probe gives a wrong view.
    const px = async (xMm: number, yMm: number): Promise<[number, number]> => {
      const a = (await readoutAt(window, canvas.x + 40, canvas.y + 40)).split(',').map(readNumber);
      const b = (await readoutAt(window, canvas.x + 140, canvas.y + 140))
        .split(',')
        .map(readNumber);
      const perPx = (b[0]! - a[0]!) / 100;
      return [canvas.x + 40 + (xMm - a[0]!) / perPx, canvas.y + 40 - (yMm - a[1]!) / perPx];
    };
    await window.mouse.click(...(await px(105, 0)));
    await window.mouse.click(...(await px(105, 75)));
    await expectFeatures(window, '4');

    // At the dimension's own precision, one decimal by default — the same
    // characters the drawing shows.
    await expect(panel.getByTestId('dimension-value')).toHaveText('75.0 mm');
    await expect(panel).toContainText('Measures');

    // Read, not stored: retype the outline and the panel follows the drawing.
    await window.getByTestId('tool-select').click();
    await window.getByTestId('parts-list').getByText('Outline').click();
    const height = panel.locator('label', { hasText: /^Height/ }).locator('input');
    await height.fill('80');
    await height.press('Enter');
    await window.getByTestId('parts-list').getByText('Dimension').click();
    await expect(panel.getByTestId('dimension-value')).toHaveText('80.0 mm');
  });
});

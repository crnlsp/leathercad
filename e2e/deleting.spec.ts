import { expect, test } from '@playwright/test';
import { withApp } from './launchApp.js';
import { expectFeatures, expectPieces, expectSelected } from './counts.js';
import { stitchedPanel } from './stitchedPanel.js';

/** Deleting and locking what other features follow (ADR 0009). */

test('deleting an outline asks what to do with what follows it', async () => {
  // ADR 0009: never a silent cascade. The dialog names the dependents, and the
  // document does not change until a choice is made.
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);
    await panel.getByTestId('delete-feature').click();

    const dialog = window.getByTestId('delete-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Stitch line');
    await expect(dialog).toContainText('Stitch holes');
    // What happens to each, in a maker's words (U.35): the stitch line can be
    // kept, and its holes stay with it.
    await expect(dialog).toContainText('will be deleted, unless you keep it as it is');
    await expect(dialog).toContainText('will be deleted, unless you keep what it follows');
    await expect(dialog.getByTestId('delete-freeze')).toHaveText('Keep 1 as it is');
    await expectFeatures(window, '3');

    await dialog.getByTestId('delete-all').click();
    await expect(dialog).toHaveCount(0);

    // All three go in one step; the part stays, empty, until removed on purpose.
    await expectFeatures(window, '0');
    await expectPieces(window, '1');
    await window.getByTestId('undo').click();
    await expectFeatures(window, '3');
  });
});

test('keeping a stitch line frozen leaves it in place, still carrying its holes', async () => {
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);
    await panel.getByTestId('delete-feature').click();
    await window.getByTestId('delete-dialog').getByTestId('delete-freeze').click();

    // The outline goes; the stitch line stays as drawn geometry, and its holes
    // still follow it.
    await expectFeatures(window, '2');
    await window.getByTestId('parts-list').getByText('Stitch line').click();
    await expect(panel.getByTestId('frozen-note')).toContainText('Kept from Outline');

    await window.getByTestId('undo').click();
    await expectFeatures(window, '3');
  });
});

test('an emptied part stays until it is removed on purpose', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 250);
    await window.mouse.down();
    await window.mouse.move(box!.x + 450, box!.y + 400, { steps: 5 });
    await window.mouse.up();

    // Nothing depends on a lone outline, so it goes at once — but its part stays.
    await window.getByTestId('property-panel').getByTestId('delete-feature').click();
    await expectFeatures(window, '0');
    await expectPieces(window, '1');
    await expect(window.getByTestId('parts-list')).toContainText('Empty');

    await window.getByTestId('remove-empty-part').click();
    await expectPieces(window, '0');
  });
});

test('the parts panel shows what follows what, and locks it down', async () => {
  // Slice 4.3b. The tree is where the reference graph becomes visible, and the
  // lock is what `locked` should have meant all along (D8).
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 600, box!.y + 450, { steps: 5 });
    await window.mouse.up();

    await window.getByTestId('add-stitch-line').click();
    await window.getByTestId('add-stitch-holes').click();
    await expectFeatures(window, '3');

    // Outline ▸ Stitch line ▸ Holes, each nested a step further in.
    const panel = window.getByTestId('parts-list');
    const rows = panel.locator('.feature-row');
    await expect(rows).toHaveCount(3);
    // A tree's levels (U.8): the piece is 1.
    const levels = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('aria-level')));
    expect(levels).toEqual(['2', '3', '4']);

    // Lock the outline. It is still selectable here — the panel is the only
    // way back, because a locked feature is out of hit-testing.
    const outline = panel.locator('[data-testid^="feature-locked-"]').first();
    await outline.click();
    // Named for what pressing it would do (U8): locked, it offers Unlock.
    await expect(outline).toHaveAccessibleName('Unlock');

    await panel.locator('[data-testid^="feature-row-"]').first().click();
    await expectSelected(window, '1', 'pieces');

    // Deleting it is not merely refused: the button says why, rather than
    // opening a dialog about a delete that was never going to happen.
    const remove = window.getByTestId('property-panel').getByTestId('delete-feature');
    await expect(remove).toBeDisabled();
    await expect(window.getByTestId('delete-feature-reason')).toContainText(/locked/i);

    // Unlock, and it deletes as it always did.
    await outline.click();
    await expect(outline).toHaveAccessibleName('Lock');
    await expect(remove).toBeEnabled();
  });
});

test('a dimension is listed when what it measures is deleted, and cannot be frozen', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const panel = window.getByTestId('property-panel');

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 300, box!.y + 250);
    await window.mouse.down();
    await window.mouse.move(box!.x + 600, box!.y + 400, { steps: 5 });
    await window.mouse.up();

    await window.getByTestId('tool-measure').click();
    const corner = (x: number, y: number): [number, number] => [box!.x + x, box!.y + y];

    await window.mouse.click(...corner(600, 250));
    await window.mouse.click(...corner(600, 400));
    await expectFeatures(window, '2');

    // Delete the outline: the dimension depends on it, so the dialog asks.
    await window.getByTestId('tool-select').click();
    await window.getByTestId('parts-list').locator('[data-testid^="feature-row-"]').first().click();
    await panel.getByTestId('delete-feature').click();

    const dialog = window.getByTestId('delete-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Dimension');
    // A dimension has no drawn form to keep, so freezing is offered but
    // disabled — nothing to freeze, and the button says so.
    await expect(dialog.getByTestId('delete-freeze')).toBeDisabled();
    await expect(dialog.getByTestId('delete-freeze')).toContainText('0');

    await dialog.getByTestId('delete-all').click();
    await expectFeatures(window, '0');
  });
});

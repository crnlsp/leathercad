import { expect, test, type ElectronApplication } from '@playwright/test';
import { readNumber, readoutAt } from './cursorReadout.js';
import { withApp } from './launchApp.js';
import { expectSelected } from './counts.js';
import { openProblems, stitchedPanel } from './stitchedPanel.js';

/** A problem listed, gone to and fixed. */

test('an inset too deep for its outline is listed, selectable and fixable', async () => {
  // Slice 4.12a. One diagnostic list behind every surface: the panel, the
  // status count and the property panel all show the same problem, and the
  // feature that follows the broken one is reported once, as a consequence.
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);
    await window.getByTestId('parts-list').getByText('Stitch line').click();

    const inset = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
    await inset.fill('60');
    await inset.press('Enter');

    const problems = window.getByTestId('problems-panel');
    // Collapsed, the handle already says how many and how bad.
    await expect(problems).toContainText('2 errors');
    await openProblems(window);
    const rows = problems.getByTestId('problem-row');
    await expect(rows).toHaveCount(2);

    // The root says what is wrong; the holes say only that what they follow
    // failed, rather than repeating the inset's reason (E3).
    await expect(rows.first()).toHaveAttribute('data-code', 'OFFSET_COLLAPSED');
    await expect(rows.first()).toContainText('60 mm margin is too deep');
    await expect(rows.nth(1)).toHaveAttribute('data-code', 'SOURCE_FAILED');
    await expect(rows.nth(1)).toContainText('Stitch line, which this follows, couldn’t be built');
    await expect(window.getByTestId('print-problems')).toHaveText('2');

    // Clicking a problem selects what it is about, and the property panel
    // shows the same sentence from the same list.
    await window.getByTestId('parts-list').getByText('Outline').click();
    await rows.first().click();
    await expectSelected(window, '1', 'features');
    await expect(panel.getByTestId('feature-problems')).toContainText('too deep for this edge');

    // Fixing the cause clears it everywhere.
    await inset.fill('3.5');
    await inset.press('Enter');
    await expect(rows).toHaveCount(0);
    await expect(problems).toContainText('Nothing to fix');
    await expect(window.getByTestId('print-problems')).toHaveAttribute('data-state', 'clear');
  });
});

/**
 * How many millimetres one screen pixel covers, read off the cursor readout.
 *
 * A ratio rather than a position, deliberately: framing a problem moves the
 * view, and the question is only whether it zoomed. Two readings a known
 * number of pixels apart cancel the position out, and what is left is the
 * zoom.
 */
async function mmPerPx(
  window: Awaited<ReturnType<ElectronApplication['firstWindow']>>,
): Promise<number> {
  // The host is the visible clipping area. Immediately after the drawer
  // opens, the canvas can still have its pre-resize backing dimensions;
  // sampling their centre can land on the legend instead of the board.
  const box = await window.getByTestId('editor-canvas').locator('..').boundingBox();
  if (box === null) throw new Error('The board is not visible');

  const readAt = async (offsetPx: number): Promise<number> => {
    const text = await readoutAt(window, box.x + offsetPx, box.y + box.height / 2);
    return readNumber(text.split(',')[0]!);
  };

  const near = await readAt(100);
  const far = await readAt(300);
  return (far - near) / 200;
}

test('clicking a problem takes you to it, and the badges clear when it is fixed', async () => {
  // Slice 4.12. Select the subject, frame the evidence: the stitch line that
  // failed is what gets selected, while the view goes to the outline it was
  // being built from — which is both the only geometry that exists and the
  // thing that has to be edited to fix it.
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);
    await window.getByTestId('parts-list').getByText('Stitch line').click();

    const inset = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
    await inset.fill('60');
    await inset.press('Enter');

    // Counted where the trouble is, and coloured by the worst of it. The part
    // row carries both of its features' problems; each feature carries its own.
    const problems = window.getByTestId('problems-panel');
    await expect(problems.getByTestId('count-badge')).toHaveText('2');
    await expect(problems.getByTestId('count-badge')).toHaveAttribute('data-severity', 'error');

    const parts = window.getByTestId('parts-list');
    await expect(parts.getByTestId('count-badge').first()).toHaveText('2');

    await openProblems(window);
    const before = await mmPerPx(window);

    await window.getByTestId('parts-list').getByText('Outline').click();
    await problems.getByTestId('problem-row').first().click();

    // The stitch line is selected, not the outline being shown.
    await expect(panel).toContainText('Stitch line');
    // And the view has moved in: a 105 x 75 outline framed in a window that
    // was showing the whole sheet is a plain, checkable change of zoom.
    expect(await mmPerPx(window)).toBeLessThan(before);

    await window.getByTestId('parts-list').getByText('Stitch line').click();
    await inset.fill('3.5');
    await inset.press('Enter');

    // Nothing wrong, nothing shown: a badge reading zero is chrome.
    await expect(window.getByTestId('count-badge')).toHaveCount(0);
  });
});

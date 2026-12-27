import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { drawAPanel, launchApp, openSample, withApp, expectNoViolations } from './launchApp.js';
import { resizeWindow } from './windowSize.js';
import { shownIn } from './select.js';
import { openMirror } from './propertyFields.js';

/**
 * U.6, R-05: Properties in the order of the work. A hole set reads what it
 * follows, then iron, pitch, fit and corners, then what they came out as and
 * whether the spacing is the iron's pitch, then what can be done to it; Delete
 * waits alone at the foot, in view however far the rest scrolls. With nothing
 * selected it says what the job is.
 */

const withSample = (
  size: readonly [number, number],
  run: (window: Page, app: ElectronApplication) => Promise<void>,
): Promise<void> =>
  withApp(async (window, app) => {
    // Opened first: below 900 px the empty Parts panel that offers it folds.
    await openSample(window);
    await resizeWindow(app, window, size[0], size[1]);
    await run(window, app);
  });

const top = async (window: Page, testId: string): Promise<number> =>
  (await window.getByTestId('property-panel').getByTestId(testId).boundingBox())!.y;

test('a hole set reads in the order of the work, and says how its spacing came out (R-05)', async () => {
  await withSample([1440, 900], async (window) => {
    await window.getByTestId('feature-row-outer-holes').click();
    const panel = window.getByTestId('property-panel');

    // Under its name: what it follows, and where that is changed.
    await expect(shownIn(panel.getByTestId('follows'))).toHaveText('Outer › Stitch line');

    // Its name · follows · iron, pitch, hole shape, fit, corners · holes,
    // spacing, runs · mirror, flip · Delete.
    const order = [
      'feature-name',
      'follows',
      'iron-preset',
      'tooth-toggle',
      'hole-mode',
      'corner-policy',
      'hole-count',
      'achieved-spacing',
      'mirror',
      'flip',
      'delete-feature',
    ];
    // Scrolled to its end, so the sticky Delete footer sits where it falls in
    // the panel rather than at the window's foot, over whatever is beneath.
    await panel.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const tops = [];
    for (const id of order) tops.push(await top(window, id));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(panel.getByTestId('hole-count')).toHaveText('146');

    // The sample's outer is 562.57 mm round over 146 gaps: 3.8532 mm, shown
    // as 3.85 under its 3.85 iron — so the line says it matches, as the two
    // numbers above it do, and Problems is silent.
    const line = panel.getByTestId('spacing-line');
    await expect(panel.getByTestId('achieved-spacing')).toHaveText('3.85 mm');
    await expect(line).toHaveText('Spacing matches the pitch');
    await expect(line).toHaveAttribute('data-glyph', 'check');
    await expect(panel.getByTestId('feature-problems')).toHaveCount(0);

    // Where it is, is where its line puts it: there is no place to type, and
    // Flip says what to flip instead (U.6, U.19).
    await expect(panel.getByTestId('position-fields')).toHaveCount(0);
    await expect(panel.getByTestId('flip')).toBeDisabled();
    await expect(panel.getByTestId('flip')).toHaveAccessibleDescription(
      'Follows Outline: move that instead.',
    );
    // Mirror copy in words: where each copy goes.
    await openMirror(window);
    const copy = panel.getByRole('menu', { name: 'Mirror copy' });
    await expect(copy.getByRole('menuitem')).toHaveText([
      'To the right',
      'Below',
      'Across the fold',
    ]);
    for (const item of await copy.getByRole('menuitem').all()) await expect(item).toBeEnabled();
    await window.keyboard.press('Escape');

    // Delete, alone at the foot, with its key.
    const footer = panel.locator('.panel-footer');
    await expect(footer.getByTestId('delete-feature')).toHaveText(/^Delete\s*Del$/);

    // Name and Cut are the piece's: only for its outline (or the piece itself).
    await expect(panel.getByTestId('part-name')).toHaveCount(0);
    await window.getByTestId('feature-row-outer-stitch').click();
    await expect(shownIn(panel.getByTestId('follows'))).toHaveText('Outer › Outline');
    await expect(panel.getByTestId('part-name')).toHaveCount(0);
    await window.getByTestId('feature-row-outer-outline').click();
    // One name at the top, the piece's, with the outline's own under it: that is
    // Parts' to change, so there are never two fields to tell apart.
    await expect(panel.getByRole('textbox', { name: 'Piece', exact: true })).toHaveValue('Outer');
    await expect(panel.getByTestId('property-trail')).toHaveText('Outline');
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
    await window.getByTestId('feature-row-pocket-holes').click();
    await expect(shownIn(panel.getByTestId('follows'))).toHaveText('Card pocket › Stitch line');

    await window.getByTestId('feature-row-outer-holes').click();
    await expectNoViolations(window, 'a hole set in Properties');
  });
});

test('the spacing line says when the spacing is the pitch, and by how much it is not', async () => {
  const app = await launchApp();
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('project-menu')).toBeVisible();
    const panel = window.getByTestId('property-panel');
    const set = async (label: string, value: string): Promise<void> => {
      const input = panel.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');
      await input.fill(value);
      await input.press('Enter');
    };

    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box.x + 150, box.y + 150);
    await window.mouse.down();
    await window.mouse.move(box.x + 330, box.y + 270, { steps: 5 });
    await window.mouse.up();
    // 3.5 mm in from 107 × 47 is a 100 × 40 stitch line: sides of 25 and 10
    // gaps on a 4 mm iron, exactly.
    await set('Width', '107');
    await set('Height', '47');
    await panel.getByTestId('add-stitch-line').click();
    await expect(panel.locator('label', { hasText: /^Edge margin/ }).locator('input')).toHaveValue(
      '3.5',
    );
    await panel.getByTestId('add-stitch-holes').click();
    await set('Pitch', '4');
    const line = panel.getByTestId('spacing-line');
    await expect(line).toHaveText('Spacing matches the pitch');
    await expect(line).toHaveAttribute('data-glyph', 'check');

    // On a 3.85 iron the sides take 26 and 10 gaps: 280 mm over 72, 3.889 mm,
    // 1.01 % wide of the iron — said, and not a warning: Problems is silent.
    await set('Pitch', '3.85');
    await expect(line).toHaveText('Spacing is stretched 1 %');
    await expect(line).toHaveAttribute('data-glyph', 'stretched');
    await expect(panel.getByTestId('feature-problems')).toHaveCount(0);

    // A 100 mm iron on it puts one gap on each side: 280 mm over 4, 70 mm,
    // 30 % short. Problems warns, and the line says it with the same glyph.
    await set('Pitch', '100');
    await expect(line).toHaveText('Spacing is squeezed 30 %');
    await expect(line).toHaveAttribute('data-glyph', 'warning');
    await expect(line.locator('[data-glyph="warning"]')).toBeVisible();
    await expect(panel.getByTestId('feature-problems')).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

test('at 860 × 600 Properties scrolls and Delete stays at its foot (R-05, §5)', async () => {
  await withSample([860, 600], async (window) => {
    await window.getByTestId('toggle-parts').click();
    await window.getByTestId('feature-row-outer-holes').click();
    const toggle = window.getByTestId('toggle-properties');
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();

    const panel = window.getByTestId('property-panel');
    const remove = panel.getByTestId('delete-feature');
    const fits = await panel.evaluate((node) => node.scrollHeight > node.clientHeight);
    expect(fits, 'the hole set is taller than the panel at 600 px').toBe(true);

    const inView = async (): Promise<void> => {
      const button = (await remove.boundingBox())!;
      const frame = (await panel.boundingBox())!;
      expect(button.y).toBeGreaterThanOrEqual(frame.y);
      expect(button.y + button.height).toBeLessThanOrEqual(frame.y + frame.height);
      expect(button.y + button.height).toBeLessThanOrEqual(600);
    };
    await inView();
    const atTop = (await remove.boundingBox())!.y;
    await panel.evaluate((node) => node.scrollTo(0, node.scrollHeight));
    await inView();
    expect((await remove.boundingBox())!.y).toBeCloseTo(atTop, 0);
  });
});

test('"A hole on each corner" fits at 264 px, even while the panel scrolls (R-05)', async () => {
  await withSample([1024, 600], async (window) => {
    await window.getByTestId('feature-row-outer-holes').click();
    // A strip at 1024 (U.5): `]` opens it over the board, at the same 264 px.
    await window.keyboard.press('BracketRight');
    const panel = window.getByTestId('property-panel');
    expect((await panel.boundingBox())!.width).toBe(264);
    expect(await panel.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    const corners = panel.getByTestId('corner-policy');
    await expect(shownIn(corners)).toHaveText('A hole on each corner');
    // The select's own width for its words, against the width it was given.
    const room = await corners.evaluate((select) => {
      const given = select.getBoundingClientRect().width;
      select.style.flex = 'none';
      const needed = select.getBoundingClientRect().width;
      select.style.flex = '';
      return { given, needed };
    });
    expect(room.needed).toBeLessThanOrEqual(room.given);
  });
});

test('with nothing selected, Properties says what the job is (R-05, §7 question 4)', async () => {
  await withSample([1440, 900], async (window) => {
    const totals = window.getByTestId('property-panel').getByTestId('job-totals');
    await expect(totals).toContainText('Bifold wallet');
    await expect(totals.getByTestId('job-sheets')).toHaveText('2 sheets · A4, portrait');
    const summary = window.getByTestId('property-panel').getByTestId('production-summary');
    await expect(summary.getByTestId('production-pieces')).toHaveText('4to cut');
    await expect(summary.getByTestId('production-holes')).toHaveText('250holes');

    // A hidden piece is not printed, so it is not cut from these sheets.
    await window.getByTestId('part-visible-pocket').click();
    await expect(summary.getByTestId('production-pieces')).toHaveText('2to cut');
    await expect(summary.getByTestId('production-holes')).toHaveText('146holes');

    await expectNoViolations(window, 'the job, with nothing selected');
  });
});

test('a piece reads in the same order picked whole or by its outline', async () => {
  await withSample([1440, 900], async (window) => {
    for (const picked of ['part-heading-outer', 'feature-row-outer-outline']) {
      await window.getByTestId(picked).click();
      const order = ['position-fields', 'part-fields', 'change-actions'];
      const tops = await Promise.all(order.map((group) => top(window, group)));
      expect(tops, picked).toEqual([...tops].sort((a, b) => a - b));
    }
  });
});

test('the job is called what its tab is, a second new project included', async () => {
  await withApp(async (window) => {
    await window.getByTestId('new-tab').click();
    await window.getByTestId('tab-new').click();
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('v');
    await window.keyboard.press('Escape');
    await expect(window.locator('.tab-strip [role="tab"][aria-selected="true"]')).toContainText(
      'Untitled 2',
    );
    await expect(window.getByTestId('job-totals').locator('h2')).toHaveText('Untitled 2');
  });
});

test('a tooltip shown over a Parts row is no part of the row, so its name still matches', async () => {
  await withSample([1440, 900], async (window) => {
    const eye = window.getByTestId('part-visible-pocket');
    await eye.hover();
    const tip = window.getByRole('tooltip');
    await expect(tip).toBeVisible();
    await expectNoViolations(window, 'a tooltip shown over a Parts row');
  });
});

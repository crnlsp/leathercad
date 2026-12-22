import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

import { loadProject } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { expectPieces } from './counts.js';
import { expectNoViolations, openApp } from './launchApp.js';
import { fromProjectMenu } from './projectMenu.js';
import { choose, expectChosen, shownIn } from './select.js';

const fixture = (path: string) => resolve(import.meta.dirname, '../fixtures', path);
const KEPT =
  'Inner in Folds of a v17 file was saved with folds of different thicknesses: ' +
  '0.80 mm and 1.60 mm. A piece now has one thickness, so it kept the largest, 1.60 mm.';

let dir: string;
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leathercad-fold-'));
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/**
 * 9.1a: the bifold's outer folds round its lining. Each thing the reading
 * needs is asked for in turn, then the allowance is read, for the outer piece;
 * the outline stays as drawn, and the file holds what was said, not the
 * reading.
 */
test('a bifold’s fold reads how much longer its outer must be (9.1a)', async () => {
  const saved = join(dir, 'Bifold.lcp');
  copyFileSync(fixture('projects/bifold-wallet.lcp'), saved);
  const drawn = loadProject(readFileSync(saved)).project;
  const { app, window } = await openApp({ args: [saved], size: [1440, 1000] });
  try {
    const panel = window.getByTestId('property-panel');
    const reading = panel.getByTestId('fold-allowance');
    const thickness = panel.getByLabel('Leather thickness');
    const type = async (field: typeof thickness, value: string) => {
      await field.fill(value);
      await field.press('Enter');
      await expect(field).toHaveValue(value);
    };

    await window.getByTestId('feature-row-outer-fold').click();
    await expect(reading).toContainText('Choose the piece it folds with');
    await expect(panel.getByTestId('fold-layer')).toHaveCount(0);
    await choose(panel.getByTestId('fold-with'), { label: 'Lining' });
    await expectChosen(panel.getByTestId('fold-layer'), 'outer');
    await expect(reading).toContainText('Set the leather’s thickness on Outer and Lining');

    // The pocket has no fold, and says its thickness as any piece does.
    for (const [piece, mm] of [
      ['pocket', '0.6'],
      ['outer', '1.2'],
      ['lining', '0.8'],
    ] as const) {
      await window.getByTestId(`part-heading-${piece}`).click();
      await expect(thickness).toHaveValue('');
      await type(thickness, mm);
    }

    await window.getByTestId('feature-row-outer-fold').click();
    await expect(reading).toContainText(
      'Allowance: 3.14 mm. Outer must be this much longer than Lining to fold round it and lie flat.',
    );
    await type(panel.getByLabel('Between'), '3');
    await expect(reading).toContainText('Allowance: 12.57 mm');
    await expectNoViolations(window, 'a fold’s allowance in Properties');

    // Said the other way round, the lining is the one to be longer.
    await choose(panel.getByTestId('fold-layer'), 'inner');
    await expect(reading).toContainText('Lining must be this much longer than Outer');
    await window.getByTestId('undo').click();
    await expect(reading).toContainText('Outer must be this much longer than Lining');

    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    const { project } = loadProject(readFileSync(saved));
    expect(project.parts.map((part) => part.leatherThicknessMm)).toEqual([1.2, 0.8, 0.6]);
    const sources = (parts: typeof project.parts) =>
      parts.map((part) => part.features.map((feature) => feature.source));
    expect(sources(project.parts)).toEqual(sources(drawn.parts));

    // Its lining deleted, the fold says so rather than reading nothing.
    await window.getByTestId('part-heading-lining').click();
    await window.keyboard.press('Delete');
    await expectPieces(window, '2');
    await window.getByTestId('feature-row-outer-fold').click();
    await expect(shownIn(panel.getByTestId('fold-with'))).toHaveText('Deleted piece');
    await expect(reading).toContainText('is not in this project');
  } finally {
    await closeApp(app);
  }
});

test('an older file whose folds disagreed says which thickness was kept, on open (9.1a)', async () => {
  const old = join(dir, 'Old.lcp');
  copyFileSync(fixture('format/v17-fold-thickness.lcp'), old);
  const { app, window } = await openApp({ args: [old] });
  try {
    const notice = window.getByTestId('opened-notice');
    await expect(notice).toContainText(KEPT);
    await window.getByTestId('opened-notice-close').click();
    await window.getByTestId('part-heading-part-differ').click();
    await expect(window.getByLabel('Leather thickness')).toHaveValue('1.6');
  } finally {
    await closeApp(app);
  }
});

test('pieces inserted from an older template say the thickness kept, for those inserted alone (9.1a)', async () => {
  const templates = join(dir, 'leathercad', 'templates');
  mkdirSync(templates, { recursive: true });
  copyFileSync(fixture('format/v17-fold-thickness.lcp'), join(templates, 'Old folds.lcp'));
  const { app, window } = await openApp({ env: { XDG_CONFIG_HOME: dir } });
  try {
    const dialog = window.getByTestId('template-dialog');
    const insert = async (piece: string) => {
      await fromProjectMenu(window, 'insert-pieces');
      await dialog.getByTestId('template-mine:Old folds').click();
      const boxes = dialog.getByTestId('template-pieces').getByRole('checkbox');
      for (const box of await boxes.all()) await box.uncheck();
      await dialog.getByTestId('template-pieces').getByLabel(piece).check();
      await dialog.getByTestId('template-use').click();
      await expect(dialog).toHaveCount(0);
    };
    await insert('Inner');
    await expect(window.getByTestId('opened-notice')).toContainText(KEPT);
    await window.getByTestId('opened-notice-close').click();

    // Its folds agreed, so there is nothing to say.
    await insert('Outer');
    await expectPieces(window, '2');
    await expect(window.getByTestId('opened-notice')).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

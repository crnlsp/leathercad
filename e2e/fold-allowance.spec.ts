import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

import { evaluate, foldAllowance, type Project } from '../packages/domain/src/index.js';
import { PathOps } from '../packages/geometry/src/index.js';
import { loadProject, saveProject } from '../packages/persist/src/index.js';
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
    await expect(panel.getByTestId('fold-invite')).toHaveAccessibleDescription(
      /^Choose the piece it folds with/,
    );
    await expect(reading).toHaveCount(0);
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

/** The bifold with its outer 1.2 mm, its lining 0.8 mm, and the outer's fold round the lining. */
function readableBifold(): Project {
  const { project } = loadProject(readFileSync(fixture('projects/bifold-wallet.lcp')));
  const thickness: Readonly<Record<string, number>> = { outer: 1.2, lining: 0.8 };
  return {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      ...(thickness[part.id] === undefined ? {} : { leatherThicknessMm: thickness[part.id] }),
      features: part.features.map((feature) =>
        feature.id === 'outer-fold' && feature.kind === 'fold-line'
          ? { ...feature, nesting: { layer: 'outer', otherPartId: 'lining', betweenMm: 0 } }
          : feature,
      ),
    })) as Project['parts'],
  };
}

const outerWidth = (project: Project): number => {
  const outer = evaluate(project).parts.find(({ part }) => part.id === 'outer')!;
  const cut = outer.features.find(
    ({ feature }) => feature.kind === 'cut-contour' && feature.role === 'outer',
  )!;
  if (!cut.ok) throw new Error(cut.problem.code);
  const box = PathOps.bbox(cut.path)!;
  return box.maxX - box.minX;
};

/**
 * 9.1b: the allowance is added at the fold, undone, taken off again, and kept
 * by the file as a fold and a side beside the outline as it was drawn. How long
 * it is comes from the app's own reading, so this holds whatever the formula.
 */
test('a fold’s allowance is added, undone, removed, saved and reopened (9.1b)', async () => {
  const saved = join(dir, 'Bifold.lcp');
  const drawn = readableBifold();
  const save = { applicationVersion: '0.0.0', now: () => new Date('2026-12-24T00:00:00.000Z') };
  writeFileSync(saved, saveProject(drawn, save));
  const allowance = foldAllowance(drawn, 'outer-fold');
  if (allowance?.kind !== 'reading') throw new Error('the fold must read');
  const cut = drawn.parts[0]!.features.find((f) => f.kind === 'cut-contour')!;

  let session = await openApp({ args: [saved], size: [1440, 1000] });
  try {
    const { window } = session;
    const panel = window.getByTestId('property-panel');
    const reading = panel.getByTestId('fold-allowance');
    const add = panel.getByTestId('add-fold-allowance');
    const remove = panel.getByTestId('remove-fold-allowance');

    await window.getByTestId('feature-row-outer-fold').click();
    await expect(reading).toContainText('must be this much longer');
    await add.click();
    await expect(reading).toContainText('added at this fold');
    await expect(remove).toBeEnabled();
    await expectNoViolations(window, 'a fold with its allowance added');

    await window.getByTestId('undo').click();
    await expect(add).toBeEnabled();
    await window.getByTestId('redo').click();
    await remove.click();
    await expect(add).toBeEnabled();
    await add.click();

    // The outline's own sizes are the drawing's, and it says so.
    await window.getByTestId(`feature-row-${cut.id}`).click();
    await expect(panel.getByLabel('Width')).toHaveValue('200');
    await expect(panel.getByTestId('sizes-as-drawn')).toContainText('makes the piece');

    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    const { project } = loadProject(readFileSync(saved));
    expect(outerWidth(project)).toBeCloseTo(outerWidth(drawn) + allowance.allowanceMm, 9);
    expect(project.parts[0]!.features.find((f) => f.id === cut.id)).toEqual({
      ...cut,
      foldAllowance: { foldId: 'outer-fold', side: 'right' },
    });
  } finally {
    await closeApp(session.app);
  }

  session = await openApp({ args: [saved], size: [1440, 1000] });
  try {
    const { window } = session;
    const panel = window.getByTestId('property-panel');
    await window.getByTestId('feature-row-outer-fold').click();
    await expect(panel.getByTestId('remove-fold-allowance')).toBeEnabled();

    // Deleting the fold asks about the outline, which neither answer deletes.
    await window.keyboard.press('Delete');
    const dialog = window.getByTestId('delete-dialog');
    await expect(dialog).toContainText('will go back to the size it was drawn');
    await expect(dialog.getByTestId('delete-all')).toHaveText('Delete');
    await expectNoViolations(window, 'deleting a fold with an allowance');
    await dialog.getByTestId('delete-freeze').click();
    await expect(window.getByTestId('feature-row-outer-fold')).toHaveCount(0);
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    const { project } = loadProject(readFileSync(saved));
    expect(outerWidth(project)).toBeCloseTo(outerWidth(drawn) + allowance.allowanceMm, 3);
  } finally {
    await closeApp(session.app);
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

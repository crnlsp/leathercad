import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

import { evaluate, type Project } from '../packages/domain/src/index.js';
import { PathOps } from '../packages/geometry/src/index.js';
import { loadProject, saveProject } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp } from './launchApp.js';
import { choose, expectChosen } from './select.js';

/** A front of 160 × 120 with 20 mm bottom corners, and a strip drawn 360 mm long sewn round it. */
const V20 = resolve(import.meta.dirname, '../fixtures/format/v20.lcp');
const NEEDED = 320 + 20.8 * Math.PI;

let dir: string;
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leathercad-gusset-'));
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** The version 20 fixture's front and gusset alone, nothing said of the gusset yet. */
function unsaid(): Project {
  const { project } = loadProject(readFileSync(V20));
  return {
    ...project,
    parts: project.parts
      .filter((part) => part.id === 'part-front' || part.id === 'part-strip')
      .map(({ leatherThicknessMm: _, ...part }) => part),
    seams: project
      .seams!.filter((seam) => seam.id === 'seam-gusset')
      .map(({ gusset: _, ...seam }) => seam),
  };
}

const gussetLength = (project: Project): number => {
  const cut = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find(({ feature }) => feature.id === 'strip-cut')!;
  if (!cut.ok) throw new Error(cut.problem.code);
  const box = PathOps.bbox(cut.path)!;
  return box.maxX - box.minX;
};
const load = (path: string) => loadProject(readFileSync(path)).project;

/**
 * 9.1c: a seam is told which side is a gusset and how it is sewn, asks for the
 * thickness it needs, and reads the length; the gusset is fitted, undone, taken
 * off, and kept by the file as what was said beside the outline as it was drawn.
 */
test('a gusset is read, fitted, undone, removed, saved and reopened (9.1c)', async () => {
  const saved = join(dir, 'Bag.lcp');
  const drawn = unsaid();
  const save = { applicationVersion: '0.0.0', now: () => new Date('2026-12-24T00:00:00.000Z') };
  writeFileSync(saved, saveProject(drawn, save));

  let session = await openApp({ args: [saved], size: [1440, 1000] });
  try {
    const { window } = session;
    const panel = window.getByTestId('property-panel');
    const reading = panel.getByTestId('gusset-reading');
    const fit = panel.getByTestId('fit-gusset');
    const remove = panel.getByTestId('remove-gusset-fit');
    const holes = window.getByTestId('feature-row-strip-holes');

    await holes.click();
    await expect(reading).toHaveCount(0);
    await choose(panel.getByTestId('gusset-side'), { label: 'Gusset bends round Front' });
    await expect(reading).toContainText('Choose how Gusset is sewn to Front');
    await expect(fit).toHaveCount(0);

    // Its edge turned, neither thickness matters: the panel's length is its length.
    await choose(panel.getByTestId('gusset-joint'), 'turned');
    await expect(reading).toContainText('Gusset needs 373.41 mm along this seam and has 360.00 mm');
    await choose(panel.getByTestId('gusset-joint'), 'round-panel');
    await expect(reading).toContainText('Set the leather’s thickness on Gusset');
    await expect(fit).toHaveCount(0);

    await window.getByTestId('part-heading-part-strip').click();
    const thickness = panel.getByLabel('Leather thickness');
    await thickness.fill('1.6');
    await thickness.press('Enter');
    await holes.click();
    await expect(reading).toContainText('so it is 25.35 mm too short');
    await expect(panel).toContainText('not yet checked in leather. Try it on scrap first.');
    await expectNoViolations(window, 'a gusset read in Properties');
    await fit.scrollIntoViewIfNeeded();
    await window.screenshot({ path: test.info().outputPath('gusset-read.png') });

    await fit.click();
    await expect(reading).toContainText('Gusset is fitted: 385.35 mm');
    await expect(remove).toBeEnabled();
    await window.screenshot({ path: test.info().outputPath('gusset-fitted.png') });
    await window.getByTestId('undo').click();
    await expect(fit).toBeEnabled();
    await expect(reading).toContainText('too short');
    await window.getByTestId('redo').click();
    await remove.click();
    await expect(fit).toBeEnabled();
    await fit.click();

    // The outline's own sizes are the drawing's, and it says so.
    await window.getByTestId('feature-row-strip-cut').click();
    await expect(panel.getByLabel('Width')).toHaveValue('360');
    await expect(panel.getByTestId('sizes-as-drawn')).toContainText(
      'Fitting it to Front makes the piece 25.35 mm longer',
    );
    await window.screenshot({ path: test.info().outputPath('gusset-outline.png') });

    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    const project = load(saved);
    expect(gussetLength(project)).toBeCloseTo(NEEDED, 9);
    expect(project.seams![0]!.gusset).toEqual({ side: 'a', joint: 'round-panel', fit: 'end' });
    const outlineOf = (of: Project) =>
      of.parts.flatMap((part) => part.features).find((f) => f.id === 'strip-cut');
    expect(outlineOf(project)).toEqual(outlineOf(drawn));
  } finally {
    await closeApp(session.app);
  }

  session = await openApp({ args: [saved], size: [1440, 1000] });
  try {
    const { window } = session;
    const panel = window.getByTestId('property-panel');
    const reading = panel.getByTestId('gusset-reading');
    await window.getByTestId('feature-row-strip-holes').click();
    await expect(reading).toContainText('Gusset is fitted: 385.35 mm');
    await expectChosen(panel.getByTestId('gusset-joint'), 'round-panel');

    // Deleting what it is fitted to asks about the gusset, which neither answer deletes.
    await window.getByTestId('feature-row-front-holes').click();
    await window.keyboard.press('Delete');
    const dialog = window.getByTestId('delete-dialog');
    await expect(dialog).toContainText('will go back to the length it was drawn');
    await expectNoViolations(window, 'deleting what a gusset is fitted to');
    await window.screenshot({ path: test.info().outputPath('gusset-delete.png') });
    await dialog.getByTestId('delete-freeze').click();
    await expect(window.getByTestId('feature-row-front-holes')).toHaveCount(0);
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect(gussetLength(load(saved))).toBeCloseTo(NEEDED, 3);
  } finally {
    await closeApp(session.app);
  }
});

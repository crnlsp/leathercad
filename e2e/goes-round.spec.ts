import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { addFoldLine, mirrorAcrossFold } from '../packages/document/src/index.js';
import { PathOps } from '../packages/geometry/src/index.js';
import { loadProject, saveProject } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { choose } from './select.js';

/**
 * 9.39: a fold says the ring or buckle it goes round. The bag's ring tab is
 * 24 mm wide and cut twice, so it needs two rings, no narrower than that.
 */

const SIZE = [1440, 1000] as const;
const fixture = (name: string) => resolve(import.meta.dirname, `../fixtures/projects/${name}.lcp`);

let dir: string;
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-9.39-'));
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const panelOf = (window: Page) => window.getByTestId('property-panel');
/** A field of Properties by its label, which ends in its unit. */
const field = (window: Page, name: string) =>
  panelOf(window)
    .locator('label', { hasText: new RegExp(`^${name}`) })
    .locator('input');
const enter = async (window: Page, name: string, value: string) => {
  await field(window, name).fill(value);
  await field(window, name).press('Enter');
};
const picture = (window: Page, name: string) =>
  window.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('the bag’s tab goes round a D-ring: too narrow a one is said, and two are listed (9.39)', async () => {
  const file = join(dir, 'Bag.lcp');
  copyFileSync(fixture('bag'), file);
  const before = readFileSync(file);

  const first = await openApp({ args: [file], size: SIZE });
  try {
    const { window } = first;
    const panel = panelOf(window);
    const verdict = window.getByTestId('problems-verdict');
    await window.getByTestId('feature-row-tab-fold').click();
    await expect(verdict).toHaveText('Nothing to fix.');
    // As shipped it goes round a D-ring (9.40): taken off, to say one from nothing.
    await expect(field(window, 'Goes round')).toHaveValue('D-ring');
    await panel.getByTestId('remove-ring').click();
    // A name alone, as most folds go round nothing.
    await expect(field(window, 'Inside width')).toHaveCount(0);

    await enter(window, 'Goes round', 'D-ring');
    await expect(panel.getByTestId('ring-waiting')).toContainText('Kept once both its sizes');
    await expect(panel.getByTestId('ring-leather')).toContainText('24.00 mm');
    await enter(window, 'Inside width', '20');
    await expect(panel.getByTestId('ring-waiting')).toBeVisible();
    await expect(verdict).toHaveText('Nothing to fix.');
    await enter(window, 'Wire thickness', '4');
    await expect(panel.getByTestId('ring-waiting')).toHaveCount(0);

    await expect(verdict).toHaveText('1 warning');
    const said = window.getByTestId('feature-problems').locator('[data-code="STRAP_TOO_WIDE"]');
    await expect(said).toContainText('Too wide to go through');
    await expect(said).toContainText(
      'The leather is 24.00 mm wide along Fold round the ring, too wide to lie flat through D-ring, which is 20.00 mm inside.',
    );
    await picture(window, 'too-wide');
    await expectNoViolations(window, 'what a fold goes round, in Properties');

    await enter(window, 'Inside width', '25');
    await expect(verdict).toHaveText('Nothing to fix.');
    await window.keyboard.press('Escape');
    await expect(panel.getByTestId('production-hardware')).toContainText('D-ring × 2');
    await picture(window, 'summary');

    await window.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => readFileSync(file).equals(before)).toBe(false);
  } finally {
    await closeApp(first.app);
  }

  const again = await openApp({ args: [file], size: SIZE });
  try {
    const { window } = again;
    await window.getByTestId('feature-row-tab-fold').click();
    await expect(field(window, 'Goes round')).toHaveValue('D-ring');
    await expect(field(window, 'Inside width')).toHaveValue('25');
    await expect(field(window, 'Wire thickness')).toHaveValue('4');
    await panelOf(window).getByTestId('remove-ring').click();
    await expect(field(window, 'Goes round')).toHaveValue('');
    await expect(field(window, 'Inside width')).toHaveCount(0);
    await window.getByTestId('undo').click();
    await expect(field(window, 'Inside width')).toHaveValue('25');
  } finally {
    await closeApp(again.app);
  }
});

test('its sizes stay in millimetres in an inch display, and a mirrored fold’s are its original’s', async () => {
  // The belt, folded a second time and that mirrored back over the first.
  const { project } = loadProject(readFileSync(fixture('belt')));
  const across = {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 0, y: 95 },
        { x: 38, y: 95 },
      ],
      false,
    ),
  } as const;
  const strap = project.parts.find((part) => part.features.some((f) => f.id === 'strap-fold'))!;
  const folded = [
    addFoldLine(strap.id, 'second', across),
    mirrorAcrossFold(['second'], ['mirrored'], 'strap-fold'),
  ].reduce((document, command) => command.apply(document), { project });
  const file = join(dir, 'Belt.lcp');
  const now = () => new Date('2026-12-28T00:00:00.000Z');
  writeFileSync(file, saveProject(folded.project, { applicationVersion: '1.8.1', now }));

  const { app, window } = await openApp({ args: [file], size: SIZE });
  try {
    const panel = panelOf(window);
    await openSettings(window);
    await choose(window.getByTestId('setting-length-unit'), 'in');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('settings-dialog')).toHaveCount(0);
    await window.getByTestId('feature-row-second').click();
    await enter(window, 'Goes round', 'Roller buckle');
    await enter(window, 'Inside width', '40');
    await enter(window, 'Wire thickness', '5');
    await expect(field(window, 'Inside width')).toHaveValue('40');
    await expect(field(window, 'Inside width').locator('..')).toContainText('mm');
    await expect(panel.getByTestId('ring-leather')).toContainText('38.00 mm');

    await window.getByTestId('feature-row-mirrored').click();
    await expect(panel.getByTestId('ring-reading-name')).toContainText('Roller buckle');
    await expect(panel.getByTestId('ring-reading-insideMm')).toContainText('40 mm');
    await expect(panel.getByTestId('ring-reading-thicknessMm')).toContainText('5 mm');
    await expect(panel.getByTestId('ring-leather')).toContainText('38.00 mm');
    await expect(panel.getByTestId('ring-name')).toHaveCount(0);
    await picture(window, 'mirrored');
    await expectNoViolations(window, 'a mirrored fold’s buckle in Properties');
  } finally {
    await closeApp(app);
  }
});

/** Longer than Properties is wide. */
const LONG_NAME = 'Solid brass ring from the shop by the bridge';

test('its thickness is offered for what lies between two pieces, and never filled in', async () => {
  const { app, window } = await openApp({ args: [fixture('bifold-wallet')], size: SIZE });
  try {
    const panel = panelOf(window);
    const offer = panel.getByTestId('put-ring-between');
    await window.getByTestId('feature-row-outer-fold').click();
    await enter(window, 'Goes round', LONG_NAME);
    await enter(window, 'Inside width', '300');
    await enter(window, 'Wire thickness', '3');
    // It folds with nothing yet, so there is no between.
    await expect(offer).toHaveCount(0);
    await choose(panel.getByTestId('fold-with'), { label: 'Lining' });
    await expect(field(window, 'Between')).toHaveValue('0');
    await expect(offer).toHaveText(`Put ${LONG_NAME} between: 3 mm`);
    // Its words wrap rather than being cut off.
    expect(await offer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(offer).toHaveAccessibleDescription(/^Sets Between to its thickness/);
    await picture(window, 'between');
    await expectNoViolations(window, 'a ring’s thickness offered for between');

    await offer.click();
    await expect(field(window, 'Between')).toHaveValue('3');
    await expect(offer).toHaveCount(0);
    await window.getByTestId('undo').click();
    await expect(field(window, 'Between')).toHaveValue('0');
    await expect(offer).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

test('said, put between, removed and undone from the keyboard, and the focus is never lost', async () => {
  const { app, window } = await openApp({ args: [fixture('bifold-wallet')], size: SIZE });
  try {
    const panel = panelOf(window);
    const name = field(window, 'Goes round');
    const [inside, wire] = [field(window, 'Inside width'), field(window, 'Wire thickness')];
    await window.getByTestId('feature-row-outer-fold').click();

    // Its sizes appear once it has a name, and are what is asked for next.
    await name.pressSequentially('D-ring');
    await window.keyboard.press('Tab');
    await expect(inside).toBeFocused();
    await window.keyboard.type('300');
    await window.keyboard.press('Tab');
    await expect(wire).toBeFocused();
    await window.keyboard.type('3');
    await window.keyboard.press('Enter');
    await expect(panel.getByTestId('ring-waiting')).toHaveCount(0);
    await expect(inside).toHaveValue('300');
    await expect(wire).toHaveValue('3');

    await choose(panel.getByTestId('fold-with'), { label: 'Lining' });
    // A button that goes when it is pressed leaves the focus on the cell it was about:
    // Ctrl+Z at once takes back what it did, and Tab goes on into the cell's field.
    const between = field(window, 'Between');
    await panel.getByTestId('put-ring-between').press('Enter');
    await expect(between).toHaveValue('3');
    await expect(panel.locator(':focus')).toContainText('Between');
    await window.keyboard.press('ControlOrMeta+z');
    await expect(between).toHaveValue('0');
    await expect(panel.locator(':focus')).toContainText('Between');
    await window.keyboard.press('ControlOrMeta+Shift+z');
    await expect(between).toHaveValue('3');
    await window.keyboard.press('Tab');
    await expect(between).toBeFocused();

    await panel.getByTestId('remove-ring').press('Enter');
    await expect(name).toHaveValue('');
    await expect(panel.locator(':focus')).toContainText('Goes round');
    await expectNoViolations(window, 'the focus on a cell, once its button is gone');
    await window.keyboard.press('ControlOrMeta+z');
    await expect(name).toHaveValue('D-ring');
    await expect(wire).toHaveValue('3');
    await expect(panel.locator(':focus')).toContainText('Goes round');
    await window.keyboard.press('ControlOrMeta+Shift+z');
    await expect(name).toHaveValue('');
    await window.keyboard.press('Tab');
    await expect(name).toBeFocused();

    await window.keyboard.type('Buckle');
    await window.keyboard.press('Enter');
    await expect(inside).toBeFocused();
    // One that has a name already is only renamed, and Enter lets go as in any field.
    await name.fill('Roller buckle');
    await name.press('Enter');
    await expect(name).toHaveValue('Roller buckle');
    await expect(name).not.toBeFocused();
    await expect(inside).not.toBeFocused();

    // With the pointer the focus goes where it is put, and Ctrl+Z stays the window's.
    await panel.getByTestId('remove-ring').click();
    await expect(name).not.toBeFocused();
    await name.pressSequentially('Buckle');
    await field(window, 'Between').click();
    await expect(inside).toBeVisible();
    await expect(field(window, 'Between')).toBeFocused();
  } finally {
    await closeApp(app);
  }
});

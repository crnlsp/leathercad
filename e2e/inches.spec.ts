import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp, withApp, withSample } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { choose, expectChosen } from './select.js';

/**
 * 9.32: lengths in inches and leather in square feet, when the maker asks or
 * the system's locale does on a first run. Shown, never stored: the project is
 * millimetres either way.
 */

async function readInches(window: Page): Promise<void> {
  await openSettings(window);
  await choose(window.getByTestId('setting-length-unit'), 'in');
  await choose(window.getByTestId('setting-leather-area-unit'), 'ft2');
  await expectNoViolations(window);
  await window.keyboard.press('Escape');
  await expect(window.getByTestId('settings-dialog')).toHaveCount(0);
}

test('with inches chosen every reading is in inches, and 3.75in shows as 3.75 in (9.32)', async () => {
  await withSample(async (window) => {
    await expect(window.getByTestId('production-leather')).toContainText('dm²');
    await readInches(window);
    // At once, with nothing to restart.
    await expect(window.getByTestId('production-leather')).toContainText('ft²');
    await expect(window.getByTestId('production-thread')).toContainText('yd');

    await window.getByTestId('feature-row-outer-outline').click();
    const panel = window.getByTestId('property-panel');
    const width = panel.getByLabel('Width');
    // The sample's outer is 200 mm wide.
    await expect(width).toHaveValue('7.874');
    await expect(width.locator('..')).toContainText('in');
    await expect(panel.getByTestId('measured-length')).toHaveText(/ in$/);
    await expect(window.getByTestId('value-chip-width')).toContainText('in');

    await width.fill('3.75in');
    await width.press('Enter');
    await expect(width).toHaveValue('3.75');
    // A bare number is in the unit beside it, and mm is still read.
    await width.fill('4');
    await width.press('Enter');
    await expect(width).toHaveValue('4');
    await width.fill('95.25mm');
    await width.press('Enter');
    await expect(width).toHaveValue('3.75');
    // What 3½ inches looks like is not guessed at.
    await width.fill('3-1/2');
    await width.press('Enter');
    await expect(width).toHaveAccessibleDescription(/3\.5in/);
    await width.press('Escape');

    // Leather's thickness, and an iron's sizes, are in millimetres, and say so.
    const thickness = panel.getByLabel(/thick/i).first();
    await expect(thickness.locator('..')).toContainText('mm');
    await window.getByTestId('feature-row-outer-holes').click();
    const pitch = panel.getByLabel(/^Pitch/);
    await expect(pitch).toHaveValue('3.85');
    await expect(pitch.locator('..')).toContainText('mm');
    await expect(panel.getByTestId('achieved-spacing')).toContainText('mm');
    const slit = panel.getByLabel(/^(Length|Slit)/).first();
    await expect(slit.locator('..')).toContainText('mm');
  });
});

test('sizes typed on the board and while drawing are read in inches, and say so (9.32)', async () => {
  await withApp(async (window) => {
    await readInches(window);
    await window.getByTestId('tool-rectangle').click();
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    const corner = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.6 };
    await window.mouse.move(corner.x, corner.y);
    await window.mouse.click(corner.x, corner.y);
    await window.mouse.move(corner.x + 120, corner.y - 80);
    await window.keyboard.type('4');
    const chip = window.getByTestId('value-chip-width');
    await expect(chip.locator('.value-chip-unit')).toHaveText('in');
    await window.keyboard.press('Tab');
    await window.keyboard.type('3');
    await expect(window.getByTestId('drawing-width')).toHaveText('4 in');
    await window.keyboard.press('Enter');

    // Made, the chips are the outline's, and still name the unit at rest.
    const width = window.getByTestId('property-panel').getByLabel('Width');
    await expect(width).toHaveValue('4');
    await expect(chip.locator('.value-chip-unit')).toHaveText('in');
    await chip.locator('input').click();
    await chip.locator('input').fill('3.5');
    await chip.locator('input').press('Enter');
    await expect(width).toHaveValue('3.5');
    // Millimetres all along.
    await openSettings(window);
    await choose(window.getByTestId('setting-length-unit'), 'mm');
    await window.keyboard.press('Escape');
    await expect(width).toHaveValue('88.9');
  });
});

test('looking at a size in inches, and leaving it, changes nothing (9.32)', async () => {
  await withSample(async (window) => {
    await readInches(window);
    await window.getByTestId('feature-row-outer-outline').click();
    const undo = window.getByTestId('undo');
    const width = window.getByTestId('property-panel').getByLabel('Width');
    await expect(width).toHaveValue('7.874');
    await expect(undo).toBeDisabled();

    // 7.874 in is 199.9996 mm: put back, it would no longer be 200.
    await width.focus();
    await width.press('Enter');
    await window.getByTestId('value-chip-width').locator('input').click();
    await window.getByTestId('value-chip-width').locator('input').press('Enter');
    await window.getByTestId('value-chip-height').locator('input').click();
    await width.focus();
    await width.blur();
    await expect(undo).toBeDisabled();

    await openSettings(window);
    await choose(window.getByTestId('setting-length-unit'), 'mm');
    await window.keyboard.press('Escape');
    await expect(width).toHaveValue('200');
  });
});

/** Where a first run keeps what it took from the system. */
const kept = (config: string): string => join(config, 'leathercad', 'preferences.json');
const keptIn = (config: string): unknown =>
  existsSync(kept(config)) ? JSON.parse(readFileSync(kept(config), 'utf8')) : {};
const locale = (tag: string) => ({ LANGUAGE: '', LC_ALL: `${tag}.UTF-8`, LANG: `${tag}.UTF-8` });

test('a first run in the US starts in inches and on Letter, and one elsewhere does not (9.32)', async () => {
  // Linux takes the system's languages from the environment; Windows and macOS
  // from their settings, which a test does not change.
  test.skip(process.platform !== 'linux', 'the locale is the runner’s own off Linux');
  for (const [tag, unit, paper] of [
    ['en_US', 'in', 'Letter'],
    ['de_DE', 'mm', 'A4'],
  ] as const) {
    const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-first-'));
    const env = { XDG_CONFIG_HOME: config, ...locale(tag) };
    const { app, window } = await openApp({ env, firstRun: true });
    try {
      await expect.poll(() => keptIn(config)).toMatchObject({ lengthUnit: unit });
      await expect(window.getByTestId('paper-button')).toContainText(paper);
    } finally {
      await closeApp(app);
    }
  }
});

test('updating changes no one’s units: a maker from before the choice keeps mm and A4 (9.32)', async () => {
  await withApp(
    async (window) => {
      await expect(window.getByTestId('paper-button')).toContainText('A4');
      await openSettings(window);
      await expectChosen(window.getByTestId('setting-length-unit'), 'mm');
      await expectChosen(window.getByTestId('setting-leather-area-unit'), 'dm2');
    },
    { env: locale('en_US') },
  );
});

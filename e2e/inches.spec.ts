import { copyFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { loadProject } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp, openSample, withApp, withSample } from './launchApp.js';
import { fromProjectMenu } from './projectMenu.js';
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
    await expect(width).toHaveAccessibleDescription(/3 1\/2in/);
    // As it says to type it, and as a phone does.
    for (const text of ['3 1/2', '3½', '3.5”']) {
      await width.fill(text);
      await width.press('Enter');
      await expect(width).toHaveValue('3.5');
    }

    // Below the least a size can be, Enter says so and changes nothing yet.
    const thin = panel.getByLabel('Leather thickness');
    await thin.fill('-2');
    await thin.press('Enter');
    await expect(thin).toHaveAccessibleDescription(
      /smallest this takes is 0\.1 mm\. Enter uses it/,
    );
    await expect(thin).toHaveValue('-2');
    await thin.press('Enter');
    await expect(thin).toHaveValue('0.1');

    // Leather's thickness, and an iron's sizes, are in millimetres, and say so.
    const thickness = panel.getByLabel(/thick/i).first();
    await expect(thickness.locator('..')).toContainText('mm');
    await window.getByTestId('feature-row-outer-holes').click();
    const pitch = panel.getByLabel(/^Pitch/);
    await expect(pitch).toHaveValue('3.85');
    await expect(pitch.locator('..')).toContainText('mm');
    await expect(panel.getByTestId('achieved-spacing')).toContainText('mm');
    await panel.getByTestId('tooth-toggle').click();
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

test('new projects start on the paper Settings says, and the open one keeps its own (9.32)', async () => {
  await withApp(async (window) => {
    const paper = window.getByTestId('paper-button');
    await expect(paper).toContainText('A4 portrait');
    await openSettings(window);
    await expectChosen(window.getByTestId('new-projects-paper'), 'A4');
    await choose(window.getByTestId('new-projects-paper'), 'Letter');
    await window.getByTestId('new-projects-paper-landscape').click();
    await expect(window.getByTestId('new-projects-paper-landscape')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoViolations(window);
    await window.keyboard.press('Escape');
    await expect(paper).toContainText('A4 portrait');
    await expect(window.getByTestId('undo')).toBeDisabled();

    await window.keyboard.press('ControlOrMeta+n');
    await expect(paper).toContainText('Letter landscape');
    // One made from a template that ships, too: untitled, with nothing to undo.
    await openSample(window);
    await expect(paper).toContainText('Letter landscape');
    await expect(window.getByTestId('undo')).toBeDisabled();
  });
});

test('what Print says of the sheets stays in millimetres, as they are (9.32)', async () => {
  const { app, window } = await openApp({ args: [resolve('fixtures/projects/print-test.lcp')] });
  try {
    await readInches(window);
    await window.getByTestId('print').click();
    const preview = window.getByTestId('print-preview');
    await expect(preview.getByTestId('export-tiled')).toContainText('overlapping by 10 mm');
    await expect(preview.getByTestId('export-tiled')).toContainText(/× [\d.]+ mm/);
    expect(await preview.innerText()).not.toMatch(/\d in\b/);
  } finally {
    await closeApp(app);
  }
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

test('a size edited back to what it showed is left as it was, in either unit (9.32)', async () => {
  const saved = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-touched-')), 'Bifold.lcp');
  copyFileSync(resolve('fixtures/projects/bifold-wallet.lcp'), saved);
  const { app, window } = await openApp({ args: [saved] });
  try {
    const undo = window.getByTestId('undo');
    const field = (name: string) => window.getByTestId('property-panel').getByLabel(name).first();
    // A keystroke and its correction, then each way out of the field.
    const touch = async (name: string, leave: string) => {
      await field(name).click();
      await window.keyboard.press('End');
      await window.keyboard.type('5');
      await window.keyboard.press('Backspace');
      await window.keyboard.press(leave);
      await field(name).blur();
    };
    await window.getByTestId('feature-row-outer-outline').click();
    await readInches(window);
    // 7.874 in is 199.9996 mm, and 3.74 in is 94.996.
    await expect(field('Width')).toHaveValue('7.874');
    for (const leave of ['Tab', 'Enter']) {
      await touch('Width', leave);
      await touch('Height', leave);
      await expect(undo).toBeDisabled();
    }
    // The arrows step 0.05 in, 1.27 mm, from the 200 that is stored, not from the text.
    await touch('Width', 'ArrowDown');
    await expect(field('Width')).toHaveValue('7.824');
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    const [outline] = loadProject(readFileSync(saved)).project.parts[0]!.features;
    expect(outline!.source).toMatchObject({ shape: { width: 198.73, height: 95 } });
    await undo.click();
    await expect(undo).toBeDisabled();

    await openSettings(window);
    await choose(window.getByTestId('setting-length-unit'), 'mm');
    await window.keyboard.press('Escape');
    // 1/8 in is 3.175 mm, which shows as 3.18.
    await field('Width').fill('1/8in + 100mm');
    await window.keyboard.press('Enter');
    await expect(field('Width')).toHaveValue('103.18');
    await touch('Width', 'Tab');
    await window.getByTestId('undo').click();
    await expect(undo).toBeDisabled();
  } finally {
    await closeApp(app);
  }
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

test('a template’s drawing in the picker is dimensioned in inches too (9.32)', async () => {
  await withApp(async (window) => {
    await readInches(window);
    await fromProjectMenu(window, 'new-template');
    await window.getByTestId('template-builtin:belt').click();
    const drawing = window.getByTestId('template-detail').locator('.template-preview img');
    const drawn = async () => decodeURIComponent((await drawing.getAttribute('src'))!);
    await expect.poll(drawn).toContain('>37.40 in<');
    expect(await drawn()).not.toContain('950.0');
  });
});

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { boardMap } from './boardMap.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp, openSample } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { choose, expectChosen, openSelect, shownIn } from './select.js';

/**
 * 9.3b: the maker's own snaps and rivets. One choice sets the hole and the cap;
 * any size may be typed, and one the guides do not agree on is asked for rather
 * than guessed.
 */

const launch = (configHome: string) =>
  openApp({ env: { XDG_CONFIG_HOME: configHome }, size: [1400, 900] });
const newHome = () => mkdtempSync(join(tmpdir(), 'leathercad-e2e-9.3b-'));

const field = (within: Locator, label: string) =>
  within.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');

async function type(input: Locator, text: string): Promise<void> {
  await input.fill(text);
  await input.press('Enter');
}

/** Presses the board at a place on the sample's outer piece. */
async function punch(window: Page, at: { x: number; y: number }): Promise<void> {
  const place = (await boardMap(window))(at);
  await window.mouse.move(place.x, place.y);
  await window.mouse.click(place.x, place.y);
}

test('a snap asks for its hole once, any size at all, and is still in the tool after a restart', async () => {
  const configHome = newHome();
  const first = await launch(configHome);
  try {
    const { window } = first;
    await openSample(window);
    await window.getByTestId('feature-row-outer-outline').click();
    await window.getByTestId('tool-hardware').click();
    const row = window.getByTestId('tool-options').first();
    const mine = window.getByTestId('my-hardware');
    // As it always was until something is chosen.
    await expect(shownIn(mine)).toHaveText('Just a hole');
    await expectChosen(window.getByTestId('hardware-diameter'), '4');

    await choose(mine, { label: 'Line 20 snap' });
    await expect(field(row, 'Hole')).toHaveValue('');
    await expect(field(row, 'Widest part')).toHaveValue('12.7');
    await punch(window, { x: 30, y: 40 });
    await expect(window.getByTestId('canvas-notice')).toContainText('Line 20 snap has no size yet');
    await expect(
      window.locator('[data-testid^="feature-row-"]', { hasText: 'Line 20' }),
    ).toHaveCount(0);

    // Wider than the snap itself is refused, saying why; any size under it is taken.
    await type(field(row, 'Hole'), '13');
    await expect(row).toContainText('Line 20 snap is 12.7 mm, and its hole is no wider.');
    await type(field(row, 'Hole'), '2.35');
    await expect(field(row, 'Hole')).toHaveValue('2.35');
    await expectNoViolations(window, 'the maker’s hardware in the tool row');
    await punch(window, { x: 30, y: 40 });
    await expect(
      window.locator('[data-testid^="feature-row-"]', { hasText: 'Line 20' }),
    ).toHaveCount(1);
    const panel = window.getByTestId('property-panel');
    await expect(field(panel, 'Diameter')).toHaveValue('2.35');
    await expect(field(panel, 'Widest part')).toHaveValue('12.7');
    await expect(shownIn(panel.getByTestId('from-my-hardware'))).toHaveText('Line 20 snap');
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome);
  try {
    const { window } = second;
    await openSample(window);
    await window.getByTestId('tool-hardware').click();
    await expect(shownIn(window.getByTestId('my-hardware'))).toHaveText('Line 20 snap');
    await expect(field(window.getByTestId('tool-options').first(), 'Hole')).toHaveValue('2.35');
  } finally {
    await closeApp(second.app);
  }
});

test('just a hole takes a punch from the list, or any size typed', async () => {
  const { app, window } = await launch(newHome());
  try {
    await openSample(window);
    await window.getByTestId('feature-row-outer-outline').click();
    await window.getByTestId('tool-hardware').click();
    const punches = window.getByTestId('hardware-diameter');
    await choose(punches, { label: 'Other size…' });
    const size = field(window.getByTestId('tool-options'), 'Hole');
    await type(size, '4.2');
    await punch(window, { x: 30, y: 40 });
    await expect(
      window.locator('[data-testid^="feature-row-"]', { hasText: 'Rivet 4.2 mm' }),
    ).toHaveCount(1);
    await choose(punches, '3');
    await expect(size).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('hardware is added in Settings, chosen for a hole already punched, and kept from one set by hand', async () => {
  const { app, window } = await launch(newHome());
  try {
    await openSettings(window);
    await window.getByTestId('settings-tab-tools').click();
    const list = window.getByTestId('hardware-list');
    await expect(list.locator('tbody tr')).toHaveCount(7);
    await window.getByTestId('add-hardware').click();
    const name = list.locator('[data-testid^="hardware-name-"]').last();
    await expect(name).toBeFocused();
    await type(name, 'Dome rivet');
    await type(list.getByLabel('Hole for Dome rivet'), '3.3');
    await type(list.getByLabel('Widest part of Dome rivet'), '8.4');
    await expect(list.getByLabel('Hole for Dome rivet')).toHaveValue('3.3');
    await expectNoViolations(window, 'My hardware in Settings');
    await window.getByTestId('settings-dialog-x').click();

    await openSample(window);
    await window.getByTestId('feature-row-outer-outline').click();
    await window.getByTestId('tool-hardware').click();
    await punch(window, { x: 30, y: 40 });
    const panel = window.getByTestId('property-panel');
    const mine = panel.getByTestId('from-my-hardware');
    await expect(shownIn(mine)).toHaveText('Not in the list');
    // What wants a size is listed, and says so.
    const offered = await openSelect(mine);
    await expect(
      offered.getByRole('option', { name: 'Line 24 snap (no size yet)' }),
    ).toHaveAttribute('aria-disabled', 'true');
    await window.keyboard.press('Escape');

    // One choice, one step: the hole, the cap and the name.
    await choose(mine, { label: 'Dome rivet' });
    await expect(field(panel, 'Diameter')).toHaveValue('3.3');
    await expect(field(panel, 'Widest part')).toHaveValue('8.4');
    await expect(panel.getByTestId('keep-hardware')).toHaveCount(0);
    await window.getByTestId('undo').click();
    await expect(field(panel, 'Diameter')).toHaveValue('4');
    await expect(field(panel, 'Widest part')).toHaveValue('');
    await window.getByTestId('redo').click();

    // Changed by hand it is the list's no more, until it is kept.
    await type(panel.getByTestId('fastener-name'), 'Small concho');
    await expect(shownIn(mine)).toHaveText('Not in the list');
    await panel.getByTestId('keep-hardware').press('Enter');
    await expect(shownIn(mine)).toHaveText('Small concho');
    await expect(panel.locator(':focus')).toHaveCount(1);
    await window.getByTestId('tool-hardware').click();
    const row = await openSelect(window.getByTestId('my-hardware'));
    await expect(row.getByRole('option', { name: 'Small concho' })).toHaveCount(1);
  } finally {
    await closeApp(app);
  }
});

test('what is typed in the tool row holds at once: for the next click, and in what the board says', async () => {
  const { app, window } = await launch(newHome());
  try {
    await openSample(window);
    await window.getByTestId('feature-row-outer-outline').click();
    await window.getByTestId('tool-hardware').click();
    const mine = window.getByTestId('my-hardware');
    const hole = field(window.getByTestId('tool-options').first(), 'Hole');
    const diameter = field(window.getByTestId('property-panel'), 'Diameter');
    const at = { x: 30, y: 40 };

    // The board says a size is wanted, until it is typed, wherever the pointer is.
    await choose(mine, { label: 'Line 20 snap' });
    await punch(window, at);
    const notice = window.getByTestId('canvas-notice');
    await expect(notice).toContainText('no size yet');
    await hole.focus();
    await type(hole, '2.4');
    await expect(notice).toHaveCount(0);

    // Not entered: pressing the board leaves the field, which enters it, before it punches.
    await choose(mine, { label: 'Rivet 9 mm' });
    const place = (await boardMap(window))(at);
    await hole.fill('3.4');
    await window.mouse.click(place.x, place.y);
    await expect(diameter).toHaveValue('3.4');
    await expect(hole).toHaveValue('3.4');
    await choose(mine, { label: 'Just a hole' });
    await choose(window.getByTestId('hardware-diameter'), { label: 'Other size…' });
    await hole.fill('5.7');
    await window.mouse.click(place.x + 40, place.y);
    await expect(diameter).toHaveValue('5.7');
  } finally {
    await closeApp(app);
  }
});

test('a long name leaves its sizes in the tool row, in a small window', async () => {
  const configHome = newHome();
  mkdirSync(join(configHome, 'leathercad'));
  const name = 'Osborne solid brass double cap rivet, long post 9 mm, antique nickel finish';
  const hardware = [{ id: 'long', name, type: 'rivet', holeMm: 3, widthMm: 9 }];
  writeFileSync(
    join(configHome, 'leathercad', 'preferences.json'),
    JSON.stringify({ version: 2, hardware, lastHardwareId: 'long' }),
  );
  const { app, window } = await openApp({
    env: { XDG_CONFIG_HOME: configHome },
    size: [1024, 700],
  });
  try {
    await openSample(window);
    await window.getByTestId('tool-hardware').click();
    const mine = window.getByTestId('my-hardware');
    await expect(shownIn(mine)).toHaveText(name);
    const width = (await field(
      window.getByTestId('tool-options').first(),
      'Widest part',
    ).boundingBox())!;
    expect(width.x + width.width).toBeLessThan(1024);
    // The list says it whole.
    await expect((await openSelect(mine)).getByRole('option', { name })).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

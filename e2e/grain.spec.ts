import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

import { loadProject, readManifest } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp } from './launchApp.js';

const cardHolder = resolve(import.meta.dirname, '../fixtures/projects/card-holder.lcp');

/**
 * 9.22: the pocket's grain is said in Properties, as an angle. Undo takes it
 * back in one step, clearing the field unsays it, and the saved file holds the
 * angle in format 16.
 */
test('say the pocket’s grain in Properties, and it is saved as an angle (9.22)', async () => {
  const saved = join(mkdtempSync(join(tmpdir(), 'leathercad-grain-')), 'Grain.lcp');
  copyFileSync(cardHolder, saved);
  const { app, window } = await openApp({ args: [saved], size: [1440, 1000] });
  const grainOf = () =>
    loadProject(readFileSync(saved)).project.parts.find((p) => p.id === 'pocket')?.grainDeg;
  try {
    await window.getByTestId('part-heading-pocket').click();
    const panel = window.getByTestId('property-panel');
    const grain = panel.getByRole('textbox', { name: 'Grain direction, in degrees' });
    await expect(grain).toHaveValue('');
    await expect(grain).toHaveAttribute('placeholder', 'Not said');

    await grain.fill('90');
    await grain.press('Enter');
    await expect(grain).toHaveValue('90');
    await expectNoViolations(window, 'a grain in Properties');

    await window.getByTestId('undo').click();
    await expect(grain).toHaveValue('');
    await window.getByTestId('redo').click();
    await expect(grain).toHaveValue('90');

    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect(readManifest(readFileSync(saved)).formatVersion).toBeGreaterThanOrEqual(16);
    expect(grainOf()).toBe(90);

    await grain.fill('');
    await grain.press('Enter');
    await expect(grain).toHaveValue('');
    await window.keyboard.press('ControlOrMeta+S');
    await expect.poll(grainOf).toBeUndefined();
  } finally {
    await closeApp(app);
    rmSync(dirname(saved), { recursive: true, force: true });
  }
});

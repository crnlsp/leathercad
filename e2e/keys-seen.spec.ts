import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp, withApp } from './launchApp.js';
import { fromProjectMenu } from './projectMenu.js';

/** Where the keys are is seen, and what they did is told truly (1.8's QA-7). */

const project = (name: string): string =>
  resolve(import.meta.dirname, `../fixtures/projects/${name}.lcp`);

/** The background a system colour is drawn in now. */
const systemColour = (window: Page, name: string): Promise<string> =>
  window.evaluate((colour) => {
    const probe = document.createElement('div');
    probe.style.background = colour;
    document.body.append(probe);
    const drawn = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return drawn;
  }, name);

test('in high contrast, the item the keys are on and what is chosen are marked (A1, A9)', async () => {
  await withApp(async (window) => {
    await window.emulateMedia({ forcedColors: 'active' });
    const highlight = await systemColour(window, 'Highlight');
    const words = await systemColour(window, 'HighlightText');
    /** Lit, and its words legible on it. */
    const marked = async (what: Locator): Promise<void> => {
      await expect(what).toHaveCSS('background-color', highlight);
      await expect(what).toHaveCSS('color', words);
      // Else the browser paints a box of the page's colour behind the words, and
      // no other computed style shows it (1.8's QA, the second look).
      await expect(what).toHaveCSS('forced-color-adjust', 'none');
    };

    await window.getByTestId('project-menu').focus();
    await window.keyboard.press('Enter');
    await window.keyboard.press('ArrowDown');
    const items = window.getByRole('menuitem');
    await marked(window.locator('[role="menuitem"]:focus'));
    await expect(items.first()).not.toHaveCSS('background-color', highlight);
    await window.keyboard.press('Escape');

    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('r');
    await marked(window.getByTestId('tool-rectangle'));
    // And its key, with the names shown and on the narrow rail.
    for (let shown = 0; shown < 2; shown++) {
      await expect(window.getByTestId('tool-rectangle').locator('kbd')).toHaveCSS('color', words);
      await window.getByTestId('rail-toggle').click();
    }
    await expect(window.getByTestId('tool-select')).not.toHaveCSS('background-color', highlight);
  });
});

test('in high contrast, Delete in a piece’s menu is marked as the rest are (A1)', async () => {
  const { app, window } = await openApp({ args: [project('bifold-wallet')] });
  try {
    await window.emulateMedia({ forcedColors: 'active' });
    await window.getByTestId('parts-list').getByText('Outer').first().click({ button: 'right' });
    await window.getByRole('menu').waitFor();
    await window.keyboard.press('End');
    const last = window.locator('[role="menuitem"]:focus');
    await expect(last).toContainText('Delete');
    await expect(last).toHaveCSS('background-color', await systemColour(window, 'Highlight'));
    await expect(last).toHaveCSS('color', await systemColour(window, 'HighlightText'));
    await expect(last).toHaveCSS('forced-color-adjust', 'none');
  } finally {
    await closeApp(app);
  }
});

for (const [width, height] of [
  [1440, 900],
  [860, 600],
] as const) {
  test(`Tab in Properties never lands behind its header or footer, at ${String(width)} × ${String(height)} (A2)`, async () => {
    const { app, window } = await openApp({
      args: [project('bifold-wallet')],
      size: [width, height],
    });
    try {
      if (width < 1280) await window.getByTestId('toggle-parts').click();
      await window.getByTestId('parts-list').getByText('Outline').first().click();
      const panel = window.getByTestId('property-panel');
      if (!(await panel.isVisible())) await window.getByTestId('toggle-properties').click();
      const covered = (): Promise<string | null> =>
        panel.evaluate((all) => {
          const at = document.activeElement;
          if (!(at instanceof HTMLElement) || !all.contains(at)) return null;
          const footer = all.querySelector('.panel-footer');
          const header = all.querySelector('.panel-header');
          if (footer?.contains(at) || header?.contains(at)) return null;
          const box = at.getBoundingClientRect();
          const under =
            box.bottom > (footer?.getBoundingClientRect().top ?? Infinity) + 1 ||
            box.top < (header?.getBoundingClientRect().bottom ?? -Infinity) - 1;
          const over = header?.getBoundingClientRect();
          return under
            ? `${at.getAttribute('aria-label') ?? at.textContent}: ${String(box.top)}–${String(box.bottom)}, header to ${String(over?.bottom)}, ${String(over?.height)} high`
            : null;
        });
      await panel.locator('input, button').first().focus();
      let inside = 0;
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let step = 0; step < 60; step += 1) {
          await window.keyboard.press(key);
          if (!(await panel.evaluate((all) => all.contains(document.activeElement)))) break;
          inside += 1;
          expect(await covered(), `${key} ${String(step)}`).toBeNull();
        }
        await panel.locator('.panel-footer button').focus();
      }
      expect(inside).toBeGreaterThan(20);
    } finally {
      await closeApp(app);
    }
  });
}

test('a seam only being set up is no change to the project (A6)', async () => {
  const saved = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Card holder.lcp');
  copyFileSync(project('card-holder'), saved);
  const { app, window } = await openApp({ args: [saved], size: [1440, 1000] });
  try {
    await window.getByTestId('feature-row-pocket-holes').click();
    await window.getByTestId('sew-together').click();
    await expect(window.getByTestId('seam-panel').getByTestId('seam-side')).toHaveCount(2);
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
    await window.keyboard.press('ControlOrMeta+w');
    await expect(window.getByTestId('unsaved-dialog')).toHaveCount(0);
    await expect(window.getByRole('tab', { name: /Card holder/ })).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('an empty list of templates is no list of options, and listening for keys is said (A10, A12)', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    await dialog.getByTestId('template-search').fill('zzzz');
    await expect(dialog.getByRole('listbox')).toHaveCount(0);
    await expectNoViolations(window, 'templates, nothing found');
    await dialog.getByTestId('template-search').fill('');
    await expect(dialog.getByRole('listbox')).toHaveCount(1);
    await window.keyboard.press('Escape');

    await window.keyboard.press('ControlOrMeta+Comma');
    await window.getByTestId('settings-tab-shortcuts').click();
    const said = window.getByTestId('shortcut-listening');
    await expect(said).toHaveText('');
    await window
      .getByRole('button', { name: /^Change/ })
      .first()
      .click();
    await expect(said).toContainText('Press the new keys');
  });
});

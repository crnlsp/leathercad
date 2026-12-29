import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import { loadProject } from '../packages/persist/src/index.js';
import { diagnose } from '../packages/domain/src/index.js';
import { closeApp } from './closeApp.js';
import { exportPdf } from './exportDialog.js';
import { expectNoViolations, openApp } from './launchApp.js';
import { fromProjectMenu } from './projectMenu.js';
import { choose, expectChosen } from './select.js';

for (const [id, name] of [
  ['card-holder', 'Card holder'],
  ['bifold-wallet', 'Bifold wallet'],
  ['long-wallet', 'Long wallet'],
  ['passport-cover', 'Passport cover'],
  ['watch-strap', 'Watch strap'],
  ['belt', 'Belt'],
  ['sheath', 'Knife sheath'],
  ['bag', 'Bag with a gusset'],
  ['key-fob', 'Key fob'],
  ['coaster', 'Coaster'],
] as const) {
  test(`${name} opens clean and untitled, saves a copy and exports a PDF (8.14b)`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leathercad-template-build-'));
    const project = join(dir, id + '.lcp');
    const pdf = join(dir, id + '.pdf');
    const { app, window } = await openApp({ size: [1440, 1000] });
    try {
      await fromProjectMenu(window, 'new-template');
      await window.getByTestId('template-builtin:' + id).dblclick();
      await expect(window.getByTestId('project-name')).toHaveText(name);
      await expect(window.getByTestId('project-name').locator('..')).not.toHaveAttribute(
        'title',
        /\.lcp$/,
      );
      expect(await window.title()).not.toContain('•');
      await expect(window.getByTestId('problems-panel')).toContainText('Nothing to fix');
      if (id === 'card-holder') {
        await window.getByTestId('feature-row-pocket-holes').click();
        await expect(window.getByTestId('seam-row')).toHaveCount(3);
        for (const verdict of await window
          .getByTestId('seam-panel')
          .getByTestId('seam-verdict')
          .all())
          await expect(verdict).toHaveAttribute('data-severity', 'info');
      }
      if (id === 'bag') {
        await window.getByTestId('feature-row-front-edge-holes').click();
        // The board's bar says it too, so the panel's.
        const seams = window.getByTestId('seam-panel');
        await expect(seams.getByTestId('seam-verdict')).toHaveText('130 = 130 holes · drift 0 mm');
        await expect(seams).toContainText('is fitted: 503.10 mm along this seam');
      }
      // What there is to buy (9.40), said while nothing is selected.
      await window.keyboard.press('Escape');
      const toBuy = window.getByTestId('production-hardware').getByRole('listitem');
      if (id === 'bag') await expect(toBuy).toHaveText(['D-ring × 2', 'Stud × 1, for 2 holes']);
      if (id === 'belt') {
        await expect(toBuy).toHaveText(['Buckle × 1', 'Chicago screw × 2, for 4 holes']);
      }
      if (id === 'key-fob') await expect(toBuy).toHaveText(['Rivet × 1, for 2 holes']);
      if (id === 'bag') {
        const panel = window.getByTestId('property-panel');
        const fromEdge = panel.locator('label', { hasText: /^From the edge/ }).locator('input');
        await window.getByTestId('feature-row-front-stud').click();
        await expect(fromEdge).toHaveValue('65');
        await window.getByTestId('feature-row-flap-hole').click();
        await expect(fromEdge).toHaveValue('20');
        await expect(window.getByTestId('counted-elsewhere')).toBeChecked();
      }
      if (id === 'belt') {
        await window.getByTestId('feature-row-strap-fold').click();
        await expect(
          window.getByTestId('property-panel').locator('label', { hasText: /^Goes round/ }),
        ).toBeVisible();
        await expect(window.getByTestId('ring-leather')).toContainText('38.00 mm');
      }
      if (id === 'key-fob') {
        await window.getByTestId('feature-row-strap-rivet-b').click();
        await expect(window.getByTestId('property-header')).toContainText('Mirrors');
      }
      await expectNoViolations(window, 'audited ' + id + ' template');
      const png = await app.evaluate(async ({ BrowserWindow }) => {
        const page = BrowserWindow.getAllWindows()[0];
        if (page === undefined) throw new Error('app window required');
        return (await page.webContents.capturePage()).toPNG().toString('base64');
      });
      writeFileSync(test.info().outputPath(id + '.png'), Buffer.from(png, 'base64'));
      await app.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      }, project);
      await fromProjectMenu(window, 'save-as');
      await expect(window.getByTestId('announce-save')).toHaveText('Saved');
      expect(diagnose(loadProject(readFileSync(project)).project)).toEqual([]);
      await app.evaluate(({ dialog, shell }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
        // PDF writing is real; the operating system's viewer is outside this test.
        const state = globalThis as typeof globalThis & { __templateViewed?: string };
        delete state.__templateViewed;
        shell.openPath = async (opened) => {
          state.__templateViewed = opened;
          return '';
        };
      }, pdf);
      await exportPdf(window);
      await expect.poll(() => existsSync(pdf)).toBe(true);
      await expect
        .poll(() =>
          app.evaluate(
            () =>
              (globalThis as typeof globalThis & { __templateViewed?: string }).__templateViewed,
          ),
        )
        // By its real path, as the app names every file (R17).
        .toBe(realpathSync.native(pdf));
      expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
    } finally {
      await closeApp(app);
    }
  });
}

test('partial stitching controls explain a seam refusal, then edit in one undo step', async () => {
  const { app, window } = await openApp({ size: [1440, 1000] });
  try {
    await fromProjectMenu(window, 'new-template');
    await window.getByTestId('template-builtin:card-holder').dblclick();
    await window.getByTestId('feature-row-pocket-stitch').click();
    // The pocket is stitched from corner 3 round to corner 2 of a rectangle
    // square to the board, so it reads as the side it leaves open (Q48).
    await expectChosen(window.getByTestId('stitch-run'), 'open-top');
    await expectChosen(window.getByLabel('From corner', { exact: true }), '2');
    await expectChosen(window.getByLabel('To corner', { exact: true }), '1');
    await choose(window.getByTestId('stitch-run'), 'whole');
    await expectChosen(window.getByTestId('stitch-run'), 'open-top');
    await expect(window.getByTestId('stitch-run-refusal')).toBeVisible();
    await window.getByTestId('feature-row-pocket-holes').click();
    for (let i = 0; i < 3; i++) await window.getByTestId('seam-unsew').first().click();
    await window.getByTestId('feature-row-pocket-stitch').click();
    await choose(window.getByTestId('stitch-run'), 'whole');
    await expectChosen(window.getByTestId('stitch-run'), 'whole');
    await window.getByTestId('undo').click();
    await expectChosen(window.getByTestId('stitch-run'), 'open-top');
    await expectNoViolations(window, 'partial stitching controls');
  } finally {
    await closeApp(app);
  }
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { openApp } from './launchApp.js';
import { openPrintTest } from './printTest.js';
import { resizeWindow } from './windowSize.js';

/**
 * U.24f: the export dialog re-inspected at the smallest window and a roomy one,
 * for all three formats (U.30). For SVG and DXF, every field is named from what it
 * shows, Tab stays inside the dialog and walks it in reading order, axe is
 * clean with Q43's overlap warning in place, the page size follows the layers
 * live, and the dialog and its Export button keep inside the window. For PDF,
 * which asks for the paper instead, the same name, containment and axe checks.
 */
for (const [width, height] of [
  [860, 600],
  [1440, 900],
] as const) {
  test(`the export dialogs are named, ordered, contained and axe-clean at ${width} × ${height}`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-u24f-'));
    const { app, window } = await openApp();
    try {
      await openPrintTest(app, window, join(dir, 'x.svg'));
      await resizeWindow(app, window, width, height);
      await window.getByTestId('export-pdf').click();
      const paper = window.getByTestId('export-dialog');
      await expect(paper).toHaveAccessibleName('Export PDF');
      await expect(window.getByRole('combobox', { name: 'Format' })).toBeVisible();
      await expect(window.getByRole('combobox', { name: 'Paper' })).toBeVisible();
      await expect(window.getByTestId('export-go')).toBeFocused();
      for (const id of ['export-dialog', 'export-go']) {
        const box = await window.getByTestId(id).boundingBox();
        expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.y ?? height) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
      }
      const onPaper = await new AxeBuilder({ page: window })
        .setLegacyMode(true)
        .include('[data-testid="export-dialog"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      expect(onPaper.violations.map((v) => v.id)).toEqual([]);
      await window.keyboard.press('Escape');
      await expect(paper).toHaveCount(0);

      for (const format of ['svg', 'dxf']) {
        await window.getByTestId('export-more').click();
        await window.getByTestId(`export-${format}`).click();
        const dialog = window.getByTestId('export-dialog');
        await expect(dialog).toHaveAccessibleName(`Export ${format.toUpperCase()}`);
        await expect(window.getByRole('group', { name: 'Export for' })).toBeVisible();
        await expect(window.getByRole('group', { name: 'Layers' })).toBeVisible();
        await expect(window.getByRole('radio', { name: /^Laser cut/ })).toBeVisible();
        await expect(window.getByRole('checkbox', { name: 'Cut outlines' })).toBeChecked();
        await expect(window.getByTestId('export-overlap')).toBeVisible();

        // Focus starts on Export (U.27); Tab wraps to the report's button and
        // the ✕, then visits the format, the chosen intent, the seven layers,
        // Cancel and Export again.
        const visited: string[] = [];
        for (let i = 0; i < 14; i++) {
          visited.push(
            await window.evaluate(
              () => (document.activeElement as HTMLElement | null)?.dataset.testid ?? '',
            ),
          );
          await window.keyboard.press('Tab');
        }
        expect(visited).toEqual([
          'export-go',
          'export-dialog-report',
          'export-dialog-x',
          'export-format',
          'export-intent-template-print',
          'export-layer-cut',
          'export-layer-stitch',
          'export-layer-stitch-holes',
          'export-layer-fold',
          'export-layer-mark',
          'export-layer-hardware',
          'export-layer-annotation',
          'export-cancel',
          'export-go',
        ]);

        // Export in view at the dialog's foot however far it is scrolled (U.25):
        // scrolled back to the top, where a long overlap list would push it down.
        await dialog.locator('.dialog-body').evaluate((element) => element.scrollTo(0, 0));
        const shown = await dialog.boundingBox();
        const go = await window.getByTestId('export-go').boundingBox();
        expect((go?.y ?? 0) + (go?.height ?? 0)).toBeLessThanOrEqual(
          (shown?.y ?? 0) + (shown?.height ?? 0) + 0.5,
        );

        await window.getByTestId('export-go').focus();
        for (const id of ['export-dialog', 'export-go']) {
          const box = await window.getByTestId(id).boundingBox();
          expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
          expect((box?.y ?? height) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
        }

        const before = (await window.getByTestId('export-page').textContent()) ?? '';
        await window.getByTestId('export-layer-annotation').uncheck();
        await expect(window.getByTestId('export-page')).not.toHaveText(before);
        await window.getByTestId('export-layer-annotation').check();
        await expect(window.getByTestId('export-page')).toHaveText(before);

        const found = await new AxeBuilder({ page: window })
          .setLegacyMode(true)
          .include('[data-testid="export-dialog"]')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
          .analyze();
        expect(found.violations.map((v) => v.id)).toEqual([]);

        await window.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }
    } finally {
      await closeApp(app);
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

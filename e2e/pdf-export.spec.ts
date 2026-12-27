import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp } from './closeApp.js';
import { exportPdf } from './exportDialog.js';
import { launchApp } from './launchApp.js';
import { renameProject } from './projectMenu.js';
import { stitchedPanel } from './stitchedPanel.js';

/** Export PDF: true size, and what it says did not make it onto the paper. */

test('exports a print-ready PDF at 1:1', async () => {
  // The application never drives a printer, so the file has to be trustworthy
  // in someone else's viewer. This checks the page really is A4;
  // `print-verification.spec.ts` measures what is on it, through poppler.
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'project.pdf');
  const instance = await launchApp();

  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');

    await instance.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      // Do not launch a real PDF viewer during a test run.
      shell.openPath = async () => '';
    }, target);

    const box = await window.getByTestId('editor-canvas').boundingBox();
    await renameProject(window, 'Card holder');
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 260, { steps: 5 });
    await window.mouse.up();

    await exportPdf(window);
    await expect.poll(() => existsSync(target), { timeout: 10_000 }).toBe(true);

    // No error means nothing was oversized and nothing was silently scaled.
    await expect(window.getByTestId('file-error')).toHaveCount(0);

    const info = execFileSync('pdfinfo', [target], { encoding: 'utf8' });
    expect(info).toMatch(/Page size:\s+595\.276 x 841\.89 pts \(A4\)/);
    expect(info).toContain('LeatherCAD');
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

test('export says what did not make it onto the paper', async () => {
  // Nothing blocks — the PDF is written and opened — but a feature that failed
  // to build is absent from the template, and a maker cutting from that
  // template has no way to know it was ever meant to be there.
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'omitted.pdf');
  const instance = await launchApp();

  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await expect(window.getByTestId('project-menu')).toBeVisible();

    await instance.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      shell.openPath = async () => '';
    }, target);

    const panel = await stitchedPanel(window);
    await window.getByTestId('parts-list').getByText('Stitch line').click();
    const inset = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
    await inset.fill('60');
    await inset.press('Enter');

    await exportPdf(window);
    await expect.poll(() => existsSync(target), { timeout: 10_000 }).toBe(true);

    const notice = window.getByTestId('export-notice');
    await expect(notice).toBeVisible();
    // Named, not counted: these two are the ones the paper does not have.
    await expect(notice.getByTestId('export-omitted')).toContainText('Stitch line');
    await expect(notice.getByTestId('export-omitted')).toContainText('Stitch holes');
    await expect(notice.getByTestId('export-counts')).toContainText('2 errors');

    await notice.getByText('Close').click();
    await expect(notice).toHaveCount(0);
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

test('exports a part named in Polish, which used to be impossible', async () => {
  // Slice 4.11a. pdf-lib's standard fonts are WinAnsi, which has no ł, so
  // `drawText` threw and a project named this way could not be exported at
  // all. Text is glyph outlines now, and an outline has no encoding to fall
  // outside of.
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'pl.pdf');
  const instance = await launchApp();

  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');

    await instance.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      shell.openPath = async () => '';
    }, target);

    const box = await window.getByTestId('editor-canvas').boundingBox();
    await renameProject(window, 'Portfel');
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 260, { steps: 5 });
    await window.mouse.up();

    await window.getByTestId('part-name').fill('Przegroda główna');
    await window.getByTestId('part-name').press('Enter');

    await exportPdf(window);
    await expect.poll(() => existsSync(target), { timeout: 10_000 }).toBe(true);
    await expect(window.getByTestId('file-error')).toHaveCount(0);

    // A real page, with the caption drawn on it as outlines.
    const info = execFileSync('pdfinfo', [target], { encoding: 'utf8' });
    expect(info).toMatch(/Pages:\s+1/);
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

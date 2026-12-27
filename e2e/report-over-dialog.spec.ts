import { rmSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { fakeCups, ONE_PRINTER } from './fakeCups.js';
import { drawAPanel, expectNoViolations, withApp } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { fromProjectMenu } from './projectMenu.js';

/**
 * *Report a problem* from a dialog, which covers the corner's button (U.36):
 * the report opens over it, and the dialog is found again as it was left.
 */

const report = (window: Page) => window.getByTestId('report-dialog');

/** What a screen reader and the keys can reach: the one dialog on top. */
async function expectOnlyTheReport(window: Page): Promise<void> {
  await expect(report(window)).toBeVisible();
  await expect(window.getByTestId('report-what')).toBeFocused();
  await expect(window.locator('[aria-modal="true"]:not([inert] *)')).toHaveCount(1);
  for (let press = 0; press < 14; press++) {
    await window.keyboard.press('Tab');
    expect(
      await report(window).evaluate((dialog) => dialog.contains(document.activeElement)),
      `Tab ${String(press + 1)}`,
    ).toBe(true);
  }
}

test('from Templates: the search stays, and focus comes back to the button', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    const search = window.getByTestId('template-search');
    await expect(search).toBeFocused();
    await search.fill('wal');
    const button = window.getByTestId('template-dialog-report');
    await expect(button).toHaveAccessibleName('Report a problem');

    await button.click();
    await expectOnlyTheReport(window);
    await expectNoViolations(window, 'the report over a dialog');
    await window.keyboard.press('Escape');
    await expect(report(window)).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(search).toHaveValue('wal');

    // From the keys, and a press beside the report closes it alone.
    await window.keyboard.press('Enter');
    await expect(report(window)).toBeVisible();
    await window.mouse.click(5, 5);
    await expect(report(window)).toHaveCount(0);
    await expect(window.getByTestId('template-dialog')).toBeVisible();
    await expect(button).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('template-dialog')).toHaveCount(0);
  });
});

test('from Export: the picture has the dialog in it, and the choice made stays', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    await window.getByTestId('export-pdf').click();
    const dialog = window.getByTestId('export-dialog');
    await window.getByTestId('export-paper-landscape').click();
    const landscape = window.getByTestId('export-paper-landscape');
    await expect(landscape).toHaveAttribute('aria-pressed', 'true');
    const chosen = await dialog.innerText();
    const head = (await dialog.boundingBox())!;
    const [x, y] = [head.x + head.width / 2, head.y + 6];

    // The pointer rests on it first, so its tooltip is up when it is pressed.
    const button = window.getByTestId('export-dialog-report');
    await button.hover();
    const tip = window.getByRole('tooltip', { name: 'Report a problem' });
    await expect(tip).toBeVisible();
    const under = (await tip.boundingBox())!;
    const spots = [
      [x, y],
      [under.x + 4, under.y + under.height / 2],
    ] as const;
    await button.click();
    await expect(report(window)).toBeVisible();
    const url = (await window.getByTestId('report-thumbnail').getAttribute('src'))!;
    const pictured = await coloursAt(window, url, spots);

    await window.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await expect(landscape).toHaveAttribute('aria-pressed', 'true');
    // The tooltip the focus brought back goes, and the dialog is as it was.
    await button.evaluate((element) => element.blur());
    await window.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
    expect(await dialog.innerText()).toBe(chosen);
    const now = `data:image/png;base64,${(await window.screenshot()).toString('base64')}`;
    expect(pictured).toEqual(await coloursAt(window, now, spots));
  });
});

test('from Print: a print under way goes on, and says so under the report', async () => {
  test.skip(process.platform === 'win32', 'No CUPS on Windows: Print saves a PDF there instead.');
  const cups = fakeCups(ONE_PRINTER);
  try {
    await withApp(
      async (window, app) => {
        await drawAPanel(window, { parts: '1' });
        // Holds the job until the test lets it go; nothing is printed.
        await app.evaluate(({ ipcMain }) => {
          ipcMain.removeHandler('platform:printPdf');
          ipcMain.handle(
            'platform:printPdf',
            () =>
              new Promise((done) => {
                (globalThis as unknown as { finish: () => void }).finish = () => done('Test-7');
              }),
          );
        });
        await window.getByTestId('print').click();
        const submit = window.getByTestId('print-submit');
        await expect(submit).toBeFocused();
        await submit.click();
        await expect(submit).toBeDisabled();

        await window.getByTestId('print-preview-report').click();
        await expectOnlyTheReport(window);
        await app.evaluate(() => (globalThis as unknown as { finish: () => void }).finish());
        await expect(window.getByTestId('print-result')).not.toHaveText('');
        // Its end does not take the focus from the report.
        expect(await report(window).evaluate((d) => d.contains(document.activeElement))).toBe(true);
        await window.keyboard.press('Escape');
        await expect(window.getByTestId('print-preview')).toBeVisible();
        await expect(window.getByTestId('print-preview-report')).toBeFocused();
      },
      { env: { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` } },
    );
  } finally {
    rmSync(cups.bin, { recursive: true, force: true });
  }
});

test('from a dialog over another, each closes on its own', async () => {
  await withApp(async (window) => {
    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-about').click();
    await expect(window.getByTestId('about-close')).toBeFocused();
    await window.getByTestId('about-notices').click();
    await expect(window.getByTestId('notices-close')).toBeFocused();
    await window.getByTestId('notices-report').click();
    await expectOnlyTheReport(window);

    await window.keyboard.press('Escape');
    await expect(report(window)).toHaveCount(0);
    await expect(window.getByTestId('notices-report')).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('notices')).toHaveCount(0);
    await expect(window.getByTestId('about-dialog')).toBeVisible();

    // A key pressed with the focus lost goes back to what had it, and Enter
    // presses nothing there: the maker was not on it (QA2-1).
    await window.evaluate(() => (document.activeElement as HTMLElement).blur());
    await window.keyboard.press('Enter');
    await expect(window.getByTestId('about-notices')).toBeFocused();
    await expect(window.getByTestId('notices')).toHaveCount(0);
    await expect(window.getByTestId('about-dialog')).toBeVisible();
  });
});

test('a yes-or-no question and the report itself do not have it', async () => {
  await withApp(async (window, app) => {
    await window.getByTestId('report-open').click();
    await expect(report(window)).toBeVisible();
    await expect(window.getByTestId('report-dialog-report')).toHaveCount(0);
    await window.keyboard.press('Escape');

    await drawAPanel(window, { parts: '1' });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await expect(window.getByTestId('unsaved-dialog')).toBeVisible();
    await expect(window.getByTestId('unsaved-dialog-report')).toHaveCount(0);
  });
});

test('the longest title keeps clear of it, in German in the smallest window', async () => {
  await withApp(
    async (window) => {
      await openSettings(window);
      await window.getByTestId('settings-tab-language').click();
      await window.getByTestId('setting-language').click();
      await window.getByRole('option', { name: 'Deutsch' }).click();
      await window.keyboard.press('Escape');
      await fromProjectMenu(window, 'save-template');
      const dialog = window.getByTestId('save-template-dialog');
      const title = dialog.getByRole('heading', { level: 2 });
      await expect(title).toHaveText('Als Vorlage speichern');
      // The longest title in the catalogue, put in the narrowest dialog.
      await title.evaluate((heading) => {
        heading.textContent = 'SVG exportiert — bitte Hinweise prüfen';
      });
      const text = (await title.boundingBox())!;
      const button = (await window.getByTestId('save-template-dialog-report').boundingBox())!;
      const close = (await window.getByTestId('save-template-dialog-x').boundingBox())!;
      const frame = (await dialog.boundingBox())!;
      expect(text.x + text.width).toBeLessThanOrEqual(button.x);
      expect(button.x + button.width).toBeLessThanOrEqual(close.x);
      expect(close.x + close.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(button.y).toBe(close.y);
      await expect(title).toBeInViewport({ ratio: 1 });
    },
    { size: [860, 600] },
  );
});

/** The colours of a picture of the window at some of its points. */
async function coloursAt(
  window: Page,
  url: string,
  points: readonly (readonly [number, number])[],
): Promise<number[][]> {
  return window.evaluate(
    async ({ url, points }) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const scale = image.width / globalThis.innerWidth;
      return points.map(([x, y]) => [
        ...context.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3),
      ]);
    },
    { url, points },
  );
}

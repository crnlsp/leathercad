import { expect, test, type ElectronApplication } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { launchApp } from './launchApp.js';

/**
 * Help that leads somewhere (9.33). The system browser is stubbed in the main
 * process, so nothing is opened and no issue page is fetched.
 */

const REPOSITORY = 'https://github.com/crnlsp/leathercad';

const opened = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as unknown as { openedUrls: string[] }).openedUrls);

test('Help and F1 open the guide, Report a problem the dialog, About the source', async () => {
  const app = await launchApp({ startScreen: true });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await app.evaluate(({ shell }) => {
      const urls: string[] = [];
      (globalThis as unknown as { openedUrls: string[] }).openedUrls = urls;
      shell.openExternal = async (url) => void urls.push(url);
    });
    // A development build reads develop's guide; a packaged one, its tag's (R17).
    const build = await app.evaluate(({ app: electron }) => ({
      version: electron.getVersion(),
      packaged: electron.isPackaged,
    }));
    const ref = build.packaged ? `leathercad-v${build.version}` : 'develop';
    const guide = `${REPOSITORY}/blob/${ref}/docs/getting-started.md`;

    await window.keyboard.press('F1');
    await expect.poll(() => opened(app)).toEqual([guide]);

    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-getting-started').click();
    await expect.poll(() => opened(app)).toEqual([guide, guide]);

    // *Report a problem…* opens the corner button's own dialog (U.36), not a page.
    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-report').click();
    await expect(window.getByTestId('report-dialog')).toBeVisible();
    await window.keyboard.press('Escape');
    expect(await opened(app)).toHaveLength(2);

    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-about').click();
    await window.getByRole('link', { name: 'Source code on GitHub' }).click();
    await expect.poll(async () => (await opened(app))[2]).toBe(REPOSITORY);
  } finally {
    await closeApp(app);
  }
});

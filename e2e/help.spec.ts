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

test('Help and F1 open the guide, Report a problem an issue, About the source', async () => {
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

    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-report').click();
    await expect.poll(async () => (await opened(app)).length).toBe(3);
    const issue = new URL((await opened(app))[2]!);
    const facts = await app.evaluate(({ app: electron }) => ({
      version: electron.getVersion(),
      platform: process.platform,
      arch: process.arch,
    }));
    const system = { linux: 'Linux', win32: 'Windows', darwin: 'macOS' }[
      facts.platform as 'linux' | 'win32' | 'darwin'
    ];
    expect(issue.origin + issue.pathname).toBe(`${REPOSITORY}/issues/new`);
    expect([...issue.searchParams]).toEqual([
      ['template', 'bug_report.yml'],
      ['version', `v${facts.version}`],
      ['os', `${system} ${facts.arch}`],
      // The window's, its region with it: `en-US` on a machine set to US English.
      ['language', await window.evaluate(() => document.documentElement.lang)],
    ]);

    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-about').click();
    await window.getByRole('link', { name: 'Source code on GitHub' }).click();
    await expect.poll(async () => (await opened(app))[3]).toBe(REPOSITORY);
  } finally {
    await closeApp(app);
  }
});

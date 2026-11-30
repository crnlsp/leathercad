import { _electron as electron, expect, test } from '@playwright/test';

import { closeApp } from '../closeApp.js';

/**
 * The installer spec's §6, last step, on a Windows runner (release-checks.yml):
 * uninstalled and installed again, the app finds the maker's template and the
 * key they moved, because the uninstaller never takes %APPDATA%\leathercad.
 * `tools/ci/windows-install.ps1` seeds them, uninstalls, checks the folder byte
 * for byte, and installs; this is the app reading them.
 *
 * Only for an app installed over seeded data: launched as it is, never through
 * `launchApp`, which would start its folder empty.
 */

const INSTALLED = process.env['LEATHERCAD_REINSTALLED'] ?? '';

test.skip(INSTALLED === '', 'needs an app reinstalled over seeded data: LEATHERCAD_REINSTALLED');

test('reinstalled, the app keeps the maker’s template and the key they moved', async () => {
  const app = await electron.launch({ executablePath: INSTALLED, args: [] });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-screen')).toBeVisible({ timeout: 30_000 });
    await window.getByTestId('start-new').click();

    // Their template, under Mine.
    await window.getByTestId('project-menu').click();
    await window.getByTestId('new-template').click();
    await expect(window.getByRole('dialog')).toContainText('My card holder');
    await window.keyboard.press('Escape');

    // Their key: Q for the Rectangle tool.
    await window.getByTestId('tool-select').click();
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('q');
    await expect(window.getByTestId('tool-rectangle')).toHaveClass(/active/);
  } finally {
    await closeApp(app);
  }
});

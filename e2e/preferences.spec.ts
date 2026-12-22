import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { drawAPanel, openApp } from './launchApp.js';
import { closeActiveTab, fromProjectMenu } from './projectMenu.js';
import { resizeWindow } from './windowSize.js';
import { openSettings } from './openSettings.js';
import { expectFeatures, expectPieces, expectSelected, expectNothingSelected } from './counts.js';
import { choose, expectChosen, openSelect } from './select.js';

/**
 * Slice 8.2: the app remembers how the maker likes it, and what they worked
 * on last. Each launch here is given the config directory it shares with the
 * next, which is what a restart is.
 */

// The frame is sized for a wide rail, so its remembered state shows.
const launch = (configHome: string, env: Readonly<Record<string, string>> = {}) =>
  openApp({ env: { XDG_CONFIG_HOME: configHome, ...env }, size: [1400, 860] });

/** The names under the Project menu's *Recent projects* (8.7), as it shows them now. */
async function recentNames(window: Page): Promise<string[]> {
  await window.getByTestId('project-menu').click();
  const names = await window
    .getByRole('group', { name: 'Recent projects' })
    .locator('.menu-label')
    .allTextContents();
  await window.keyboard.press('Escape');
  return names;
}

test('the legend and the tool rail are as the maker left them', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-prefs-'));

  const first = await launch(configHome);
  try {
    await drawAPanel(first.window);
    const toggle = first.window.getByTestId('canvas-legend-toggle');
    // The legend opens with names by default (U.10, R-09); the maker folds it.
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await expect(first.window.getByTestId('tool-rail')).not.toHaveClass(/collapsed/);
    await first.window.getByTestId('rail-toggle').click();
    await expect(first.window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome);
  try {
    await expect(second.window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
    await drawAPanel(second.window);
    // The maker's fold was remembered, not the default.
    await expect(second.window.getByTestId('canvas-legend-toggle')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  } finally {
    await closeApp(second.app);
  }
});

test('a small window folds the legend for the session, not the file (U.10, R-09)', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-legend-'));

  const first = await launch(configHome);
  try {
    await drawAPanel(first.window);
    const toggle = first.window.getByTestId('canvas-legend-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // 1024 px wide or narrower folds it, with the maker touching nothing.
    await resizeWindow(first.app, first.window, 1024, 800);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Wide again: the maker's choice was never written, so it opens again.
    await resizeWindow(first.app, first.window, 1400, 860);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome);
  try {
    await drawAPanel(second.window);
    // Under 720 px tall folds it too.
    await resizeWindow(second.app, second.window, 1400, 700);
    await expect(second.window.getByTestId('canvas-legend-toggle')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  } finally {
    await closeApp(second.app);
  }
});

test('an upgraded install opens the legend with names too (U.10, R-09)', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-legend-v1-'));
  // A version 1 file: it wrote `legendOpen: false` out whenever any preference
  // changed, so its false is not a choice. The upgrade resets it once, and
  // everything else the file held survives.
  mkdirSync(join(configHome, 'leathercad'), { recursive: true });
  writeFileSync(
    join(configHome, 'leathercad', 'preferences.json'),
    JSON.stringify({ version: 1, legendOpen: false, toolRailCollapsed: true }),
  );

  const first = await launch(configHome);
  try {
    await drawAPanel(first.window);
    await expect(first.window.getByTestId('canvas-legend-toggle')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(first.window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
  } finally {
    await closeApp(first.app);
  }
});

test('a recent project reopens from the Project menu after a restart (8.7)', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-recent-'));
  const project = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Wallet v1.2.lcp');

  const first = await launch(configHome);
  try {
    expect(await recentNames(first.window)).toEqual([]);

    await first.app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, project);
    await drawAPanel(first.window);
    await first.window.keyboard.press('ControlOrMeta+s');
    await expect(first.window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Wallet v1\.2/,
    );
    await expect.poll(() => recentNames(first.window)).toEqual(['Wallet v1.2']);
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome);
  try {
    // Its tab came back with the restart (8.12); closed, the project is
    // chosen from the menu, not a dialog: the main process grants the path
    // because it is on its own list.
    await expect(second.window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Wallet v1\.2/,
    );
    await closeActiveTab(second.window);
    await expect(second.window.getByTestId('start-screen')).toBeVisible();
    await second.window.getByTestId('project-menu').click();
    await second.window.getByRole('menuitem', { name: /Wallet v1\.2/ }).click();

    await expectPieces(second.window, '1');
    await expect(second.window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Wallet v1\.2/,
    );
    // Saved back where it came from, without a dialog: the grant covers it.
    await second.window.keyboard.press('ControlOrMeta+s');
    await expect(second.window.getByTestId('file-error')).toHaveCount(0);
  } finally {
    await closeApp(second.app);
  }
});

test('Settings opens on General from the gear and Ctrl+, and Ctrl+/ and ? open the shortcut sheet (8.7, U.32)', async () => {
  const { app, window } = await launch(mkdtempSync(join(tmpdir(), 'leathercad-e2e-keys-')));
  try {
    const dialog = window.getByTestId('settings-dialog');

    await openSettings(window);
    await expect(window.getByTestId('settings-pane-general')).toBeVisible();
    await expect(window.getByTestId('settings-tab-general')).toBeFocused();
    await window.keyboard.press('ArrowDown');
    await expect(window.getByTestId('settings-pane-appearance')).toBeVisible();
    // A letter typed in Settings does not change the tool behind it.
    await expect(window.getByTestId('tool-rectangle')).toHaveClass(/active/);
    await window.keyboard.press('c');
    await expect(window.getByTestId('tool-circle')).not.toHaveClass(/active/);
    await window.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await window.keyboard.press('ControlOrMeta+,');
    await expect(window.getByTestId('settings-pane-general')).toBeVisible();
    await window.getByTestId('settings-dialog-x').click();
    await expect(dialog).toHaveCount(0);

    const sheet = window.getByTestId('shortcut-sheet');
    await window.keyboard.press('ControlOrMeta+/');
    await expect(sheet).toContainText('Export PDF');
    await expect(sheet).toContainText('Rectangle');
    await window.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await window.keyboard.press('Shift+?');
    await expect(sheet).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    // Typing is typing: none of the three opens anything from a text field.
    await fromProjectMenu(window, 'rename');
    const name = window.getByTestId('project-name-input');
    await name.fill('Wallet');
    await name.press('Shift+?');
    await name.press('ControlOrMeta+/');
    await name.press('ControlOrMeta+,');
    await expect(name).toHaveValue('Wallet?');
    await expect(dialog).toHaveCount(0);
    await expect(sheet).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('a setting applies at once and is kept, and Clear list empties the recent projects (8.7)', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-settings-'));
  const project = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Strap.lcp');

  const first = await launch(configHome);
  try {
    // The legend shows only once there is something drawn for it to explain.
    await drawAPanel(first.window);
    await openSettings(first.window);
    await first.window.getByTestId('settings-tab-appearance').click();
    // It opens by default (U.10); the setting folds it away at once.
    await first.window.getByTestId('setting-legend-open').uncheck();
    await first.window.getByTestId('settings-dialog-x').click();
    await expect(first.window.getByTestId('canvas-legend-toggle')).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    await first.app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, project);
    await first.window.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => recentNames(first.window)).toEqual(['Strap']);
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome);
  try {
    await openSettings(second.window);
    await second.window.getByTestId('settings-tab-appearance').click();
    await expect(second.window.getByTestId('setting-legend-open')).not.toBeChecked();

    await second.window.getByTestId('settings-tab-general').click();
    const general = second.window.getByTestId('settings-pane-general');
    await expect(general).toContainText('1 project is listed now.');
    await general.getByTestId('clear-recent').click();
    await expect(general).toContainText('No projects are listed now.');
    await expect(general.getByTestId('clear-recent')).toBeDisabled();
    // Closed by its button: the disabled Clear list no longer holds focus.
    await second.window.getByTestId('settings-dialog-x').click();
    expect(await recentNames(second.window)).toEqual([]);
  } finally {
    await closeApp(second.app);
  }
});

test('Smart guides is on until the maker turns it off, and stays off (3.20)', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-guides-'));
  const stored = join(configHome, 'leathercad', 'preferences.json');

  const first = await launch(configHome);
  try {
    await openSettings(first.window);
    const toggle = first.window.getByTestId('setting-smart-guides');
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await first.window.getByTestId('settings-dialog-x').click();
    // The app's preference, never the project's.
    await expect
      .poll(() => existsSync(stored) && JSON.parse(readFileSync(stored, 'utf8')).smartGuides)
      .toBe(false);
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome);
  try {
    await openSettings(second.window);
    await expect(second.window.getByTestId('setting-smart-guides')).not.toBeChecked();
  } finally {
    await closeApp(second.app);
  }
});

test('hiding a part lets go of what was selected in it (Q14)', async () => {
  const { window, app } = await launch(mkdtempSync(join(tmpdir(), 'leathercad-e2e-hide-')));
  try {
    await drawAPanel(window, { parts: '1' });
    await window.getByTestId('tool-select').click();
    await window
      .getByTestId('parts-list')
      .getByRole('treeitem', { name: /Outline/ })
      .click();
    await expectSelected(window, '1', 'pieces');

    await window
      .getByTestId('parts-list')
      .locator('[data-testid^="part-visible-"]')
      .first()
      .click();
    await expectNothingSelected(window);

    // Delete now has nothing to act on, so the hidden outline is still there.
    await window.getByTestId('editor-canvas').hover();
    await window.keyboard.press('Delete');
    await expectFeatures(window, '1');
  } finally {
    await closeApp(app);
  }
});

test('the interface language follows the system, or keeps the one chosen, at once and after a restart (ADR 0018)', async () => {
  const configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-language-'));
  // qaa is reserved for local use. A real language joining the registry must
  // not turn this unsupported-language fallback scenario into a supported one.
  const unavailable = { LANGUAGE: 'qaa', LC_ALL: 'qaa.UTF-8', LANG: 'qaa.UTF-8' };

  const first = await launch(configHome, unavailable);
  try {
    const system = await first.app.evaluate(({ app }) => app.getPreferredSystemLanguages());
    await openSettings(first.window);
    await first.window.getByTestId('settings-tab-language').click();
    const choice = first.window.getByTestId('setting-language');

    await expectChosen(choice, 'system');
    const languages = await openSelect(choice);
    await expect(languages.getByRole('option').first()).toHaveText('Follow system (English)');
    await expect(languages.locator('[data-value="en"]')).toHaveText('English');
    await choice.page().keyboard.press('Escape');
    // Linux takes the system's languages from the environment; Windows and
    // macOS from their settings, which a test does not change.
    if (process.platform === 'linux') {
      expect(system[0]).toBe('qaa');
      await expect(first.window.getByTestId('language-unavailable')).toHaveText(
        'Your system’s language, qaa, is not available yet, so LeatherCAD is in English.',
      );
    }
    await expect(first.window.locator('html')).toHaveAttribute('lang', /^en/);
    await expect(
      first.window.getByRole('link', { name: 'Help translate it into your language' }),
    ).toHaveAttribute('href', 'https://github.com/crnlsp/leathercad#translations');

    // Applied at once, and kept: nothing to save, nothing to cancel.
    await choose(choice, 'en');
    await expectChosen(choice, 'en');
    await expect(first.window.getByTestId('language-unavailable')).toHaveCount(0);
    // The file lands in the background, and until it does there is none: a
    // poll whose read throws ends at once instead of asking again.
    const stored = join(configHome, 'leathercad', 'preferences.json');
    await expect
      .poll(() => (existsSync(stored) ? JSON.parse(readFileSync(stored, 'utf8')) : {}))
      .toMatchObject({ language: 'en' });
  } finally {
    await closeApp(first.app);
  }

  const second = await launch(configHome, unavailable);
  try {
    await openSettings(second.window);
    await second.window.getByTestId('settings-tab-language').click();
    await expectChosen(second.window.getByTestId('setting-language'), 'en');
  } finally {
    await closeApp(second.app);
  }
});

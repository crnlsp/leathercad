import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { closeApp, crashApp } from './closeApp.js';
import { ONE_PRINTER, fakeCups } from './fakeCups.js';
import {
  drawAPanel,
  expectNoViolations,
  freshStateHome,
  launchApp,
  openApp,
  openSample,
  recoveryCopies,
} from './launchApp.js';
import { activeTab, fromProjectMenu } from './projectMenu.js';
import { chooseSvg } from './svgPatterns.js';

/**
 * Every dialog in one frame (U.27), each with its kind and where its focus
 * starts by the one rule: Cancel where something is destroyed, the main
 * action where something is done, the control asked with where words or a
 * choice come first, Close where there is only something to read. Each has a
 * ✕, closes on Escape, is no taller than what it holds (Print and Settings
 * keep a height of their own), and passes the axe scan; a main action not
 * destructive is drawn in one colour; and a message is its dialog's description,
 * so a screen reader says it. Each has the focus from the moment it is on the
 * page: a key pressed as it opens is not lost.
 *
 * A dialog added to the app is added here, with its kind.
 */
type Kind = 'destroys' | 'acts' | 'asks' | 'tells';

interface Opened {
  /** Its test id. */
  readonly dialog: string;
  /** What has the focus as it opens. */
  readonly focus: string;
  /** Its body is a page to read, not a message: not said whole as it opens. */
  readonly page?: true;
}

type Watched = typeof globalThis & { __withoutFocus: string[] };

/** Notes, from now on, each dialog that comes onto the page before the focus is in it. */
async function watchFocus(window: Page): Promise<void> {
  await window.evaluate(() => {
    const without: string[] = ((globalThis as Watched).__withoutFocus = []);
    const seen = new WeakSet<Element>();
    new MutationObserver(() => {
      for (const dialog of document.querySelectorAll<HTMLElement>('[aria-modal="true"]')) {
        if (seen.has(dialog)) continue;
        seen.add(dialog);
        if (!dialog.contains(document.activeElement)) without.push(dialog.dataset['testid'] ?? '');
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

/** What every dialog must be, as it opens; then Escape, which closes it. */
async function expectFrame(window: Page, name: string, kind: Kind, opened: Opened): Promise<void> {
  const dialog = window.getByTestId(opened.dialog);
  await expect(dialog, name).toBeVisible();
  await expect(dialog.getByTestId(`${opened.dialog}-x`), `${name}: its ✕`).toBeVisible();
  await expect(dialog.getByTestId(opened.focus), `${name} (${kind}): focus`).toBeFocused();
  const without = await window.evaluate(() => (globalThis as Watched).__withoutFocus.splice(0));
  expect.soft(without, `${name}: on the page before it had the focus`).toEqual([]);
  await expect(dialog.getByRole('heading', { level: 2 }), `${name}: titled`).toHaveCount(1);
  // A message is said as its dialog opens, not only its title: focus is on a
  // button under it, and a screen reader reads on from there.
  if (kind === 'destroys' || (kind === 'tells' && opened.page !== true)) {
    await expect(dialog, `${name}: its message`).toHaveAccessibleDescription(/\S/);
  }
  const unnamed = await dialog
    .locator('div[tabindex="0"], pre[tabindex="0"]')
    .evaluateAll((stops) =>
      stops
        .filter((stop) => stop.role === null || !stop.matches('[aria-label], [aria-labelledby]'))
        .map((stop) => stop.className),
    );
  expect(unnamed, `${name}: what Tab stops on and nothing names`).toEqual([]);
  const fits = await dialog.evaluate((element: HTMLElement) => {
    const shown = element.getBoundingClientRect().height;
    const body = element.querySelector<HTMLElement>('.dialog-body');
    // As tall as what it holds, or the window's room, where its body scrolls.
    return body === null
      ? false
      : body.scrollHeight <= body.clientHeight + 1 || shown >= globalThis.innerHeight - 65;
  });
  expect(fits, `${name}: no taller than its content, or its body scrolls`).toBe(true);
  const colours = await dialog
    .locator('.dialog-actions .tool.primary:not(.danger)')
    .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor));
  for (const colour of colours) expect(colour, `${name}: the main action's colour`).toBe(PRIMARY);
  await expectNoViolations(window, name);
  await window.keyboard.press('Escape');
  await expect(dialog, `${name}: Escape closes it`).toHaveCount(0);
}

/** The main action's one colour: the paper's (`--primary`). */
const PRIMARY = 'rgb(241, 238, 232)';

async function size(app: ElectronApplication, width: number, height: number): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w!, h!),
    [width, height],
  );
}

for (const [width, height] of [
  [1440, 900],
  [860, 700],
] as const) {
  test(`every dialog in the window, at ${String(width)} × ${String(height)} (U.27)`, async () => {
    test.setTimeout(180_000);
    const cups = fakeCups(ONE_PRINTER);
    // No CUPS on Windows: Print saves a PDF there instead.
    const { app, window } = await openApp(
      process.platform === 'win32'
        ? {}
        : { env: { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` } },
    );
    const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-dialogs-'));
    try {
      await openSample(window);
      await size(app, width, height);
      await watchFocus(window);

      await window.getByTestId('project-menu').click();
      await window.getByTestId('menu-settings').click();
      await expectFrame(window, 'Settings', 'asks', {
        dialog: 'settings-dialog',
        focus: 'settings-tab-general',
      });

      await window.getByTestId('help-menu').click();
      await window.getByTestId('help-shortcuts').click();
      await expectFrame(window, 'Keyboard shortcuts', 'asks', {
        dialog: 'shortcut-sheet',
        focus: 'shortcut-filter',
      });

      await window.getByTestId('report-open').click();
      await expectFrame(window, 'Report a problem', 'asks', {
        dialog: 'report-dialog',
        focus: 'report-what',
      });

      await window.getByTestId('help-menu').click();
      await window.getByTestId('help-about').click();
      await expectFrame(window, 'About', 'tells', {
        dialog: 'about-dialog',
        focus: 'about-close',
        page: true,
      });
      await window.getByTestId('help-menu').click();
      await window.getByTestId('help-about').click();
      await window.getByTestId('about-notices').click();
      await expectFrame(window, 'Third-party notices', 'tells', {
        dialog: 'notices',
        focus: 'notices-close',
        page: true,
      });
      await window.keyboard.press('Escape');

      await fromProjectMenu(window, 'new-template');
      await expectFrame(window, 'New project from template', 'asks', {
        dialog: 'template-dialog',
        focus: 'template-search',
      });
      await fromProjectMenu(window, 'insert-pieces');
      await expectFrame(window, 'Insert pieces from template', 'asks', {
        dialog: 'template-dialog',
        focus: 'template-search',
      });
      await fromProjectMenu(window, 'save-template');
      await expectFrame(window, 'Save as template', 'asks', {
        dialog: 'save-template-dialog',
        focus: 'template-name',
      });

      await window.getByTestId('export-pdf').click();
      await expectFrame(window, 'Export PDF', 'acts', {
        dialog: 'export-dialog',
        focus: 'export-go',
      });

      await window.getByTestId('export-more').click();
      await window.getByTestId('export-svg').click();
      await expectFrame(window, 'Export SVG', 'acts', {
        dialog: 'export-dialog',
        focus: 'export-go',
      });

      await chooseSvg(app, 'cardHolder');
      await fromProjectMenu(window, 'import-svg');
      await expectFrame(window, 'SVG import', 'acts', {
        dialog: 'svg-import-dialog',
        focus: 'svg-import-open',
      });
      await chooseSvg(app, 'unitless');
      await fromProjectMenu(window, 'import-svg');
      await expectFrame(window, 'SVG import, nothing to import until a scale is chosen', 'acts', {
        dialog: 'svg-import-dialog',
        focus: 'svg-import-cancel',
      });
      await chooseSvg(app, 'broken');
      await fromProjectMenu(window, 'import-svg');
      await expectFrame(window, 'A file that could not be read', 'tells', {
        dialog: 'file-notice',
        focus: 'file-notice-close',
      });

      // An older project whose folds said different thicknesses (9.1a), then away with its tab.
      await app.evaluate(
        ({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
        },
        resolve(import.meta.dirname, '../fixtures/format/v17-fold-thickness.lcp'),
      );
      await window.keyboard.press('ControlOrMeta+o');
      await expectFrame(window, 'What opening it kept', 'tells', {
        dialog: 'opened-notice',
        focus: 'opened-notice-close',
      });
      await window.keyboard.press('ControlOrMeta+w');

      // Print waits for its printers, then takes the focus; it is never pressed.
      await window.getByTestId('print').click();
      await expectFrame(window, 'Print', 'acts', {
        dialog: 'print-preview',
        focus: process.platform === 'win32' ? 'print-save-pdf' : 'print-submit',
      });

      // Moved to the Trash: a saved project, and the Trash a stand-in.
      await app.evaluate(
        ({ dialog, shell }, path) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
          shell.trashItem = async () => undefined;
        },
        join(dir, 'Belt.lcp'),
      );
      await window.keyboard.press('ControlOrMeta+s');
      // Said, not only on the disk: the app knows its own save only then, and a
      // write before it is taken for the app's.
      await expect(window.getByTestId('announce-save')).toHaveText('Saved');

      // A save over what another program wrote meanwhile (QA3).
      copyFileSync(
        resolve(import.meta.dirname, '../fixtures/projects/belt.lcp'),
        join(dir, 'Belt.lcp'),
      );
      await window.keyboard.press('ControlOrMeta+s');
      await expectFrame(window, 'Replace a newer file', 'destroys', {
        dialog: 'overwrite-dialog',
        focus: 'overwrite-cancel',
      });
      await window.getByTestId('outside-keep').click();

      await activeTab(window).click({ button: 'right' });
      await window.getByTestId('tab-trash').click();
      await expectFrame(window, 'Move to Trash', 'destroys', {
        dialog: 'trash-dialog',
        focus: 'trash-dialog-close',
      });

      // Delete, from the keys: a feature something else follows.
      await size(app, 1440, 900);
      await window.getByTestId('parts-list').getByText('Outline').first().click();
      await size(app, width, height);
      await window.getByTestId('editor-canvas').focus();
      await window.keyboard.press('Delete');
      await expectFrame(window, 'Delete', 'destroys', {
        dialog: 'delete-dialog',
        focus: 'delete-cancel',
      });

      await drawAPanel(window, { left: 400 });
      await window.keyboard.press('ControlOrMeta+w');
      await expectFrame(window, 'Unsaved changes', 'destroys', {
        dialog: 'unsaved-dialog',
        focus: 'unsaved-cancel',
      });

      await window.keyboard.press('ControlOrMeta+n');
      await drawAPanel(window, { parts: '1' });
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
      await expectFrame(window, 'Unsaved projects', 'destroys', {
        dialog: 'unsaved-projects-dialog',
        focus: 'unsaved-projects-cancel',
      });

      // What an export left out: a stitch line too far in to fit.
      await size(app, 1440, 900);
      const panel = window.getByTestId('property-panel');
      await panel.getByTestId('add-stitch-line').click();
      await window.getByTestId('parts-list').getByText('Stitch line').click();
      const margin = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
      await margin.fill('60');
      await margin.press('Enter');
      await size(app, width, height);
      await app.evaluate(
        ({ dialog }, path) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
        },
        join(dir, 'out.svg'),
      );
      await window.getByTestId('export-more').click();
      await window.getByTestId('export-svg').click();
      await window.getByTestId('export-go').click();
      await expectFrame(window, 'Export notice', 'tells', {
        dialog: 'export-notice',
        focus: 'export-notice-close',
      });

      // A dialog that fails, in the same frame.
      await window.getByTestId('project-menu').click();
      await window.getByTestId('menu-settings').click();
      await window.evaluate(() =>
        globalThis.dispatchEvent(new CustomEvent('leathercad:fail-render', { detail: 'settings' })),
      );
      await expectFrame(window, 'A dialog that failed', 'tells', {
        dialog: 'failure-settings',
        focus: 'failure-settings-close',
      });
    } finally {
      await closeApp(app);
      rmSync(dir, { recursive: true, force: true });
      rmSync(cups.bin, { recursive: true, force: true });
    }
  });

  test(`the dialogs a start opens with, at ${String(width)} × ${String(height)} (U.27)`, async () => {
    const state = freshStateHome();
    const env = { LEATHERCAD_RECOVERY_INTERVAL_MS: '250' };
    const first = await launchApp({ state, env });
    try {
      await drawAPanel(await first.firstWindow(), { parts: '1' });
      await expect.poll(() => recoveryCopies(state).length, { timeout: 10_000 }).toBeGreaterThan(0);
    } finally {
      await crashApp(first);
    }
    const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
    mkdirSync(join(config, 'leathercad'), { recursive: true });
    writeFileSync(
      join(config, 'leathercad', 'preferences.json'),
      JSON.stringify({ version: 1, recentFiles: [join(config, 'moved away.lcp')] }),
    );
    const second = await launchApp({ state, env: { ...env, XDG_CONFIG_HOME: config } });
    try {
      const window = await second.firstWindow();
      await size(second, width, height);
      await watchFocus(window);
      await expectFrame(window, 'Recovery', 'acts', {
        dialog: 'recovery-dialog',
        focus: 'recovery-recover',
      });
      await window.getByTestId('project-menu').click();
      await window.getByTestId('recent-0').click();
      await expectFrame(window, 'A recent project that is gone', 'tells', {
        dialog: 'recent-gone',
        focus: 'recent-gone-close',
      });
      await second.evaluate(
        ({ app }, path) => app.emit('open-file', { preventDefault() {} }, path),
        join(config, 'moved away.lcp'),
      );
      await expectFrame(window, 'A file not opened', 'tells', {
        dialog: 'unopened',
        focus: 'unopened-close',
      });
    } finally {
      await closeApp(second);
      rmSync(state, { recursive: true, force: true });
    }
  });
}

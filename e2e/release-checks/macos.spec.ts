import { execFile } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { closeApp } from '../closeApp.js';
import { expectPieces } from '../counts.js';
import { freshStateHome, openApp, openSample, recoveryCopies } from '../launchApp.js';
import { e2eExecutable } from '../packagedApp.js';
import { activeTab } from '../projectMenu.js';

/**
 * The release checklist's macOS checks (12–14, and 15.8), on the packaged app
 * on a Mac — in CI, GitHub's macOS runner, which is a Mac without a person at
 * it: what it shows is what macOS does with the app, not what a maker sees.
 * The checklist keeps a real Mac as the record (R10).
 */

test.skip(process.platform !== 'darwin', 'macOS only: its window flag, menu and Dock');

const run = promisify(execFile);
const BIFOLD = resolve(import.meta.dirname, '../../fixtures/projects/bifold-wallet.lcp');

/** The .app the packaged binary is in: Launch Services opens it by its bundle. */
function bundle(): string {
  return resolve(dirname(e2eExecutable() ?? ''), '..', '..');
}

/**
 * ⌘ and a key, as the keyboard sends it: through the window server to the
 * frontmost app, where the menu's key equivalents hear it before the page.
 * Playwright's keys go to the page alone. Needs the runner to let
 * `osascript` post events (Accessibility); where it does not, false.
 */
async function nativeCommandKey(app: ElectronApplication, key: string): Promise<boolean> {
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    electronApp.focus({ steal: true });
    BrowserWindow.getAllWindows()[0]?.focus();
  });
  try {
    await run('osascript', [
      '-e',
      `tell application "System Events" to keystroke "${key}" using command down`,
    ]);
    return true;
  } catch {
    return false;
  }
}

/** Counts the page's keydowns of ⌘ and `key`, so a native key can be seen to arrive. */
async function countCommandKeys(window: Page, key: string): Promise<() => Promise<number>> {
  await window.evaluate((watched) => {
    const seen = { count: 0 };
    (globalThis as { commandKeys?: typeof seen }).commandKeys = seen;
    globalThis.addEventListener(
      'keydown',
      (event) => {
        if (event.metaKey && event.key.toLowerCase() === watched) seen.count += 1;
      },
      { capture: true },
    );
  }, key);
  return () =>
    window.evaluate(() => (globalThis as { commandKeys?: { count: number } }).commandKeys!.count);
}

test('§12 the window’s edited flag: none when saved, the dot after an edit, gone after Save', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-mac-12-'));
  const file = join(dir, 'Wallet.lcp');
  copyFileSync(BIFOLD, file);
  const { app, window } = await openApp({ args: [file] });
  const edited = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isDocumentEdited());
  try {
    await expectPieces(window, '3');
    expect(await edited()).toBe(false);
    await window.getByTestId('parts-list').getByText('Lining', { exact: true }).click();
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('ArrowRight');
    await expect.poll(edited).toBe(true);
    await window.keyboard.press('Meta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect.poll(edited).toBe(false);
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('§13 ⌘A outside a text field highlights nothing; in a field it selects that field (#97)', async () => {
  const { app, window } = await openApp({ size: [1440, 900] });
  try {
    await openSample(window);
    await window.getByTestId('editor-canvas').click({ position: { x: 30, y: 30 } });
    const arrived = await countCommandKeys(window, 'a');
    const sent = await nativeCommandKey(app, 'a');
    await expect
      .poll(arrived, { timeout: 3000 })
      .toBeGreaterThan(0)
      .catch(() => undefined);
    test.skip(
      !sent || (await arrived()) === 0,
      'this runner does not let a script send the keyboard’s ⌘A (Accessibility): the check stays a person’s',
    );
    // 13.1: nothing highlighted anywhere, the Problems drawer included.
    expect(await window.evaluate(() => String(getSelection()))).toBe('');

    // 13.2: in a size in Properties, ⌘A selects that field's text and nothing else.
    // The lining's outline, which has a size.
    await window
      .locator('[data-testid^="part-section-"]', { hasText: 'Lining' })
      .locator('[data-testid^="feature-row-"]')
      .first()
      .click();
    const width = window.getByTestId('property-panel').getByLabel('Width');
    await width.click();
    await nativeCommandKey(app, 'a');
    await expect
      .poll(() =>
        width.evaluate((el) => {
          const input = el as HTMLInputElement;
          return input.selectionStart === 0 && input.selectionEnd === input.value.length;
        }),
      )
      .toBe(true);

    // 13.3: Edit › Select All from the menu bar (role selectAll): the field's
    // text in a field, and outside one nothing changes (#97).
    const selected = (): Promise<string> => window.evaluate(() => String(getSelection()));
    const fromMenu = async () => {
      await app.evaluate(({ Menu, BrowserWindow }) => {
        const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
          for (const item of items) {
            if (String(item.role).toLowerCase() === 'selectall') return item;
            const inside = item.submenu ? find(item.submenu.items) : undefined;
            if (inside) return inside;
          }
          return undefined;
        };
        const item = find(Menu.getApplicationMenu()?.items ?? []);
        item?.click(undefined, BrowserWindow.getAllWindows()[0], undefined);
      });
    };
    await fromMenu();
    await expect.poll(selected).toBe(await width.inputValue());
    await window.getByTestId('editor-canvas').click({ position: { x: 30, y: 30 } });
    const before = await selected();
    await fromMenu();
    // Proving nothing changed: the role has no event to wait for.
    await window.waitForTimeout(200);
    expect(await selected()).toBe(before);
  } finally {
    await closeApp(app);
  }
});

test('§14 a renderer that dies: the window closed, the Dock brings a new one, which offers the work back', async () => {
  const state = freshStateHome();
  const { app, window } = await openApp({
    state,
    env: { LEATHERCAD_RECOVERY_INTERVAL_MS: '500' },
  });
  try {
    await openSample(window);
    await window.getByTestId('parts-list').getByText('Lining', { exact: true }).click();
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('ArrowRight');
    await expect.poll(() => recoveryCopies(state).length).toBeGreaterThan(0);

    // Force Quit on *LeatherCAD Helper (Renderer)*, as Activity Monitor does.
    const renderer = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId(),
    );
    process.kill(renderer, 'SIGKILL');
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.webContents.isCrashed(),
        ),
      )
      .toBe(true);
    // The window closed; on macOS the app lives on, with no window.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
      .toBe(0);

    // LeatherCAD clicked in the Dock: Launch Services reopens the running app.
    const next = app.waitForEvent('window');
    await run('open', ['-a', bundle()]);
    const reopened = await next;
    const offer = reopened.getByTestId('recovery-dialog');
    await expect(offer).toBeVisible({ timeout: 30_000 });
    await offer.getByTestId('recovery-recover').click();
    await expectPieces(reopened, '3');
    await expect(reopened.getByTestId('announce-save')).toHaveText('Unsaved changes');
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('§15.8 ⌘W closes the tab, not the window, and the Window menu has no Close on ⌘W', async () => {
  const { app, window } = await openApp();
  try {
    const onCommandW = await app.evaluate(({ Menu }) => {
      const found: string[] = [];
      const walk = (items: Electron.MenuItem[], path: string): void => {
        for (const item of items) {
          const name = `${path}${item.label || String(item.role)}`;
          if (
            /^(Cmd|Command|CmdOrCtrl|CommandOrControl)\+W$/i.test(String(item.accelerator ?? ''))
          ) {
            found.push(name);
          }
          if (String(item.role).toLowerCase() === 'close') found.push(`${name} (role close)`);
          if (item.submenu) walk(item.submenu.items, `${name} › `);
        }
      };
      walk(Menu.getApplicationMenu()?.items ?? [], '');
      return found;
    });
    expect(onCommandW).toEqual([]);

    // Two tabs (the sample takes the pristine Untitled's place, so a new one
    // beside it); ⌘W closes the one in front, and the window stays.
    await openSample(window);
    await window.keyboard.press('Meta+n');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);
    const arrived = await countCommandKeys(window, 'w');
    const sent = await nativeCommandKey(app, 'w');
    // It arrives a moment after osascript returns: waited for, so the page's
    // own key is pressed only when the keyboard's never came.
    const came = await expect
      .poll(arrived, { timeout: 3000 })
      .toBeGreaterThan(0)
      .then(() => true)
      .catch(() => false);
    if (!sent || !came) {
      // The keyboard's ⌘W could not be sent: the page's own, as the menu
      // above leaves it nothing to take.
      await window.keyboard.press('Meta+W');
    }
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(1);
    await expect(activeTab(window)).toHaveCount(1);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  } finally {
    await closeApp(app);
  }
});

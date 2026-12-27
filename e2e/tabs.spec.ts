import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { drawAPanel, expectNoViolations, launchApp, openSample, withApp } from './launchApp.js';
import { activeTab, closeActiveTab, fromProjectMenu, renameProject } from './projectMenu.js';
import { expectPieces } from './counts.js';

/**
 * Slice 8.12: several projects in one window, a tab each, as in Notepad.
 *
 * Each tab keeps its own document, history, selection, view and camera. The
 * strip sits above the project bar, under the system's title bar.
 */

test('each tab keeps its own project, history and view', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    await openSample(window);
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    await expect(tabs).toHaveText(['Untitled', 'Bifold wallet']);

    // The wallet on its sheets; the drawing on its board, its undo intact.
    await window.getByTestId('view-sheets').click();
    await tabs.first().click();
    await expectPieces(window, '1');
    await expect(window.getByTestId('view-design')).toHaveAttribute('aria-selected', 'true');
    await expect(window.getByTestId('undo')).toBeEnabled();
    await tabs.nth(1).click();
    await expect(window.getByTestId('project-name')).toHaveText('Bifold wallet');
    await expect(window.getByTestId('view-sheets')).toHaveAttribute('aria-selected', 'true');
    await expect(window.getByTestId('undo')).toBeDisabled();
  });
});

test('Ctrl+Page Down and Up go round the tabs; the title is the active one’s', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    await openSample(window);
    await expect.poll(() => window.title()).toBe('Bifold wallet — LeatherCAD');

    await window.keyboard.press('ControlOrMeta+PageDown');
    await expectPieces(window, '1');
    // Unsaved, and the title says so.
    await expect.poll(() => window.title()).toBe('• Untitled — LeatherCAD');
    await window.keyboard.press('ControlOrMeta+PageUp');
    await expectPieces(window, '3');
  });
});

test('a tab with unsaved work shows a dot, and says so to a screen reader', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    await expect(activeTab(window)).toHaveClass(/\bunsaved\b/);
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveAccessibleName(
      'Untitled, unsaved changes',
    );
    await window.getByTestId('undo').click();
    await expect(activeTab(window)).not.toHaveClass(/\bunsaved\b/);
  });
});

test('a middle click, the close button and the keys close a tab', async () => {
  await withApp(async (window) => {
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    for (let i = 0; i < 2; i++) {
      await window.getByTestId('new-tab').click();
      await window.getByTestId('tab-new').click();
    }
    // An untouched Untitled is not replaced by New: New asks for a tab.
    await expect(tabs).toHaveCount(3);

    await window.getByTestId('project-tab').first().click({ button: 'middle' });
    await expect(tabs).toHaveCount(2);
    await closeActiveTab(window);
    await expect(tabs).toHaveCount(1);

    // Delete closes the focused tab; the last leaves the start screen.
    await tabs.first().focus();
    await window.keyboard.press('Delete');
    await expect(tabs).toHaveCount(0);
    await expect(window.getByTestId('start-screen')).toBeVisible();
  });
});

test('with every project closed the app stays open, on its start screen', async () => {
  await withApp(async (window, app) => {
    await closeActiveTab(window);
    const start = window.getByTestId('start-screen');
    await expect(start).toBeVisible();
    await expect(window.getByTestId('project-bar')).toHaveCount(0);
    expect(app.windows()).toHaveLength(1);
    await expect.poll(() => window.title()).toBe('LeatherCAD');

    // Keys that need a project do nothing; the Project menu says why.
    await window.keyboard.press('ControlOrMeta+s');
    await window.getByTestId('project-menu').click();
    await expect(window.getByTestId('save-as')).toHaveAttribute('aria-disabled', 'true');
    await window.keyboard.press('Escape');

    // The ways back in: a new project, one from a template.
    await start.getByTestId('start-new').click();
    await expectPieces(window, '0');
    await closeActiveTab(window);
    await start.getByTestId('start-template').click();
    await window.getByTestId('template-builtin:bifold-wallet').dblclick();
    await expectPieces(window, '3');
    await expectNoViolations(window, 'a project open again');
  });
});

test('the Project menu sits at the strip’s left, and Rename names the tab', async () => {
  await withApp(async (window) => {
    const menu = (await window.getByTestId('project-menu').boundingBox())!;
    const first = (await window.getByTestId('project-tab').first().boundingBox())!;
    expect(menu.x + menu.width).toBeLessThanOrEqual(first.x);
    expect(menu.y).toBeLessThan(first.y + first.height);

    await renameProject(window, 'Card holder');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveText(['Card holder']);
  });
});

test('a project saved without a name is named after its file', async () => {
  await withApp(async (window, app) => {
    const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Portfel.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect(window.getByTestId('project-name')).toHaveText('Portfel');
    await expect.poll(() => window.title()).toBe('Portfel — LeatherCAD');
  });
});

test('the tab strip passes the accessibility scan', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    await openSample(window);
    await expectNoViolations(window, 'two tabs, one unsaved');
  });
});

test('+ offers a new project, Open… and the recent projects', async () => {
  await withApp(async (window, app) => {
    const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Belt.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await closeActiveTab(window);

    await window.getByTestId('new-tab').click();
    await expect(window.getByTestId('tab-new')).toBeVisible();
    await expect(window.getByTestId('tab-open')).toBeVisible();
    await window.getByTestId('tab-recent-0').click();
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
    await expectPieces(window, '1');
  });
});

test('a new project starts on its board, wherever the focus was: R 96 Tab 60 Enter draws (QA7, U4)', async () => {
  await withApp(async (window) => {
    const board = window.getByTestId('editor-canvas');
    const box = (await board.boundingBox())!;
    // The pointer rests on the board; the keys are on a panel's button.
    await window.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await window.getByTestId('problems-toggle').focus();

    await window.keyboard.press('ControlOrMeta+n');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);
    await expect(board).toBeFocused();
    await window.keyboard.press('r');
    await window.keyboard.type('96');
    await window.keyboard.press('Tab');
    await window.keyboard.type('60');
    await window.keyboard.press('Enter');
    await expectPieces(window, '1');
    const panel = window.getByTestId('property-panel');
    await expect(panel.getByLabel('Width')).toHaveValue('96');
    await expect(panel.getByLabel('Height')).toHaveValue('60');

    // Every other way in lands there too: the Project menu, and + › New.
    await window.getByTestId('problems-toggle').focus();
    await fromProjectMenu(window, 'new');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(3);
    await expect(board).toBeFocused();
    await window.getByTestId('new-tab').focus();
    await window.keyboard.press('Enter');
    await window.getByTestId('tab-new').press('Enter');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(4);
    await expect(board).toBeFocused();
  });
});

test('the open tabs come back at the next start, the one in front in front', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const tabs = (window: Page) => window.getByTestId('tab-strip').getByRole('tab');

  await withApp(
    async (window, app) => {
      for (const [name, parts] of [
        ['Wallet', '1'],
        ['Belt', '1'],
      ] as const) {
        await app.evaluate(
          ({ dialog }, path) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
          },
          join(folder, `${name}.lcp`),
        );
        await drawAPanel(window, { parts });
        await window.keyboard.press('ControlOrMeta+S');
        await expect(window.getByTestId('announce-save')).toHaveText('Saved');
        await expect(window.getByTestId('project-name')).toHaveText(name);
        await window.keyboard.press('ControlOrMeta+n');
      }
      // Wallet in front; the empty Untitled is not kept.
      await tabs(window).first().click();
      await expect(tabs(window)).toHaveText(['Wallet', 'Belt', 'Untitled']);
    },
    { env: { XDG_CONFIG_HOME: config } },
  );

  const again = await launchApp({ env: { XDG_CONFIG_HOME: config }, startScreen: true });
  try {
    const window = await again.firstWindow();
    await expect(tabs(window)).toHaveText(['Wallet', 'Belt']);
    await expect(window.getByTestId('project-name')).toHaveText('Wallet');
    await expect(window.getByTestId('start-screen')).toHaveCount(0);
  } finally {
    await closeApp(again);
  }
});

test('a tab whose file is gone at the next start is told, by its path', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const path = join(folder, 'Wallet.lcp');
  const tab = (at: string) => ({ path: at, kept: null, view: 'design', camera: null });
  mkdirSync(join(config, 'leathercad'), { recursive: true });
  copyFileSync(resolve(import.meta.dirname, '../fixtures/projects/key-fob.lcp'), path);
  const start = async (paths: readonly string[], run: (window: Page) => Promise<void>) => {
    writeFileSync(
      join(config, 'leathercad', 'preferences.json'),
      JSON.stringify({ version: 2, session: { tabs: paths.map(tab), active: 0 } }),
    );
    const app = await launchApp({ env: { XDG_CONFIG_HOME: config }, startScreen: true });
    try {
      await run(await app.firstWindow());
    } finally {
      await closeApp(app);
    }
  };
  const [belt, bag] = [join(folder, 'Belt.lcp'), join(folder, 'Bag.lcp')];

  await start([belt, path], async (window) => {
    const told = window.getByTestId('recent-gone');
    await expect(told).toContainText(belt);
    await expect(told).toContainText('its tab wasn’t opened');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveText(['Key fob']);
    await window.keyboard.press('Escape');
    await expect(told).toHaveCount(0);
  });
  await start([belt, bag], async (window) => {
    const told = window.getByTestId('recent-gone');
    await expect(told).toContainText('2 projects are no longer there');
    await expect(told).toContainText(belt);
    await expect(told).toContainText(bag);
  });
});

test('the app starts on its start screen, and a project opened again bounces its tab', async () => {
  const app = await launchApp({ startScreen: true });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(0);
    await expect.poll(() => window.title()).toBe('LeatherCAD');

    await window.getByTestId('start-template').click();
    await window.getByTestId('template-builtin:bifold-wallet').dblclick();
    await expectPieces(window, '3');
  } finally {
    await closeApp(app);
  }
});

test('opening a project that is open already goes to its tab, which bounces', async () => {
  await withApp(async (window, app) => {
    const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Wallet.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await window.keyboard.press('ControlOrMeta+n');

    await fromProjectMenu(window, 'open');
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await expect(window.getByTestId('project-name')).toHaveText('Wallet');
    await expect(window.getByTestId('project-tab').first()).toHaveClass(/\bnudged\b/);
    await expect(window.getByTestId('already-open')).toHaveText('Wallet is open already');
  });
});

test('renaming a saved project renames its file, never over another', async () => {
  await withApp(async (window, app) => {
    const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
    await app.evaluate(
      ({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      },
      join(folder, 'Belt.lcp'),
    );
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
    writeFileSync(join(folder, 'Wallet.lcp'), 'another project');

    // Taken: nothing is renamed, and the maker is told.
    await renameProject(window, 'Wallet');
    await expect(window.getByTestId('file-notice')).toContainText('Wallet.lcp');
    // Escape is the dialog's once its Close has focus.
    await expect(window.getByTestId('file-notice-close')).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('file-notice')).toHaveCount(0);
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
    expect(existsSync(join(folder, 'Belt.lcp'))).toBe(true);
    expect(readFileSync(join(folder, 'Wallet.lcp'), 'utf8')).toBe('another project');

    // Free: the project and its file both take the name.
    await renameProject(window, 'Watch strap');
    await expect(window.getByTestId('project-name')).toHaveText('Watch strap');
    await expect(window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Watch strap\.lcp/,
    );
    expect(existsSync(join(folder, 'Belt.lcp'))).toBe(false);
    expect(existsSync(join(folder, 'Watch strap.lcp'))).toBe(true);
  });
});

test('a tab’s own menu: reload from disk, duplicate, close others, move to the Trash', async () => {
  await withApp(async (window, app) => {
    const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
    const file = join(folder, 'Belt.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    const menuOf = async (index: number): Promise<void> => {
      await window.getByTestId('project-tab').nth(index).click({ button: 'right' });
      await expect(window.getByTestId('tab-menu')).toBeVisible();
    };

    // Reload over unsaved work asks first, then reads the file as saved.
    await drawAPanel(window, { left: 350, parts: '2' });
    await menuOf(0);
    await window.getByTestId('tab-reload').click();
    await expect(window.getByTestId('unsaved-dialog')).toContainText('Reloading');
    await window.getByTestId('unsaved-discard').click();
    await expectPieces(window, '1');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');

    // A copy, unsaved and with no file, in a tab of its own.
    await menuOf(0);
    await window.getByTestId('tab-duplicate').click();
    await expect(tabs).toHaveCount(2);
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await expect(window.getByTestId('project-name').locator('..')).not.toHaveAttribute(
      'title',
      /\.lcp$/,
    );

    // Without a file, what needs one is refused and says why.
    await menuOf(1);
    await expect(window.getByTestId('tab-reload')).toHaveAttribute('aria-disabled', 'true');
    await expect(window.getByTestId('tab-trash')).toHaveAttribute('aria-disabled', 'true');
    await window.keyboard.press('Escape');

    // Close the others: the copy's unsaved work is asked about.
    await menuOf(0);
    await window.getByTestId('tab-close-others').click();
    await window.getByTestId('unsaved-discard').click();
    await expect(tabs).toHaveCount(1);

    // To the Trash, after a question, and the tab goes with it.
    await app.evaluate(({ shell }) => {
      shell.trashItem = async (path: string) => {
        (globalThis as { trashed?: string }).trashed = path;
      };
    });
    await menuOf(0);
    await window.getByTestId('tab-trash').click();
    const dialog = window.getByTestId('trash-dialog');
    await expect(dialog).toContainText('Belt.lcp');
    await expect(dialog.getByTestId('trash-dialog-close')).toBeFocused();
    await dialog.getByTestId('trash-dialog-confirm').click();
    await expect(tabs).toHaveCount(0);
    // By its real path, as the app names every file (R17): under macOS's /var,
    // a link, the dialog's path is not the one trashed.
    expect(await app.evaluate(() => (globalThis as { trashed?: string }).trashed)).toBe(
      realpathSync.native(file),
    );
  });
});

test('undoing a rename gives the file its name back, as the project gets its own (8.12)', async () => {
  await withApp(async (window, app) => {
    const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
    await app.evaluate(
      ({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      },
      join(folder, 'Belt.lcp'),
    );
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await renameProject(window, 'Watch strap');
    // The window, not the disk: the new name is linked before the old one
    // goes, and the project takes the name only once both are done.
    await expect(window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Watch strap\.lcp/,
    );
    expect(existsSync(join(folder, 'Watch strap.lcp'))).toBe(true);

    await window.getByTestId('undo').click();
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
    await expect(window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Belt\.lcp/,
    );
    expect(existsSync(join(folder, 'Belt.lcp'))).toBe(true);
    expect(existsSync(join(folder, 'Watch strap.lcp'))).toBe(false);
  });
});

test('a file changed outside the app is said over the board, and reloads on request (8.12)', async () => {
  await withApp(async (window, app) => {
    const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
    const file = join(folder, 'Belt.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    // The app's own save is not news.
    await window.waitForTimeout(800);
    await expect(window.getByTestId('outside-bar')).toHaveCount(0);

    // Another program writes the sample over it.
    copyFileSync(join(import.meta.dirname, '../fixtures/projects/bifold-wallet.lcp'), file);
    const bar = window.getByTestId('outside-bar');
    await expect(bar).toContainText('Belt.lcp was changed outside LeatherCAD');
    await bar.getByTestId('outside-reload').click();
    await expectPieces(window, '3');
    await expect(bar).toHaveCount(0);

    // Moved away: said, and Save writes it back where it was.
    unlinkSync(file);
    await expect(bar).toContainText('moved or deleted');
    await bar.getByTestId('outside-save').click();
    await expect.poll(() => existsSync(file)).toBe(true);
    await expect(bar).toHaveCount(0);
  });
});

test('the start screen has Settings in the menu and Help in the corner, and Help works there (8.12)', async () => {
  const app = await launchApp({ startScreen: true });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(window.getByTestId('tab-strip').getByTestId('help-menu')).toHaveCount(0);
    await expect(window.getByTestId('status-bar').getByTestId('help-menu')).toBeVisible();
    await window.getByTestId('help-menu').click();
    await expect(window.getByTestId('help-about')).toBeVisible();
    await window.keyboard.press('Escape');
    // With a project open, the corner is the same one, once.
    await window.getByTestId('start-new').click();
    await expect(window.getByTestId('help-menu')).toHaveCount(1);
    await expect(window.getByTestId('status-bar').getByTestId('help-menu')).toBeVisible();
  } finally {
    await closeApp(app);
  }
});

test('more tabs than the strip shows: a list of them all (8.12)', async () => {
  await withApp(
    async (window) => {
      const all = window.getByTestId('all-tabs');
      await expect(all).toHaveCount(0);
      for (let i = 0; i < 14; i++) await window.keyboard.press('ControlOrMeta+n');
      await expect(all).toBeVisible();
      await all.click();
      // The list lies inside the window, whole (X27).
      const items = await window.getByTestId('all-tabs-items').boundingBox();
      const size = { width: await window.evaluate(() => globalThis.innerWidth) };
      expect(items).not.toBeNull();
      expect(items!.x).toBeGreaterThanOrEqual(0);
      expect(items!.x + items!.width).toBeLessThanOrEqual(size.width);
      await window.getByTestId('all-tabs-0').click();
      await expect(window.getByTestId('project-name')).toHaveText('Untitled');
      await expect(window.getByTestId('tab-strip').getByRole('tab', { selected: true })).toHaveText(
        'Untitled',
      );
    },
    { size: [1024, 768] },
  );
});

test('a tab is as wide as its name, and a crowded strip keeps names readable (X27, X28)', async () => {
  await withApp(async (window) => {
    await renameProject(window, 'Wallet for Ana');
    const name = window.getByTestId('tab-strip').getByRole('tab').first();
    const clipped = (): Promise<boolean> =>
      name.evaluate((element) => element.scrollWidth > element.clientWidth);
    const wide = (await name.boundingBox())!.width;
    expect(await clipped()).toBe(false);
    // Not stretched to the old fixed 200 px beyond its name.
    expect(wide).toBeLessThan(200);
    for (let i = 0; i < 14; i++) await window.keyboard.press('ControlOrMeta+n');
    // Crowded, a name still reads whole: the strip scrolls rather than squeezes.
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    for (const index of [1, 14]) {
      const each = tabs.nth(index);
      expect(await each.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });
});

test('a tab is dragged along the strip, or moved with Ctrl+Shift+Page Up and Down (8.12)', async () => {
  await withApp(async (window) => {
    await renameProject(window, 'Wallet');
    await window.keyboard.press('ControlOrMeta+n');
    await renameProject(window, 'Belt');
    await window.keyboard.press('ControlOrMeta+n');
    await renameProject(window, 'Strap');
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    await expect(tabs).toHaveText(['Wallet', 'Belt', 'Strap']);

    await window
      .getByTestId('project-tab')
      .nth(2)
      .dragTo(window.getByTestId('project-tab').first(), {
        targetPosition: { x: 4, y: 10 },
      });
    await expect(tabs).toHaveText(['Strap', 'Wallet', 'Belt']);

    // The keys move the active one, Strap, one place at a time.
    await window.keyboard.press('ControlOrMeta+Shift+PageDown');
    await expect(tabs).toHaveText(['Wallet', 'Strap', 'Belt']);
    await window.keyboard.press('ControlOrMeta+Shift+PageUp');
    await expect(tabs).toHaveText(['Strap', 'Wallet', 'Belt']);
  });
});

test('Ctrl+Shift+T opens the project last closed again (8.12)', async () => {
  await withApp(async (window, app) => {
    const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Belt.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await window.keyboard.press('ControlOrMeta+w');
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await window.keyboard.press('ControlOrMeta+Shift+t');
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
    await expectPieces(window, '1');
  });
});

test('a recent project is pinned to the top of the start screen, or taken off it (8.12)', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  await withApp(
    async (window, app) => {
      for (const name of ['Wallet', 'Belt']) {
        await app.evaluate(
          ({ dialog }, path) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
          },
          join(folder, `${name}.lcp`),
        );
        await window.keyboard.press('ControlOrMeta+n');
        await drawAPanel(window, { parts: '1' });
        await window.keyboard.press('ControlOrMeta+S');
        await expect(window.getByTestId('announce-save')).toHaveText('Saved');
        await expect(window.getByTestId('project-name')).toHaveText(name);
      }
      for (let i = 0; i < 3; i++) await closeActiveTab(window);
      const start = window.getByTestId('start-screen');
      await expect(start).toBeVisible();
      // Belt was saved last, so it is first; Wallet is pinned above it.
      await expect(start.getByTestId('start-recent-0')).toContainText('Belt');
      await start.getByTestId('start-recent-1').hover();
      await start.getByTestId('start-pin-1').click();
      await expect(start.getByTestId('start-recent-0')).toContainText('Wallet');
      await expect(start.getByTestId('start-pin-0')).toHaveAttribute('aria-pressed', 'true');

      // Removed from the list, and only from the list.
      await start.getByTestId('start-recent-1').hover();
      await start.getByTestId('start-remove-1').click();
      await expect(start.getByTestId('start-recent-1')).toHaveCount(0);
      expect(existsSync(join(folder, 'Belt.lcp'))).toBe(true);
    },
    { env: { XDG_CONFIG_HOME: config } },
  );
});

test('the next start finds each tab on its view and zoom, and kept unsaved work too (8.12)', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Belt.lcp');
  let leftAt: string | null = null;
  await withApp(
    async (window, app) => {
      // Settings › General: keep unsaved projects when closing.
      await window.keyboard.press('ControlOrMeta+Comma');
      await window.getByTestId('setting-keep-unsaved').check();
      await window.keyboard.press('Escape');

      await app.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      }, file);
      await drawAPanel(window, { parts: '1' });
      await window.keyboard.press('ControlOrMeta+S');
      await expect(window.getByTestId('announce-save')).toHaveText('Saved');
      // Read once it has moved: straight after the click it still says the old zoom.
      const before = await window.getByTestId('zoom-level').textContent();
      await window.getByTestId('zoom-in').click();
      await expect(window.getByTestId('zoom-level')).not.toHaveText(before ?? '');
      leftAt = await window.getByTestId('zoom-level').textContent();
      await window.getByTestId('view-sheets').click();

      // An untitled project with work in it: kept, not asked about.
      await window.keyboard.press('ControlOrMeta+n');
      await drawAPanel(window, { parts: '1' });
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
      await expect.poll(() => app.windows().length).toBe(0);
    },
    { env: { XDG_CONFIG_HOME: config } },
  );

  await withApp(
    async (window) => {
      const tabs = window.getByTestId('tab-strip').getByRole('tab');
      await expect(tabs).toHaveText(['Belt', 'Untitled']);
      // The untitled one, in front, unsaved, its drawing back.
      await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
      await expectPieces(window, '1');
      // Belt on its sheets, at the zoom it was left.
      await tabs.first().click();
      await expect(window.getByTestId('view-sheets')).toHaveAttribute('aria-selected', 'true');
      await window.getByTestId('view-design').click();
      await expect(window.getByTestId('zoom-level')).toHaveText(leftAt ?? '');
    },
    { env: { XDG_CONFIG_HOME: config } },
  );
});

test('a new project from a template, and any project saved as one (8.14)', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  await withApp(
    async (window) => {
      // Typing goes to the search at once; it reads names and descriptions.
      // "holder" names only the card holder: "card" is in the wallet's too.
      await fromProjectMenu(window, 'new-template');
      const dialog = window.getByTestId('template-dialog');
      await expect(dialog.getByTestId('template-search')).toBeFocused();
      await window.keyboard.type('holder');
      await expect(dialog.getByTestId('template-builtin:bifold-wallet')).toHaveCount(0);
      await expect(dialog.getByTestId('template-builtin:card-holder')).toBeVisible();
      await expect(dialog.getByTestId('template-builtin:key-fob')).toHaveCount(0);
      // The chosen one, large: its facts beside it.
      await expect(dialog.getByTestId('template-detail')).toContainText('3');
      await dialog.getByTestId('template-use').click();
      await expect(window.getByTestId('project-name')).toHaveText('Card holder');
      await expect(window.getByTestId('project-name').locator('..')).not.toHaveAttribute(
        'title',
        /\.lcp$/,
      );

      // Saved as one of the maker's own; the same name again is said.
      await fromProjectMenu(window, 'save-template');
      const save = window.getByTestId('save-template-dialog');
      await save.getByTestId('template-name').fill('My card holder');
      await save.getByTestId('template-save').click();
      await expect(save).toHaveCount(0);

      // Mine shows only the maker's; described, pinned,
      // duplicated, renamed.
      await fromProjectMenu(window, 'new-template');
      await dialog.getByTestId('template-show-mine').click();
      await expect(dialog.getByTestId('template-builtin:card-holder')).toHaveCount(0);
      await dialog.getByTestId('template-mine:My card holder').click();
      // Read until Edit description and tags… opens the form; Save waits for a change, and
      // saving closes the form again.
      await expect(dialog.getByTestId('template-description')).toHaveCount(0);
      await dialog.getByTestId('template-edit-details').click();
      await expect(dialog.getByTestId('template-words-save')).toBeDisabled();
      await dialog.getByTestId('template-description').fill('Three pockets, brown');
      await dialog.getByTestId('template-tags').fill('wallets, brown');
      await dialog.getByTestId('template-words-save').click();
      await expect(dialog.getByTestId('template-words-save')).toHaveCount(0);
      await expect(dialog.getByTestId('template-detail')).toContainText('Three pockets, brown');
      // Every other action is a button above the details, never below the fold.
      await dialog.getByTestId('template-pin').click();
      await expect(dialog.getByTestId('template-pin')).toHaveAttribute('aria-pressed', 'true');
      await expect(dialog.getByTestId('template-fold-pinned')).toBeVisible();
      await dialog.getByTestId('template-duplicate').click();
      await expect(dialog.getByTestId('template-mine:My card holder copy')).toBeVisible();
      await dialog.getByTestId('template-mine:My card holder copy').click();
      await dialog.getByTestId('template-rename').click();
      await dialog.getByTestId('template-rename-field').fill('Slim card holder');
      await dialog.getByTestId('template-rename-field').press('Enter');
      await expect(dialog.getByTestId('template-mine:Slim card holder')).toBeVisible();

      // Removed at once, and brought back with Undo.
      await dialog.getByTestId('template-delete').click();
      await expect(dialog.getByTestId('template-mine:Slim card holder')).toHaveCount(0);
      await dialog.getByTestId('template-undo').click();
      await expect(dialog.getByTestId('template-mine:Slim card holder')).toBeVisible();

      // The order and filter are kept for the next time.
      await dialog.getByTestId('template-sort').click();
      await window.getByTestId('template-sort-newest').click();
      await dialog.getByTestId('template-close').click();
      await fromProjectMenu(window, 'new-template');
      await expect(dialog.getByTestId('template-sort')).toContainText('Newest first');
      await expect(dialog.getByTestId('template-show-mine')).toHaveClass(/\bactive\b/);
    },
    { env: { XDG_CONFIG_HOME: config } },
  );
});

/** The work bar offers *Enter finishes* a run only while a shape is under way (U.11). */
const finishes = (window: Page): Locator =>
  window.getByTestId('tool-how-to').locator('[data-hint="hints.finishes"]');

/** Two clicks of the Polyline tool: a run under way, with the hint to say so. */
async function startPolyline(window: Page): Promise<void> {
  await window.getByTestId('tool-polyline').click();
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  await window.mouse.click(box.x + 200, box.y + 200);
  await window.mouse.click(box.x + 300, box.y + 230);
  await window.mouse.move(box.x + 350, box.y + 260);
  await expect(finishes(window)).toBeVisible();
}

test('a polyline half drawn is given up when a project opens over its tab (Q39)', async () => {
  await withApp(async (window) => {
    await startPolyline(window);
    await openSample(window);
    await expect(finishes(window)).toHaveCount(0);
  });
});

test('a polyline half drawn is given up when its tab reloads from disk (Q39)', async () => {
  await withApp(async (window, app) => {
    const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Belt.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');

    await startPolyline(window);
    await window.getByTestId('project-tab').first().click({ button: 'right' });
    await window.getByTestId('tab-reload').click();
    await expect(finishes(window)).toHaveCount(0);
  });
});

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

import { loadProject } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { drawAPanel, expectNoViolations, launchApp, withApp } from './launchApp.js';
import { activeTab } from './projectMenu.js';

/**
 * *Report a problem* from the corner (U.36). The browser, the save dialog and
 * the file manager are stand-ins in the main process: nothing is opened, and
 * no page is fetched.
 */

interface Machine {
  readonly opened: string[];
  readonly shown: string[];
  asked: number;
}

/** Stands in for what leaves the app. `zip` is what the save dialog answers. */
async function standIn(app: ElectronApplication, zip: string | null, browser = true) {
  await app.evaluate(
    ({ shell, dialog }, { zip, browser }) => {
      const machine = { opened: [] as string[], shown: [] as string[], asked: 0 };
      (globalThis as unknown as { machine: typeof machine }).machine = machine;
      shell.openExternal = async (url) => {
        if (!browser) throw new Error('no browser');
        machine.opened.push(url);
      };
      shell.showItemInFolder = (path) => void machine.shown.push(path);
      dialog.showSaveDialog = async () => {
        machine.asked += 1;
        return { canceled: zip === null, filePath: zip ?? '' };
      };
    },
    { zip, browser },
  );
}

const machine = (app: ElectronApplication): Promise<Machine> =>
  app.evaluate(() => (globalThis as unknown as { machine: Machine }).machine);

const scratch = () => mkdtempSync(join(tmpdir(), 'leathercad-e2e-report-'));

/** A colour of a picture, or of the screen as it is, at one point of the window. */
async function colourAt(window: Page, url: string, x: number, y: number): Promise<number[]> {
  return window.evaluate(
    async ({ url, x, y }) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const scale = image.width / globalThis.innerWidth;
      return [...context.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3)];
    },
    { url, x, y },
  );
}

test('the start screen: a picture, no project, and a page with the maker’s words', async () => {
  const app = await launchApp({ startScreen: true });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await standIn(app, null);
    const button = window.getByTestId('report-open');
    await expect(button).toHaveAccessibleName('Report a problem');
    await button.hover();
    await expect(window.getByRole('tooltip', { name: 'Report a problem' })).toBeVisible();
    await window.mouse.move(0, 0);
    await button.focus();
    await window.keyboard.press('Enter');

    const dialog = window.getByTestId('report-dialog');
    await expect(window.getByTestId('report-what')).toBeFocused();
    await expect(dialog.getByTestId('report-thumbnail')).toBeVisible();
    await expect(dialog.getByTestId('report-attach-picture')).toBeChecked();
    await expect(dialog.getByTestId('report-attach-log')).not.toBeChecked();
    await expect(dialog.getByTestId('report-attach-project')).toHaveCount(0);

    await window.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();

    await button.click();
    await window.getByTestId('report-what').fill('Дірки зсунулись');
    await window.getByTestId('report-attach-picture').uncheck();
    await window.getByTestId('report-continue').click();
    await expect(dialog).toHaveCount(0);

    const { opened, asked } = await machine(app);
    expect(asked).toBe(0);
    expect(opened).toHaveLength(1);
    const url = new URL(opened[0]!);
    expect(url.pathname).toBe('/crnlsp/leathercad/issues/new');
    expect([...url.searchParams.keys()]).toEqual(['template', 'what', 'version', 'os', 'language']);
    expect(url.searchParams.get('what')).toBe('Дірки зсунулись');
  } finally {
    await closeApp(app);
  }
});

test('the ticked files are saved as one zip, and the project stays as it was', async () => {
  const dir = scratch();
  const zip = join(dir, 'report.zip');
  try {
    await withApp(async (window, app) => {
      await drawAPanel(window, { parts: '1' });
      await standIn(app, zip);
      await window.getByTestId('report-open').click();
      // Taken before the dialog covered the window: the board's own colour, unshaded.
      const thumbnail = window.getByTestId('report-thumbnail');
      const url = (await thumbnail.getAttribute('src'))!;
      const board = (await window.getByTestId('editor-canvas').boundingBox())!;
      const [x, y] = [board.x + board.width - 40, board.y + board.height - 40];
      const pictured = await colourAt(window, url, x, y);
      await window.getByTestId('report-attach-project').check();
      await window.getByTestId('report-attach-log').check();
      await window.getByTestId('report-what').fill('Holes bunch up');
      await window.getByTestId('report-continue').click();

      await expect(window.getByTestId('report-said')).toContainText(
        'Drag it into the What happened box',
      );
      // Nothing is left to press but Close, which is the main button now.
      const close = window.getByTestId('report-close');
      await expect(close).toHaveText('Close');
      await expect(close).toHaveClass(/\bprimary\b/);
      await expect(close).toBeFocused();
      await expect(window.getByTestId('report-continue')).not.toHaveClass(/\bprimary\b/);
      const { opened, shown } = await machine(app);
      expect(opened).toHaveLength(1);
      expect(shown).toEqual([zip]);
      expect(opened[0]).not.toContain('report.zip');

      const files = unzipSync(readFileSync(zip));
      expect(Object.keys(files).sort()).toEqual([
        'leathercad.log',
        'project.lcp',
        'report.txt',
        'window.png',
      ]);
      expect(strFromU8(files['report.txt']!)).toContain('Holes bunch up');
      expect(loadProject(files['project.lcp']!).project.parts).toHaveLength(1);
      const log = strFromU8(files['leathercad.log']!);
      expect(log).toContain('starting — Electron');
      expect(log).not.toContain(homedir());
      expect(log).not.toMatch(new RegExp(`(?<![A-Za-z0-9])${userInfo().username}(?![A-Za-z0-9])`));

      await window.keyboard.press('Escape');
      await expect(activeTab(window)).toHaveClass(/\bunsaved\b/);
      // The same spot, on the board as it is with nothing over it.
      const now = `data:image/png;base64,${(await window.screenshot()).toString('base64')}`;
      expect(await colourAt(window, now, x, y)).toEqual(pictured);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a cancelled save, a zip that cannot be written and no browser keep the words', async () => {
  const dir = scratch();
  try {
    await withApp(async (window, app) => {
      await window.getByTestId('report-open').click();
      await window.getByTestId('report-what').fill('Keep me');
      const said = window.getByTestId('report-said');

      await standIn(app, null);
      await window.getByTestId('report-continue').click();
      await expect(said).toContainText('Untick the files to continue without them');
      expect((await machine(app)).opened).toEqual([]);

      // Under a file, where nothing can be written on any system.
      writeFileSync(join(dir, 'a-file'), '');
      const nowhere = join(dir, 'a-file', 'report.zip');
      await standIn(app, nowhere);
      await window.getByTestId('report-continue').click();
      await expect(said).toContainText('could not be saved');
      expect((await machine(app)).opened).toEqual([]);
      expect(existsSync(nowhere)).toBe(false);

      await standIn(app, join(dir, 'report.zip'), false);
      await window.getByTestId('report-continue').click();
      await expect(said).toContainText('No browser could be opened');
      // Trying again is still what comes next.
      await expect(window.getByTestId('report-continue')).toHaveClass(/\bprimary\b/);
      await expect(window.getByTestId('report-what')).toHaveValue('Keep me');

      await window.getByTestId('report-copy').click();
      await expect(window.getByTestId('report-copied')).toHaveText('Copied');
      const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
      expect(copied).toContain('What happened:\nKeep me');
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a full disk is said in the app’s own words', async () => {
  await withApp(async (window, app) => {
    // What the main process answers when the write finds no room.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('platform:sendReport');
      ipcMain.handle('platform:sendReport', () => ({
        kind: 'zip-failed',
        reason: 'ENOSPC: no space left on device, write',
      }));
    });
    await window.getByTestId('report-open').click();
    await window.getByTestId('report-continue').click();
    const said = window.getByTestId('report-said');
    await expect(said).toContainText('The disk is full');
    await expect(said).not.toContainText('ENOSPC');
  });
});

test('words too long for the address are all on the clipboard', async () => {
  await withApp(async (window, app) => {
    await standIn(app, null);
    await window.getByTestId('report-open').click();
    const long = 'ж'.repeat(3000);
    await window.getByTestId('report-what').fill(long);
    await window.getByTestId('report-attach-picture').uncheck();
    await window.getByTestId('report-continue').click();

    await expect(window.getByTestId('report-said')).toContainText('too long for the address');
    // Windows opens no longer address than 2,081 characters.
    const limit = process.platform === 'win32' ? 2000 : 8000;
    expect((await machine(app)).opened[0]!.length).toBeLessThanOrEqual(limit);
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain(long);
  });
});

test('the words stay until the issue page has opened', async () => {
  await withApp(async (window, app) => {
    await standIn(app, null);
    const open = () => window.getByTestId('report-open').click();
    const what = window.getByTestId('report-what');
    await open();
    await window.getByTestId('report-idea').check();
    await what.fill('A belt');
    await window.getByTestId('report-steps').fill('Slots');
    // A press beside the dialog closes it, as it does every dialog.
    await window.mouse.click(5, 5);
    await expect(window.getByTestId('report-dialog')).toHaveCount(0);

    await open();
    await expect(window.getByTestId('report-idea')).toBeChecked();
    await expect(what).toHaveValue('A belt');
    await expect(window.getByTestId('report-steps')).toHaveValue('Slots');
    await window.getByTestId('report-continue').click();
    await expect(window.getByTestId('report-dialog')).toHaveCount(0);

    await open();
    await expect(window.getByTestId('report-problem')).toBeChecked();
    await expect(what).toHaveValue('');
  });
});

test('a picture that never comes does not hold the dialog back', async () => {
  await withApp(async (window, app) => {
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.webContents.capturePage = () => new Promise(() => {});
    });
    for (let time = 0; time < 2; time++) {
      await window.getByTestId('report-open').click();
      await expect(window.getByTestId('report-dialog')).toBeVisible();
      await expect(window.getByTestId('report-thumbnail')).toHaveCount(0);
      await expect(window.getByTestId('report-attach-picture')).toHaveCount(0);
      await window.keyboard.press('Escape');
    }
  });
});

test('the picture is seen large in the dialog, and Escape goes back to the report', async () => {
  await withApp(async (window) => {
    await window.getByTestId('report-open').click();
    await window.getByTestId('report-what').fill('Keep me');
    const small = window.getByTestId('report-picture');
    const large = window.getByTestId('report-picture-large');
    await expect(small).toHaveAccessibleName('Show the picture large');
    const before = (await small.boundingBox())!.width;

    await small.focus();
    await window.keyboard.press('Enter');
    await expect(large).toBeFocused();
    await expect(large).toHaveAccessibleName('Back to the report');
    await expect(window.getByTestId('report-what')).toBeHidden();
    expect((await large.boundingBox())!.width).toBeGreaterThan(before * 2);
    await expectNoViolations(window, 'the picture, large');

    await window.keyboard.press('Escape');
    await expect(large).toHaveCount(0);
    await expect(small).toBeFocused();
    await expect(window.getByTestId('report-what')).toHaveValue('Keep me');

    await small.click();
    await large.click();
    await expect(small).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('report-dialog')).toHaveCount(0);
  });
});

test('an idea goes to the idea form, with no files', async () => {
  await withApp(async (window, app) => {
    await standIn(app, null);
    await window.getByTestId('report-open').click();
    await window.getByTestId('report-idea').check();
    await expect(window.getByTestId('report-facts')).toHaveCount(0);
    await expect(window.getByTestId('report-attach-picture')).toHaveCount(0);
    await window.getByTestId('report-what').fill('A belt');
    // With nothing beside them, the fields take the dialog's width.
    const body = await window.getByTestId('report-dialog').locator('.dialog-body').boundingBox();
    const field = await window.getByTestId('report-what').boundingBox();
    expect(field!.width).toBeGreaterThan(body!.width * 0.9);
    await window.getByTestId('report-continue').click();

    await expect(window.getByTestId('report-dialog')).toHaveCount(0);
    const { opened, asked } = await machine(app);
    expect(asked).toBe(0);
    expect([...new URL(opened[0]!).searchParams]).toEqual([
      ['template', 'feature_request.yml'],
      ['problem', 'A belt'],
    ]);
  });
});

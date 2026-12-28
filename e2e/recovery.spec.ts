import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { RESOURCE_LIMITS } from '../packages/core/src/index.js';
import { closeApp, crashApp } from './closeApp.js';
import {
  expectNoViolations,
  freshStateHome,
  launchApp,
  openApp,
  recoveryCopies,
  recoveryDir,
  recoveryEntries,
} from './launchApp.js';
import { expectPieces } from './counts.js';
import { dropFiles } from './dropFiles.js';
import { namedByApp } from './packagedApp.js';
import { closeActiveTab } from './projectMenu.js';

/**
 * Slice 5.3b: crash recovery.
 *
 * The app is really killed (SIGKILL — no unload, no quit handlers), in a state
 * directory of its own, with the recovery interval shortened from a minute so
 * a test can wait for a copy. Nothing here touches the real
 * ~/.local/state/leathercad.
 */

// A copy every quarter second, so a test need not wait for one.
const launch = (state: string) =>
  openApp({ state, env: { LEATHERCAD_RECOVERY_INTERVAL_MS: '250' } });

async function drawAPanel(window: Page, at: number): Promise<void> {
  await window.getByTestId('tool-rectangle').click();
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  await window.mouse.move(box.x + at, box.y + 150);
  await window.mouse.down();
  await window.mouse.move(box.x + at + 120, box.y + 250, { steps: 5 });
  await window.mouse.up();
}

/** Counts each time copies not written are put on screen, and so spoken, from here on. */
async function countUnwritten(window: Page): Promise<() => Promise<number>> {
  await window.evaluate(() => {
    const seen = window as unknown as { said: number };
    seen.said = 0;
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes)
          if (node instanceof Element && node.matches('[data-testid="recovery-unwritten"]'))
            seen.said += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () => window.evaluate(() => (window as unknown as { said: number }).said);
}

let state: string;
test.beforeEach(() => {
  state = freshStateHome();
});
test.afterEach(() => {
  rmSync(state, { recursive: true, force: true });
});

test('a crash with unsaved work is offered back, untitled and unsaved, and its file is untouched', async () => {
  const project = join(state, 'card-holder.lcp');
  const first = await launch(state);
  await first.app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  }, project);
  await drawAPanel(first.window, 150);
  await first.window.keyboard.press('ControlOrMeta+S');
  await expect(first.window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
  const saved = readFileSync(project);
  // Saved, so its copy goes; until it has, the copy waited for below could
  // be this one, of the work before the save.
  await expect.poll(() => recoveryCopies(state)).toEqual([]);

  // Unsaved work, then a copy of it, then the crash.
  await drawAPanel(first.window, 350);
  await expectPieces(first.window, '2');
  await expect.poll(() => recoveryCopies(state).length).toBe(1);
  await crashApp(first.app);

  const second = await launch(state);
  try {
    const dialog = second.window.getByTestId('recovery-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('did not close properly');
    await expect(dialog.getByTestId('recovery-recover')).toBeFocused();
    await dialog.getByTestId('recovery-recover').click();

    // Back, as it was — and untitled and unsaved, not the file it came from.
    await expectPieces(second.window, '2');
    await expect(second.window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await expect(second.window.getByTestId('status-bar')).not.toContainText(basename(project));
    expect(readFileSync(project).equals(saved)).toBe(true);

    // Saving asks where, and the original is still never written.
    const elsewhere = join(state, 'recovered.lcp');
    await second.app.evaluate(({ dialog: native }, path) => {
      native.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, elsewhere);
    await second.window.keyboard.press('ControlOrMeta+S');
    await expect(second.window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
    expect(existsSync(elsewhere)).toBe(true);
    expect(readFileSync(project).equals(saved)).toBe(true);
  } finally {
    await closeApp(second.app);
  }
  // A clean exit leaves nothing behind.
  expect(recoveryCopies(state)).toEqual([]);
});

test('Not now keeps the copy until the next clean exit', async () => {
  const first = await launch(state);
  await drawAPanel(first.window, 150);
  await expect.poll(() => recoveryCopies(state).length).toBe(1);
  await crashApp(first.app);
  const crashed = recoveryCopies(state);

  const second = await launch(state);
  await second.window.getByTestId('recovery-decline').click();
  await expect(second.window.getByTestId('recovery-dialog')).toHaveCount(0);
  await expectPieces(second.window, '0');
  // Declining is not deleting.
  expect(recoveryCopies(state)).toEqual(crashed);

  await closeApp(second.app);
  expect(recoveryCopies(state)).toEqual([]);
});

test('a copy is kept only while there is unsaved work', async () => {
  const project = join(state, 'panel.lcp');
  const { app, window } = await launch(state);
  try {
    await expect(window.getByTestId('recovery-dialog')).toHaveCount(0);
    await drawAPanel(window, 150);
    await expect.poll(() => recoveryCopies(state).length).toBe(1);

    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, project);
    await window.keyboard.press('ControlOrMeta+S');
    await expect.poll(() => recoveryCopies(state)).toEqual([]);
  } finally {
    await closeApp(app);
  }
});

test('a damaged copy is set aside and said, with where it is, and startup carries on', async () => {
  mkdirSync(recoveryDir(state), { recursive: true });
  // A dead session's copy that is not a project, and the scrap of a write the
  // crash interrupted.
  writeFileSync(join(recoveryDir(state), '999999-1.lcp'), 'not a zip archive');
  writeFileSync(join(recoveryDir(state), '999999-1.lcp.0a1b2c.tmp'), 'half');

  const { app, window } = await launch(state);
  try {
    await expect.poll(() => recoveryEntries(state)).toEqual(['999999-1.lcp.corrupt']);
    await expect(window.getByTestId('recovery-dialog')).toHaveCount(0);
    const told = window.getByTestId('left-out');
    await expect(told).toContainText(namedByApp(state, 'recovery', '999999-1.lcp.corrupt'));
    await expect(told).toContainText('can’t be read');
    await expectNoViolations(window, 'what was left out');
    await window.screenshot({ path: test.info().outputPath('damaged-copy.png') });
    await window.keyboard.press('Escape');
    await expect(told).toHaveCount(0);
    await drawAPanel(window, 150);
    await expectPieces(window, '1');
  } finally {
    await closeApp(app);
  }

  // Said once: the next start has nothing to say, and the copy is still there.
  const next = await launch(state);
  try {
    await expect(next.window.getByTestId('editor-canvas')).toBeVisible();
    await drawAPanel(next.window, 150);
    await expect(next.window.getByTestId('left-out')).toHaveCount(0);
    expect(recoveryEntries(state)).toContain('999999-1.lcp.corrupt');
  } finally {
    await closeApp(next.app);
  }
});

test('a copy the disk refuses once is said and offered at the next start, and does not hide the one behind it', async () => {
  // Two crashes, the first one's copy older; what it is offered goes unanswered.
  for (let crash = 0; crash < 2; crash++) {
    const crashed = await launch(state);
    if (crash > 0) await crashed.window.getByTestId('recovery-decline').click();
    for (let piece = 0; piece <= crash; piece++) {
      await drawAPanel(crashed.window, 150 + piece * 150);
      await expectPieces(crashed.window, String(piece + 1));
    }
    await expect.poll(() => recoveryCopies(state).length).toBe(crash + 1);
    await crashed.window.waitForTimeout(1_000);
    await crashApp(crashed.app);
  }
  const newest = recoveryCopies(state)
    .map((name) => ({ name, at: statSync(join(recoveryDir(state), name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0]!.name;
  const bytes = readFileSync(join(recoveryDir(state), newest));

  const { app, window } = await openApp({
    state,
    env: { LEATHERCAD_RECOVERY_INTERVAL_MS: '250' },
    refuse: [{ call: 'readFile', file: newest, code: 'EBUSY' }],
  });
  try {
    // The question first; what was left out waits until it is answered.
    await expect(window.getByTestId('recovery-dialog')).toBeVisible();
    await expect(window.getByTestId('left-out')).toHaveCount(0);
    await window.getByTestId('recovery-recover').click();
    await expectPieces(window, '1');
    const told = window.getByTestId('left-out');
    await expect(told).toContainText('EBUSY');
    await expect(told).toContainText('will try again the next time it starts');
    await window.screenshot({ path: test.info().outputPath('refused-copy.png') });
    expect(readFileSync(join(recoveryDir(state), newest)).equals(bytes)).toBe(true);
  } finally {
    await closeApp(app);
  }
  // Whole, and its own work, after a clean exit too.
  const next = await launch(state);
  try {
    await next.window.getByTestId('recovery-recover').click();
    await expectPieces(next.window, '2');
  } finally {
    await closeApp(next.app);
  }
});

test('copies that cannot be written are said once, for as long as they cannot be', async () => {
  const { app, window } = await launch(state);
  try {
    // A full disk, as the main process would report it. Injected: filling a
    // real one, or a folder's permissions, would not stop every runner.
    await app.evaluate(({ ipcMain }) => {
      const counted = globalThis as unknown as { refusedCopies: number };
      counted.refusedCopies = 0;
      ipcMain.removeHandler('platform:writeRecovery');
      ipcMain.handle('platform:writeRecovery', () => {
        counted.refusedCopies += 1;
        throw new Error('ENOSPC: no space left on device, write');
      });
    });
    const refused = () =>
      app.evaluate(() => (globalThis as unknown as { refusedCopies: number }).refusedCopies);
    const timesSaid = await countUnwritten(window);
    const said = window.getByTestId('recovery-unwritten');

    await drawAPanel(window, 150);
    await expect(said).toContainText('The disk is full');
    await window.screenshot({ path: test.info().outputPath('unwritten.png') });
    await expectNoViolations(window, 'copies that cannot be written');

    // Saved, and worked on again, with the disk as full as before.
    const project = join(state, 'panel.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, project);
    for (const at of [300, 450]) {
      await window.keyboard.press('ControlOrMeta+S');
      await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
      const before = await refused();
      await drawAPanel(window, at);
      await expect.poll(refused).toBeGreaterThan(before + 1);
    }
    await expect(said).toBeVisible();
    expect(await timesSaid()).toBe(1);
    await expect(window.getByRole('dialog')).toHaveCount(0);
    // The work is untouched, and saves.
    await expectPieces(window, '3');

    // Room again: the next copy lands, and there is nothing left to say.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('platform:writeRecovery');
      ipcMain.handle('platform:writeRecovery', () => undefined);
    });
    await expect(said).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('a full disk is said once, beside a save that fails, and again only when it fills again', async () => {
  // Refused where the copy's temporary file is opened, by the call itself: so
  // it holds as root, and on every system. Until `room` is there.
  const room = join(state, 'room');
  const { app, window } = await openApp({
    state,
    env: { LEATHERCAD_RECOVERY_INTERVAL_MS: '250' },
    refuse: [{ call: 'open', folder: 'recovery', file: '.tmp', code: 'ENOSPC', until: room }],
  });
  try {
    const timesSaid = await countUnwritten(window);
    const said = window.getByTestId('recovery-unwritten');
    await drawAPanel(window, 150);
    await expect(said).toHaveText(
      'The disk is full, so LeatherCAD can’t back up unsaved work. Save your work, and free some space.',
    );

    // The save fails too, a file being where its folder should be. Both are
    // said: nothing is protected, and the maker must know it.
    const blocked = join(state, 'patterns');
    writeFileSync(blocked, '');
    const saveTo = (path: string) =>
      app.evaluate(({ dialog }, to) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: to });
      }, path);
    await saveTo(join(blocked, 'panel.lcp'));
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('file-error')).toBeVisible();
    await expect(said).toBeVisible();
    await window.screenshot({ path: test.info().outputPath('unwritten-and-unsaved.png') });
    await expectNoViolations(window, 'a save and a copy that cannot be written');

    await saveTo(join(state, 'panel.lcp'));
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('file-error')).toHaveCount(0);
    await drawAPanel(window, 300);
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    // Four intervals, each refused: nothing more is said, which only a wait shows.
    await window.waitForTimeout(1_000);
    expect(recoveryCopies(state)).toEqual([]);
    expect(await timesSaid()).toBe(1);

    // Room made: the copy the timer went on asking for lands.
    writeFileSync(room, '');
    await expect(said).toHaveCount(0);
    expect(recoveryCopies(state)).toHaveLength(1);
    // And full again.
    rmSync(room);
    await drawAPanel(window, 450);
    await expect(said).toBeVisible();
    expect(await timesSaid()).toBe(2);
    await expectPieces(window, '3');
  } finally {
    await closeApp(app);
  }
});

test('a recovery folder that cannot be made is said, and the work goes on', async () => {
  // A file where the folder should be: no copy can be written, and none read.
  mkdirSync(join(state, 'leathercad'), { recursive: true });
  writeFileSync(recoveryDir(state), 'in the way');
  const { app, window } = await launch(state);
  try {
    await expect(window.getByTestId('left-out')).toContainText('couldn’t look for unsaved work');
    await window.keyboard.press('Escape');
    await drawAPanel(window, 150);
    await expect(window.getByTestId('recovery-unwritten')).toBeVisible();
    await expectPieces(window, '1');
    expect(readFileSync(recoveryDir(state), 'utf8')).toBe('in the way');
  } finally {
    await closeApp(app);
  }
});

test('a crashed window keeps its copy through the quit that follows', async () => {
  // The renderer dies but the app lives on to a normal quit — which must not
  // delete the one copy of the work the renderer took with it.
  const first = await launch(state);
  await drawAPanel(first.window, 150);
  await expect.poll(() => recoveryCopies(state).length).toBe(1);
  await first.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer(),
  );
  // The crash reaches the main process as an event; a maker quits after it.
  await expect
    .poll(() =>
      first.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.isCrashed(),
      ),
    )
    .toBe(true);
  await closeApp(first.app);
  expect(recoveryCopies(state)).toHaveLength(1);

  const second = await launch(state);
  try {
    await expect(second.window.getByTestId('recovery-dialog')).toBeVisible();
  } finally {
    await closeApp(second.app);
  }
});

/**
 * Q55: files that arrive together. However they do, and in whatever order, one
 * that is not opened is named, with why, and the good ones open.
 */
const COASTER = resolve(import.meta.dirname, '../fixtures/projects/coaster.lcp');

/** A folder of its own under the test's, which goes with it. */
const folder = (): string => mkdtempSync(join(state, 'files-'));

function goodFile(name: string, dir = folder()): string {
  copyFileSync(COASTER, join(dir, name));
  return join(dir, name);
}

function badFile(name: string, dir = folder()): string {
  writeFileSync(join(dir, name), 'not a project');
  return join(dir, name);
}

const NOT_AN_ARCHIVE =
  'This file can’t be opened: it isn’t a LeatherCAD project, or it is damaged.';

const tabCount = (window: Page) => window.getByTestId('tab-strip').getByRole('tab');

/** Every file handed to the running app in one go, as a second launch does (8.11). */
const launchedAgainWith = (app: ElectronApplication, files: readonly string[]) =>
  app.evaluate(({ app: running }, paths) => {
    running.emit('second-instance', {}, ['leathercad', ...paths], '/');
  }, files);

/** As macOS does: one event for each. */
const openedFromFinder = (app: ElectronApplication, files: readonly string[]) =>
  app.evaluate(({ app: running }, paths) => {
    for (const path of paths) running.emit('open-file', { preventDefault() {} }, path);
  }, files);

for (const [way, hand] of [
  ['by a second launch', launchedAgainWith],
  ['by the file manager on macOS', openedFromFinder],
] as const) {
  test(`of several files handed over ${way}, each refused is named, whatever comes after it`, async () => {
    const { app, window } = await openApp({ state, startScreen: true });
    try {
      await expect(window.getByTestId('start-screen')).toBeVisible();
      const [first, last] = [badFile('First.lcp'), badFile('Last & «ñ» 皮.lcp')];
      const good = [goodFile('One.lcp'), goodFile('Two.lcp')];
      await hand(app, [first, good[0]!, join(state, 'Moved.lcp'), good[1]!, last]);

      const told = window.getByTestId('unopened');
      await expect(told).toContainText('3 files weren’t opened');
      await expect(told.getByRole('listitem')).toHaveText([
        'First.lcp',
        'Last & «ñ» 皮.lcp',
        'Moved.lcp',
      ]);
      await expect(told).toContainText('it isn’t a LeatherCAD project, or it is damaged.');
      await expect(told).toContainText('The file isn’t there');
      await expect(tabCount(window)).toHaveCount(2);
      await expectNoViolations(window, 'files not opened');
      await window.screenshot({ path: test.info().outputPath('unopened.png') });

      // Read once, and the keys are on the board.
      await window.keyboard.press('Escape');
      await expect(told).toHaveCount(0);
      await expect(window.getByTestId('editor-canvas')).toBeFocused();
      await expect(window.getByTestId('file-error')).toHaveCount(0);
    } finally {
      await closeApp(app);
    }
  });
}

test('files opened together as the app starts are each opened or named, and so is a tab the last session left', async () => {
  const config = mkdtempSync(join(state, 'config-'));
  const env = { XDG_CONFIG_HOME: config };
  const [kept, spoilt] = [goodFile('Kept.lcp'), goodFile('Spoilt.lcp')];
  const first = await openApp({ state, env, args: [spoilt, kept] });
  try {
    await expect(tabCount(first.window)).toHaveCount(2);
    // The list of tabs is written as they change.
    await expect
      .poll(() => readFileSync(join(config, 'leathercad', 'preferences.json'), 'utf8'))
      .toMatch(/Spoilt\.lcp.*Kept\.lcp/s);
  } finally {
    await closeApp(first.app);
  }
  writeFileSync(spoilt, 'damaged since');

  const second = await openApp({
    state,
    env,
    args: [badFile('Bad.lcp'), goodFile('New.lcp'), badFile('Bad too.lcp')],
  });
  try {
    const { window } = second;
    const told = window.getByTestId('unopened');
    await expect(told.getByRole('listitem')).toHaveText(['Spoilt.lcp', 'Bad.lcp', 'Bad too.lcp']);
    await expect(told).toContainText(NOT_AN_ARCHIVE);
    await expect(tabCount(window)).toHaveCount(2);
  } finally {
    await closeApp(second.app);
  }
});

test('a file handed over while the window is still loading is opened, not lost', async () => {
  // Windows starts the app once for each file selected: the second launch and
  // those after it hand theirs over before the first one's window can listen.
  const bad = badFile('Bad.lcp');
  const app = await launchApp({ state, startScreen: true });
  try {
    await app.evaluate(
      async ({ app: running, BrowserWindow }, paths) => {
        while (BrowserWindow.getAllWindows().length === 0)
          await new Promise((next) => setTimeout(next, 5));
        for (const path of paths) running.emit('second-instance', {}, ['leathercad', path], '/');
      },
      [goodFile('One.lcp'), bad, goodFile('Two.lcp')],
    );
    const window = await app.firstWindow();
    await expect(tabCount(window)).toHaveCount(2);
    const told = window.getByTestId('unopened');
    await expect(told.getByRole('listitem')).toHaveText(['Bad.lcp']);

    // Put right and handed over again, it opens, and is told no more: not when
    // its tab is closed either.
    copyFileSync(goodFile('Right.lcp'), bad);
    await launchedAgainWith(app, [bad]);
    await expect(tabCount(window)).toHaveCount(3);
    await expect(told).toHaveCount(0);
    await closeActiveTab(window);
    await expect(tabCount(window)).toHaveCount(2);
    await expect(told).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('every one of many projects refused is named, in a list the keys scroll', async () => {
  const { app, window } = await openApp({ state, startScreen: true });
  try {
    await expect(window.getByTestId('start-screen')).toBeVisible();
    const names = Array.from({ length: 40 }, (_, i) => `Pattern ${String(i + 1)}.lcp`);
    const dir = folder();
    await launchedAgainWith(
      app,
      names.map((name) => badFile(name, dir)),
    );
    const told = window.getByTestId('unopened');
    await expect(told).toContainText('40 files weren’t opened');
    await expect(told.getByRole('listitem')).toHaveText(names);
    // Why is in sight with the list at its start, and the last name at its end.
    await expect(told.getByText('The same for each')).toBeInViewport({ ratio: 1 });
    await window.screenshot({ path: test.info().outputPath('many.png') });
    await expectNoViolations(window, 'many files not opened');
    const last = told.getByRole('listitem').last();
    await expect(last).not.toBeInViewport();
    await window.keyboard.press('Shift+Tab');
    await expect(told.getByRole('region')).toBeFocused();
    await window.keyboard.press('End');
    await expect(last).toBeInViewport();
    await window.keyboard.press('Escape');
    await expect(told).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('a project opened from Finder with no window open gets one (macOS)', async () => {
  const { app } = await openApp({ state, startScreen: true });
  try {
    await app.evaluate(({ app: running, BrowserWindow }) => {
      // As on macOS, whatever this runs on: the app outlives its window.
      running.removeAllListeners('window-all-closed');
      running.on('window-all-closed', () => undefined);
      for (const window of BrowserWindow.getAllWindows()) window.destroy();
    });
    await expect.poll(() => app.windows().length).toBe(0);
    const opened = app.waitForEvent('window');
    // Two at once: one window, with both.
    await openedFromFinder(app, [goodFile('One.lcp'), goodFile('Two.lcp')]);
    await expect(tabCount(await opened)).toHaveCount(2);
    expect(app.windows()).toHaveLength(1);
  } finally {
    await closeApp(app);
  }
});

test('of 25 projects dropped together 20 open and five are named, and dropped again they open', async () => {
  const dir = folder();
  const files = Array.from({ length: 25 }, (_, i) =>
    goodFile(`Pattern ${String(i + 1).padStart(2, '0')}.lcp`, dir),
  );
  const { app, window } = await openApp({ state, startScreen: true });
  try {
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await dropFiles(window, files);
    const told = window.getByTestId('unopened');
    await expect(told).toContainText('5 files weren’t opened', { timeout: 30_000 });
    await expect(told.getByRole('listitem')).toHaveText(
      files.slice(20).map((file) => basename(file)),
    );
    await expect(tabCount(window)).toHaveCount(20);
    await window.screenshot({ path: test.info().outputPath('too-many.png') });
    await window.keyboard.press('Escape');

    // Those open already take none of the places.
    await dropFiles(window, files);
    await expect(tabCount(window)).toHaveCount(25, { timeout: 30_000 });
    await expect(told).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('what is dropped and is no project is named, with one that is gone, over a dialog left open', async () => {
  const dir = folder();
  const gone = goodFile('Gone.lcp', dir);
  const good = goodFile('Good.lcp', dir);
  const drawings = ['Drawing.svg', 'Photo.jpg'].map((name) => badFile(name, dir));
  const huge = badFile('Huge.lcp', dir);
  truncateSync(huge, RESOURCE_LIMITS.archiveBytes + 1);
  const { app, window } = await launch(state);
  try {
    await window.keyboard.press('ControlOrMeta+Comma');
    await expect(window.getByTestId('settings-dialog')).toBeVisible();
    await dropFiles(window, [...drawings, gone, huge, good], {
      gone: [gone],
      unsaved: ['From a message.lcp', 'image.png'],
    });
    const told = window.getByTestId('unopened');
    await expect(told).toContainText('5 files weren’t opened');
    await expect(told.getByRole('listitem')).toHaveText([
      'Drawing.svg',
      'Photo.jpg',
      'Gone.lcp',
      'From a message.lcp',
      'Huge.lcp',
    ]);
    await expect(told).toContainText('They aren’t LeatherCAD projects.');
    await expect(told).toContainText('The file isn’t there');
    await expect(told).toContainText('It isn’t saved on this computer.');
    await expect(told).toContainText('This file is too large to be a LeatherCAD project.');
    await window.screenshot({ path: test.info().outputPath('dropped.png') });
    await window.keyboard.press('Escape');
    await expect(told).toHaveCount(0);
    await expect(window.getByTestId('project-name')).toHaveText('Coaster');

    // One alone too, and nothing of it reaches the log with whose folder it is.
    await dropFiles(window, [drawings[0]!]);
    await expect(told).toContainText('A file wasn’t opened');
    await expect(told).toContainText('It isn’t a LeatherCAD project');
    expect(readFileSync(join(state, 'leathercad', 'logs', 'main.log'), 'utf8')).not.toContain(
      'Drawing.svg',
    );
  } finally {
    await closeApp(app);
  }
});

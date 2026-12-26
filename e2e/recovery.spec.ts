import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { closeApp, crashApp } from './closeApp.js';
import {
  expectNoViolations,
  freshStateHome,
  openApp,
  recoveryCopies,
  recoveryDir,
  recoveryEntries,
} from './launchApp.js';
import { expectPieces } from './counts.js';
import { namedByApp } from './packagedApp.js';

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
    // Every time it is put on screen, and so spoken, from here on.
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
    expect(await window.evaluate(() => (window as unknown as { said: number }).said)).toBe(1);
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

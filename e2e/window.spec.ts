import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type ElectronApplication } from '@playwright/test';

import { closeApp, crashApp, isRunning } from './closeApp.js';
import { readoutAt } from './cursorReadout.js';
import { drawAPanel, openApp } from './launchApp.js';
import { fromProjectMenu } from './projectMenu.js';
import { expectPieces } from './counts.js';
import { resizeWindow } from './windowSize.js';
import { expectWorkRowFits } from './workRow.js';

/**
 * Slice 8.7: Linux and Windows have no application menu — the project bar
 * holds its actions, Settings and Help — and the window answers the keys the
 * menu's roles used to give. The shipped build's missing developer tools are
 * checked on the packaged app, where it is true.
 */

/**
 * A key as the operating system delivers it, through the window's input,
 * where the main process hears it (`before-input-event`). Playwright's own
 * key presses reach the page and skip that step.
 */
async function pressInWindow(
  app: ElectronApplication,
  keyCode: string,
  modifiers: readonly ('control' | 'shift')[] = [],
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, [keyCode, modifiers]) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents;
      contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: [...modifiers] });
      contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: [...modifiers] });
    },
    [keyCode, modifiers] as const,
  );
}

test('there is no application menu off macOS (8.7)', async () => {
  test.skip(process.platform === 'darwin', 'macOS keeps the platform’s own menu');
  const { app } = await openApp();
  try {
    expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu() === null)).toBe(true);
  } finally {
    await closeApp(app);
  }
});

test('Ctrl+Q asks about unsaved work before it quits (8.7)', async () => {
  test.skip(process.platform === 'darwin', 'the app menu quits on macOS');
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await pressInWindow(app, 'Q', ['control']);
    const dialog = window.getByTestId('unsaved-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('unsaved-cancel')).toBeFocused();
    await dialog.getByTestId('unsaved-cancel').click();
    await expectPieces(window, '1');
  } finally {
    await closeApp(app);
  }
});

const WALLET = resolve(import.meta.dirname, '../fixtures/projects/bifold-wallet.lcp');

/** *Quit* as the maker asks for it: the key, or on macOS the app menu's, which is the app's own. */
const quit = (app: ElectronApplication): Promise<void> =>
  process.platform === 'darwin'
    ? app.evaluate(({ app: running }) => running.quit())
    : pressInWindow(app, 'Q', ['control']);

/** Quits with `how`, and waits for the app's process to end: one that stays is killed, for the next test. */
async function expectToEnd(app: ElectronApplication, how = () => quit(app)): Promise<void> {
  const pid = await app.evaluate(() => process.pid);
  // The app may be gone before it has answered.
  await how().catch(() => undefined);
  try {
    await expect.poll(() => isRunning(pid), 'the app is still running').toBe(false);
  } finally {
    if (isRunning(pid)) await crashApp(app);
  }
}

const ownConfig = () => ({ XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'leathercad-e2e-')) });

// With nothing left to write, the app stayed: no window, and the lock still
// held, so every later launch handed its file to it and opened nothing.
for (const [from, options] of [
  ['the start screen', { startScreen: true }],
  ['a saved project', { args: [WALLET] }],
] as const) {
  test(`Quit from ${from} ends the app, and the next launch opens its project`, async () => {
    const env = ownConfig();
    const first = await openApp({ ...options, env });
    // Until what the start wrote is on disk, which nothing shows: the fault
    // was only there with nothing left to write.
    await first.window.waitForTimeout(1_000);
    await expectToEnd(first.app);
    const next = await openApp({ env, args: [WALLET] });
    try {
      await expectPieces(next.window, '3');
    } finally {
      await closeApp(next.app);
    }
  });
}

test('Quit, and *Don’t save*, ends the app', async () => {
  const { app, window } = await openApp();
  await drawAPanel(window, { parts: '1' });
  await quit(app);
  await expectToEnd(app, () => window.getByTestId('unsaved-discard').click());
});

test('Quit asked for twice, and *Don’t save* once, ends the app', async () => {
  const { app, window } = await openApp();
  await drawAPanel(window, { parts: '1' });
  await quit(app);
  await expect(window.getByTestId('unsaved-dialog')).toBeVisible();
  await quit(app);
  await expectToEnd(app, () => window.getByTestId('unsaved-discard').click());
});

// On macOS closing the window leaves the app running, so a quit remembered
// past its *Cancel* would end the app the next time its window was closed.
test('Quit, then *Cancel*: closing the window later leaves the app running on macOS', async () => {
  test.skip(process.platform !== 'darwin', 'elsewhere the app ends with its last window');
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await quit(app);
    await window.getByTestId('unsaved-cancel').click();
    await expect(window.getByTestId('unsaved-dialog')).toBeHidden();
    const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await window.getByTestId('unsaved-discard').click();
    await expect.poll(windows).toBe(0);
    // A quit would follow the window at once; this answers only if none did.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await windows()).toBe(0);
  } finally {
    await closeApp(app);
  }
});

test('what is changed just before Quit is kept', async () => {
  const env = ownConfig();
  const first = await openApp({ env });
  await first.window.getByTestId('rail-toggle').click();
  await expect(first.window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
  await expectToEnd(first.app);
  const next = await openApp({ env });
  try {
    await expect(next.window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
  } finally {
    await closeApp(next.app);
  }
});

test('F11 toggles full screen (8.7)', async () => {
  const { app } = await openApp();
  try {
    const full = (): Promise<boolean> =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen());
    await pressInWindow(app, 'F11');
    await expect.poll(full).toBe(true);
    await pressInWindow(app, 'F11');
    await expect.poll(full).toBe(false);
  } finally {
    await closeApp(app);
  }
});

test('copy and paste work in a text field with no menu (8.7)', async () => {
  // Chromium's own editing keys: nothing of the app's, and no menu role.
  const { app, window } = await openApp();
  try {
    await fromProjectMenu(window, 'rename');
    const name = window.getByTestId('project-name-input');
    await name.fill('Wallet');
    await name.press('ControlOrMeta+a');
    await name.press('ControlOrMeta+c');
    await name.press('End');
    await name.press('ControlOrMeta+v');
    await expect(name).toHaveValue('WalletWallet');
  } finally {
    await closeApp(app);
  }
});

test('the zoom keys zoom, and Shift+1 fits the pattern again (8.4b, U.4)', async () => {
  // Zoom changes which millimetre is under a fixed point off the centre, and
  // fitting brings it back. The menu that also zoomed is gone; the keys stay.
  // Ctrl+0 fitted until U.4, and is true size now (e2e/zoom.spec.ts).
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await window.getByTestId('tool-select').click();
    const board = (await window.getByTestId('editor-canvas').boundingBox())!;
    // The millimetre under one fixed point, at the current zoom.
    const scale = (): Promise<string> => readoutAt(window, board.x + 60, board.y + 60);
    await window.keyboard.press('Shift+Digit1');
    const fitted = await scale();
    await window.keyboard.press('ControlOrMeta+Equal');
    await expect.poll(scale).not.toBe(fitted);
    await window.keyboard.press('Shift+Digit1');
    await expect.poll(scale).toBe(fitted);
    await window.keyboard.press('ControlOrMeta+Minus');
    await expect.poll(scale).not.toBe(fitted);
  } finally {
    await closeApp(app);
  }
});

test('the window opens with 1280 × 840 of room, and never has less than 860 × 600 (UI Foundations §7.2)', async () => {
  // The room inside the frame, which the layout measures. Linux under Xvfb has
  // no frame, so only Windows and macOS could tell the two apart: there the
  // window opened 16 px short of the wide layout, and shrank to 568 px high.
  const { app, window } = await openApp();
  try {
    const room = (): Promise<readonly number[]> => window.evaluate(() => [innerWidth, innerHeight]);
    expect(await room()).toEqual([1280, 840]);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setContentSize(400, 300),
    );
    await expect.poll(room).toEqual([860, 600]);
  } finally {
    await closeApp(app);
  }
});

test('860 px gives way in order', async () => {
  // The spec's order as the window narrows (MS.7): the rail's names, Properties,
  // the paper's orientation word, Parts. Row 3 is measured, not told: "? all
  // keys" would go next, then the choices for the select, and English has room
  // for both here. Every language at every width is `localization.spec.ts`'s.
  const { app, window } = await openApp();
  try {
    await window.getByTestId('tool-line').click();
    await resizeWindow(app, window, 860, 600);

    expect((await window.getByTestId('tool-rail').boundingBox())!.width).toBe(56);
    // Neither panel keeps a column: each opens over the board from its chip.
    for (const panel of ['parts', 'properties']) {
      await expect(window.getByTestId(`toggle-${panel}`), panel).toBeVisible();
    }
    await expect(window.getByTestId('parts-list')).toBeHidden();
    await expect(window.getByTestId('property-panel')).toBeHidden();
    await expect(window.getByTestId('paper-button').locator('.paper-face')).toHaveText('1 × A4');

    const row = await expectWorkRowFits(window, 'English at 860 px');
    expect(row).toMatchObject({ allKeys: true, chips: true, select: false });
    // Told apart by the space between them on screen, each group is named to a screen reader.
    for (const group of ['Cut', 'Stitch', 'Mark']) {
      await expect(window.getByRole('group', { name: group })).toBeVisible();
    }
  } finally {
    await closeApp(app);
  }
});

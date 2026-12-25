import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { loadProject } from '../packages/persist/src/index.js';
import { closeApp, crashApp } from './closeApp.js';
import { expectPieces } from './counts.js';
import { drawAPanel, expectNoViolations, freshStateHome, openApp } from './launchApp.js';
import { renameProject } from './projectMenu.js';

/**
 * The ways 1.8's QA found to lose saved or kept work without a word (QA-3).
 * Each ends on what is on disk, which is what the maker has.
 */

const sample = join(import.meta.dirname, '../fixtures/projects/bifold-wallet.lcp');
const folder = (): string => mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
const piecesIn = (file: string): number => loadProject(readFileSync(file)).project.parts.length;
const tabsOf = (window: Page) => window.getByTestId('tab-strip').getByRole('tab');
const saveState = (window: Page) => window.getByTestId('announce-save');

async function saveInto(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, path);
}

async function closeWindow(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
}

test('work kept unsaved survives a crash straight after the next start, and Don’t save lets it go', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const start = () => openApp({ state, env: { XDG_CONFIG_HOME: config } });
  const kept = () =>
    readdirSync(config, { recursive: true }).filter((n) => /unsaved.*lcp$/.test(String(n)));

  const first = await start();
  await first.window.keyboard.press('ControlOrMeta+Comma');
  await first.window.getByTestId('setting-keep-unsaved').check();
  await first.window.keyboard.press('Escape');
  await first.window.keyboard.press('ControlOrMeta+n');
  await drawAPanel(first.window, { parts: '1' });
  await closeWindow(first.app);
  await expect.poll(() => first.app.windows().length).toBe(0);
  await closeApp(first.app);
  expect(kept()).toHaveLength(1);

  // Twice over: the start after a crash is one that can crash too. Long enough
  // for the open tabs to have been kept again, which is what let the copy go.
  for (let crash = 0; crash < 2; crash++) {
    const next = await start();
    await expectPieces(next.window, '1');
    await next.window.waitForTimeout(3_500);
    await crashApp(next.app);
  }

  const last = await start();
  try {
    await expect(tabsOf(last.window)).toHaveText(['Untitled']);
    await expectPieces(last.window, '1');
    await expect(saveState(last.window)).toHaveText('Unsaved changes');
    // Closed with the setting off, and let go: gone for good this time.
    await last.window.keyboard.press('ControlOrMeta+Comma');
    await last.window.getByTestId('setting-keep-unsaved').uncheck();
    await last.window.keyboard.press('Escape');
    await closeWindow(last.app);
    await last.window.getByTestId('unsaved-discard').click();
    await expect.poll(() => last.app.windows().length).toBe(0);
  } finally {
    await closeApp(last.app);
  }
  const after = await start();
  try {
    // Only the blank project the test itself starts on.
    await expectPieces(after.window, '0');
    await expect(tabsOf(after.window)).toHaveCount(1);
    expect(kept()).toEqual([]);
  } finally {
    await closeApp(after.app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('one file is never open in two tabs: Save as… over an open project is refused, in words', async () => {
  const file = join(folder(), 'Wallet.lcp');
  copyFileSync(sample, file);
  const { app, window } = await openApp({ args: [file] });
  try {
    await expect(tabsOf(window)).toHaveCount(1);
    await saveInto(app, file);
    await window.keyboard.press('ControlOrMeta+n');
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByText('is open in another tab')).toBeVisible();
    await expect(saveState(window)).toHaveText('Unsaved changes');
    expect(piecesIn(file)).toBe(3);

    const elsewhere = join(folder(), 'Strap.lcp');
    await saveInto(app, elsewhere);
    await window.keyboard.press('ControlOrMeta+S');
    await expect(saveState(window)).toHaveText('Saved');
    expect(piecesIn(elsewhere)).toBe(1);
  } finally {
    await closeApp(app);
  }
});

for (const [where, elsewhere] of [
  ['beside it', false],
  ['in another folder', true],
] as const) {
  // The save names a project that has no name, and the file follows a project's
  // name: the one saved before was renamed over by the new one (1.8's QA, N4).
  test(`Save as… ${where}, once Undo has taken back the first save’s name, leaves that first file alone`, async () => {
    const dir = folder();
    const [first, second] = [
      join(dir, 'Strap v1.lcp'),
      join(elsewhere ? folder() : dir, 'Strap v2.lcp'),
    ];
    const { app, window } = await openApp();
    try {
      await drawAPanel(window, { parts: '1' });
      await drawAPanel(window, { left: 350, parts: '2' });
      await saveInto(app, first);
      await window.keyboard.press('ControlOrMeta+S');
      await expect(tabsOf(window)).toHaveText(['Strap v1']);

      // The name the save gave it, then the second piece.
      await window.keyboard.press('ControlOrMeta+z');
      await window.keyboard.press('ControlOrMeta+z');
      await expectPieces(window, '1');
      await saveInto(app, second);
      await window.keyboard.press('ControlOrMeta+Shift+S');
      await expect(tabsOf(window)).toHaveText(['Strap v2']);
      await expect(saveState(window)).toHaveText('Saved');

      expect(readdirSync(dir)).toContain('Strap v1.lcp');
      expect(piecesIn(first)).toBe(2);
      expect(piecesIn(second)).toBe(1);
      await expect(window.getByRole('dialog')).toHaveCount(0);
    } finally {
      await closeApp(app);
    }
  });
}

test('a Save as… that fails leaves the project its own name, so the file it has keeps its own', async () => {
  const dir = folder();
  const first = join(dir, 'Strap v1.lcp');
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await saveInto(app, first);
    await window.keyboard.press('ControlOrMeta+S');
    await expect(tabsOf(window)).toHaveText(['Strap v1']);
    // The save's name taken back, and a file where the folder should be.
    const blocked = join(folder(), 'patterns');
    writeFileSync(blocked, '');
    await window.keyboard.press('ControlOrMeta+z');
    await expect(saveState(window)).toHaveText('Unsaved changes');
    await saveInto(app, join(blocked, 'Strap v2.lcp'));
    await window.keyboard.press('ControlOrMeta+Shift+S');
    await expect(window.getByTestId('file-error')).toBeVisible();
    await expect(tabsOf(window)).toHaveText(['Strap v1']);

    // Saved where it is, it takes the name of the file it has.
    await window.keyboard.press('ControlOrMeta+s');
    await expect(tabsOf(window)).toHaveText(['Strap v1']);
    await expect(saveState(window)).toHaveText('Saved');
    expect(readdirSync(dir)).toEqual(['Strap v1.lcp']);
    expect(piecesIn(first)).toBe(1);
  } finally {
    await closeApp(app);
  }
});

test('Rename never gives a project the file of another open one, though that file is gone', async () => {
  const dir = folder();
  const [old, newer] = [join(dir, 'Wallet.lcp'), join(dir, 'Wallet v2.lcp')];
  copyFileSync(sample, old);
  copyFileSync(sample, newer);
  const { app, window } = await openApp({ args: [old, newer] });
  try {
    await expect(tabsOf(window)).toHaveCount(2);
    await tabsOf(window).nth(1).click();
    // Moved away in the file manager, its project still open.
    rmSync(old);
    await renameProject(window, 'Wallet');
    await expect(window.getByTestId('file-notice')).toContainText('is open in another tab');
    expect(readdirSync(dir)).toEqual(['Wallet v2.lcp']);
    expect(piecesIn(newer)).toBe(3);
  } finally {
    await closeApp(app);
  }
});

test('another program’s newer version is asked about before it is replaced, from wherever the save comes', async () => {
  const dir = folder();
  const file = join(dir, 'Belt.lcp');
  const { app, window } = await openApp();
  try {
    await saveInto(app, file);
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+S');
    await expect(saveState(window)).toHaveText('Saved');
    await drawAPanel(window, { left: 350, parts: '2' });
    // Another project in front as the other computer's version arrives.
    await window.keyboard.press('ControlOrMeta+n');
    copyFileSync(sample, file);
    await closeWindow(app);
    await window.getByTestId('unsaved-save').click();

    const ask = window.getByTestId('overwrite-dialog');
    await expect(ask).toContainText('Replace the newer “Belt.lcp”?');
    await expect(ask.getByTestId('overwrite-cancel')).toBeFocused();
    await expectNoViolations(window, 'the overwrite question');
    await window.screenshot({ path: test.info().outputPath('overwrite.png') });
    await window.keyboard.press('Escape');
    // Backed out of: the window stays, on that project, and nothing was written.
    await expect(ask).toHaveCount(0);
    await expect(tabsOf(window).first()).toHaveAttribute('aria-selected', 'true');
    expect(piecesIn(file)).toBe(3);

    // *Save as…* keeps both.
    const mine = join(dir, 'Belt mine.lcp');
    await saveInto(app, mine);
    await window.keyboard.press('ControlOrMeta+S');
    await ask.getByTestId('overwrite-save-as').click();
    await expect(saveState(window)).toHaveText('Saved');
    expect(piecesIn(file)).toBe(3);
    expect(piecesIn(mine)).toBe(2);

    // *Replace it* does, and is not asked about again.
    copyFileSync(sample, mine);
    await window.keyboard.press('ControlOrMeta+S');
    await ask.getByTestId('overwrite-replace').click();
    await expect.poll(() => piecesIn(mine)).toBe(2);
    await window.keyboard.press('ControlOrMeta+S');
    await expect(ask).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

test('a project whose file is deleted behind another tab is unsaved, and closing asks', async () => {
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const { app, window } = await openApp({ args: [file] });
  try {
    await expect(tabsOf(window)).toHaveCount(1);
    await window.keyboard.press('ControlOrMeta+n');
    await expect(tabsOf(window)).toHaveCount(2);
    rmSync(file);
    await expect(tabsOf(window).first()).toHaveAccessibleName(/unsaved changes/);
    await closeWindow(app);
    await window.getByTestId('unsaved-save').click();
    await expect.poll(() => app.windows().length).toBe(0);
    expect(piecesIn(file)).toBe(3);
  } finally {
    await closeApp(app);
  }
});

test('a size typed but not entered is asked about as the window closes', async () => {
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const { app, window } = await openApp({ args: [file] });
  try {
    await window.getByTestId('parts-list').getByText('Outline', { exact: true }).first().click();
    await window.getByTestId('property-panel').getByLabel('Width').fill('123');
    await closeWindow(app);
    await expect(window.getByTestId('unsaved-dialog')).toBeVisible();
    await window.getByTestId('unsaved-cancel').click();
    await expect(window.getByTestId('property-panel').getByLabel('Width')).toHaveValue('123');
  } finally {
    await closeApp(app);
  }
});

test('a damaged kept copy is said, and its project opens as last saved', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const start = (args: string[] = []) => openApp({ state, args, env: { XDG_CONFIG_HOME: config } });
  const first = await start([file]);
  await first.window.keyboard.press('ControlOrMeta+Comma');
  await first.window.getByTestId('setting-keep-unsaved').check();
  await first.window.keyboard.press('Escape');
  await drawAPanel(first.window, { parts: '4' });
  await closeWindow(first.app);
  await expect.poll(() => first.app.windows().length).toBe(0);
  await closeApp(first.app);
  const copy = readdirSync(config, { recursive: true })
    .map(String)
    .find((n) => /unsaved.*lcp$/.test(n))!;
  expect(existsSync(join(config, copy))).toBe(true);
  writeFileSync(join(config, copy), readFileSync(join(config, copy)).subarray(0, 300));

  const second = await start();
  try {
    await expectPieces(second.window, '3');
    await expect(
      second.window.getByText('The unsaved work kept for “Belt” can’t be read'),
    ).toBeVisible();
  } finally {
    await closeApp(second.app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('the question about a changed file is never under the selection’s own bar (QA-8)', async () => {
  const path = join(folder(), 'Wallet.lcp');
  copyFileSync(sample, path);
  const { app, window } = await openApp({ args: [path], size: [860, 600] });
  try {
    await window.getByTestId('toggle-parts').click();
    await window.getByTestId('parts-list').getByText('Stitch line').first().click();
    await window.getByTestId('toggle-parts').click();
    await window.getByTestId('editor-canvas').focus();
    await expect(window.getByTestId('selection-bar')).toBeVisible();
    // Written, not copied: Windows copies a file's time too, and two fixtures checked
    // out in one moment share it, so nothing would have changed.
    writeFileSync(path, readFileSync(join(import.meta.dirname, '../fixtures/projects/belt.lcp')));
    const bar = window.getByTestId('outside-bar');
    await expect(bar).toBeVisible({ timeout: 15_000 });
    // It goes wherever the piece on the board puts it; here, to the same place.
    const under = await bar.evaluate((asked) => {
      const { x, y } = asked.getBoundingClientRect();
      const selection = document.querySelector<HTMLElement>('[data-testid="selection-bar"]')!;
      const from = selection.getBoundingClientRect();
      // The pointer goes through it to the board: not here, so what is on top is found.
      selection.style.pointerEvents = 'auto';
      selection.style.translate = `${String(x - from.x)}px ${String(y - from.y)}px`;
      return selection.getBoundingClientRect().x === x;
    });
    expect(under).toBe(true);
    for (const part of [bar.locator('.outside-words'), bar.getByTestId('outside-reload')]) {
      const seen = await part.evaluate((each) => {
        const box = each.getBoundingClientRect();
        return [0.1, 0.5, 0.9].every((along) => {
          const at = document.elementFromPoint(box.x + box.width * along, box.y + box.height / 2);
          return at !== null && (each === at || each.contains(at));
        });
      });
      expect(seen).toBe(true);
    }
    await window.screenshot({ path: test.info().outputPath('outside-over-bar.png') });
  } finally {
    await closeApp(app);
  }
});

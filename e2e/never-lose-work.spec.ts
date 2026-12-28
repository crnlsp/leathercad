import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { loadProject } from '../packages/persist/src/index.js';
import { closeApp, crashApp } from './closeApp.js';
import { expectPieces } from './counts.js';
import {
  drawAPanel,
  expectNoViolations,
  freshStateHome,
  openApp,
  type Refusal,
} from './launchApp.js';
import { openSettings } from './openSettings.js';
import { namedByApp } from './packagedApp.js';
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

/** Work on `file`, or on a new project, kept as the window closed: where its copy is. */
async function keepWork(config: string, state: string, file?: string): Promise<string> {
  const { app, window } = await openApp({
    state,
    args: file === undefined ? [] : [file],
    env: { XDG_CONFIG_HOME: config },
  });
  await window.keyboard.press('ControlOrMeta+Comma');
  await window.getByTestId('setting-keep-unsaved').check();
  await window.keyboard.press('Escape');
  await drawAPanel(window, { parts: file === undefined ? '1' : '4' });
  await closeWindow(app);
  await expect.poll(() => app.windows().length).toBe(0);
  await closeApp(app);
  const [copy] = keptIn(config);
  expect(copy).toBeDefined();
  return copy!;
}

/** The kept copies in a configuration folder, whole or set aside. */
const keptIn = (config: string): string[] =>
  readdirSync(config, { recursive: true })
    .map(String)
    .filter((name) => /unsaved.*[0-9A-Z]{26}\.lcp/.test(name))
    .map((name) => join(config, name));

/** A kept copy as the app says where it is. */
const shown = (config: string, copy: string): string =>
  namedByApp(config, 'unsaved', basename(copy));

/** The tabs the next start will open, as preferences.json has them, beside the folder of `copy`. */
const listed = (copy: string): unknown[] => {
  const file = join(dirname(dirname(copy)), 'preferences.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { session: { tabs: unknown[] } }).session.tabs;
};

test('a kept copy that is damaged is said once, set aside and never deleted, and its project opens as last saved', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const copy = await keepWork(config, state, file);
  writeFileSync(copy, readFileSync(copy).subarray(0, 300));

  const start = () => openApp({ state, env: { XDG_CONFIG_HOME: config } });
  const second = await start();
  try {
    await expectPieces(second.window, '3');
    const told = second.window.getByTestId('left-out');
    await expect(told).toContainText('The unsaved work kept for “Belt” can’t be read');
    await expect(told).toContainText(`${shown(config, copy)}.corrupt`);
    await second.window.screenshot({ path: test.info().outputPath('kept-damaged.png') });
    await second.window.keyboard.press('Escape');
    await expect(told).toHaveCount(0);
    // The open tabs kept again, which no longer name the copy.
    await expect.poll(() => listed(copy)).toEqual([expect.objectContaining({ kept: null })]);
  } finally {
    await closeApp(second.app);
  }
  // The start that deleted it.
  const third = await start();
  try {
    await expectPieces(third.window, '3');
    await expect(third.window.getByTestId('left-out')).toHaveCount(0);
    expect(keptIn(config)).toEqual([`${copy}.corrupt`]);
  } finally {
    await closeApp(third.app);
  }
  rmSync(state, { recursive: true, force: true });
});

test('a kept copy that is damaged, of a project whose own file is too: neither is said to be open', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const copy = await keepWork(config, state, file);
  for (const each of [copy, file]) writeFileSync(each, readFileSync(each).subarray(0, 300));

  const { app, window } = await openApp({
    state,
    env: { XDG_CONFIG_HOME: config },
    startScreen: true,
  });
  try {
    const told = window.getByTestId('left-out');
    await expect(told).toContainText(
      'The unsaved work kept for “Belt” can’t be read, and the project itself wasn’t opened either.',
    );
    await expect(told).toContainText(`${shown(config, copy)}.corrupt`);
    await window.keyboard.press('Escape');
    // And then why the project was not.
    await expect(window.getByTestId('unopened').getByRole('listitem')).toHaveText(['Belt.lcp']);
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('a kept copy the disk refuses once is left as it is, and opens at the next start as its project’s work', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const copy = await keepWork(config, state, file);
  const whole = readFileSync(copy);

  const start = (refuse?: readonly Refusal[]) =>
    openApp({
      state,
      env: { XDG_CONFIG_HOME: config },
      ...(refuse === undefined ? {} : { refuse }),
    });
  const second = await start([{ call: 'readFile', file: basename(copy), code: 'EBUSY' }]);
  try {
    await expectPieces(second.window, '3');
    const told = second.window.getByTestId('left-out');
    await expect(told).toContainText('EBUSY');
    await expect(told).toContainText('will try again the next time it starts');
    await expectNoViolations(second.window, 'unsaved work that will be tried again');
    await second.window.screenshot({ path: test.info().outputPath('kept-refused.png') });
    await second.window.keyboard.press('Escape');
    // The tabs kept again, by a change to them: still one, still naming the copy.
    await second.window.getByTestId('view-sheets').click();
    const entry = { path: realpathSync.native(file), kept: basename(copy, '.lcp'), view: 'sheets' };
    await expect.poll(() => listed(copy)).toEqual([expect.objectContaining(entry)]);
    expect(readFileSync(copy).equals(whole)).toBe(true);
  } finally {
    await closeApp(second.app);
  }
  const third = await start();
  try {
    await expect(tabsOf(third.window)).toHaveCount(1);
    await expect(third.window.getByTestId('left-out')).toHaveCount(0);
    await expect(saveState(third.window)).toHaveText('Unsaved changes');
    await third.window.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => piecesIn(file)).toBe(4);
  } finally {
    await closeApp(third.app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('a kept copy a newer version wrote is kept for it, by its own name, and said', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const copy = await keepWork(config, state);
  const entries = unzipSync(readFileSync(copy));
  const manifest = JSON.parse(strFromU8(entries['manifest.json']!)) as object;
  entries['manifest.json'] = strToU8(JSON.stringify({ ...manifest, formatVersion: 999 }));
  writeFileSync(copy, zipSync(entries));
  for (let start = 0; start < 2; start++) {
    const { app, window } = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
    try {
      const told = window.getByTestId('left-out');
      await expect(told).toContainText('Update LeatherCAD');
      await expect(told).toContainText('Nothing was deleted');
      await window.screenshot({ path: test.info().outputPath('kept-newer.png') });
    } finally {
      await closeApp(app);
    }
    expect(keptIn(config)).toEqual([copy]);
  }
  rmSync(state, { recursive: true, force: true });
});

test('a damaged kept copy that cannot be set aside is said at every start, and never deleted', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const copy = await keepWork(config, state);
  writeFileSync(copy, 'not a zip archive');
  const alone = { path: null, kept: basename(copy, '.lcp') };
  for (let start = 0; start < 2; start++) {
    const { app, window } = await openApp({
      state,
      env: { XDG_CONFIG_HOME: config },
      refuse: [{ call: 'rename', file: basename(copy), code: 'EPERM' }],
    });
    try {
      await expect(window.getByTestId('left-out')).toContainText(shown(config, copy));
      // The open tabs kept again: none, but for the copy, still named.
      await expect.poll(() => listed(copy)).toEqual([expect.objectContaining(alone)]);
    } finally {
      await closeApp(app);
    }
    expect(readFileSync(copy, 'utf8')).toBe('not a zip archive');
  }
  rmSync(state, { recursive: true, force: true });
});

test('a copy set aside by a start that did not live to say so is said, and opens as the dialog says', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const copy = await keepWork(config, state);
  renameSync(copy, `${copy}.corrupt`);
  const { app, window } = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
  try {
    const told = window.getByTestId('left-out');
    await expect(told).toContainText(`${shown(config, copy)}.corrupt`);
    await expect(told).toContainText('a name that ends in .lcp');
    await expect(told).not.toContainText('isn’t there');
    await window.keyboard.press('Escape');
    const again = join(folder(), 'Again.lcp');
    copyFileSync(`${copy}.corrupt`, again);
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, again);
    await window.keyboard.press('ControlOrMeta+o');
    await expectPieces(window, '1');
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('a kept copy that is not there any more is said', async () => {
  const [config, state] = [folder(), freshStateHome()];
  rmSync(await keepWork(config, state));
  const { app, window } = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
  try {
    await expect(window.getByTestId('left-out')).toContainText('Unsaved work kept from last time');
    await expect(window.getByTestId('left-out')).toContainText('isn’t there');
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('kept work comes back though the list of open tabs was damaged', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const copy = await keepWork(config, state);
  writeFileSync(join(dirname(dirname(copy)), 'preferences.json'), '{ "version": 2, "sess');
  for (let start = 0; start < 2; start++) {
    const { app, window } = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
    try {
      await expectPieces(window, '1');
      await expect(saveState(window)).toHaveText('Unsaved changes');
      expect(existsSync(copy)).toBe(true);
    } finally {
      await crashApp(app);
    }
  }
  rmSync(state, { recursive: true, force: true });
});

test('preferences the disk refuses for a whole session are as they were after it, and so is the work', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const file = join(folder(), 'Belt.lcp');
  copyFileSync(sample, file);
  const copy = await keepWork(config, state, file);
  const list = join(dirname(dirname(copy)), 'preferences.json');
  const before = readFileSync(list, 'utf8');
  expect(before).toContain('"recentFiles"');
  const env = { XDG_CONFIG_HOME: config };
  // Once, and it is as if nothing had happened.
  const refusal = { call: 'readFileSync', file: 'preferences.json', code: 'EMFILE' } as const;
  const once = await openApp({ state, env, refuse: [refusal] });
  try {
    await expectPieces(once.window, '4');
    await expect(once.window.getByTestId('left-out')).toHaveCount(0);
  } finally {
    await crashApp(once.app);
  }
  expect(readdirSync(dirname(list))).not.toContain('preferences.json.corrupt');
  writeFileSync(list, before);

  // Throughout: the work comes back all the same, and nothing is written over.
  const refused = await openApp({ state, env, refuse: [{ ...refusal, times: 1e6 }] });
  try {
    await expectPieces(refused.window, '4');
    await refused.window.waitForTimeout(3_000);
  } finally {
    await crashApp(refused.app);
  }
  expect(readFileSync(list, 'utf8')).toBe(before);
  expect(keptIn(config)).toEqual([copy]);
  rmSync(state, { recursive: true, force: true });
});

test('settings locked as the app opens are not replaced: a change is said not to be kept, and they are shown once read', async () => {
  const [config, state, box] = [folder(), freshStateHome(), folder()];
  const file = join(box, 'Belt.lcp');
  copyFileSync(sample, file);
  const list = join(config, 'leathercad', 'preferences.json');
  const iron = { id: 'mine', name: 'Mine', pitchMm: 3 };
  const before = JSON.stringify({
    version: 2,
    toolRailCollapsed: true,
    irons: [iron],
    recentFiles: [file],
    session: { tabs: [{ path: file, kept: null, view: 'design', camera: null }], active: 0 },
  });
  mkdirSync(dirname(list));
  writeFileSync(list, before);
  const env = { XDG_CONFIG_HOME: config };
  const opened = join(box, 'opened');
  const locked: Refusal = {
    call: 'readFileSync',
    file: 'preferences.json',
    code: 'EPERM',
    until: opened,
  };
  const first = await openApp({ state, env, refuse: [locked] });
  try {
    const { window } = first;
    const rail = window.getByTestId('tool-rail');
    await expect(rail).not.toHaveClass(/collapsed/);
    await openSettings(window);
    await window.getByTestId('settings-tab-appearance').click();
    await window.getByTestId('setting-legend-open').uncheck();
    await window.getByTestId('settings-dialog-x').click();
    const said = window.getByTestId('settings-unkept');
    await expect(said).toHaveText('Your settings couldn’t be saved, so this change may not last.');
    await expectNoViolations(window, 'the status bar over settings that are not kept');
    await window.screenshot({ path: test.info().outputPath('settings-unkept.png') });
    expect(readFileSync(list, 'utf8')).toBe(before);
    expect(readdirSync(dirname(list))).not.toContain('preferences.json.corrupt');

    writeFileSync(opened, '');
    await expect(rail).toHaveClass(/collapsed/);
    // A list changed whole is the maker's own, and one more.
    await openSettings(window);
    await window.getByTestId('settings-tab-tools').click();
    await window.getByTestId('add-iron').click();
    await expect(said).toHaveCount(0);
    const now = () =>
      JSON.parse(readFileSync(list, 'utf8')) as {
        irons: { name: string }[];
        session: { tabs: { path: string }[] };
      };
    await expect.poll(() => now().irons.length).toBe(2);
    expect(now().irons[0]!.name).toBe('Mine');
    // The tabs it had, which this window was never given.
    expect(now().session.tabs.map((tab) => tab.path)).toEqual([file]);
  } finally {
    await closeApp(first.app);
  }
  const next = await openApp({ state, env });
  try {
    await expectPieces(next.window, '3');
  } finally {
    await closeApp(next.app);
  }
  rmSync(state, { recursive: true, force: true });
});

test('kept copies that cannot be looked for are said, and none is deleted', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const copy = await keepWork(config, state);
  writeFileSync(join(dirname(dirname(copy)), 'preferences.json'), '{ "version": 2, "sess');
  const first = await openApp({
    state,
    env: { XDG_CONFIG_HOME: config },
    refuse: [{ call: 'readdir', file: 'unsaved', code: 'EMFILE' }],
  });
  try {
    const told = first.window.getByTestId('left-out');
    await expect(told).toContainText('couldn’t look for the unsaved work kept from last time');
    await first.window.screenshot({ path: test.info().outputPath('kept-unlisted.png') });
    await first.window.keyboard.press('Escape');
    // The tabs are kept once it can look, and name the copy it had not opened.
    await expect.poll(() => listed(copy)).toHaveLength(1);
  } finally {
    await closeApp(first.app);
  }
  expect(keptIn(config)).toEqual([copy]);
  const next = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
  try {
    await expectPieces(next.window, '1');
  } finally {
    await closeApp(next.app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('closing asks about kept work when the list naming it cannot be written', async () => {
  const [config, state] = [folder(), freshStateHome()];
  const { app, window } = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
  try {
    await window.keyboard.press('ControlOrMeta+Comma');
    await window.getByTestId('setting-keep-unsaved').check();
    await window.keyboard.press('Escape');
    await drawAPanel(window, { parts: '1' });
    // Something in the way of the file: the copy is written, the list is not.
    const list = join(config, 'leathercad', 'preferences.json');
    rmSync(list);
    mkdirSync(join(list, 'in the way'), { recursive: true });
    // Asked, and asked again: *Cancel* leaves the work, and the window, as they were.
    for (let time = 0; time < 2; time++) {
      await closeWindow(app);
      await expect(window.getByTestId('unsaved-dialog')).toContainText('couldn’t be kept');
      await window.screenshot({ path: test.info().outputPath('unkept.png') });
      await window.getByTestId('unsaved-cancel').click();
      await expect(window.getByTestId('unsaved-dialog')).toHaveCount(0);
      await expectPieces(window, '1');
    }
    // Room for it again: kept without a question, as set.
    rmSync(list, { recursive: true });
    await closeWindow(app);
    await expect.poll(() => app.windows().length).toBe(0);
  } finally {
    await closeApp(app);
  }
  const next = await openApp({ state, env: { XDG_CONFIG_HOME: config } });
  try {
    await expectPieces(next.window, '1');
  } finally {
    await closeApp(next.app);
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

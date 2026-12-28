import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { drawAPanel, freshStateHome, openApp } from './launchApp.js';
import { expectPieces } from './counts.js';
import { e2eExecutable } from './packagedApp.js';

/**
 * Slice 8.11: one LeatherCAD at a time.
 *
 * A `.lcp` double-clicked on Linux or Windows while the app runs starts the
 * app again, with the file on its command line. Before 8.11 that was a second
 * process, with a second window: both wrote preferences.json, the last one
 * winning, and the same project could be open and saved in both. Now the
 * second launch hands its line to the running app and ends.
 */

const ROOT = resolve(import.meta.dirname, '..');
const DESKTOP_DIR = resolve(ROOT, 'apps/desktop');
/** The `electron` package's binary, as Playwright starts it. */
const ELECTRON = createRequire(join(DESKTOP_DIR, 'package.json'))('electron') as string;

/** A copy of a fixture, the sample wallet unless named, under a name the status bar can show. */
function aProject(fixture = 'bifold-wallet'): string {
  const project = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'Wallet from Files.lcp');
  copyFileSync(resolve(ROOT, `fixtures/projects/${fixture}.lcp`), project);
  return project;
}

/** How a second launch ended: its exit code, or the signal that ended it, and what it said. */
interface Ended {
  readonly code: number | null;
  readonly signal: string | null;
  readonly output: string;
}

/**
 * Starts the app again, as a file manager does, against the running one's
 * configuration — the lock is its userData directory's — and resolves with
 * how the second process ended; still running after ten seconds, it is
 * ended, with the code null. Its state directory is its own, so a test can
 * see it wrote nothing.
 */
function launchAgain(args: readonly string[], config: string, state: string): Promise<Ended> {
  // Started as Playwright starts the first, without Chromium's sandbox on
  // Linux: a runner whose SUID helper is not set up aborts with SIGTRAP
  // before the app runs a line. A packaged app's sandbox is not this test's.
  const sandbox = process.platform === 'linux' ? ['--no-sandbox'] : [];
  // The same app as the first: the packaged one when the release checks run.
  const packaged = e2eExecutable();
  const second = spawn(packaged ?? ELECTRON, [...(packaged ? [] : ['.']), ...sandbox, ...args], {
    cwd: DESKTOP_DIR,
    env: { ...process.env, XDG_CONFIG_HOME: config, XDG_STATE_HOME: state },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  second.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  second.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  return new Promise((done) => {
    const timer = setTimeout(() => second.kill(), 10_000);
    second.once('exit', (code, signal) => {
      clearTimeout(timer);
      done({ code, signal, output });
    });
  });
}

/** Ended of itself, at once, with nothing wrong — and if not, why not. */
function expectEndedCleanly(ended: Ended): void {
  expect(ended.code, `signal ${String(ended.signal)}; output:\n${ended.output}`).toBe(0);
}

test('a second launch opens its project in the running window, and ends', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const { app, window } = await openApp({ env: { XDG_CONFIG_HOME: config } });
  try {
    const state = freshStateHome();
    expectEndedCleanly(await launchAgain([aProject()], config, state));
    // It ended before its log's first line: nothing of it is left behind.
    expect(existsSync(join(state, 'leathercad', 'logs', 'main.log'))).toBe(false);

    await expectPieces(window, '3');
    await expect(window.getByTestId('project-name').locator('..')).toHaveAttribute(
      'title',
      /Wallet from Files/,
    );
    await expect(window.getByTestId('tool-select')).toHaveClass(/\bactive\b/);
    expect(app.windows()).toHaveLength(1);
  } finally {
    await closeApp(app);
  }
});

test('the same project by another path — through a linked folder — goes to its tab, never a second copy', async () => {
  // Found by R17 on macOS, where /var links to /private/var: the app had a
  // project by one path, Finder handed it the other, and it opened twice —
  // two tabs to save over one file. A linked folder does the same anywhere.
  const project = aProject();
  const linked = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-link-')), 'Projects');
  symlinkSync(dirname(project), linked, 'junction');
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const { app, window } = await openApp({
    args: [join(linked, basename(project))],
    env: { XDG_CONFIG_HOME: config },
  });
  try {
    await expectPieces(window, '3');
    expectEndedCleanly(await launchAgain([project], config, freshStateHome()));
    // The tab is named for the project in the file, the sample's.
    await expect(window.getByTestId('already-open')).toHaveText('Bifold wallet is open already');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(1);
  } finally {
    await closeApp(app);
  }
});

test('a launch and a second one name a file that is no project, and nothing else on their lines (Q55)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const [drawing, photo] = [join(dir, 'Drawing.svg'), join(dir, 'Photo 1.jpg')];
  for (const file of [drawing, photo]) writeFileSync(file, 'no project');
  const { app, window } = await openApp({
    args: [drawing],
    env: { XDG_CONFIG_HOME: dir },
    startScreen: true,
  });
  try {
    const told = window.getByTestId('unopened');
    await expect(told.getByRole('listitem')).toHaveText(['Drawing.svg']);
    await expect(told).toContainText('It isn’t a LeatherCAD project');
    await window.keyboard.press('Escape');

    expectEndedCleanly(await launchAgain([photo, aProject()], dir, freshStateHome()));
    await expectPieces(window, '3');
    await expect(told.getByRole('listitem')).toHaveText(['Photo 1.jpg']);
  } finally {
    await closeApp(app);
  }
});

/** The names on the tabs, in the strip's order. */
const tabNames = (window: Page): Promise<string[]> =>
  window
    .getByTestId('tab-strip')
    .getByRole('tab')
    .evaluateAll((tabs) => tabs.map((tab) => tab.textContent ?? ''));

test('several projects opened together from the file manager each get a tab, in order', async () => {
  // Files starts the app once for all it had selected; the first alone opened.
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const [belt, coaster] = [aProject('belt'), aProject('coaster')];
  const { app, window } = await openApp({
    args: [aProject(), belt],
    env: { XDG_CONFIG_HOME: config },
  });
  try {
    await expect.poll(() => tabNames(window)).toEqual(['Bifold wallet', 'Belt']);
    // And to the running app: one open already comes forward, the other opens.
    expectEndedCleanly(await launchAgain([belt, coaster], config, freshStateHome()));
    await expect.poll(() => tabNames(window)).toEqual(['Bifold wallet', 'Belt', 'Coaster']);
    await expect(window.getByTestId('project-name')).toHaveText('Coaster');
  } finally {
    await closeApp(app);
  }
});

test('a project named by its file:// address opens, first launch and second', async () => {
  // PCManFM fills the desktop entry's %U with addresses, as it may.
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const { app, window } = await openApp({
    args: [pathToFileURL(aProject()).href],
    env: { XDG_CONFIG_HOME: config },
  });
  try {
    await expect.poll(() => tabNames(window)).toEqual(['Bifold wallet']);
    const line = [pathToFileURL(aProject('coaster')).href];
    expectEndedCleanly(await launchAgain(line, config, freshStateHome()));
    await expect.poll(() => tabNames(window)).toEqual(['Bifold wallet', 'Coaster']);
  } finally {
    await closeApp(app);
  }
});

test('a project handed over twice at once is still one tab', async () => {
  // The second was asked for before the first was read, and two tabs would
  // save over one file.
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const { app, window } = await openApp({ env: { XDG_CONFIG_HOME: config } });
  try {
    const project = aProject();
    expectEndedCleanly(await launchAgain([project, project], config, freshStateHome()));
    await expect(window.getByTestId('already-open')).toHaveText('Bifold wallet is open already');
    expect(await tabNames(window)).toEqual(['Bifold wallet']);
  } finally {
    await closeApp(app);
  }
});

test('a second launch opens beside unsaved work, in a tab of its own (8.12)', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const { app, window } = await openApp({ env: { XDG_CONFIG_HOME: config } });
  try {
    await drawAPanel(window, { parts: '1' });
    expectEndedCleanly(await launchAgain([aProject()], config, freshStateHome()));

    // Nothing asked, nothing replaced: the drawing keeps its tab.
    await expectPieces(window, '3');
    await expect(window.getByTestId('unsaved-dialog')).toHaveCount(0);
    await expect(window.getByTestId('tool-select')).toHaveClass(/\bactive\b/);
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await tabs.first().click();
    await expectPieces(window, '1');
  } finally {
    await closeApp(app);
  }
});

test('a second launch naming no project only ends', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const { app, window } = await openApp({ env: { XDG_CONFIG_HOME: config } });
  try {
    await drawAPanel(window, { parts: '1' });
    expectEndedCleanly(await launchAgain([], config, freshStateHome()));
    // Nothing was asked and nothing changed.
    await expect(window.getByTestId('unsaved-dialog')).toHaveCount(0);
    await expectPieces(window, '1');
    expect(app.windows()).toHaveLength(1);
  } finally {
    await closeApp(app);
  }
});

test('a LeatherCAD with a configuration of its own is a LeatherCAD of its own', async () => {
  // How every other end-to-end test gets an app of its own: the lock is the
  // configuration directory's, and each is given one.
  const { app } = await openApp();
  const other = await openApp();
  try {
    expect(other.app.windows()).toHaveLength(1);
  } finally {
    await closeApp(other.app);
    await closeApp(app);
  }
});

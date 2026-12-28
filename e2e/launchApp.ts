import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';

import { parseNumber } from '../packages/core/src/index.js';
import { closeApp } from './closeApp.js';
import { expectPieces } from './counts.js';
import { adoptProfile, e2eExecutable, oneAtATime } from './packagedApp.js';

const DESKTOP_DIR = resolve(import.meta.dirname, '../apps/desktop');

/** The apps `launchApp` started that are still running, by the spec file that started each. */
const running = new Map<ElectronApplication, string>();

/** A new, empty directory for the app to use as its XDG state home. */
export function freshStateHome(): string {
  return mkdtempSync(join(tmpdir(), 'leathercad-e2e-state-'));
}

/**
 * Makes a configuration directory one LeatherCAD has run in, unless it is
 * already. A first run takes its units and paper from the system's locale
 * (9.32), and a runner's is often en-US, where the suite reads millimetres and
 * prints on A4 — as every maker who was here before the choice still does.
 */
export function usedConfig(configHome: string): string {
  const folder = join(configHome, 'leathercad');
  mkdirSync(folder, { recursive: true });
  try {
    // `wx`: made only where there is none, in one step.
    writeFileSync(join(folder, 'preferences.json'), '{ "version": 2 }\n', { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return configHome;
}

/** Where the app keeps its crash-recovery copies (5.3b) in a state home. */
export function recoveryDir(state: string): string {
  return join(state, 'leathercad', 'recovery');
}

/** What is in the recovery folder, by name: nothing until the app has made it. */
export function recoveryEntries(state: string): string[] {
  return existsSync(recoveryDir(state)) ? readdirSync(recoveryDir(state)).sort() : [];
}

/**
 * The recovery copies that are whole: not the `.tmp` a copy is written to and
 * renamed from, which a crash before the rename leaves behind and which the
 * next start sweeps away rather than offering.
 */
export function recoveryCopies(state: string): string[] {
  return recoveryEntries(state).filter((name) => name.endsWith('.lcp'));
}

/** Calls of the main process that fail, though the file is there and whole. */
export interface Refusal {
  readonly call: 'readFileSync' | 'readFile' | 'readdir' | 'rename' | 'open';
  /** The end of the path it is asked for. */
  readonly file: string;
  /** The folder that path is in, by name: any unless said. */
  readonly folder?: string;
  readonly code: string;
  /** Refused until this file is there, however often it is asked. */
  readonly until?: string;
  /** How many of the first calls: one unless said. */
  readonly times?: number;
}

/** Electron's arguments for a main process whose first calls to the disk are refused. */
function refusing(refusals: readonly Refusal[] = []): string[] {
  if (refusals.length === 0) return [];
  const script = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-refuse-')), 'refuse.cjs');
  writeFileSync(
    script,
    `for (const { call, file, folder, code, until, times = 1 } of ${JSON.stringify(refusals)}) {
      const { existsSync } = require('node:fs');
      const { basename, dirname } = require('node:path');
      const from = require(call.endsWith('Sync') ? 'node:fs' : 'node:fs/promises');
      const real = from[call];
      let left = times;
      from[call] = (path, ...rest) => {
        const over = until === undefined ? left === 0 : existsSync(until);
        const asked = String(path);
        const named = folder === undefined || basename(dirname(asked)) === folder;
        if (over || !named || !asked.endsWith(file)) return real(path, ...rest);
        left -= 1;
        const error = Object.assign(new Error(code + ': refused, ' + call), { code });
        if (call.endsWith('Sync')) throw error;
        return Promise.reject(error);
      };
    }`,
  );
  return ['-r', script];
}

/**
 * Starts the development build for a test, in a state directory of its own.
 *
 * The state directory holds the log, crash dumps and crash-recovery copies
 * (5.3b), and it is never the developer's own ~/.local/state/leathercad. A copy
 * that an app killed with unsaved work left behind would otherwise open every
 * later launch with the recovery dialog, and its backdrop takes every click.
 * Each launch gets a new directory unless it passes `state`, which a test does
 * to start again where a crash left off, or to read what the app wrote there.
 *
 * And in a configuration directory of its own, unless `env` names one: one
 * LeatherCAD runs per configuration directory (8.11), so a second launch on
 * the run's shared one ended at once, and the tabs one test left open came back
 * in the next (8.12). A test that means to share one across launches — a
 * restart — passes the same XDG_CONFIG_HOME to each.
 */
export async function launchApp(
  options: {
    /** Arguments after the app's own directory, such as a project to open. */
    readonly args?: readonly string[];
    /** Variables to add to the test runner's environment. */
    readonly env?: Readonly<Record<string, string>>;
    /** The XDG state home to start in. A new, empty one when omitted. */
    readonly state?: string;
    /**
     * Leave the app on its start screen (8.12). Otherwise a launch naming no
     * project starts a new one there, as every test written before the start
     * screen expects: an *Untitled* to draw on.
     */
    readonly startScreen?: boolean;
    /** Leave the configuration as it is, so that an empty one is a first run (`usedConfig`). */
    readonly firstRun?: boolean;
    /** What the disk refuses the main process, as it does while a file is locked. */
    readonly refuse?: readonly Refusal[];
  } = {},
): Promise<ElectronApplication> {
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'leathercad-e2e-')),
    ...options.env,
    XDG_STATE_HOME: options.state ?? freshStateHome(),
  };
  if (options.firstRun !== true) usedConfig(env.XDG_CONFIG_HOME);
  const args = options.args ?? [];
  if (options.refuse !== undefined) {
    test.skip(e2eExecutable() !== undefined, 'a packaged app loads no script of a test’s');
  }
  // The development build, or the packaged one the release checks name (R17).
  const executable = e2eExecutable();
  if (executable !== undefined && oneAtATime()) {
    // Off Linux a packaged app has one folder, and runs once per folder. An
    // app another spec file left running is a leak, and goes; one this file
    // started, and closed or killed a moment ago, is given time to say so.
    const file = test.info().file;
    for (const [other, from] of running) {
      if (from !== file) await closeApp(other);
    }
    for (let wait = 0; running.size > 0 && wait < 50; wait++) {
      await new Promise((done) => setTimeout(done, 100));
    }
    test.skip(
      running.size > 0,
      'off Linux a packaged app has one folder, so a second LeatherCAD beside the first is the first',
    );
  }
  if (executable !== undefined) adoptProfile(env.XDG_CONFIG_HOME, env.XDG_STATE_HOME);
  const app = await electron.launch({
    ...(executable === undefined
      ? { args: [...refusing(options.refuse), '.', ...args], cwd: DESKTOP_DIR }
      : { executablePath: executable, args: [...args] }),
    env,
  });
  running.set(app, test.info().file);
  app.once('close', () => running.delete(app));
  const namesProject = (options.args ?? []).some((arg) => arg.toLowerCase().endsWith('.lcp'));
  if (options.startScreen !== true && !namesProject) {
    // Waited for, so a test never races it: the start screen, once the app has
    // opened what a last session left — or that session's project, and then
    // nothing to press. Pressed in the page, so a recovery offer standing over
    // the start screen leaves it an Untitled underneath, as before 8.12.
    const window = await app.firstWindow();
    const start = window.getByTestId('start-new');
    await expect(start.or(window.getByTestId('project-bar'))).toBeAttached({ timeout: 30_000 });
    if ((await start.count()) > 0) {
      await start.evaluate((button) => (button as HTMLButtonElement).click());
    }
  }
  return app;
}

/** What `launchApp` takes. */
export type LaunchOptions = NonNullable<Parameters<typeof launchApp>[0]>;

/**
 * Starts the app, with preferences of its own, and waits until a test can use
 * it: the page loaded, and the version in the status bar.
 *
 * `domcontentloaded` only means the markup parsed. The canvas's pointer
 * handlers are attached in an effect, so a drag started too early lands on
 * nothing. The version arrives from the main process through an effect, so a
 * non-empty one proves React mounted, effects ran and the platform bridge
 * answered: the earliest honest signal that the app is interactive.
 *
 * A refused unload makes Chromium report a "leave page?" dialog over the
 * debugging protocol, which Electron never shows — the window just stays.
 * Playwright's automatic dismissal then finds no dialog and throws, so it is
 * dismissed here and allowed to pass.
 */
export async function openApp(
  options: LaunchOptions & {
    /** The room inside the window, for a test that depends on it (`resizeWindow`). */
    readonly size?: readonly [number, number];
  } = {},
): Promise<{ app: ElectronApplication; window: Page }> {
  // Preferences of its own unless the test names a directory to share across
  // launches: a test that collapses the rail or moves a key (8.2) must not
  // change the next one.
  const app = await launchApp({
    ...options,
    env: {
      XDG_CONFIG_HOME:
        options.env?.['XDG_CONFIG_HOME'] ?? mkdtempSync(join(tmpdir(), 'leathercad-e2e-')),
      ...options.env,
    },
  });
  const window = await app.firstWindow();
  window.on('dialog', (dialog) => void dialog.dismiss().catch(() => undefined));
  await window.waitForLoadState('domcontentloaded');
  await expect(window.getByTestId('project-menu')).toBeVisible();
  if (options.size !== undefined) {
    await app.evaluate(
      ({ BrowserWindow }, [width, height]) =>
        BrowserWindow.getAllWindows()[0]?.setContentSize(width, height),
      options.size,
    );
  }
  return { app, window };
}

/** Runs a test body against an app of its own, and closes it whatever happens. */
export async function withApp(
  run: (window: Page, app: ElectronApplication) => Promise<void>,
  options: Parameters<typeof openApp>[0] = {},
): Promise<void> {
  const { app, window } = await openApp(options);
  try {
    await run(window, app);
  } finally {
    await closeApp(app);
  }
}

/**
 * Opens the sample wallet, three pieces, from *New project from template…*
 * (8.14): the template picker's first, a double click to use it. It used to
 * have a button of its own, in Help and in the empty Parts panel.
 */
export async function openSample(window: Page): Promise<void> {
  await window.getByTestId('project-menu').click();
  await window.getByTestId('new-template').click();
  await window.getByTestId('template-builtin:bifold-wallet').dblclick();
  await expectPieces(window, '3');
}

/** `withApp`, with the sample wallet open. */
export async function withSample(
  run: (window: Page, app: ElectronApplication) => Promise<void>,
  options: Parameters<typeof openApp>[0] = {},
): Promise<void> {
  await withApp(async (window, app) => {
    await openSample(window);
    await run(window, app);
  }, options);
}

/**
 * Draws a 150-pixel-wide panel with the Rectangle tool, its left edge `left`
 * pixels into the board. With `parts`, waits until the project has that many.
 */
export async function drawAPanel(
  window: Page,
  { left = 150, parts }: { readonly left?: number; readonly parts?: string } = {},
): Promise<void> {
  await window.getByTestId('tool-rectangle').click();
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  await window.mouse.move(box.x + left, box.y + 150);
  await window.mouse.down();
  await window.mouse.move(box.x + left + 150, box.y + 260, { steps: 5 });
  await window.mouse.up();
  if (parts !== undefined) await expectPieces(window, parts);
}

/**
 * Properties › Position: where the selection's box is, Left or
 * Bottom — the one place a shape is placed by typing (QA U9).
 */
export function positionField(window: Page, name: 'Left' | 'Bottom'): Locator {
  return window.getByTestId('property-panel').getByTestId('position-fields').getByLabel(name);
}

/** A position field's value, in millimetres. */
export async function readPosition(window: Page, name: 'Left' | 'Bottom'): Promise<number> {
  return parseNumber(await positionField(window, name).inputValue());
}

/** Types `mm` into a position field and presses Enter: one move. */
export async function placeAt(window: Page, name: 'Left' | 'Bottom', mm: number): Promise<void> {
  const field = positionField(window, name);
  await field.fill(String(mm));
  await field.press('Enter');
}

/**
 * Parts on screen, docked or over the board. Asked of its chip and not of a
 * row: one the project has not drawn yet is not a folded panel, and pressing
 * the chip then folds Parts away.
 */
export async function showParts(window: Page): Promise<void> {
  const chip = window.getByTestId('toggle-parts');
  if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
}

/**
 * The page's accessibility violations, by WCAG 2.1 A and AA and axe's best
 * practice. Read once the page is at rest: a colour easing into another is,
 * half way, neither, and its contrast is no one's. Legacy mode runs axe inside the page: the default opens a scratch
 * page to merge frame results, and Electron cannot create one — nor does it
 * need to, with a single frame.
 */
export async function scanA11y(
  window: Page,
): Promise<Awaited<ReturnType<AxeBuilder['analyze']>>['violations']> {
  await window.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        // A spinner never ends.
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page: window })
    .setLegacyMode(true)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  return results.violations;
}

/** Fails, naming each rule and the first element it found, if the page has any violation. */
export async function expectNoViolations(window: Page, what?: string): Promise<void> {
  const found = (await scanA11y(window)).map(
    (violation) => `${violation.id}: ${violation.nodes[0]?.target.join(' ') ?? ''}`,
  );
  expect(found, what).toEqual([]);
}

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';

import { closeApp } from '../closeApp.js';
import { ONE_PRINTER, fakeCups } from '../fakeCups.js';
import { packagedExecutable } from '../packagedApp.js';
import { expectAccurate, exportPrintTest, inkOn, measurePrintTest } from '../printTest.js';
import { expectPieces } from '../counts.js';

/**
 * The packaged app, not the development build.
 *
 * The E2E suite drives `apps/desktop/out` through the `electron` package. A
 * user runs something else: an asar archive inside a fused binary, with
 * resources resolved from a different place. Bugs that live only there — a
 * font path that works from out/ and not from app.asar, a file:// fetch the
 * fuses now forbid — are invisible to the suite. This test is where they show.
 *
 * It is a smoke test on purpose: the app starts, renders in its own typeface,
 * reaches the main process, and writes a PDF — the 7.7 print test, measured, so
 * the export a release ships is the export measured. Behaviour is the E2E
 * suite's job.
 */

const DESKTOP_DIR = resolve(import.meta.dirname, '../../apps/desktop');

/**
 * The binary an installer put in place (B4), when `installers.yml` has
 * installed the .deb and points the test at `/opt/LeatherCAD/leathercad`.
 * Unset, the test drives the unpacked app above.
 */
const INSTALLED = process.env['LEATHERCAD_PACKAGED_EXECUTABLE'];
const EXECUTABLE = INSTALLED ?? packagedExecutable();
const VERSION = (
  JSON.parse(readFileSync(resolve(DESKTOP_DIR, 'package.json'), 'utf8')) as {
    version: string;
  }
).version;

let app: ElectronApplication;
let profile: string | undefined;
/** A printer of the test's own: calibration, which pdf.js draws, needs one. Not on Windows. */
let cups: ReturnType<typeof fakeCups> | undefined;

test.beforeAll(async () => {
  expect(existsSync(EXECUTABLE), `no packaged app at ${EXECUTABLE} — run pnpm package:e2e`).toBe(
    true,
  );
  profile = mkdtempSync(join(tmpdir(), 'leathercad-packaged-profile-'));
  if (process.platform !== 'win32') cups = fakeCups(ONE_PRINTER);
  app = await electron.launch({
    executablePath: EXECUTABLE,
    args: [],
    // Playwright starts Electron with --no-sandbox unless told otherwise. The
    // unpacked app cannot do without it: its chrome-sandbox is not setuid. An
    // installed one is what a maker double-clicks, so it runs with Chromium's
    // sandbox, and fails where the installer left that unable to start.
    chromiumSandbox: INSTALLED !== undefined,
    env: {
      ...process.env,
      ...(cups === undefined ? {} : { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` }),
      XDG_CONFIG_HOME: join(profile, 'config'),
      XDG_STATE_HOME: join(profile, 'state'),
      // A packaged app must ignore the development server override (R6).
      ELECTRON_RENDERER_URL: 'http://127.0.0.1:1/',
    },
  });
});

test.afterAll(async () => {
  await closeApp(app);
  if (profile !== undefined) rmSync(profile, { recursive: true, force: true });
  if (cups !== undefined) rmSync(cups.bin, { recursive: true, force: true });
});

test('starts, and reports the packaged version through the bridge', async () => {
  const window = await app.firstWindow();
  await window.waitForLoadState('domcontentloaded');
  // On its start screen (8.12), then a project, whose About has the version.
  await expect(window.getByTestId('start-screen')).toBeVisible();
  await expect(window).toHaveTitle('LeatherCAD');
  await window.getByTestId('start-new').click();
  await expect(window).toHaveTitle('Untitled — LeatherCAD');
  await expect(window.getByTestId('bridge-error')).toHaveCount(0);
  await window.getByTestId('help-menu').click();
  await window.getByTestId('help-about').click();
  await expect(window.getByTestId('about-version')).toContainText(VERSION);
  // Closed again: the tests after this one share the window, and About's
  // backdrop would take their clicks.
  const about = window.getByTestId('about-dialog');
  await about.getByTestId('about-close').click();
  await expect(about).toHaveCount(0);
});

test('About shows the third-party notices the package ships, not the development fallback (8.6b)', async () => {
  // Found by R17: the main process read them from beside the renderer in
  // app.asar, where the package has none, so About said they are "written by
  // a production build" in every release since U.20. The development build has
  // them there, so only the packaged app shows it.
  const window = await app.firstWindow();
  await window.getByTestId('help-menu').click();
  await window.getByTestId('help-about').click();
  const about = window.getByTestId('about-dialog');
  await about.getByTestId('about-notices').click();
  const notices = window.getByTestId('notices');
  await expect(notices.getByTestId('notices-text')).toContainText(
    'LeatherCAD — third-party notices',
  );
  await window.keyboard.press('Escape');
  await expect(notices).toHaveCount(0);
  await about.getByTestId('about-close').click();
  await expect(about).toHaveCount(0);
});

test('loads from the app origin with the sandbox and CSP intact (R6)', async () => {
  const window = await app.firstWindow();
  expect(window.url()).toBe('app://leathercad/index.html');
  expect(
    await window.evaluate(() => ({ origin: location.origin, secure: isSecureContext })),
  ).toEqual({ origin: 'app://leathercad', secure: true });
  const preferences = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.webContents.getLastWebPreferences(),
  );
  expect(preferences).toMatchObject({
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
  });

  const file = pathToFileURL(
    join(await app.evaluate(({ app: electronApp }) => electronApp.getAppPath()), 'package.json'),
  ).href;
  const result = await window.evaluate(async (url) => {
    const violation = new Promise<string>((done) => {
      document.addEventListener(
        'securitypolicyviolation',
        (event) => done(event.effectiveDirective),
        { once: true },
      );
    });
    let blocked = false;
    try {
      await fetch(url);
    } catch {
      blocked = true;
    }
    return { blocked, directive: await violation };
  }, file);
  expect(result.blocked).toBe(true);
  expect(result.directive).toBe('connect-src');
});

test('serves assets only from the renderer directory in the archive (R6)', async () => {
  // Main-process requests reach the real handler without the page's CSP
  // hiding a permissive handler. Unit tests cover further encoded paths and
  // symlinks; this proves the boundary also holds inside app.asar.
  const replies = await app.evaluate(async ({ net }) => {
    const requests = [
      ['app://leathercad/index.html', 'HEAD'],
      ['app://elsewhere/index.html', 'GET'],
      ['app://leathercad/..%2fmain/index.js', 'GET'],
      ['app://leathercad/assets/missing.js', 'GET'],
      ['app://leathercad/package.json', 'GET'],
      ['app://leathercad/index.html', 'POST'],
    ];
    return Promise.all(
      requests.map(async ([url, method]) => {
        const response = await net.fetch(url!, { method });
        return { status: response.status, body: await response.text() };
      }),
    );
  });
  expect(replies).toEqual([200, 403, 403, 404, 404, 405].map((status) => ({ status, body: '' })));
});

test('has no menu off macOS, and no Reload or developer tools anywhere (8.5a, 8.7)', async () => {
  // Electron's default menu shipped both: a reload throws unsaved work at the
  // 5.3a question, and the developer tools are a console into the renderer.
  const roles = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu();
    if (menu === null) return null;
    const found: string[] = [];
    const walk = (items: Electron.MenuItem[]): void => {
      for (const entry of items) {
        found.push(String(entry.role ?? '').toLowerCase());
        if (entry.submenu) walk(entry.submenu.items);
      }
    };
    walk(menu.items);
    return found;
  });
  if (process.platform === 'darwin') {
    expect(roles).toContain('quit');
    for (const role of ['reload', 'forcereload', 'toggledevtools']) {
      expect(roles).not.toContain(role);
    }
  } else {
    expect(roles).toBeNull();
  }

  // The developer tools' keys do nothing in the shipped build — sent as the
  // operating system sends them, where the main process hears keys.
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents;
    for (const [keyCode, modifiers] of [
      ['F12', []],
      ['I', ['control', 'shift']],
    ] as const) {
      contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: [...modifiers] });
      contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: [...modifiers] });
    }
  });
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.isDevToolsOpened(),
    ),
  ).toBe(false);
});

test('ships its licence and the third-party notices beside the archive (8.6b)', async () => {
  const resources = await app.evaluate(() => process.resourcesPath);
  expect(readFileSync(join(resources, 'LICENSE.txt'), 'utf8')).toMatch(/Apache License/);
  const notices = readFileSync(join(resources, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
  // One from each bundle, and the vendored typeface.
  for (const name of ['react 19', 'pdf-lib 1', 'electron-log 5', 'IBM Plex Sans']) {
    expect(notices).toContain(name);
  }
});

test('runs from the asar archive, not from a loose directory', async () => {
  const appPath = await app.evaluate(({ app: electronApp }) => electronApp.getAppPath());
  expect(appPath).toMatch(/app\.asar$/);
});

test('renders in the vendored typeface, loaded from inside the archive', async () => {
  const window = await app.firstWindow();
  const loaded = await window.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.family.replace(/"/g, '') === 'IBM Plex Sans')
      .map((face) => `${face.weight}:${face.status}`);
  });
  // Regular is always in use; the heavier weights load when something asks
  // for them. None may have failed.
  expect(loaded).toContain('400:loaded');
  expect(loaded.filter((entry) => entry.endsWith(':error'))).toEqual([]);
});

test('draws a panel and writes it to a PDF', async () => {
  const window = await app.firstWindow();
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-packaged-'));
  const pdf = join(dir, 'panel.pdf');
  try {
    await app.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      // Do not launch a real PDF viewer during a test run.
      shell.openPath = async () => '';
    }, pdf);

    const box = await window.getByTestId('editor-canvas').boundingBox();
    expect(box).not.toBeNull();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 200, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 400, box!.y + 330, { steps: 5 });
    await window.mouse.up();
    await expectPieces(window, '1');

    await window.getByTestId('export-pdf').click();
    await expect.poll(() => existsSync(pdf), { timeout: 10_000 }).toBe(true);
    await expect(window.getByTestId('file-error')).toHaveCount(0);

    // Independent of our own reader: poppler says it is an A4 PDF.
    const info = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' });
    expect(info).toMatch(/Page size:\s+595\.276 x 841\.89 pts \(A4\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exports the 7.7 print test at 1:1, measured on the page', async () => {
  // The E2E suite's measurement (e2e/print-verification.spec.ts), against the
  // binary a maker installs: the export a release ships is the one measured.
  const window = await app.firstWindow();
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-packaged-7.7-'));
  const pdf = join(dir, 'print-test.pdf');
  try {
    await exportPrintTest(app, window, pdf);
    expectAccurate(measurePrintTest(pdf));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Print writes the PDF and draws the calibration page in workers loaded from inside the archive (7.6, PERF-002)', async () => {
  // Print writes the PDF in one Web Worker, and pdf.js draws the calibration
  // page in another, both built from files in app.asar, under the shipped
  // fuses. Nothing is sent: the test never presses Print, and the printer it
  // calibrates is a stand-in. Windows has none, and so no calibration there.
  const window = await app.firstWindow();
  // The export notice the test before left open.
  await window.keyboard.press('Escape');
  const workers: string[] = [];
  window.on('worker', (worker) => workers.push(worker.url()));
  await window.getByTestId('print').click();
  const preview = window.getByTestId('print-preview');
  await expect(preview.getByTestId('print-sheet')).toHaveCount(3);
  const page = preview.getByTestId('print-page').locator('canvas');
  await expect.poll(() => page.evaluate(inkOn)).toBeGreaterThan(1000);
  // The PDF writer has no fallback at all: written means the worker ran.
  await expect(
    preview.getByTestId(cups === undefined ? 'print-save-pdf' : 'print-submit'),
  ).toBeEnabled();
  expect(
    workers.filter((url) => /^app:\/\/leathercad\/assets\/pdfWorker-.*\.js$/.test(url)),
  ).toHaveLength(1);

  if (cups !== undefined) {
    await preview.getByTestId('print-calibrate').click();
    await expect(preview.locator('.print-canvas')).toBeVisible();
    await expect.poll(() => page.evaluate(inkOn)).toBeGreaterThan(100);
    // pdf.js can fall back to running on the page when a worker fails. Assert
    // a real worker so a protocol/CSP regression cannot hide behind that path.
    expect(
      workers.some((url) => /^app:\/\/leathercad\/assets\/pdf\.worker\..*\.mjs$/.test(url)),
    ).toBe(true);
    await window.keyboard.press('Escape');
    await expect(preview.getByTestId('calibration')).toHaveCount(0);
  }
  await window.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
});

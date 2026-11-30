import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect, test, type Page } from '@playwright/test';

import { closeApp } from '../closeApp.js';
import { saveAs } from '../journeys.js';
import { openApp } from '../launchApp.js';

/**
 * The persistence gate's by-hand half (1.7 plan §7), scripted for R17: a 1.7
 * file opened in the release before it. Format 12, the last 1.6 wrote, opens;
 * 13 and later are refused with the advice to update, and the file is left as
 * it was.
 *
 * The previous release is the binary `LEATHERCAD_OLDER_EXECUTABLE` names, as
 * its release shipped it — release-checks.yml downloads it and checks its
 * attestation. Its inspector fuse is off, so Playwright cannot start it the
 * way it starts this build: it is started as a file manager starts it, the
 * project on its command line, and read over the DevTools protocol.
 */

const OLDER = process.env['LEATHERCAD_OLDER_EXECUTABLE'];
const OLDER_VERSION = process.env['LEATHERCAD_OLDER_VERSION'] ?? '1.6.0';
const FORMAT = resolve(import.meta.dirname, '../../fixtures/format');

test.skip(OLDER === undefined, 'needs the previous release: LEATHERCAD_OLDER_EXECUTABLE');

let dir: string;
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leathercad-older-'));
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** Starts the previous release on `project`, in a profile of its own, and hands over its page. */
async function inOlder(project: string, check: (page: Page) => Promise<void>): Promise<void> {
  const home = mkdtempSync(join(dir, 'profile-'));
  // Unpacked from its AppImage, its chrome-sandbox is not setuid.
  const child = spawn(OLDER!, ['--no-sandbox', '--remote-debugging-port=0', project], {
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(home, 'config'),
      XDG_STATE_HOME: join(home, 'state'),
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exited = new Promise((done) => child.once('exit', done));
  try {
    const endpoint = await new Promise<string>((done, fail) => {
      let text = '';
      child.stderr.on('data', (chunk: Buffer) => {
        text += chunk.toString();
        const found = /DevTools listening on (ws:\/\/\S+)/.exec(text);
        if (found !== null) done(found[1]!);
      });
      child.once('exit', (code) => fail(new Error(`exited ${code} before DevTools:\n${text}`)));
    });
    const browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0]!;
    const page = context.pages()[0] ?? (await context.waitForEvent('page'));
    // The version, so the run cannot have driven some other build: Electron
    // names the app and its version in the user agent.
    expect(await page.evaluate(() => navigator.userAgent)).toContain(`/${OLDER_VERSION} `);
    await page.waitForLoadState('domcontentloaded');
    await check(page);
    await browser.close().catch(() => undefined);
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
}

/** A copy of a file, so whatever the app does to it, the fixture is untouched. */
function copyOf(file: string): string {
  const copy = join(dir, file.split(/[\\/]/).pop()!);
  copyFileSync(file, copy);
  return copy;
}

test('format 12, the last the previous release wrote, opens there whole', async () => {
  await inOlder(copyOf(join(FORMAT, 'v12.lcp')), async (page) => {
    await expect(page.getByTestId('part-count')).toHaveText('5');
    await expect(page.getByTestId('file-error')).toHaveCount(0);
  });
});

for (const format of [13, 14, 15]) {
  test(`format ${format} is refused there with the advice to update, and left as it was`, async () => {
    const file = copyOf(join(FORMAT, `v${format}.lcp`));
    const before = readFileSync(file);
    await inOlder(file, async (page) => {
      await expect(page.getByTestId('file-error')).toContainText('Update LeatherCAD to open it');
      await expect(page.getByTestId('file-error')).toContainText(`The file is format ${format}`);
    });
    expect(readFileSync(file).equals(before)).toBe(true);
  });
}

test('a project this build saves is refused there by name, and left as it was', async () => {
  const file = join(dir, 'Saved by this build.lcp');
  const { app, window } = await openApp();
  try {
    await window.getByTestId('project-menu').click();
    await window.getByTestId('new-template').click();
    await window.getByTestId('template-builtin:bifold-wallet').dblclick();
    await saveAs(app, window, file);
  } finally {
    await closeApp(app);
  }
  const before = readFileSync(file);
  await inOlder(file, async (page) => {
    // Its manifest names the version that wrote it.
    await expect(page.getByTestId('file-error')).toContainText('a newer version than this one');
  });
  expect(readFileSync(file).equals(before)).toBe(true);
});

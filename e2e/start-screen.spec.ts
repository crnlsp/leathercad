import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { expectNoViolations, freshStateHome, launchApp, recoveryCopies } from './launchApp.js';
import { expectPieces } from './counts.js';

/** The start screen, with every project closed (8.12, U.23). */
async function onStartScreen(run: (window: Page) => Promise<void>): Promise<void> {
  const app = await launchApp({ startScreen: true });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await run(window);
  } finally {
    await closeApp(app);
  }
}

test('with no recent projects the start screen offers the blank project first, then the templates drawn as cards (U.23, U.34, X10)', async () => {
  await onStartScreen(async (window) => {
    await expect(window.getByRole('heading', { level: 2 })).toHaveText(['New project']);
    await expect(window.getByTestId('start-recent-cards')).toHaveCount(0);
    const cards = window.getByTestId('start-screen').locator('.start-cards > li > button');
    await expect(cards.first()).toHaveAttribute('data-testid', 'start-new');
    await expect(window.getByTestId('start-card-builtin:bifold-wallet')).toContainText(
      'Bifold wallet',
    );
    await expect(window.getByTestId('start-card-builtin:bifold-wallet').locator('img')).toHaveCount(
      1,
    );
    // Blank and the built-in templates, six to a row of this window (U.34).
    const tops = await window
      .getByTestId('start-new-cards')
      .locator('li')
      .evaluateAll((items) => items.map((each) => Math.round(each.getBoundingClientRect().top)));
    expect(tops.length).toBeGreaterThanOrEqual(6);
    expect(new Set(tops.slice(0, 6)).size).toBe(1);
    expect(new Set(tops).size).toBe(Math.ceil(tops.length / 6));
    // Its name on one line, beside its key.
    const heights = await window
      .getByTestId('start-new-cards')
      .locator('.start-card-name')
      .evaluateAll((names) => names.map((each) => each.getBoundingClientRect().height));
    expect(Math.max(...heights)).toBeLessThan(30);
    await expectNoViolations(window, 'the start screen');

    await window.getByTestId('start-card-builtin:card-holder').click();
    await expectPieces(window, '2');
  });
});

test('a new project has one name and one key cap, on the start screen and in the Project menu (QA7, U20)', async () => {
  await onStartScreen(async (window) => {
    const card = window.getByTestId('start-new');
    await expect(window.locator('#start-title')).toHaveText('New project');
    await expect(card.locator('.start-card-name')).toHaveText(/^New project/);
    await window.getByTestId('project-menu').click();
    await expect(window.getByTestId('new')).toHaveText(/^New project/);
    await window.keyboard.press('Escape');

    const look = (kbd: Locator) =>
      kbd.evaluate((each) => {
        const style = getComputedStyle(each);
        return [style.font, style.color, style.backgroundColor, style.padding].join(' | ');
      });
    const openKey = window.getByTestId('start-open').locator('kbd');
    expect(await look(card.locator('kbd'))).toBe(await look(openKey));
  });
});

test('a project opened from the start screen by the keys leaves the focus on its board (X20)', async () => {
  await onStartScreen(async (window) => {
    const board = window.getByTestId('editor-canvas');
    // A card, by Enter.
    await window.getByTestId('start-card-builtin:key-fob').focus();
    await window.keyboard.press('Enter');
    await expect(board).toBeFocused();
    await window.keyboard.press('ControlOrMeta+w');
    await expect(window.getByTestId('start-screen')).toBeVisible();

    // A template chosen in the picker, by Enter: the button that opened it goes with the screen.
    await window.getByTestId('start-template').focus();
    await window.keyboard.press('Enter');
    await expect(window.getByTestId('template-builtin:bifold-wallet')).toBeVisible();
    await window.keyboard.type('Bifold');
    await expect(window.getByTestId('template-builtin:card-holder')).toHaveCount(0);
    await window.keyboard.press('Enter');
    await expectPieces(window, '3');
    await expect(board).toBeFocused();
  });
});

test('the start screen keeps Settings in ☰ and Help in the corner', async () => {
  await onStartScreen(async (window) => {
    const status = window.getByTestId('status-bar');
    await expect(status).toBeVisible();
    await expect(status.getByTestId('app-version')).not.toBeEmpty();
    await expect(status.getByTestId('help-menu')).toBeVisible();
    await window.getByTestId('project-menu').click();
    await expect(window.getByTestId('menu-settings')).toBeVisible();
  });
});

/** A configuration directory whose recent list is `paths`, as a maker with history has. */
function withRecents(paths: readonly string[], pinned: readonly string[] = []): string {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-recents-'));
  mkdirSync(join(config, 'leathercad'), { recursive: true });
  writeFileSync(
    join(config, 'leathercad', 'preferences.json'),
    JSON.stringify({ version: 2, recentFiles: paths, pinnedFiles: pinned }),
  );
  return config;
}

const fixture = (name: string) => resolve(import.meta.dirname, '../fixtures/projects', name);

test('recent projects lead, drawn, and drawing one only reads it (U.34)', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-work-with-a-long-folder-name-'));
  const wallet = join(folder, 'Wallet.lcp');
  const damaged = join(folder, 'Damaged.lcp');
  const longName = join(folder, `${'Very long name of a saddle bag flap '.repeat(5).trim()}.lcp`);
  const gone = join(folder, 'Moved away.lcp');
  copyFileSync(fixture('bifold-wallet.lcp'), wallet);
  copyFileSync(fixture('card-holder.lcp'), longName);
  writeFileSync(damaged, 'not a zip archive');
  const saved = new Date(2026, 0, 5);
  utimesSync(wallet, saved, saved);
  const before = readFileSync(wallet);
  const state = freshStateHome();

  const app = await launchApp({
    startScreen: true,
    state,
    env: { XDG_CONFIG_HOME: withRecents([wallet, gone, damaged, longName]) },
  });
  try {
    const window = await app.firstWindow();
    const card = (index: number) => window.getByTestId(`start-recent-${String(index)}`);
    await expect(card(0).locator('img')).toHaveCount(1);
    await expect(card(3).locator('img')).toHaveCount(1);
    // A file gone or damaged is an entry without a drawing, and no error.
    await expect(card(1)).toContainText('Moved away');
    await expect(card(1).locator('.start-card-picture .icon')).toHaveCount(1);
    await expect(card(2).locator('.start-card-picture .icon')).toHaveCount(1);
    await expect(card(1).locator('img')).toHaveCount(0);
    await expect(window.getByTestId('file-error')).toHaveCount(0);

    // Their work first, in sight and by the keys: the recents, then a new project.
    await expect(window.getByRole('heading', { level: 2 })).toHaveText([
      'Recent projects',
      'New project',
    ]);
    await window.getByTestId('start-open').focus();
    await window.keyboard.press('Tab');
    await expect(card(0)).toBeFocused();
    const order = await window
      .getByTestId('start-screen')
      .locator('button')
      .evaluateAll((buttons) => buttons.map((each) => each.getAttribute('data-testid')));
    expect(order.slice(0, 5)).toEqual([
      'start-template',
      'start-open',
      'start-recent-0',
      'start-pin-0',
      'start-remove-0',
    ]);
    expect(order.indexOf('start-recent-3')).toBeLessThan(order.indexOf('start-new'));
    await expectNoViolations(window, 'the start screen with recent projects');

    // A long path is cut at its start, so its own folder is still seen, and is whole when read.
    const where = card(0).locator('.start-recent-folder');
    await expect(where).toHaveText(folder);
    const seen = await where.evaluate((each) => {
      const range = document.createRange();
      const text = each.querySelector('bdi')!.firstChild!;
      range.setStart(text, text.textContent!.length - 1);
      range.setEnd(text, text.textContent!.length);
      const last = range.getBoundingClientRect();
      const box = each.getBoundingClientRect();
      return { cut: each.scrollWidth > each.clientWidth, end: last.right <= box.right + 1 };
    });
    expect(seen).toEqual({ cut: true, end: true });

    // Read and no more: the same bytes, the same date, no recovery copy.
    expect(readFileSync(wallet)).toEqual(before);
    expect(statSync(wallet).mtimeMs).toBe(saved.getTime());
    expect(recoveryCopies(state)).toEqual([]);
    expect(readdirSync(folder)).toHaveLength(3);

    // A missing one, opened, does what it did: it leaves the list.
    await card(1).click();
    await expect(window.getByTestId('start-screen')).not.toContainText('Moved away');
    await card(0).click();
    await expectPieces(window, '3');
  } finally {
    await closeApp(app);
  }
});

test('a full list of recent projects, all drawn (U.34)', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-work-'));
  const paths = Array.from({ length: 30 }, (_, index) => {
    const path = join(folder, `Project ${String(index + 1)}.lcp`);
    copyFileSync(fixture('bifold-wallet.lcp'), path);
    return path;
  });
  const app = await launchApp({
    startScreen: true,
    env: { XDG_CONFIG_HOME: withRecents(paths.slice(0, 10), paths.slice(10)) },
  });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('start-recent-cards').locator('img')).toHaveCount(30);
    await expect(window.getByTestId('start-new')).toBeAttached();
    await expectNoViolations(window, 'the start screen with a full list');
    // And with a card under the pointer, whose ground is lighter.
    await window.getByTestId('start-recent-7').hover();
    await expectNoViolations(window, 'the start screen with a card pointed at');
  } finally {
    await closeApp(app);
  }
});

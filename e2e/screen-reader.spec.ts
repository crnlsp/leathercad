import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { withApp, withSample } from './launchApp.js';

/**
 * What a screen reader is told, where Orca's log showed the app saying a thing
 * twice or not at all (1.8's *Orca by ear*). Orca itself cannot run on CI: these
 * hold what it reads — names, descriptions, states and live regions.
 */

/** What the window's live regions say from now on, in order: an alert as it arrives, the rest as their words change. */
async function listen(window: Page): Promise<() => Promise<string[]>> {
  await window.evaluate(() => {
    const said: string[] = [];
    const last = new Map<Element, string>();
    const wordsOf = (region: Element): string => {
      const read = region.cloneNode(true) as Element;
      for (const hidden of read.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      return (read.textContent ?? '').trim();
    };
    (globalThis as { said?: string[] }).said = said;
    const LIVE = '[aria-live], [role="status"], [role="alert"]';
    for (const region of document.querySelectorAll(LIVE)) last.set(region, wordsOf(region));
    new MutationObserver((records) => {
      const regions = new Set<Element>();
      for (const { target } of records) {
        const from = target instanceof Element ? target : target.parentElement;
        const region = from?.closest(LIVE);
        if (region) regions.add(region);
      }
      for (const { addedNodes } of records) {
        for (const node of addedNodes) {
          if (node instanceof Element && node.matches('[role="alert"]')) regions.add(node);
        }
      }
      for (const region of regions) {
        const words = wordsOf(region);
        // The same words again, in new nodes or not, are no change to be said.
        if (last.get(region) === words) continue;
        last.set(region, words);
        if (region.getAttribute('aria-live') !== 'off' && words !== '') said.push(words);
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  return () => window.evaluate(() => (globalThis as { said?: string[] }).said ?? []);
}

test('a control’s tooltip describes it before it has the focus, so it is said once', async () => {
  // The words used to arrive with the tooltip, as the focus did: Orca read the
  // description, then read it again as a description that had changed.
  await withApp(async (window) => {
    const polyline = window.getByTestId('tool-polyline');
    const words = /Enter finishes/;
    await expect(polyline).toHaveAccessibleDescription(words);
    const before = await polyline.getAttribute('aria-description');
    await polyline.focus();
    await expect(window.getByRole('tooltip', { name: words })).toBeVisible();
    expect(await polyline.getAttribute('aria-description')).toBe(before);
    await expect(polyline).not.toHaveAttribute('aria-describedby');

    // A tooltip that only repeats an icon's name describes nothing more.
    const report = window.getByTestId('report-open');
    await expect(report).toHaveAccessibleName('Report a problem');
    await report.focus();
    await expect(window.getByRole('tooltip', { name: 'Report a problem' })).toBeVisible();
    await expect(report).toHaveAccessibleDescription('');
  });
});

test('a save is said once, and so is an undo back to what was saved', async () => {
  await withSample(async (window, app) => {
    const file = join(test.info().outputDir, 'Belt.lcp');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    const heard = await listen(window);
    const saves = async (): Promise<string[]> =>
      (await heard()).filter((words) => /^Saved|^Unsaved/.test(words));

    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('ControlOrMeta+a');
    await window.keyboard.press('ArrowRight');
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await window.keyboard.press('ControlOrMeta+s');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect(window.getByTestId('written-note')).toHaveText('Saved Belt.lcp');
    expect(await saves()).toEqual(['Unsaved changes', 'Saved Belt.lcp']);
    // Never switched off: Chromium says nothing for words that arrive as a region
    // turns polite again, and the next edit's *Unsaved changes* went unheard.
    await expect(window.getByTestId('announce-save')).toHaveAttribute('aria-live', 'polite');

    // No file is written here, so the bar's own word is the only one.
    await window.keyboard.press('ArrowRight');
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await window.keyboard.press('ControlOrMeta+z');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect((await saves()).slice(2)).toEqual(['Unsaved changes', 'Saved']);
  });
});

test('two moves the same are both said', async () => {
  // The same words again are no change to a live region, however new the node
  // that holds them: Orca said the first nudge and not the second.
  await withSample(async (window) => {
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('ControlOrMeta+a');
    const heard = await listen(window);
    const moves = async (): Promise<string[]> =>
      (await heard()).filter((words) => words.startsWith('Moved'));
    await window.keyboard.press('ArrowRight');
    await expect.poll(moves).toEqual(['Moved 1.0 mm right.']);
    await window.keyboard.press('ArrowRight');
    await expect.poll(moves).toEqual(['Moved 1.0 mm right.', 'Moved 1.0 mm right.']);
  });
});

test('the tool in use is the pressed one, on the rail with names and without', async () => {
  await withApp(async (window) => {
    const rail = window.getByTestId('tool-rail');
    const pressed = rail.locator('[data-testid^="tool-"][aria-pressed="true"]');
    await expect(pressed).toHaveAttribute('data-testid', 'tool-rectangle');
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('v');
    await expect(pressed).toHaveAttribute('data-testid', 'tool-select');
    await window.getByTestId('rail-toggle').click();
    await expect(pressed).toHaveAttribute('data-testid', 'tool-select');
  });
});

test('what is refused is said, not only shown: in the status bar, and in a notice', async () => {
  await withSample(async (window, app) => {
    const heard = await listen(window);

    // A locked piece that the arrows do not move.
    await window.locator('[data-testid^="feature-locked-"]').first().click();
    await window.getByTestId('feature-row-outer-outline').click();
    await window.getByTestId('editor-canvas').focus();
    await window.keyboard.press('ArrowRight');
    await expect(window.getByTestId('status-bar')).toContainText(/locked/i);
    expect((await heard()).filter((words) => /locked/i.test(words))).toHaveLength(1);

    // A save that fails: a file where its folder should be.
    const file = join(test.info().outputDir, 'not-a-project.lcp');
    mkdirSync(test.info().outputDir, { recursive: true });
    writeFileSync(file, 'nothing');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: `${path}/Wallet.lcp` });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, file);
    await window.keyboard.press('ControlOrMeta+s');
    const refused = window.getByTestId('file-error');
    await expect(refused).toBeVisible();
    const words = await refused.textContent();
    expect((await heard()).filter((each) => each === words)).toHaveLength(1);

    // A file that is no project: its name and why, as the notice opens.
    await window.keyboard.press('ControlOrMeta+o');
    await expect(window.getByTestId('unopened')).toHaveAccessibleDescription(
      /^not-a-project\.lcp This file can’t be opened/,
    );
    // One handed over while it is open, as macOS and Windows do with several.
    await app.evaluate(
      ({ app: running }, path) => running.emit('open-file', { preventDefault() {} }, path),
      join(test.info().outputDir, 'Moved.lcp'),
    );
    const told = window.getByTestId('unopened').locator('[aria-live="polite"]');
    await expect(told).toContainText('Moved.lcp');
    expect((await heard()).filter((each) => each.includes('Moved.lcp'))).toHaveLength(1);
  });
});

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { closeApp } from '../closeApp.js';
import { expectPieces } from '../counts.js';
import { openApp } from '../launchApp.js';

/**
 * U.21's keyboard-only walk, repeated on the candidate (1.7 plan §7,
 * *Accessibility*), scripted for R17: from the start screen to an exported
 * PDF with the keys alone, through Print, Settings, Help and Export on the way. At
 * every stop the Tab key reaches: the control is on screen, has a name in the
 * accessibility tree, and wears a focus ring; in a dialog, the focus stays in
 * it, and goes back where it was when the dialog closes. The order of the
 * stops is attached to the run, for a person to read.
 *
 * What it cannot do is listen: whether Orca says these names well is a
 * person's, with a screen reader.
 */

interface Stop {
  readonly name: string;
  readonly shown: boolean;
  readonly ring: boolean;
  readonly inside: boolean;
}

/**
 * Presses Tab — or ↓, in a menu — until the focus comes back to a stop it has
 * been on, and says what each stop was. `within`: the dialog or menu the
 * focus must not leave.
 */
async function walk(
  window: Page,
  what: string,
  within?: Locator,
  key: 'Tab' | 'ArrowDown' = 'Tab',
  max = 120,
): Promise<Stop[]> {
  const scope = within === undefined ? null : await within.elementHandle();
  await window.evaluate(() => {
    (globalThis as { walked?: WeakSet<Element> }).walked = new WeakSet();
  });
  const stops: Stop[] = [];
  for (let i = 0; i < max; i++) {
    await window.keyboard.press(key);
    const focused = window.locator('*:focus').first();
    if ((await focused.count()) === 0) {
      stops.push({
        name: '(the focus left every control)',
        shown: false,
        ring: false,
        inside: false,
      });
      break;
    }
    const seen = await focused.evaluate(async (el, dialog) => {
      const walked = (globalThis as { walked?: WeakSet<Element> }).walked!;
      if (walked.has(el)) return null;
      walked.add(el);
      // Read once the focus has shown: a border or a background may ease in.
      await Promise.all(
        [el, ...(el.parentElement ? [el.parentElement] : [])]
          .flatMap((of) => of.getAnimations())
          .map((animation) => animation.finished.catch(() => undefined)),
      );
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      // The window's three ways to show focus (styles.css): a ring on the
      // control, a ring on the group it is in (a split button's), or a
      // field's border turned the accent.
      const probe = document.createElement('i');
      probe.style.color = 'var(--tan)';
      document.body.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      const ringed = (of: Element): boolean => {
        const look = getComputedStyle(of);
        return (
          (look.outlineStyle !== 'none' && parseFloat(look.outlineWidth) >= 1) ||
          look.boxShadow !== 'none'
        );
      };
      let group = false;
      for (let around = el.parentElement; around !== null; around = around.parentElement) {
        if (ringed(around) && around.matches(':has(:focus-visible)')) group = true;
      }
      return {
        shown:
          box.width > 0 &&
          box.height > 0 &&
          box.right > 0 &&
          box.bottom > 0 &&
          box.left < innerWidth &&
          box.top < innerHeight &&
          style.visibility !== 'hidden',
        ring:
          el.matches(':focus-visible') && (ringed(el) || group || style.borderTopColor === accent),
        inside: dialog === null || (dialog as Element).contains(el),
      };
    }, scope);
    if (seen === null) break;
    const name = ((await focused.ariaSnapshot()).split('\n')[0] ?? '').replace(/^- /, '');
    stops.push({ name, ...seen });
  }
  await test.info().attach(`focus order: ${what}`, {
    body: stops.map((stop, i) => `${i + 1}. ${stop.name}`).join('\n'),
    contentType: 'text/plain',
  });
  return stops;
}

/** Every stop on screen, named in the accessibility tree, ringed, and inside its dialog. */
function expectReachable(stops: readonly Stop[], what: string): void {
  expect(stops.length, `${what}: stops`).toBeGreaterThan(0);
  const wrong = stops.flatMap((stop, i) => {
    const faults = [
      stop.shown ? '' : 'off screen',
      /"[^"]+"/.test(stop.name) ? '' : 'no name',
      stop.ring ? '' : 'no focus ring',
      stop.inside ? '' : 'outside its dialog',
    ].filter(Boolean);
    return faults.length === 0 ? [] : [`${i + 1}. ${stop.name}: ${faults.join(', ')}`];
  });
  expect(wrong, what).toEqual([]);
}

/** Tab until the stop with `testId` has the focus. */
async function tabTo(window: Page, testId: string, max = 120): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (
      await window
        .getByTestId(testId)
        .first()
        .evaluate((el) => el === document.activeElement)
    ) {
      return;
    }
    await window.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${testId}`);
}

test('U.21 keyboard only: the start screen to a PDF, every stop named, ringed and on screen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-keyboard-walk-'));
  const pdf = join(dir, 'Keyboard.pdf');
  const { app, window } = await openApp({ startScreen: true, size: [1280, 840] });
  try {
    await app.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      shell.openPath = async () => '';
    }, pdf);
    await expect(window.getByTestId('start-screen')).toBeVisible();
    expectReachable(await walk(window, 'start screen'), 'start screen');

    // A new project, by Enter on its card: the focus on the board.
    await tabTo(window, 'start-new');
    await window.keyboard.press('Enter');
    const board = window.getByTestId('editor-canvas');
    await expect(board).toBeFocused();
    // A rectangle by keys (QA7): R, its width, Tab, its height, Enter.
    await window.keyboard.press('r');
    await window.keyboard.type('120');
    await window.keyboard.press('Tab');
    await window.keyboard.type('80');
    await window.keyboard.press('Enter');
    await expectPieces(window, '1');
    expectReachable(await walk(window, 'a project, one piece selected'), 'the main window');

    // Its stitch line and holes, from the selection bar's next step.
    for (const step of ['stitchLine', 'holes']) {
      await tabTo(window, 'selection-bar-step');
      await expect(window.getByTestId('selection-bar-step')).toHaveAttribute('data-step', step);
      await window.keyboard.press('Enter');
    }
    await expect(window.getByTestId('parts-list')).toContainText('Stitch holes');

    // Print: the preview keeps the focus, and Escape gives it back.
    await tabTo(window, 'print');
    await window.keyboard.press('Enter');
    const preview = window.getByTestId('print-preview');
    await expect(preview).toBeVisible();
    expectReachable(await walk(window, 'Print Preview', preview), 'Print Preview');
    await window.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(window.getByTestId('print')).toBeFocused();

    // ☰ › Settings…, its last item: the dialog keeps the focus too.
    await tabTo(window, 'project-menu');
    await window.keyboard.press('Enter');
    await window.keyboard.press('End');
    await window.keyboard.press('Enter');
    const settings = window.getByTestId('settings-dialog');
    await expect(settings).toBeVisible();
    expectReachable(await walk(window, 'Settings', settings), 'Settings');
    await window.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);

    // Help: a menu, gone round with ↓; Escape gives the focus back. F1 opens
    // the guide in the browser (9.33), which this walk leaves alone.
    await tabTo(window, 'help-menu');
    await window.keyboard.press('Enter');
    const help = window.getByTestId('help-menu-items');
    await expect(window.getByTestId('help-getting-started')).toBeFocused();
    expectReachable(await walk(window, 'Help', help, 'ArrowDown'), 'Help');
    await window.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(window.getByTestId('help-menu')).toBeFocused();

    // Export PDF, by Enter: the export dialog (U.30) opens on *Export* and
    // keeps the focus; Enter there writes the file, and gives the focus back.
    await tabTo(window, 'export-pdf');
    await window.keyboard.press('Enter');
    const exporting = window.getByTestId('export-dialog');
    await expect(window.getByTestId('export-go')).toBeFocused();
    expectReachable(await walk(window, 'Export', exporting), 'Export');
    await tabTo(window, 'export-go');
    await window.keyboard.press('Enter');
    await expect.poll(() => existsSync(pdf), { timeout: 15_000 }).toBe(true);
    await expect(exporting).toHaveCount(0);
    await expect(window.getByTestId('export-pdf')).toBeFocused();
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

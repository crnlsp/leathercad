import { expect, test, type Page } from '@playwright/test';

import { readoutAt } from './cursorReadout.js';
import { caption } from './keyCaption.js';
import { withSample } from './launchApp.js';
import { renameProject } from './projectMenu.js';
import { resizeWindow } from './windowSize.js';
import { openSettings } from './openSettings.js';
import { featureCount } from './counts.js';

/**
 * Keys by where they are, shown as caps, and tooltips that fit (U.3, §2
 * *Shortcuts*, R-10).
 *
 * Another keyboard layout is played with synthetic key events: a German or a
 * French keyboard's press is a `code` — where the key is — and the `key` that
 * layout types there. The layout the app shows keys in is
 * `navigator.keyboard.getLayoutMap()`, stubbed here with a German one.
 */

/**
 * A key press as a keyboard of another layout sends it. `command` is the
 * platform's command key: Ctrl, or ⌘ on macOS.
 */
async function press(
  window: Page,
  {
    command = false,
    ...init
  }: { code: string; key: string; command?: boolean; shiftKey?: boolean },
): Promise<void> {
  const held = process.platform === 'darwin' ? { metaKey: command } : { ctrlKey: command };
  await window.evaluate(
    (event) => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { ...event, bubbles: true, cancelable: true }),
      );
    },
    { ...init, ...held },
  );
}

test('a tooltip at the window’s right edge is one line, 8 px inside it (R-10, mockup 16)', async () => {
  await withSample(async (window, app) => {
    await resizeWindow(app, window, 860, 600);

    // Help is the last control on the right since U.7; Design | Sheets moved to the middle.
    await window.getByTestId('help-menu').hover();
    const tip = window.getByRole('tooltip', { name: /^Help/ });
    await expect(tip).toBeVisible();
    const box = (await tip.boundingBox())!;
    // It was a 68 px column, five lines tall, flush with the edge.
    expect(box.x + box.width).toBeCloseTo(860 - 8, 0);
    expect(box.width).toBeLessThanOrEqual(360);
    expect(box.height).toBeLessThan(36);
    // F1 is the guide's since 9.33, not this button's.
    await expect(tip.locator('kbd')).toHaveCount(0);
  });
});

test('near the window’s foot, a tooltip opens above its control (R-10)', async () => {
  await withSample(async (window, app) => {
    await resizeWindow(app, window, 1280, 600);
    await expect.poll(() => window.evaluate(() => innerHeight)).toBe(600);
    // The rail's own toggle sits at the window's foot, by the status bar.
    // (Properties' last control was Add stitch line, scrolled to the foot;
    // since R-05 Arrange follows it and Delete's footer holds the foot.)
    const add = window.getByTestId('rail-toggle');
    await add.hover();
    const tip = window.getByRole('tooltip', { name: (await add.getAttribute('aria-label')) ?? '' });
    await expect(tip).toBeVisible();
    const [tipBox, addBox] = [(await tip.boundingBox())!, (await add.boundingBox())!];
    expect(addBox.y + addBox.height + 4 + tipBox.height, 'no room below').toBeGreaterThan(600 - 8);
    expect(tipBox.y + tipBox.height).toBeLessThanOrEqual(addBox.y);
    expect(tipBox.y).toBeGreaterThanOrEqual(8);
  });
});

test('a tooltip waits 500 ms for the pointer, comes at once for the keyboard, and Escape hides it (R-10)', async () => {
  await withSample(async (window) => {
    // Something to undo: with nothing, Undo has no tooltip.
    await renameProject(window, 'Bifold wallet, lined');
    const undo = window.getByTestId('undo');
    const tip = window.getByRole('tooltip', { name: /^Undo/ });
    await undo.hover();
    await window.waitForTimeout(300);
    await expect(tip).toHaveCount(0);
    await expect(tip).toBeVisible();
    await expect(tip.locator('kbd')).toHaveText(caption('Ctrl+Z'));
    // Escape dismisses it where it stands, without moving the pointer.
    await window.keyboard.press('Escape');
    await expect(tip).toHaveCount(0);

    await window.mouse.move(600, 500);
    // The stop before Undo is the Project menu's, at the tab strip's left.
    await window.getByTestId('project-menu').focus();
    await window.keyboard.press('Tab');
    await expect(undo).toBeFocused();
    await expect(tip).toBeVisible({ timeout: 200 });
    await window.keyboard.press('Escape');
    await expect(tip).toHaveCount(0);
    await expect(undo).toBeFocused();
  });
});

test('every key shown is a cap from the keymap: tooltips, the rail, menus, the list (U.3)', async () => {
  await withSample(async (window) => {
    await expect(window.getByTestId('tool-rectangle').locator('kbd')).toHaveText('R');
    await window.getByTestId('tool-rectangle').hover();
    await expect(window.getByRole('tooltip').locator('kbd')).toHaveText('R');

    await window.getByTestId('project-menu').click();
    await expect(window.getByTestId('new').locator('kbd')).toHaveText(caption('Ctrl+N'));
    await expect(window.getByTestId('save-as').locator('kbd')).toHaveText(caption('Ctrl+Shift+S'));
    await window.keyboard.press('Escape');

    await openSettings(window);
    await window.getByTestId('settings-tab-shortcuts').click();
    const zoomIn = window.locator('.shortcut-row', { hasText: 'Zoom in' });
    await expect(zoomIn.locator('kbd')).toHaveText([caption('Ctrl+=')]);
  });
});

test('on a German or French keyboard, every window key does what it does on a US one (U.3)', async () => {
  await withSample(async (window) => {
    // French AZERTY: A is where a US keyboard has Q. A tool follows its letter.
    await press(window, { code: 'KeyQ', key: 'a' });
    await expect(window.getByTestId('tool-arc')).toHaveClass(/active/);
    await press(window, { code: 'KeyA', key: 'q' });
    await expect(window.getByTestId('tool-arc')).toHaveClass(/active/);
    // Russian: no Latin letters, so R is where it is on a US keyboard.
    await press(window, { code: 'KeyR', key: 'к' });
    await expect(window.getByTestId('tool-rectangle')).toHaveClass(/active/);

    // Ctrl+2 and Ctrl+1 from the digit keys, whatever they type: & and é in French.
    await press(window, { code: 'Digit2', key: 'é', command: true });
    await expect(window.getByTestId('view-sheets')).toHaveAttribute('aria-selected', 'true');
    await press(window, { code: 'Digit1', key: '&', command: true });
    await expect(window.getByTestId('view-design')).toHaveAttribute('aria-selected', 'true');

    // German QWERTZ: Z is where a US keyboard has Y, and Ctrl+Z still undoes.
    const before = await featureCount(window);
    await window.getByTestId('tool-select').click();
    await window.getByTestId('parts-list').getByText('Stitch holes').first().click();
    await window.keyboard.press('Delete');
    await expect.poll(() => featureCount(window)).not.toBe(before);
    await press(window, { code: 'KeyY', key: 'z', command: true });
    await expect.poll(() => featureCount(window)).toBe(before);

    // Zoom from the keys printed + and −, as before U.3: German + right of Ü,
    // French − on its 6 key. The German − sits where a US keyboard has /: it
    // zooms out, and the shortcut list stays shut.
    const board = (await window.getByTestId('editor-canvas').boundingBox())!;
    const at = (): Promise<string> => readoutAt(window, board.x + 60, board.y + 60);
    const start = await at();
    await press(window, { code: 'BracketRight', key: '+', command: true });
    await expect.poll(at).not.toBe(start);
    const zoomedIn = await at();
    await press(window, { code: 'Digit6', key: '-', command: true });
    await expect.poll(at).not.toBe(zoomedIn);
    const zoomedOut = await at();
    await press(window, { code: 'Slash', key: '-', command: true });
    await expect.poll(at).not.toBe(zoomedOut);
    await expect(window.getByTestId('settings-pane-shortcuts')).toBeHidden();

    // ? is Shift with ß in Germany: it still opens the list.
    await press(window, { code: 'Minus', key: '?', shiftKey: true });
    await expect(window.getByTestId('settings-pane-shortcuts')).toBeVisible();
  });
});

test('a key is shown as the maker’s keyboard prints it (U.3)', async () => {
  await withSample(async (window) => {
    // A German keyboard, as Chromium's layout map reads it, then the window
    // coming back into focus, which is when the app reads it again.
    await window.evaluate(() => {
      const german = new Map([
        ['Minus', 'ß'],
        ['Equal', "'"],
        ['BracketLeft', 'ü'],
        ['Slash', '-'],
        ['BracketRight', '+'],
        ['Comma', ','],
      ]);
      Object.defineProperty(navigator, 'keyboard', {
        configurable: true,
        value: { getLayoutMap: () => Promise.resolve(german) },
      });
      window.dispatchEvent(new Event('focus'));
    });
    await openSettings(window);
    await window.getByTestId('settings-tab-shortcuts').click();
    const row = (text: string) => window.locator('.shortcut-row', { hasText: text }).locator('kbd');
    // Zoom as the + and − it prints; its − zooms, so the list is reached by ?.
    await expect(row('Zoom in')).toHaveText([caption('Ctrl++')]);
    await expect(row('Zoom out')).toHaveText([caption('Ctrl+-')]);
    await expect(row('Keyboard shortcuts')).toHaveText(['?']);
    // Letters and digits as every keyboard prints them.
    await expect(row('Undo')).toHaveText([caption('Ctrl+Z')]);
    await expect(row('Design:')).toHaveText([caption('Ctrl+1')]);
  });
});

import { expect, test } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { launchApp } from './launchApp.js';

// Temporary, never to be merged: what has the focus while the start screen's
// picker opens and a search is typed, on a Mac.
interface Probe {
  readonly lines: string[];
}
const ROUNDS = Number(process.env['PROBE_ROUNDS'] ?? '45');

for (let round = 0; round < ROUNDS; round++) {
  test(`round ${String(round)}`, async () => {
    const app = await launchApp({ startScreen: true });
    try {
      const window = await app.firstWindow();
      await expect(window.getByTestId('start-screen')).toBeVisible();
      await window.evaluate(() => {
        const lines: string[] = [];
        Object.assign(globalThis, { probe: { lines } });
        const name = (each: unknown): string =>
          each instanceof HTMLElement
            ? `${each.tagName}#${each.dataset['testid'] ?? each.id}`
            : each === window
              ? 'window'
              : String(each);
        const say = (what: string): void => {
          lines.push(
            `${performance.now().toFixed(1)} ${what} | active ${name(document.activeElement)} hasFocus ${String(document.hasFocus())}`,
          );
        };
        for (const type of ['focusin', 'focusout', 'keydown', 'keyup', 'click', 'input'])
          window.addEventListener(
            type,
            (event) => {
              const key = event instanceof KeyboardEvent ? ` ${event.key}` : '';
              const to = event instanceof FocusEvent ? ` other ${name(event.relatedTarget)}` : '';
              say(`${type}${key} ${name(event.target)}${to} trusted ${String(event.isTrusted)}`);
            },
            true,
          );
        window.addEventListener('focus', (event) => {
          if (event.target === window) say('WINDOW focus');
        });
        window.addEventListener('blur', (event) => {
          if (event.target === window) say('WINDOW blur');
        });
        // eslint-disable-next-line @typescript-eslint/unbound-method
        const focus = HTMLElement.prototype.focus;
        HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions): void {
          const stack = (new Error('focus').stack ?? '').split('\n').slice(2, 6);
          say(`focus() on ${name(this)} by ${stack.map((line) => line.trim()).join(' < ')}`);
          focus.call(this, options);
        };
        new MutationObserver((records) => {
          for (const record of records) {
            for (const [verb, nodes] of [
              ['added', record.addedNodes],
              ['removed', record.removedNodes],
            ] as const)
              for (const node of nodes)
                if (
                  node instanceof HTMLElement &&
                  (node.matches('[aria-modal], .dialog-backdrop, main, section') ||
                    node.querySelector('[data-testid="start-template"], [aria-modal]') !== null)
                )
                  say(`${verb} ${name(node)}.${node.className}`);
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
      const board = window.getByTestId('editor-canvas');
      await window.getByTestId('start-card-builtin:belt').focus();
      await window.keyboard.press('Enter');
      await expect(board).toBeFocused();
      await window.keyboard.press('ControlOrMeta+w');
      await expect(window.getByTestId('start-screen')).toBeVisible();
      await window.getByTestId('start-template').focus();
      await window.keyboard.press('Enter');
      await expect(window.getByTestId('template-builtin:bifold-wallet')).toBeVisible();
      await window.keyboard.type('Bifold');
      await window.waitForTimeout(1500);
      const typed = await window.getByTestId('template-search').inputValue();
      const windows = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((each) => [each.isFocused(), each.isVisible()].join()),
      );
      if (typed !== 'Bifold' || round === 0) {
        const lines = await window.evaluate(
          () => (globalThis as unknown as { probe: Probe }).probe.lines,
        );
        const verdict = typed === 'Bifold' ? 'KEPT' : 'LOST';
        for (const line of [`typed "${typed}" windows ${windows.join(';')}`, ...lines])
          console.log(`PROBE ${verdict} r${String(round)} ${line}`);
      }
      expect(typed).toBe('Bifold');
    } finally {
      await closeApp(app);
    }
  });
}

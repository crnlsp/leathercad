import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { exportPdf } from './exportDialog.js';
import { withApp } from './launchApp.js';
import { inkOn } from './printTest.js';
import { expectPieces } from './counts.js';
import { choose } from './select.js';

/**
 * PERF-002: the PDF is written in a worker, so a long pattern does not freeze
 * the window, and a file nobody wants any more is never delivered.
 *
 * The long strap (5.8 m, 33 A4 sheets) took the renderer's main thread about
 * half a second to write, with no frame painted and no click answered. These
 * run the real app, built, with the PDF worker loading from app://leathercad
 * under its content security policy. That the file is still 1:1 is measured by
 * `print-verification.spec.ts` and the packaged smoke test, which export the
 * print test through the same worker and rasterise it with poppler.
 */

const STRAP = resolve(import.meta.dirname, '../fixtures/perf/strap-5800.lcp');

/** Records every PDF writer the page starts: when it was ended, and whether it ever answered. */
async function watchWriters(window: Page): Promise<void> {
  await window.evaluate(() => {
    const w = window as unknown as {
      Worker: typeof Worker;
      __writers: Array<{ ended: boolean; replies: number }>;
    };
    const Native = w.Worker;
    w.__writers = [];
    w.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        // pdf.js starts workers of its own, from another file.
        if (!/pdfWorker-/.test(String(url))) return;
        const record = { ended: false, replies: 0 };
        w.__writers.push(record);
        this.addEventListener('message', () => (record.replies += 1));
        const terminate = this.terminate.bind(this);
        this.terminate = () => {
          record.ended = true;
          terminate();
        };
      }
    };
  });
}

const writers = (window: Page) =>
  window.evaluate(
    () =>
      (window as unknown as { __writers: Array<{ ended: boolean; replies: number }> }).__writers,
  );

test('the window keeps painting while the long strap is exported', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-pdf-worker-'));
  const pdf = join(dir, 'strap.pdf');
  try {
    await withApp(
      async (window, app) => {
        await expectPieces(window, '1');
        await app.evaluate(({ dialog, shell }, target) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
          shell.openPath = async () => '';
        }, pdf);

        // The longest time between two animation frames from the click to the
        // writer's answer: the longest the window could not paint or answer a
        // click while the PDF was written. The click starts the watch: before
        // it, a cold window on macOS takes up to half a second for its first
        // frame, which is not the export's. The answer ends it: what follows is
        // the notice, whose first full-window paint macOS's compositor presents
        // slowly on CI (#195). A main thread writing the PDF again starts no
        // writer, so its watch runs on through the notice and fails the bound.
        await watchWriters(window);
        await window.getByTestId('export-pdf').click();
        await expect(window.getByTestId('export-go')).toBeFocused();
        await window.evaluate(() => {
          const w = window as unknown as {
            __gap: number;
            __writers: Array<{ replies: number }>;
          };
          w.__gap = 0;
          const watch = (): void => {
            let last = performance.now();
            const frame = (now: number): void => {
              w.__gap = Math.max(w.__gap, now - last);
              last = now;
              if (!w.__writers.some((writer) => writer.replies > 0)) requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
          };
          document.addEventListener('click', watch, { capture: true, once: true });
        });

        // Enter on the focused *Export* is a click, which starts the watch.
        await window.keyboard.press('Enter');
        await expect.poll(() => existsSync(pdf), { timeout: 30_000 }).toBe(true);
        await expect(window.getByTestId('export-notice')).toBeVisible();
        const gap = await window.evaluate(() => (window as unknown as { __gap: number }).__gap);

        // About 510–560 ms before the worker, measured with tools/perf-pdf.mjs;
        // a few milliseconds with it. The bound leaves room for a loaded runner
        // and still fails if the main thread writes the file again.
        expect(gap, `longest gap between frames: ${gap.toFixed(0)} ms`).toBeLessThan(200);
        expect(await writers(window)).toEqual([{ ended: true, replies: 1 }]);
        expect(execFileSync('pdfinfo', [pdf], { encoding: 'utf8' })).toMatch(/Pages:\s+33\b/);
      },
      { args: [STRAP] },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('closing the Print Preview mid-write ends the writer, and nothing is delivered', async () => {
  await withApp(
    async (window) => {
      await expectPieces(window, '1');
      await watchWriters(window);

      await window.getByTestId('print').click();
      await expect.poll(async () => (await writers(window)).length).toBe(1);
      await window.keyboard.press('Escape');
      await expect(window.getByTestId('print-preview')).toHaveCount(0);
      await expect.poll(async () => (await writers(window))[0]?.ended).toBe(true);

      // Proving something did not happen: a writer left running would answer
      // within a second (about half a second of work), so wait that long.
      await window.waitForTimeout(1500);
      expect(await writers(window)).toEqual([{ ended: true, replies: 0 }]);
      await expect(window.getByTestId('print-preview')).toHaveCount(0);
      await expect(window.getByTestId('file-error')).toHaveCount(0);
    },
    { args: [STRAP] },
  );
});

test('changing the paper mid-write ends that writer, and only the new plan is shown', async () => {
  await withApp(
    async (window) => {
      await expectPieces(window, '1');
      await watchWriters(window);

      await window.getByTestId('print').click();
      await expect.poll(async () => (await writers(window)).length).toBe(1);
      await choose(window.getByTestId('print-paper'), 'A3');

      const preview = window.getByTestId('print-preview');
      await expect(preview.getByTestId('print-summary')).toContainText('of A3');
      const sheets = Number(
        /(\d+) sheets/.exec((await preview.getByTestId('print-summary').textContent()) ?? '')?.[1],
      );
      expect(sheets).toBeGreaterThan(1);
      expect(sheets).toBeLessThan(33);

      // The PDF drawn is the A3 plan's: its sheets, with ink on the first.
      await expect(preview.getByTestId('print-sheet')).toHaveCount(sheets);
      await expect
        .poll(() => preview.getByTestId('print-page').locator('canvas').evaluate(inkOn))
        .toBeGreaterThan(1000);

      const all = await writers(window);
      expect(all[0], 'the writer for A4 was ended before it answered').toEqual({
        ended: true,
        replies: 0,
      });
      expect(all.at(-1)?.replies, 'the writer for A3 answered once').toBe(1);
    },
    { args: [STRAP] },
  );
});

test('Print draws the one sheet looked at, however many there are (PERF-013, U.29)', async () => {
  await withApp(
    async (window) => {
      await expectPieces(window, '1');
      await window.getByTestId('print').click();
      const preview = window.getByTestId('print-preview');
      const sheets = preview.getByTestId('print-sheet');
      await expect(sheets).toHaveCount(33);
      const drawing = preview.getByTestId('print-page').getByRole('img');
      await expect(drawing).toHaveAccessibleName('Sheet 1 of 33');
      await expect.poll(() => drawing.evaluate(inkOn)).toBeGreaterThan(1000);

      // The last is reached from the list, and drawn in the same canvas.
      await sheets.last().click();
      await expect(sheets.last()).toHaveAttribute('aria-pressed', 'true');
      await expect(drawing).toHaveAccessibleName('Sheet 33 of 33');
      await expect.poll(() => drawing.evaluate(inkOn)).toBeGreaterThan(1000);
      await expect(preview.locator('canvas')).toHaveCount(1);
    },
    { args: [STRAP] },
  );
});

test('closing the export dialog mid-write ends the writer, and no file is left (U.30)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-pdf-worker-'));
  const pdf = join(dir, 'closed.pdf');
  try {
    await withApp(
      async (window, app) => {
        await expectPieces(window, '1');
        await app.evaluate(({ dialog, shell }, target) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
          shell.openPath = async () => '';
        }, pdf);
        await watchWriters(window);

        await exportPdf(window);
        await expect.poll(async () => (await writers(window)).length).toBe(1);
        await window.keyboard.press('Escape');
        await expect(window.getByTestId('export-dialog')).toHaveCount(0);
        await expect.poll(async () => (await writers(window))[0]?.ended).toBe(true);

        // As for the preview: a writer left running would answer within a second.
        await window.waitForTimeout(1500);
        expect(await writers(window)).toEqual([{ ended: true, replies: 0 }]);
        expect(readdirSync(dir)).toEqual([]);
        await expect(window.getByTestId('file-error')).toHaveCount(0);
      },
      { args: [STRAP] },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('“Writing the file” is said only once a place has been chosen (U.30)', async () => {
  await withApp(
    async (window, app) => {
      await expectPieces(window, '1');
      // The save dialog stays open until the test answers it.
      await app.evaluate(({ dialog }) => {
        dialog.showSaveDialog = () =>
          new Promise((resolve) => {
            (globalThis as { choosePlace?: () => void }).choosePlace = () =>
              resolve({ canceled: false, filePath: '/nowhere/never.pdf' });
          });
      });
      // A writer that never answers, so the writing lasts as long as it is looked at.
      await window.evaluate(() => {
        globalThis.Worker = class {
          postMessage(): void {}
          terminate(): void {}
        } as unknown as typeof Worker;
      });

      await exportPdf(window);
      await expect.poll(() => app.evaluate(() => 'choosePlace' in globalThis)).toBe(true);
      // Still being chosen: the choices are still, and nothing is being written.
      await expect(window.getByTestId('export-format')).toBeDisabled();
      await expect(window.getByTestId('export-status')).toHaveText('');

      await app.evaluate(() => (globalThis as { choosePlace?: () => void }).choosePlace?.());
      await expect(window.getByTestId('export-status')).toHaveText('Writing the file…');
      await expect(window.getByTestId('export-format')).toBeDisabled();
      await window.keyboard.press('Escape');
      await expect(window.getByTestId('export-dialog')).toHaveCount(0);
    },
    { args: [STRAP] },
  );
});

test('a writer that cannot start is reported, and no file is left behind', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-pdf-worker-'));
  const pdf = join(dir, 'never.pdf');
  try {
    await withApp(
      async (window, app) => {
        await expectPieces(window, '1');
        await app.evaluate(({ dialog, shell }, target) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
          shell.openPath = async () => '';
        }, pdf);
        await window.evaluate(() => {
          globalThis.Worker = class {
            constructor() {
              throw new Error('blocked');
            }
          } as unknown as typeof Worker;
        });

        await exportPdf(window);

        // Said in the dialog, which stays for another try (U.30).
        const error = window.getByTestId('export-failure');
        await expect(error).toContainText('The PDF couldn’t be written');
        await expect(error).toContainText('Nothing was saved.');
        // In the error's colour, not the dialog's grey.
        const [shown, wanted] = await error.evaluate((element) => {
          const probe = document.createElement('span');
          probe.style.color = 'var(--error)';
          element.append(probe);
          const colours = [getComputedStyle(element).color, getComputedStyle(probe).color];
          probe.remove();
          return colours;
        });
        expect(shown).toBe(wanted);
        expect(existsSync(pdf)).toBe(false);
        expect(readdirSync(dir)).toEqual([]);
        await expect(window.getByTestId('export-go')).toBeEnabled();
        await expect(window.getByTestId('file-error')).toHaveCount(0);
      },
      { args: [STRAP] },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Print says so when its PDF cannot be written, and offers nothing to send (U.29)', async () => {
  await withApp(
    async (window) => {
      await expectPieces(window, '1');
      await window.evaluate(() => {
        globalThis.Worker = class {
          constructor() {
            throw new Error('blocked');
          }
        } as unknown as typeof Worker;
      });
      await window.getByTestId('print').click();
      const preview = window.getByTestId('print-preview');
      await expect(preview.getByTestId('print-pdf-failed')).toContainText(
        'The PDF couldn’t be written',
      );
      await expect(preview.getByTestId('print-preparing')).toHaveCount(0);
      await expect(
        preview.getByTestId('print-submit').or(preview.getByTestId('print-save-pdf')),
      ).toBeDisabled();
    },
    { args: [STRAP] },
  );
});

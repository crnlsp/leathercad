import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { closeApp, crashApp } from '../closeApp.js';
import { expectPieces } from '../counts.js';
import { exportPdfTo, panel } from '../journeys.js';
import { freshStateHome, openApp, recoveryCopies } from '../launchApp.js';
import { pageCount } from '../pdfInfo.js';
import { gaugeOn, render } from '../printTest.js';
import { record } from './record.js';

/**
 * The release checklist's §16 on the packaged app, with
 * `fixtures/perf/strap-5800.lcp`, the 5.8 m strap on 33 sheets. A shared runner
 * is a noisy neighbour, so the timings are recorded (the test's annotations)
 * and bounded only far above a stutter — a freeze fails, a slow frame does
 * not, as `.claude/rules/performance.md` asks. Steps the suite already holds:
 * 16.2's window painting through the export and 16.3's preview closed
 * mid-write (pdf-worker.spec.ts), 16.6's idle board (frame-scheduling.spec.ts)
 * and 16.7's display density, in emulation (dpi.spec.ts).
 */

const STRAP = resolve(import.meta.dirname, '../../fixtures/perf/strap-5800.lcp');

let dir: string;
let strap: string;
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leathercad-checklist-16-'));
  strap = join(dir, 'Strap.lcp');
  copyFileSync(STRAP, strap);
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** Every process's working set, summed, in megabytes: what a task manager adds up. */
async function memoryMb(app: ElectronApplication): Promise<number> {
  const kb = await app.evaluate(({ app: electronApp }) =>
    electronApp.getAppMetrics().reduce((sum, metric) => sum + metric.memory.workingSetSize, 0),
  );
  return Math.round(kb / 1024);
}

/** The longest gap between animation frames while `run` runs, in milliseconds. */
async function longestFrameGap(window: Page, run: () => Promise<void>): Promise<number> {
  await window.evaluate(() => {
    const w = window as unknown as { __gap: number; __watching: boolean };
    w.__gap = 0;
    w.__watching = true;
    let last = performance.now();
    const frame = (now: number): void => {
      w.__gap = Math.max(w.__gap, now - last);
      last = now;
      if (w.__watching) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await run();
  return window.evaluate(() => {
    const w = window as unknown as { __gap: number; __watching: boolean };
    w.__watching = false;
    return w.__gap;
  });
}

test('§16.1–16.2 the strap’s 33 sheets pan and zoom without freezing, and export whole, gauge 100 mm', async () => {
  const { app, window } = await openApp({ args: [strap], size: [1440, 900] });
  try {
    await expectPieces(window, '1');
    await expect(window.getByTestId('paper-button')).toHaveAttribute('data-sheets', '33');
    await window.getByTestId('view-sheets').click();
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    const gap = await longestFrameGap(window, async () => {
      await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let i = 0; i < 10; i++) await window.mouse.wheel(0, i < 5 ? -240 : 240);
      await window.mouse.down({ button: 'middle' });
      await window.mouse.move(box.x + box.width / 2 - 300, box.y + box.height / 2 - 100, {
        steps: 20,
      });
      await window.mouse.up({ button: 'middle' });
    });
    record('16.1 Sheets pan and zoom', `longest gap between frames ${gap.toFixed(0)} ms`);
    // A freeze fails; a stutter is recorded. GitHub's Linux runner once took
    // 1,017 ms over the first zoom here, and 83 ms on the retry.
    expect(gap, 'a frame at least every five seconds').toBeLessThan(5000);

    const pdf = join(dir, 'Strap.pdf');
    await exportPdfTo(app, window, pdf);
    expect(pageCount(pdf)).toBe(33);
    const gauge = gaugeOn(render(pdf, 1));
    expect(Math.abs(gauge.widthMm - 100), `gauge ${gauge.widthMm} mm`).toBeLessThan(0.2);
  } finally {
    await closeApp(app);
  }
});

test('§16.4 the strap renamed twenty times and all undone: its name back, the memory settled', async () => {
  const { app, window } = await openApp({ args: [strap], size: [1440, 900] });
  try {
    await expectPieces(window, '1');
    const heading = window.locator('[data-testid^="part-heading-"]').first();
    const original = ((await heading.textContent()) ?? '').trim();
    await heading.click();
    const name = panel(window).getByTestId('part-name');
    const before = await memoryMb(app);
    for (let i = 1; i <= 20; i++) {
      await name.fill(`Strap ${i}`);
      await name.press('Enter');
      await expect(heading).toContainText(`Strap ${i}`);
    }
    const renamed = await memoryMb(app);
    for (let i = 0; i < 20; i++) await window.getByTestId('undo').click();
    await expect(heading).toHaveText(original);
    // A moment for the renderer to let go of what it drew, then read again.
    await window.evaluate(() => new Promise((done) => setTimeout(done, 3000)));
    const after = await memoryMb(app);
    record(
      '16.4 memory, every process',
      `${before} MB before, ${renamed} MB after 20 renames, ${after} MB after undoing them`,
    );
    // Near where it started: a leak of each rename's drawing would double it.
    expect(after, 'MB after undoing').toBeLessThan(before * 1.5);
  } finally {
    await closeApp(app);
  }
});

test('§16.5 the strap’s unsaved work survives the app being killed, and comes back whole', async () => {
  const state = freshStateHome();
  const env = { LEATHERCAD_RECOVERY_INTERVAL_MS: '500' };
  const first = await openApp({ args: [strap], state, env });
  try {
    await expectPieces(first.window, '1');
    const heading = first.window.locator('[data-testid^="part-heading-"]').first();
    await heading.click();
    const name = panel(first.window).getByTestId('part-name');
    await name.fill('Strap, renamed before the crash');
    await name.press('Enter');
    await expect.poll(() => recoveryCopies(state).length).toBeGreaterThan(0);
    await crashApp(first.app);

    const second = await openApp({ state, env });
    try {
      const offer = second.window.getByTestId('recovery-dialog');
      await expect(offer).toBeVisible();
      await offer.getByTestId('recovery-recover').click();
      await expectPieces(second.window, '1');
      await expect(second.window.getByTestId('parts-list')).toContainText(
        'Strap, renamed before the crash',
      );
      await expect(second.window.getByTestId('paper-button')).toHaveAttribute('data-sheets', '33');
    } finally {
      await closeApp(second.app);
    }
  } finally {
    await closeApp(first.app);
    rmSync(state, { recursive: true, force: true });
  }
});

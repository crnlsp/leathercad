import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp } from './launchApp.js';

/**
 * 9.12: with nothing selected, Properties says what to cut, punch and buy, and
 * *Copy* puts the same words on the clipboard.
 */
test('Properties says what to cut, punch and buy, and Copy puts it on the clipboard (9.12)', async () => {
  const { app, window } = await openApp({
    args: [resolve('fixtures/projects/card-holder.lcp')],
    size: [1440, 900],
  });
  try {
    const summary = window.getByTestId('property-panel').getByTestId('production-summary');
    await expect(summary.getByRole('heading').first()).toHaveText('Summary');
    await expect(summary.getByTestId('production-pieces')).toHaveText('3to cut');
    await expect(summary.getByTestId('production-holes')).toHaveText('184holes');
    await expect(summary.getByTestId('production-thread')).toHaveText('1.3 mthread');
    await expect(summary.getByTestId('production-leather')).toHaveText('1.7 dm²leather');
    // No hardware, so no hardware list.
    await expect(summary.getByTestId('production-hardware')).toHaveCount(0);
    await expect(summary.getByTestId('production-cut-list').getByRole('listitem')).toHaveText([
      'Outer×1',
      'Pocket×2',
    ]);
    // The estimate gives its rule in the thread's tooltip.
    await summary.getByTestId('production-thread').hover();
    await expect(window.getByRole('tooltip')).toContainText('An estimate: 4 × 324 mm');

    await summary.getByTestId('production-copy').click();
    await expect(summary.getByTestId('production-copy-status')).toHaveText('Copied');
    // Windows' clipboard stores text with CRLF line ends, and reads it back so (#280).
    const copied = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(
      /\r\n/g,
      '\n',
    );
    const name = await window.getByTestId('job-totals').locator('h2').innerText();
    expect(copied).toBe(
      [
        `${name}: production`,
        'To cut: 3',
        '  Outer ×1, 86 holes',
        '  Pocket ×2, 49 holes',
        'Holes to punch: 184',
        'Hardware: None',
        'Thread: about 1.3 m',
        '  An estimate: 4 × 324 mm of stitching, rounded up to the next 10 cm.',
        'Leather, net: about 173 cm² (1.73 dm²)',
        '  Net of cut-outs, not what to buy: waste, grain and flaws are yours to allow.',
      ].join('\n'),
    );

    await expectNoViolations(window, 'the production summary');
  } finally {
    await closeApp(app);
  }
});

/** What the list to buy from says, once nothing is selected. */
async function hardwareOf(window: Page) {
  await window.keyboard.press('Escape');
  return window.getByTestId('production-hardware').getByRole('listitem');
}

/**
 * 9.38: the bag's stud goes through its flap and its front, and is one to buy
 * once the maker says that one of the two holes is counted with the other.
 */
test('one stud through two pieces is one to buy, said in Properties and kept (9.38)', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-9.38-')), 'Bag.lcp');
  copyFileSync(resolve('fixtures/projects/bag.lcp'), file);
  const before = readFileSync(file);

  const first = await openApp({ args: [file], size: [1440, 900] });
  try {
    const { app, window } = first;
    const panel = window.getByTestId('property-panel');
    await expect(await hardwareOf(window)).toHaveText(['Other Ø 6 mm × 1', 'Screw Ø 4 mm × 1']);

    for (const hole of ['front-stud', 'flap-hole']) {
      await window.getByTestId(`feature-row-${hole}`).click();
      await panel.getByTestId('fastener-name').fill('Stud');
      await panel.getByTestId('fastener-name').press('Enter');
      const width = panel.locator('label', { hasText: /^Widest part/ }).locator('input');
      await width.fill('8');
      await width.press('Enter');
      await expect(panel.getByTestId('fastener-note')).toBeVisible();
    }
    // Nothing is guessed from two pieces that will lie on each other.
    await expect(await hardwareOf(window)).toHaveText(['Stud × 2']);

    await window.getByTestId('feature-row-flap-hole').click();
    const tick = panel.getByRole('checkbox', { name: 'Counted with another hole' });
    await expect(tick).not.toBeChecked();
    await tick.click();
    await expect(tick).toBeChecked();
    await expectNoViolations(window, 'a hole counted with another');
    await expect(await hardwareOf(window)).toHaveText(['Stud × 1, for 2 holes']);

    // From the box itself: the tick's undo, and Escape above, are the window's keys.
    await window.getByTestId('feature-row-flap-hole').click();
    await tick.press('Space');
    await expect(tick).not.toBeChecked();
    await tick.press('ControlOrMeta+z');
    await expect(tick).toBeChecked();
    await tick.press('ControlOrMeta+z');
    await expect(await hardwareOf(window)).toHaveText(['Stud × 2']);
    await window.getByTestId('redo').click();
    await expect(await hardwareOf(window)).toHaveText(['Stud × 1, for 2 holes']);

    await panel.getByTestId('production-copy').click();
    await expect(panel.getByTestId('production-copy-status')).toHaveText('Copied');
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    expect(copied.split(/\r?\n/)).toContain('  Stud × 1, for 2 holes');
    await expectNoViolations(window, 'the list to buy from');

    await window.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => readFileSync(file).equals(before)).toBe(false);
  } finally {
    await closeApp(first.app);
  }

  const again = await openApp({ args: [file], size: [1440, 900] });
  try {
    const { window } = again;
    await expect(await hardwareOf(window)).toHaveText(['Stud × 1, for 2 holes']);
    await window.getByTestId('feature-row-flap-hole').click();
    await expect(window.getByTestId('counted-elsewhere')).toBeChecked();
  } finally {
    await closeApp(again.app);
  }
});

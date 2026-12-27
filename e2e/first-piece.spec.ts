import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { expectPieces } from './counts.js';
import { drawAPanel, expectNoViolations, launchApp } from './launchApp.js';

/**
 * The first piece's checklist (9.42): a new maker goes from a template to a
 * measured print on the first day, and the next one the app asks, over that
 * project, how the sample turned out.
 */

const freshConfig = (): string => mkdtempSync(join(tmpdir(), 'leathercad-e2e-first-'));
const preferencesOf = (config: string): string => join(config, 'leathercad', 'preferences.json');

interface Kept {
  firstPiece: { shown: boolean; done: number; path: string | null; askAfter: string | null };
}
const kept = (config: string): Kept =>
  JSON.parse(readFileSync(preferencesOf(config), 'utf8')) as Kept;

/** Moves the day the maker is asked after into the past, as a night does. */
function sleepOnIt(config: string): void {
  const now = kept(config);
  writeFileSync(
    preferencesOf(config),
    JSON.stringify({ ...now, firstPiece: { ...now.firstPiece, askAfter: '2020-01-01' } }),
  );
}

async function run(
  config: string,
  body: (window: Page, app: ElectronApplication) => Promise<void>,
  options: { readonly firstRun?: boolean } = {},
): Promise<void> {
  const app = await launchApp({ env: { XDG_CONFIG_HOME: config }, startScreen: true, ...options });
  try {
    await body(await app.firstWindow(), app);
  } finally {
    await closeApp(app);
  }
}

const saveTo = (app: ElectronApplication, file: string): Promise<void> =>
  app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  }, file);

/** A key fob from the checklist, made the maker's own and saved: two steps. */
async function pickAndChange(window: Page, app: ElectronApplication, file: string): Promise<void> {
  await window.getByTestId('first-piece-start-key-fob').click();
  await expectPieces(window, '1');
  const chip = window.getByTestId('first-piece-chip');
  await expect(chip).toContainText('1 of 5');

  // Saved as it came, it is not the maker's yet.
  await saveTo(app, file);
  await window.keyboard.press('ControlOrMeta+s');
  await expect.poll(() => existsSync(file)).toBe(true);
  await expect(chip).toContainText('1 of 5');

  await drawAPanel(window, { left: 60, parts: '2' });
  await expect(chip).toContainText('1 of 5');
  await window.keyboard.press('ControlOrMeta+s');
  await expect(chip).toContainText('2 of 5');
}

test('from a template to a print that measures true, and asked about the next day', async () => {
  const config = freshConfig();
  const file = join(config, 'Key fob.lcp');

  await run(
    config,
    async (window, app) => {
      const card = window.getByTestId('first-piece');
      await expect(card).toBeVisible();
      await expect(window.getByTestId('first-piece-pick')).toHaveAttribute('data-state', 'current');
      await expectNoViolations(window, 'the start screen with the first piece');

      await pickAndChange(window, app, file);

      // The third step prints, and asks what the box measures.
      const chip = window.getByTestId('first-piece-chip');
      await chip.click();
      await expect(card).toBeFocused();
      await expectNoViolations(window, 'the first piece over a project');
      await window.getByTestId('first-piece-print').click();
      await expect(window.getByTestId('print-preview')).toBeVisible();
      await expect(card).toHaveCount(0);
      await window.keyboard.press('Escape');

      await chip.click();
      await window.getByTestId('first-piece-no').click();
      await expect(window.getByTestId('first-piece-scaled')).toContainText('Actual size');
      await expect(chip).toContainText('2 of 5');
      await window.getByTestId('first-piece-yes').click();
      await expect(chip).toContainText('3 of 5');
      // The checklist stays, on its next step, and Escape gives the chip the focus.
      await expect(window.getByTestId('first-piece-sample')).toHaveAttribute(
        'data-state',
        'current',
      );
      await window.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
      await expect(chip).toBeFocused();
      // Not the same day.
      await expect(window.getByTestId('first-piece-line')).toHaveCount(0);
    },
    { firstRun: true },
  );
  // Kept by its real path (R17): Windows' temp directory has a short name, and macOS's is a link.
  const real = realpathSync.native(file);
  expect(kept(config).firstPiece).toMatchObject({ shown: true, done: 3, path: real });

  // The next day opens on the project itself, and asks there.
  sleepOnIt(config);
  await run(config, async (window) => {
    const line = window.getByTestId('first-piece-line');
    await expect(line).toContainText('How did “Key fob” turn out?');
    await expectNoViolations(window, 'the next day’s question');
    await window.getByTestId('first-piece-line-later').click();
    await expect(line).toHaveCount(0);
  });
  expect(kept(config).firstPiece.done).toBe(3);

  sleepOnIt(config);
  await run(config, async (window) => {
    await window.getByTestId('first-piece-line-off').click();
    // What was off is fixed on the board, then kept.
    await expect(window.getByTestId('first-piece-keep')).toHaveAttribute('data-state', 'current');
    await window.getByTestId('first-piece-save-template').click();
    await window.getByTestId('save-template-dialog').getByRole('textbox').fill('My key fob');
    await window.keyboard.press('Enter');
    await expect(window.getByTestId('first-piece-line')).toContainText(
      'Its template is pinned on the start screen',
    );
    await window.getByTestId('first-piece-line-close').click();
    await expect(window.getByTestId('first-piece-line')).toHaveCount(0);
    await expect(window.getByTestId('first-piece-chip')).toHaveCount(0);

    // And it leads the start screen's templates.
    await window.keyboard.press('ControlOrMeta+w');
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(
      window.getByTestId('start-new-cards').locator('.start-card-name').nth(1),
    ).toHaveText('My key fob');
    await expect(window.getByTestId('first-piece')).toHaveCount(0);
  });
});

test('It fits goes straight to keeping the pattern', async () => {
  const config = freshConfig();
  await run(
    config,
    async (window, app) => {
      await pickAndChange(window, app, join(config, 'Fob.lcp'));
      await window.getByTestId('first-piece-chip').click();
      await window.getByTestId('first-piece-yes').click();
      await window.getByTestId('first-piece-fits').click();
      await expect(window.getByTestId('save-template-dialog')).toBeVisible();
      await window.keyboard.press('Escape');
      await expect(window.getByTestId('first-piece-chip')).toContainText('4 of 5');
    },
    { firstRun: true },
  );
});

test('with another project in front, a step offers the piece it is about', async () => {
  const config = freshConfig();
  await run(
    config,
    async (window, app) => {
      await pickAndChange(window, app, join(config, 'Fob.lcp'));
      await window.keyboard.press('ControlOrMeta+n');
      await expectPieces(window, '0');
      await window.getByTestId('first-piece-chip').click();
      await expect(window.getByTestId('first-piece-print')).toHaveCount(0);
      await window.getByTestId('first-piece-open').click();
      await expectPieces(window, '2');

      // Closed, the start screen offers it too.
      await window.keyboard.press('ControlOrMeta+w');
      await window.keyboard.press('ControlOrMeta+w');
      await window.getByTestId('first-piece-open').click();
      await expectPieces(window, '2');
    },
    { firstRun: true },
  );
});

test('closed for good until Help brings it back, and never shown to a maker who was here before', async () => {
  const config = freshConfig();
  await run(
    config,
    async (window) => {
      await window.getByTestId('first-piece-close').click();
      await expect(window.getByTestId('first-piece')).toHaveCount(0);
    },
    { firstRun: true },
  );
  await run(config, async (window) => {
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(window.getByTestId('first-piece')).toHaveCount(0);
    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-first-piece').click();
    await expect(window.getByTestId('first-piece')).toBeVisible();
    // Over a project, it opens from its chip.
    await window.getByTestId('first-piece-close').click();
    await window.getByTestId('start-new').click();
    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-first-piece').press('Enter');
    await expect(window.getByTestId('first-piece-popover')).toBeVisible();
  });

  await run(freshConfig(), async (window) => {
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(window.getByTestId('first-piece')).toHaveCount(0);
  });
});

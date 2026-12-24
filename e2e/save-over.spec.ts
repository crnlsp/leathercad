import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { exportPdf } from './exportDialog.js';
import { withSample } from './launchApp.js';

/**
 * No file is replaced that the maker was not asked about. On Linux a save
 * dialog gives back "keep" as it was typed, having asked about nothing, and
 * the app adds ".lcp": where keep.lcp is there already, it is shown again on
 * that whole name, so that the system asks.
 */

const exportDrawing =
  (format: 'svg' | 'dxf') =>
  async (window: Page): Promise<void> => {
    await window.getByTestId('export-more').click();
    await window.getByTestId(`export-${format}`).click();
    await window.getByTestId('export-go').click();
  };

const exportTemplate = async (window: Page): Promise<void> => {
  await window.getByTestId('project-menu').click();
  await window.getByTestId('new-template').click();
  await window.getByTestId('template-builtin:key-fob').click();
  await window.getByTestId('template-export').click();
};

const WAYS: readonly [string, string, (window: Page) => Promise<void>][] = [
  ['a project', 'lcp', (window) => window.keyboard.press('ControlOrMeta+Shift+s')],
  ['a PDF', 'pdf', exportPdf],
  ['an SVG', 'svg', exportDrawing('svg')],
  ['a DXF', 'dxf', exportDrawing('dxf')],
  ['a template', 'lcp', exportTemplate],
];

/** Answers the save dialog with each path in turn, then cancels; says what each was opened on. */
async function answer(app: ElectronApplication, ...paths: string[]): Promise<void> {
  await app.evaluate(({ dialog, shell }, answers) => {
    const asked: (string | undefined)[] = [];
    Object.assign(globalThis, { asked });
    dialog.showSaveDialog = async (...args: unknown[]) => {
      asked.push((args.at(-1) as { defaultPath?: string }).defaultPath);
      const filePath = answers.shift();
      return filePath === undefined
        ? { canceled: true, filePath: '' }
        : { canceled: false, filePath };
    };
    shell.openPath = async () => '';
  }, paths);
}

const asked = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => [...(globalThis as unknown as { asked: string[] }).asked]);

for (const [what, extension, save] of WAYS) {
  test(`${what} saved under a bare name asks before it replaces a file`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-save-over-'));
    const keep = join(dir, `keep.${extension}`);
    writeFileSync(keep, 'an older pattern');
    try {
      await withSample(async (window, app) => {
        // Asked again on the whole name, the maker cancels: nothing is touched.
        await answer(app, join(dir, 'keep'));
        await save(window);
        await expect.poll(() => asked(app)).toHaveLength(2);
        expect((await asked(app))[1]).toBe(keep);
        expect(readFileSync(keep, 'utf8')).toBe('an older pattern');
        expect(readdirSync(dir)).toEqual([`keep.${extension}`]);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test(`${what} keeps an extension typed in capitals`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-save-over-'));
    const name = `KEEP.${extension.toUpperCase()}`;
    try {
      await withSample(async (window, app) => {
        await answer(app, join(dir, name));
        await save(window);
        await expect.poll(() => existsSync(join(dir, name))).toBe(true);
        expect(await asked(app)).toHaveLength(1);
        expect(readdirSync(dir)).toEqual([name]);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('saving a project over its own file asks nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-save-over-'));
  const file = join(dir, 'wallet.lcp');
  try {
    await withSample(async (window, app) => {
      await answer(app, join(dir, 'wallet'));
      await window.keyboard.press('ControlOrMeta+s');
      await expect.poll(() => existsSync(file)).toBe(true);
      const first = readFileSync(file);
      await window.keyboard.press('ControlOrMeta+2');
      await window.getByTestId('sheets-paper-landscape').click();
      await window.keyboard.press('ControlOrMeta+s');
      await expect.poll(() => readFileSync(file).equals(first)).toBe(false);
      expect(await asked(app)).toHaveLength(1);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a save dialog starts beside the project, on a name a file can have', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-e2e-save-over-'));
  const file = join(dir, 'wallet.lcp');
  try {
    await withSample(async (window, app) => {
      // No file yet: the name alone, wherever the system last was.
      await answer(app, file);
      await window.keyboard.press('ControlOrMeta+s');
      await expect.poll(() => existsSync(file)).toBe(true);
      expect(await asked(app)).toEqual(['Bifold wallet.lcp']);

      await answer(app);
      await window.keyboard.press('ControlOrMeta+Shift+s');
      await expect.poll(() => asked(app)).toHaveLength(1);
      await exportPdf(window);
      await expect.poll(() => asked(app)).toHaveLength(2);
      await window.keyboard.press('Escape');
      await exportDrawing('svg')(window);
      await expect.poll(() => asked(app)).toHaveLength(3);
      // The app has the folder's real name; a Windows runner's temp is a short one.
      const real = realpathSync.native(dir);
      const beside = (extension: string) => join(real, `Bifold wallet.${extension}`);
      expect(await asked(app)).toEqual([beside('lcp'), beside('pdf'), beside('svg')]);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

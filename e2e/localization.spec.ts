import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { loadProject } from '../packages/persist/src/index.js';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import de from '../apps/desktop/src/locales/de.json' with { type: 'json' };
import en from '../apps/desktop/src/locales/en.json' with { type: 'json' };
import es from '../apps/desktop/src/locales/es.json' with { type: 'json' };
import fr from '../apps/desktop/src/locales/fr.json' with { type: 'json' };
import pl from '../apps/desktop/src/locales/pl.json' with { type: 'json' };
import ptBR from '../apps/desktop/src/locales/pt-BR.json' with { type: 'json' };
import ru from '../apps/desktop/src/locales/ru.json' with { type: 'json' };
import { belowPreviewLine, catalogueCoverage } from '../apps/desktop/src/shared/catalogue.js';
import { closeApp, crashApp } from './closeApp.js';
import { ONE_PRINTER, fakeCups } from './fakeCups.js';
import {
  drawAPanel,
  expectNoViolations,
  freshStateHome,
  openApp,
  recoveryCopies,
  type LaunchOptions,
} from './launchApp.js';
import { closeActiveTab } from './projectMenu.js';
import { resizeWindow } from './windowSize.js';
import { expectWorkRowFits } from './workRow.js';
import { openSettings } from './openSettings.js';
import { expectPieces } from './counts.js';
import { choose, expectChosen, openSelect } from './select.js';
import { chooseSvg } from './svgPatterns.js';

const CATALOGUES = { en, pl, de, ru, fr, es, 'pt-BR': ptBR };
const LANGUAGES = ['en', 'pl', 'de', 'ru', 'fr', 'es', 'pt-BR'] as const;
const TRANSLATED = ['pl', 'de', 'ru', 'fr', 'es', 'pt-BR'] as const;

/** Whether the app labels it a preview (E9): coverage moves, and never fails a test. */
const isPreview = (tag: (typeof TRANSLATED)[number]): boolean =>
  belowPreviewLine(
    catalogueCoverage(tag, JSON.stringify(CATALOGUES[tag]), JSON.stringify(CATALOGUES.en)),
  );

/** The regional tag a system speaking the language has: `de-DE`, `pt-BR`. */
const regional = (tag: string): string => (tag.includes('-') ? tag : `${tag}-${tag.toUpperCase()}`);
/** The environment of a Linux system speaking the language. */
function system(tag: string): Record<string, string> {
  const locale = regional(tag).replace('-', '_');
  return { LANGUAGE: locale, LC_ALL: `${locale}.UTF-8`, LANG: `${locale}.UTF-8` };
}
const ENGLISH_SYSTEM = { LANGUAGE: 'en_GB', LC_ALL: 'en_GB.UTF-8', LANG: 'en_GB.UTF-8' };

async function switchLanguage(window: Page, tag: keyof typeof CATALOGUES): Promise<void> {
  await openSettings(window);
  await window.getByTestId('settings-tab-language').click();
  const choice = window.getByTestId('setting-language');
  await choose(choice, tag);
  await expect(window.locator('html')).toHaveAttribute('lang', new RegExp(`^${tag}`));
  await expect(window.getByTestId('settings-dialog')).toContainText(
    CATALOGUES[tag].settings.language.name,
  );
  await window.getByTestId('settings-dialog-x').click();
}

/**
 * Opens the app already in a language, as a maker who chose it before finds it.
 * That Settings changes it is the first test's; the rest start there.
 */
async function openIn(
  tag: keyof typeof CATALOGUES,
  options: LaunchOptions & { readonly size?: readonly [number, number] } = {},
): Promise<{ app: ElectronApplication; window: Page }> {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-locale-'));
  mkdirSync(join(config, 'leathercad'));
  writeFileSync(
    join(config, 'leathercad', 'preferences.json'),
    JSON.stringify({ version: 2, language: tag }),
  );
  const opened = await openApp({
    ...options,
    env: { ...ENGLISH_SYSTEM, XDG_CONFIG_HOME: config, ...options.env },
  });
  await expect(opened.window.locator('html')).toHaveAttribute('lang', new RegExp(`^${tag}`));
  return opened;
}

/**
 * axe over a screen in this language. A screen walked at more than one width
 * passes it, and is scanned at every width in German, whose words are longest,
 * and at the smallest in the others: what a language changes for axe is what no
 * longer fits — a pane that scrolls, a label over another.
 */
const SMALLEST = 860;
async function scan(window: Page, tag: string, what: string, width?: number): Promise<void> {
  if (width !== undefined && width > SMALLEST && tag !== 'de') return;
  await expectNoViolations(window, `${tag} ${what} ${width ?? ''}`);
}

async function capture(window: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await window.screenshot({ path });
  await test.info().attach(name, { path, contentType: 'image/png' });
}

async function noHorizontalOverflow(window: Page): Promise<void> {
  const overflowing = await window.evaluate(() => {
    const selectors = [
      'body',
      '.dialog',
      '.settings-pane',
      '.print-controls',
      '.export-dialog',
      '.start-column',
    ];
    return selectors.flatMap((selector) =>
      [...document.querySelectorAll<HTMLElement>(selector)]
        .filter(
          (element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1,
        )
        .map(() => selector),
    );
  });
  if (overflowing.length > 0) {
    await test
      .info()
      .attach('overflow', { body: await window.screenshot(), contentType: 'image/png' });
    const outside = await window.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .filter(
          (element) =>
            element.getBoundingClientRect().right > innerWidth + 1 &&
            element.getBoundingClientRect().width > 0,
        )
        .slice(0, 12)
        .map((element) => ({
          tag: element.tagName,
          id: element.dataset['testid'],
          class: element.className,
          right: element.getBoundingClientRect().right,
          viewport: innerWidth,
        })),
    );
    expect(overflowing, JSON.stringify(outside)).toEqual([]);
  }
}

test('production switches all registered languages and returns to English in the renderer and native dialogs', async () => {
  const { app, window } = await openApp({ env: ENGLISH_SYSTEM });
  try {
    await expect(window.locator('html')).toHaveAttribute('lang', /^en/);
    for (const tag of [...TRANSLATED, 'en'] as const) {
      await switchLanguage(window, tag);
      await expect(window.getByTestId('project-menu')).toHaveAccessibleName(
        CATALOGUES[tag].tabs.menu,
      );
      await app.evaluate(({ dialog }) => {
        dialog.showSaveDialog = (async (_browser: unknown, options: Electron.SaveDialogOptions) => {
          Reflect.set(globalThis, '__localizationSaveTitle', options.title);
          Reflect.set(globalThis, '__localizationSavePath', options.defaultPath);
          return { canceled: true, filePath: '' };
        }) as typeof dialog.showSaveDialog;
      });
      await window.keyboard.press('ControlOrMeta+Shift+s');
      await expect
        .poll(() => app.evaluate(() => Reflect.get(globalThis, '__localizationSaveTitle')))
        .toBe(CATALOGUES[tag].file.saveTitle);
      await expect
        .poll(() => app.evaluate(() => Reflect.get(globalThis, '__localizationSavePath')))
        .toBe(`${en.app.untitled}.lcp`);
    }
    await openSettings(window);
    await window.getByTestId('settings-tab-language').click();
    const languages = await openSelect(window.getByTestId('setting-language'));
    await expect(languages.getByRole('option')).toHaveCount(Object.keys(CATALOGUES).length + 1);
    // E9: an unfinished language says so in its own words, and is read in it; a finished one does not.
    for (const tag of TRANSLATED) {
      const preview = CATALOGUES[tag].settings.language.preview.replace('{{language}}', '');
      const option = languages.locator(`[role="option"][lang="${tag}"]`);
      if (isPreview(tag)) await expect(option).toContainText(preview);
      else await expect(option).not.toContainText(preview);
    }
    await expect(languages.locator('[role="option"][lang="en"]')).toHaveText('English');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('setting-language')).not.toContainText('expanded');
  } finally {
    await closeApp(app);
  }
});

test('a European Portuguese system gets the Portuguese there is, not English', async () => {
  test.skip(process.platform !== 'linux', 'the system language is set through the environment');
  const { app, window } = await openApp({
    env: { LANGUAGE: 'pt_PT', LC_ALL: 'pt_PT.UTF-8', LANG: 'pt_PT.UTF-8' },
  });
  try {
    await expect(window.locator('html')).toHaveAttribute('lang', 'pt-PT');
    await expect(window.getByTestId('project-menu')).toHaveAccessibleName(ptBR.tabs.menu);
    await openSettings(window);
    await window.getByTestId('settings-tab-language').click();
    await expectChosen(window.getByTestId('setting-language'), 'system');
    await expect(window.getByTestId('language-unavailable')).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});

const DRAW_MODES = ['outline', 'cut-out', 'stitch', 'stitch-allowance', 'fold', 'marking'] as const;

test('fits Draw as in German at 1024 px', async () => {
  const { app, window } = await openIn('de');
  try {
    await window.getByTestId('tool-line').click();
    await resizeWindow(app, window, 1024, 768);
    const row = await expectWorkRowFits(window, 'de at 1024 px');
    expect(row.chips, 'de keeps its chips at 1024 px').toBe(true);
  } finally {
    await closeApp(app);
  }
});

for (const tag of LANGUAGES) {
  test(`${tag} drawing controls fit the tool row at every width`, async () => {
    const { app, window } = await openIn(tag);
    try {
      // What gives way is measured, in this language, at this width (MS.7).
      for (const width of [860, 1024, 1280, 1440]) {
        await resizeWindow(app, window, width, 840);
        const row = await expectWorkRowFits(window, `${tag} at ${width} px`);
        if (row.select) {
          const modes = window.getByTestId('draw-as-select');
          for (const mode of DRAW_MODES) {
            await choose(modes, mode);
            await expectChosen(modes, mode);
          }
        } else {
          for (const mode of DRAW_MODES) {
            const chip = window.getByTestId(`draw-as-${mode}`);
            await expect(chip).toBeInViewport({ ratio: 1 });
            await chip.click();
            await expect(chip).toHaveAttribute('aria-pressed', 'true');
          }
        }
        await noHorizontalOverflow(window);
        await scan(window, tag, 'drawing controls', width);
        await capture(window, `${tag}-drawing-controls-${width}`);
      }
    } finally {
      await closeApp(app);
    }
  });
}

/**
 * What of a tool's name and key cap is drawn outside where it belongs: each
 * rail button's outside the button or the rail; a box that scrolls its
 * contents; a rail that scrolls.
 * R17 found the key cap past the rail's edge in French and German, and the
 * name cut in Russian.
 */
async function toolNamesOutside(window: Page): Promise<string[]> {
  return window.evaluate(() => {
    const within = (inner: DOMRect, outer: DOMRect): boolean =>
      inner.left >= outer.left - 0.5 &&
      inner.right <= outer.right + 0.5 &&
      inner.top >= outer.top - 0.5 &&
      inner.bottom <= outer.bottom + 0.5;
    const drawn = (element: Element): DOMRect => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect();
    };
    const outside = (box: HTMLElement, edges: readonly HTMLElement[]): string[] => {
      const id = box.dataset['testid'] ?? '';
      const found = box.scrollWidth > box.clientWidth ? [`${id} scrolls`] : [];
      for (const part of box.querySelectorAll('.tool-face, kbd')) {
        const text = drawn(part);
        if (!edges.every((edge) => within(text, edge.getBoundingClientRect()))) {
          found.push(`${id} ${part.tagName === 'KBD' ? 'key' : 'name'} outside`);
        }
      }
      return found;
    };
    const rail = document.querySelector<HTMLElement>('[data-testid="tool-rail"]');
    if (rail === null) return ['no rail'];
    return [
      ...[...rail.querySelectorAll<HTMLElement>('button[data-testid^="tool-"]')].flatMap((button) =>
        outside(button, [button, rail]),
      ),
      ...(rail.scrollWidth > rail.clientWidth ? ['rail scrolls across'] : []),
      ...(rail.scrollHeight > rail.clientHeight ? ['rail scrolls down'] : []),
    ];
  });
}

for (const tag of LANGUAGES) {
  test(`${tag} tool names and keys fit the rail wherever it shows them`, async () => {
    const { app, window } = await openIn(tag, { size: [1920, 1080] });
    try {
      const rail = window.getByTestId('tool-rail');
      const tools = rail.locator('button[data-testid^="tool-"]');
      // The rail shows names from 1280 px; below, only when the maker opens it
      // (U.5). 690 px is a 1366 × 768 laptop's window, and 660 where the rail
      // ran out of room in English.
      for (const [width, height] of [
        [1920, 1080],
        [1280, 840],
        [1280, 690],
        [1280, 660],
        [860, 600],
      ] as const) {
        await resizeWindow(app, window, width, height);
        if (width < 1280) await window.getByTestId('rail-toggle').click();
        await expect(rail).not.toHaveClass(/collapsed/);
        await expect(rail.getByTestId('tool-points')).toContainText(
          CATALOGUES[tag].tools.points.name,
        );
        // The tool in use is drawn differently, so each takes its turn.
        const outside: string[] = [];
        for (const tool of await tools.all()) {
          await tool.click();
          await expect(tool).toHaveClass(/active/);
          outside.push(...(await toolNamesOutside(window)));
        }
        await rail.getByTestId('tool-points').click();
        await capture(window, `${tag}-rail-${width}x${height}`);
        expect([...new Set(outside)], `${tag} at ${width} × ${height}`).toEqual([]);
      }
    } finally {
      await closeApp(app);
    }
  });
}

test('a language chosen is kept over a restart, whatever the system speaks', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-locale-'));
  const stored = join(config, 'leathercad', 'preferences.json');
  const first = await openApp({ env: { ...ENGLISH_SYSTEM, XDG_CONFIG_HOME: config } });
  try {
    await switchLanguage(first.window, 'pl');
    await expect
      .poll(() => (JSON.parse(readFileSync(stored, 'utf8')) as { language?: string }).language)
      .toBe('pl');
  } finally {
    await closeApp(first.app);
  }
  const second = await openApp({ env: { ...system('de'), XDG_CONFIG_HOME: config } });
  try {
    await expect(second.window.locator('html')).toHaveAttribute('lang', /^pl/);
    await openSettings(second.window);
    await second.window.getByTestId('settings-tab-language').click();
    await expectChosen(second.window.getByTestId('setting-language'), 'pl');
  } finally {
    await closeApp(second.app);
  }
});

for (const tag of TRANSLATED) {
  test(`a ${tag} system is followed, and Settings › Language fits saying so`, async () => {
    test.skip(process.platform !== 'linux', 'the system language is set through the environment');
    const { app, window } = await openApp({ env: system(tag), size: [860, 600] });
    try {
      await expect(window.locator('html')).toHaveAttribute('lang', regional(tag));
      await openSettings(window);
      await window.getByTestId('settings-tab-language').click();
      await expectChosen(window.getByTestId('setting-language'), 'system');
      // Following the system onto an unfinished language, the page says so.
      // Either way it fits at the smallest window (U.31).
      await expect(window.getByTestId('language-followed-preview')).toHaveCount(
        isPreview(tag) ? 1 : 0,
      );
      expect(
        await window
          .getByTestId('settings-pane-language')
          .evaluate((pane) => pane.scrollHeight <= pane.clientHeight),
      ).toBe(true);
      await scan(window, tag, 'followed from the system');
      await capture(window, `${tag}-followed`);
    } finally {
      await closeApp(app);
    }
  });

  test(`${tag} fits representative screens at minimum and desktop sizes`, async () => {
    test.setTimeout(90_000);
    const cups = fakeCups(ONE_PRINTER);
    const { app, window } = await openIn(
      tag,
      process.platform === 'win32'
        ? {}
        : { env: { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` } },
    );
    const words = CATALOGUES[tag];
    try {
      await closeActiveTab(window);
      for (const [width, height] of [
        [1440, 900],
        [860, 600],
      ] as const) {
        // The start screen has no .workspace for resizeWindow's panel-room wait.
        await app.evaluate(
          ({ BrowserWindow }, size) =>
            BrowserWindow.getAllWindows()[0]?.setContentSize(size[0], size[1]),
          [width, height] as const,
        );
        await expect
          .poll(() => window.evaluate(() => [innerWidth, innerHeight]))
          .toEqual([width, height]);
        await expect(window.getByTestId('start-screen')).toContainText(words.start.lede);
        await noHorizontalOverflow(window);
        await scan(window, tag, 'start', width);
        await capture(window, `${tag}-start-${width}`);
        await window.getByTestId('start-template').click();
        await expect(window.getByTestId('template-builtin:bifold-wallet')).toContainText(
          words.templates.bifoldWallet.name,
        );
        await expect(window.getByTestId('template-sort')).toHaveAccessibleName(
          words.templates.sortChosen.replace('{{sort}}', words.templates.sort.name),
        );
        await expect(window.getByTestId('template-sort')).toHaveText(
          words.templates.sortChosen.replace('{{sort}}', words.templates.sort.name),
        );
        await noHorizontalOverflow(window);
        await scan(window, tag, 'templates', width);
        await capture(window, `${tag}-templates-${width}`);
        await window.keyboard.press('Escape');
      }
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, resolve('fixtures/projects/print-test.lcp'));
      await window.getByTestId('start-open').click();
      await expectPieces(window, '3');

      // Open starts in Select (Q41); inspect drawing controls with a drawing tool.
      await window.getByTestId('tool-rectangle').click();
      for (const [width, height] of [
        [1440, 900],
        [860, 600],
      ] as const) {
        await resizeWindow(app, window, width, height);
        await noHorizontalOverflow(window);
        if (width === 860) {
          // Chips or the select, as the row has room in this language (MS.7);
          // the choices in the groups' order either way.
          const order = DRAW_MODES.map((mode) => words.drawMode[mode]);
          const modes = window.getByTestId('draw-as-select');
          if ((await expectWorkRowFits(window, `${tag} design at 860 px`)).select) {
            await expect((await openSelect(modes)).getByRole('option')).toHaveText(order);
            await window.keyboard.press('Escape');
            await choose(modes, 'marking');
            await expectChosen(modes, 'marking');
            await choose(modes, 'outline');
          } else {
            await expect(
              window.getByTestId('tool-options').locator('button[data-testid^="draw-as-"]'),
            ).toHaveText(order);
          }
        }
        await capture(window, `${tag}-design-${width}`);
        await openSettings(window);
        for (const section of [
          'general',
          'appearance',
          'tools',
          'shortcuts',
          'language',
          'updates',
        ]) {
          await window.getByTestId(`settings-tab-${section}`).click();
          await noHorizontalOverflow(window);
          await scan(window, tag, `settings ${section}`, width);
          await capture(window, `${tag}-settings-${section}-${width}`);
        }
        await window.getByTestId('settings-dialog-x').click();
        await window.getByTestId('export-more').click();
        await window.getByTestId('export-svg').click();
        await expect(window.getByTestId('export-dialog')).toContainText(
          words.exportDialog.intents['laser-cut'].name,
        );
        await noHorizontalOverflow(window);
        await scan(window, tag, 'export', width);
        await capture(window, `${tag}-export-${width}`);
        await window.keyboard.press('Escape');
        await window.getByTestId('print').click();
        const preview = window.getByTestId('print-preview');
        await expect(preview.locator('canvas').first()).toBeVisible();
        await expect(preview).toContainText(words.printPreview.measure);
        await noHorizontalOverflow(window);
        await scan(window, tag, 'print', width);
        await capture(window, `${tag}-print-${width}`);
        if (process.platform === 'win32') {
          // No CUPS on Windows (main/printing.ts): the preview says so and
          // saves a PDF instead, so there is no printer to calibrate.
          await expect(preview.getByTestId('print-unavailable')).toHaveText(
            words.printPreview.unavailable.platform,
          );
          await expect(preview.getByTestId('print-calibrate')).toHaveCount(0);
          await window.keyboard.press('Escape');
          await expect(preview).toHaveCount(0);
          continue;
        }
        await preview.getByTestId('print-calibrate').click();
        const calibration = preview.getByTestId('calibration');
        const across = calibration.getByLabel(
          words.calibration.horizontal.replace('{{length}}', '190'),
        );
        const along = calibration.getByLabel(
          words.calibration.vertical.replace('{{length}}', '200'),
        );
        await across.fill('189,05');
        await across.press('Enter');
        await along.fill('200,25');
        await along.press('Enter');
        // All translated locales use a decimal comma in percentage adjustments.
        await expect(calibration.getByTestId('calibration-result')).toContainText('+0,50');
        await expect(calibration.getByTestId('calibration-result')).toContainText('-0,12');
        await noHorizontalOverflow(window);
        await scan(window, tag, 'calibration', width);
        await capture(window, `${tag}-calibration-${width}`);
        // Saving it, and where the focus goes, is calibration.spec.ts's.
        await window.keyboard.press('Escape');
        await expect(calibration).toHaveCount(0);
        await window.keyboard.press('Escape');
        await expect(preview).toHaveCount(0);
      }
      // A real edit asks the localized destructive-action question.
      await drawAPanel(window);
      await openSettings(window);
      await window.getByTestId('setting-keep-unsaved').uncheck();
      await window.getByTestId('settings-dialog-x').click();
      await window.keyboard.press('ControlOrMeta+w');
      await expect(window.getByTestId('unsaved-dialog')).toContainText(
        words.unsaved.consequence.close,
      );
      await scan(window, tag, 'unsaved changes');
      await capture(window, `${tag}-unsaved`);
    } finally {
      await closeApp(app);
    }
  });

  test(`${tag} keeps a seam's buttons and the import dialog's in view and apart`, async () => {
    const { app, window } = await openIn(tag, {
      args: [resolve('fixtures/projects/card-holder.lcp')],
      size: [1440, 900],
    });
    try {
      await window.getByTestId('feature-row-pocket-holes').click();
      // Unsew was past the panel's edge in five languages (Q51).
      const unsew = window.getByTestId('seam-unsew').first();
      await unsew.scrollIntoViewIfNeeded();
      await expect(unsew).toBeInViewport({ ratio: 1 });
      await resizeWindow(app, window, 860, 600);
      await chooseSvg(app, 'cardHolder');
      await window.getByTestId('project-menu').click();
      await window.getByTestId('import-svg').click();
      await expect(window.getByTestId('svg-import-dialog')).toBeVisible();
      // Its first button's label ran under Cancel in five languages.
      const over = await window
        .getByTestId('svg-import-dialog')
        .locator('.dialog-actions button')
        .evaluateAll((buttons) =>
          buttons
            .filter((button) => button.scrollWidth > button.clientWidth + 1)
            .map((button) => button.textContent),
        );
      expect(over).toEqual([]);
      await capture(window, `${tag}-import-860`);
    } finally {
      await closeApp(app);
    }
  });

  test(`${tag} explains guides, alignment and an actual geometry diagnostic`, async () => {
    const { app, window } = await openIn(tag, { size: [1440, 900] });
    const words = CATALOGUES[tag];
    try {
      await window.getByTestId('tool-guide').click();
      await window.getByTestId('guide-add-horizontal').click();
      const angle = window.getByTestId('guide-editor').getByLabel(words.editor.tooth.angle);
      await angle.fill('45');
      await angle.press('Enter');
      await expect(angle).toHaveValue('45');
      await scan(window, tag, 'guides');
      await capture(window, `${tag}-guides`);
      for (const left of [60, 240, 420]) await drawAPanel(window, { left });
      const box = await window.getByTestId('editor-canvas').boundingBox();
      if (box === null) throw new Error('Canvas missing');
      await window.getByTestId('tool-select').click();
      await window.mouse.move(box.x + 40, box.y + 120);
      await window.mouse.down();
      await window.mouse.move(box.x + 600, box.y + 320, { steps: 5 });
      await window.mouse.up();
      await expect(window.getByTestId('arrange-panel')).toContainText(words.arrange.title);
      await window.getByTestId('arrange-y-max').click();
      await noHorizontalOverflow(window);
      await capture(window, `${tag}-alignment`);
      const outline = window
        .getByTestId('parts-list')
        .locator('[data-testid^="feature-row-"]')
        .first();
      await outline.click();
      await window.getByTestId('add-stitch-line').click();
      await outline.click();
      const width = window.getByTestId('property-panel').getByLabel(words.editor.width);
      await width.fill('1');
      await width.press('Enter');
      await window.getByTestId('problems-toggle').click();
      await expect(window.getByTestId('problems-panel')).toContainText(
        words.problems.OFFSET_COLLAPSED.title,
      );
      await scan(window, tag, 'diagnostic');
      await capture(window, `${tag}-diagnostic`);
      await resizeWindow(app, window, 860, 600);
      await noHorizontalOverflow(window);
      await capture(window, `${tag}-diagnostic-860`);
    } finally {
      await closeApp(app);
    }
  });
}

test('a project saved in another language is the same project', async () => {
  const project = resolve('fixtures/projects/print-test.lcp');
  const copy = join(mkdtempSync(join(tmpdir(), 'leathercad-locale-project-')), 'copy.lcp');
  const { app, window } = await openIn('pl', { args: [project] });
  try {
    await expectPieces(window, '3');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, copy);
    await window.keyboard.press('ControlOrMeta+Shift+s');
    await expect.poll(() => existsSync(copy)).toBe(true);
    await expect(window.getByTestId('announce-save')).toContainText(pl.projectBar.saved);
    expect(loadProject(readFileSync(copy)).project).toEqual(
      loadProject(readFileSync(project)).project,
    );
  } finally {
    await closeApp(app);
  }
});

test('the recovery offer is in the language chosen, and fits in each', async () => {
  test.setTimeout(120_000);
  // One crash, and its copy offered in every language: how a copy is made and
  // brought back is recovery.spec.ts's.
  const crashed = freshStateHome();
  const first = await openApp({
    state: crashed,
    env: { ...ENGLISH_SYSTEM, LEATHERCAD_RECOVERY_INTERVAL_MS: '250' },
  });
  try {
    await drawAPanel(first.window);
    await expect.poll(() => recoveryCopies(crashed).length).toBe(1);
    await crashApp(first.app);
  } finally {
    await closeApp(first.app);
  }
  for (const tag of TRANSLATED) {
    const state = freshStateHome();
    cpSync(crashed, state, { recursive: true });
    const { app, window } = await openIn(tag, { state });
    try {
      await expect(window.getByTestId('recovery-dialog')).toContainText(
        CATALOGUES[tag].recovery.title,
      );
      for (const [width, height] of [
        [1440, 900],
        [860, 600],
      ] as const) {
        await resizeWindow(app, window, width, height);
        await noHorizontalOverflow(window);
        await scan(window, tag, 'recovery', width);
        await capture(window, `${tag}-recovery-${width}`);
      }
    } finally {
      await closeApp(app);
    }
  }
});

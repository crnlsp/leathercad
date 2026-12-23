import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';

import { withSample } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { choose, openSelect } from './select.js';
import { resizeWindow } from './windowSize.js';

/**
 * U.31: Settings is one box whatever the page, tall enough for the tallest one
 * that is not a list, and the chosen page is told from the focused one by more
 * than colour.
 */

const SECTIONS = ['general', 'appearance', 'tools', 'language', 'shortcuts', 'updates'] as const;

async function chooseLanguage(window: Page, tag: string): Promise<void> {
  await openSettings(window);
  await window.getByTestId('settings-tab-language').click();
  await choose(window.getByTestId('setting-language'), tag);
  await expect(window.locator('html')).toHaveAttribute('lang', new RegExp(`^${tag}`));
  await window.getByTestId('settings-dialog-x').click();
}

/** The languages the app offers, read from its own list of them. */
async function offeredLanguages(window: Page): Promise<string[]> {
  await openSettings(window);
  await window.getByTestId('settings-tab-language').click();
  const list = await openSelect(window.getByTestId('setting-language'));
  const tags = await list
    .locator('[role="option"][lang]')
    .evaluateAll((options) => options.map((option) => option.getAttribute('lang')!));
  await window.keyboard.press('Escape');
  await window.getByTestId('settings-dialog-x').click();
  return tags;
}

/** Opens each page in turn, and says how tall the dialog and its pane are. */
async function measure(window: Page) {
  await openSettings(window);
  const dialog = window.getByTestId('settings-dialog');
  const pages = [];
  for (const id of SECTIONS) {
    const tab = window.getByTestId(`settings-tab-${id}`);
    await tab.click();
    const pane = window.getByTestId(`settings-pane-${id}`);
    // The page keeps its name from the tab, with no heading to repeat it.
    const title = (await tab.innerText()).trim();
    await expect(pane).toHaveAccessibleName(title);
    await expect(pane.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
    pages.push({
      id,
      height: (await dialog.boundingBox())?.height,
      ...(await pane.evaluate((element) => ({
        scrolls: element.scrollHeight > element.clientHeight,
        sideways: element.scrollWidth > element.clientWidth,
      }))),
    });
  }
  await window.getByTestId('settings-dialog-x').click();
  return pages;
}

async function atSize(app: ElectronApplication, window: Page, width: number, height: number) {
  await resizeWindow(app, window, width, height);
}

test('Settings is one height on every page, in every offered language (U.31)', async () => {
  test.setTimeout(240_000);
  await withSample(
    async (window, app) => {
      const tags = await offeredLanguages(window);
      expect(tags.length).toBeGreaterThan(1);
      for (const tag of tags) {
        await atSize(app, window, 1440, 900);
        await chooseLanguage(window, tag);
        const wide = await measure(window);
        expect(new Set(wide.map((page) => page.height)).size, `${tag}: one height`).toBe(1);
        expect(wide[0]!.height, `${tag}: smaller than the window's room`).toBeLessThan(900 - 64);
        for (const page of wide) {
          // Keyboard shortcuts is a list, longer than any window: it scrolls inside.
          expect(page.scrolls, `${tag} ${page.id}: scrolls`).toBe(page.id === 'shortcuts');
          expect(page.sideways, `${tag} ${page.id}: sideways`).toBe(false);
        }

        // The smallest window: the room there is, and the pane scrolls.
        await atSize(app, window, 860, 600);
        for (const page of await measure(window)) {
          expect(page.height, `${tag} ${page.id} at 860 × 600`).toBe(600 - 64);
          expect(page.sideways, `${tag} ${page.id} at 860 × 600: sideways`).toBe(false);
        }
      }
    },
    { size: [1440, 900] },
  );
});

/** What marks a tab without colour: the bar at its edge, its weight and its ring. */
const marks = (tab: Locator) =>
  tab.evaluate((element) => ({
    bar: getComputedStyle(element, '::before').borderLeftWidth,
    border: getComputedStyle(element).borderLeftStyle,
    weight: getComputedStyle(element).fontWeight,
    ring: getComputedStyle(element).outlineStyle,
  }));

test('the chosen page is told from the focused one, not by colour alone (U.31)', async () => {
  await withSample(async (window) => {
    await openSettings(window);
    const chosen = window.getByTestId('settings-tab-general');
    const other = window.getByTestId('settings-tab-appearance');
    for (const forcedColors of ['none', 'active'] as const) {
      await window.emulateMedia({ forcedColors });
      // Focus in the pane: chosen, and no ring.
      const pane = window.getByTestId('settings-pane-general');
      await pane.focus();
      expect(await marks(chosen)).toEqual({
        bar: '3px',
        border: 'none',
        weight: '600',
        ring: 'none',
      });
      expect(await marks(other)).toEqual({
        bar: '0px',
        border: 'none',
        weight: '400',
        ring: 'none',
      });
      // Focused by the keyboard: the ring as well. The pane's own is drawn
      // inside it, or the dialog clips all but one edge of it.
      await window.keyboard.press('Shift+Tab');
      await expect(chosen).toBeFocused();
      expect((await marks(chosen)).ring).toBe('solid');
      await window.keyboard.press('Tab');
      await expect(pane).toBeFocused();
      await expect(pane).toHaveCSS('outline-style', 'solid');
      await expect(pane).toHaveCSS('outline-offset', '-2px');
    }
  });
});

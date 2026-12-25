import { expect, test, type Locator, type Page } from '@playwright/test';

import { withSample } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { choose, openSelect } from './select.js';
import { resizeWindow } from './windowSize.js';

/**
 * U.31: Settings is one box whatever the page, sized to the pages whose content
 * is fixed; the two with a list, My tools and Keyboard shortcuts, scroll inside
 * it. The chosen page is told from the focused one by more than colour.
 */

const SECTIONS = ['general', 'appearance', 'tools', 'language', 'shortcuts', 'updates'] as const;
/** The pages with a list, longer than the box. */
const LISTS: readonly string[] = ['tools', 'shortcuts'];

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
      ...(await pane.evaluate((element) => {
        const edge = element.getBoundingClientRect().bottom;
        // My tools' second group, *For new pieces*: cut by the pane's edge,
        // so it is plain that there is more below.
        const next = element.querySelectorAll('.settings-subhead')[1]?.getBoundingClientRect();
        return {
          scrolls: element.scrollHeight > element.clientHeight,
          sideways: element.scrollWidth > element.clientWidth,
          cut: next !== undefined && next.top + 4 < edge && edge < next.bottom - 4,
        };
      })),
    });
    if (id === 'tools') await expect(window.getByTestId('add-iron')).toBeInViewport({ ratio: 1 });
  }
  // Every section is in the sidebar without scrolling it.
  expect(
    await window
      .locator('.settings-sections')
      .evaluate((element) => element.scrollHeight <= element.clientHeight),
  ).toBe(true);
  await window.getByTestId('settings-dialog-x').click();
  return pages;
}

test('Settings is one height on every page, in every offered language (U.31)', async () => {
  test.setTimeout(240_000);
  await withSample(
    async (window, app) => {
      const tags = await offeredLanguages(window);
      expect(tags.length).toBeGreaterThan(1);
      for (const tag of tags) {
        await resizeWindow(app, window, 1440, 900);
        await chooseLanguage(window, tag);
        const heights = new Set<number | undefined>();
        // A large window, and the smallest the app allows: the same box in both.
        for (const [width, height] of [
          [1440, 900],
          [860, 600],
        ] as const) {
          await resizeWindow(app, window, width, height);
          for (const page of await measure(window)) {
            const where = `${tag} ${page.id} at ${String(width)} × ${String(height)}`;
            heights.add(page.height);
            expect(page.scrolls, `${where}: scrolls`).toBe(LISTS.includes(page.id));
            expect(page.sideways, `${where}: sideways`).toBe(false);
            if (page.id === 'tools') expect(page.cut, `${where}: more below is seen`).toBe(true);
          }
        }
        expect([...heights], `${tag}: one height`).toEqual([450]);
      }
    },
    { size: [1440, 900] },
  );
});

test('an iron added is scrolled into view, its name ready to type (U.31)', async () => {
  await withSample(
    async (window) => {
      await openSettings(window);
      await window.getByTestId('settings-tab-tools').click();
      const names = window
        .getByTestId('settings-pane-tools')
        .locator('[data-testid^="iron-name-"]');
      // Twice: the second row lands below the pane's edge.
      for (let added = 0; added < 2; added++) {
        const before = await names.count();
        await window.getByTestId('add-iron').click();
        await expect(names).toHaveCount(before + 1);
        await expect(names.last()).toBeFocused();
        await expect(names.last()).toBeInViewport({ ratio: 1 });
      }
    },
    { size: [860, 600] },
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

test('a page starts at its top, wherever the one before it was scrolled to', async () => {
  await withSample(async (window) => {
    await openSettings(window);
    await window.getByTestId('settings-tab-shortcuts').click();
    await window
      .getByTestId('settings-pane-shortcuts')
      .evaluate((pane) => pane.scrollTo(0, pane.scrollHeight));
    await window.getByTestId('settings-tab-tools').click();
    const pane = window.getByTestId('settings-pane-tools');
    await expect(pane).toBeVisible();
    expect(await pane.evaluate((each) => each.scrollTop)).toBe(0);
  });
});

test('Tab after Enter in a field goes to the next one, and Shift+Tab to the one before', async () => {
  await withSample(async (window) => {
    await openSettings(window);
    await window.getByTestId('settings-tab-tools').click();
    const field = (id: string) => window.getByTestId(id).locator('input');
    await field('setting-margin').fill('4');
    await field('setting-margin').press('Enter');
    await window.keyboard.press('Tab');
    // The (?) beside the next name, then its field.
    await expect(
      window
        .locator('.setting', { has: window.getByTestId('setting-thickness') })
        .getByRole('button'),
    ).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(field('setting-thickness')).toBeFocused();
    await window.keyboard.type('1.2');
    await window.keyboard.press('Enter');
    await window.keyboard.press('Shift+Tab');
    await window.keyboard.press('Shift+Tab');
    await expect(field('setting-margin')).toBeFocused();
  });
});

test('Tab goes on from an iron that was deleted, whose place the next one takes', async () => {
  await withSample(async (window) => {
    await openSettings(window);
    await window.getByTestId('settings-tab-tools').click();
    const menus = window.locator('[data-testid^="iron-menu-"]');
    const count = await menus.count();
    const next = await menus.nth(3).getAttribute('data-testid');
    await menus.nth(2).focus();
    await window.keyboard.press('Enter');
    await window.locator('[data-testid^="delete-iron-"]').click();
    await expect(menus).toHaveCount(count - 1);
    await expect(window.getByTestId(next!)).toBeFocused();
    // The last of them leaves it on the one before.
    await menus.last().focus();
    await window.keyboard.press('Enter');
    await window.locator('[data-testid^="delete-iron-"]').click();
    await expect(menus).toHaveCount(count - 2);
    await expect(menus.last()).toBeFocused();
  });
});

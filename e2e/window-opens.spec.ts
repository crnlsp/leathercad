import { basename } from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { closeApp } from './closeApp.js';
import { launchApp, withApp } from './launchApp.js';

/** The window as it opens: its name, its canvas and its type. */

test.describe('the window as it opens', () => {
  // They only look, so they look at one app, one after another.
  test.describe.configure({ mode: 'default' });

  let app: ElectronApplication;

  test.beforeAll(async () => {
    app = await launchApp();
  });

  test.afterAll(async () => {
    await closeApp(app);
  });

  test('opens a window titled after its project, then LeatherCAD (F.8)', async () => {
    const window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');

    await expect(window).toHaveTitle('Untitled — LeatherCAD');
  });

  test('puts user config in ~/.config/leathercad, not the npm package name', async () => {
    // Electron would otherwise derive this from the package name and produce
    // ~/.config/@leathercad/desktop. See docs/file-format.md §6.
    const configDir = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));

    expect(basename(configDir)).toBe('leathercad');
  });

  test('sizes the canvas backing store to CSS size times device pixel ratio', async () => {
    const window = await app.firstWindow();
    const canvas = window.getByTestId('editor-canvas');
    await expect(canvas).toBeVisible();

    const { cssWidth, backingWidth, dpr } = await canvas.evaluate((element) => {
      const c = element as HTMLCanvasElement;
      return {
        cssWidth: c.getBoundingClientRect().width,
        backingWidth: c.width,
        dpr: globalThis.devicePixelRatio,
      };
    });

    expect(dpr).toBeGreaterThan(0);
    expect(cssWidth).toBeGreaterThan(0);
    // Blurry canvases and DPR-scaled coordinate drift both start here.
    expect(backingWidth).toBe(Math.round(cssWidth * dpr));
  });

  test('draws the pattern rather than leaving the canvas blank', async () => {
    // M1. The geometry engine had no route to the screen for six slices, and
    // "the tests pass" was not evidence anyone could check. This asserts pixels.
    const window = await app.firstWindow();
    const canvas = window.getByTestId('editor-canvas');
    await expect(canvas).toBeVisible();

    const countColours = async (): Promise<number> =>
      canvas.evaluate((element) => {
        const c = element as HTMLCanvasElement;
        const context = c.getContext('2d');
        if (context === null) return 0;
        const { data } = context.getImageData(0, 0, c.width, c.height);
        const seen = new Set<string>();
        // Sample sparsely; we only need to know the surface is not one flat colour.
        for (let i = 0; i < data.length; i += 4 * 97) {
          seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        }
        return seen.size;
      });

    // Background, grid, rulers, cut line, stitch line and holes are all
    // different colours; a blank canvas reports one.
    await expect.poll(countColours, { timeout: 10_000 }).toBeGreaterThan(4);
  });

  test('reports cursor position in millimetres', async () => {
    const window = await app.firstWindow();
    const box = await window.getByTestId('editor-canvas').boundingBox();
    expect(box).not.toBeNull();

    await window.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(window.getByTestId('cursor-readout')).toContainText('mm');
  });

  test('denies in-page navigation away from the app', async () => {
    const window = await app.firstWindow();

    const before = window.url();
    await window.evaluate(() => {
      const anchor = document.createElement('a');
      anchor.href = 'https://example.com';
      document.body.append(anchor);
      anchor.click();
    });
    await window.waitForTimeout(300);

    expect(window.url()).toBe(before);
  });
});

test('the interface is set in the typeface the pattern prints in', async () => {
  // F.0. Checked on computed styles rather than on the stylesheet: a native
  // control that does not inherit the page's font, or a `font` shorthand that
  // resets the figure style, looks correct in the CSS and wrong on screen.
  await withApp(async (window) => {
    await window.getByTestId('tool-hardware').click();
    const styles = await window.evaluate(async () => {
      await document.fonts.ready;
      const pick = (selector: string) => {
        const element = document.querySelector(selector);
        if (element === null) return null;
        const style = getComputedStyle(element);
        return { family: style.fontFamily, figures: style.fontVariantNumeric };
      };
      return {
        weights: [400, 500, 600].map((w) => document.fonts.check(`${w} 12px "IBM Plex Sans"`)),
        body: pick('body'),
        button: pick('[data-testid="tool-select"]'),
        select: pick('[data-testid="hardware-diameter"]'),
        input: pick('[data-testid="project-name"]'),
        readout: pick('[data-testid="cursor-readout"]'),
      };
    });

    expect(styles.weights).toEqual([true, true, true]);
    for (const element of [
      styles.body,
      styles.button,
      styles.select,
      styles.input,
      styles.readout,
    ]) {
      expect(element?.family).toMatch(/^"?IBM Plex Sans"?/);
      expect(element?.figures).toContain('tabular-nums');
    }
  });
});

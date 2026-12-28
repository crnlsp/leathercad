import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { readoutAt } from './cursorReadout.js';
import { openApp, withSample, expectNoViolations } from './launchApp.js';
import { resizeWindow } from './windowSize.js';
import { expectPieces, expectSelected } from './counts.js';

/**
 * U.5 (R-04, the requirements' §5): Parts and Properties fold to 40 px strips
 * with `[` and `]`, `\` is focus mode, the status bar always has three chips,
 * and the board gets §5's widths at every window size. Nothing becomes
 * unreachable, and the maker's folds are remembered.
 */

async function launch(
  configHome = mkdtempSync(join(tmpdir(), 'leathercad-e2e-panels-')),
): Promise<{ app: ElectronApplication; window: Page; configHome: string }> {
  return { ...(await openApp({ env: { XDG_CONFIG_HOME: configHome } })), configHome };
}

/** Resized, and laid out for the new size before anything is pressed. */
const resize = resizeWindow;

/** The board's width, in CSS pixels. */
const boardWidth = (window: Page): Promise<number> =>
  window.getByTestId('editor-canvas').evaluate((canvas) => canvas.getBoundingClientRect().width);

/** A key as a keyboard of another layout sends it: German `[` is the ü key. */
async function press(window: Page, code: string, key: string): Promise<void> {
  await window.evaluate(
    (init) =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }),
      ),
    { code, key },
  );
}

const SIZES = [
  [1920, 1080, 1280],
  [1440, 900, 800],
  [1280, 800, 640],
  [1024, 700, 720],
  [860, 600, 804],
] as const;

test('the board is 1280, 800, 640, 720 and 804 px wide at §5’s five window sizes', async () => {
  // Before U.5: 1260, 780, 620, 488 and 808.
  await withSample(async (window, app) => {
    for (const [width, height, board] of SIZES) {
      await resize(app, window, width, height);
      await expect.poll(() => boardWidth(window), { message: `at ${String(width)}` }).toBe(board);
    }
    await resize(app, window, 1440, 900);
    await window.keyboard.press('Backslash');
    await expect.poll(() => boardWidth(window), { message: 'focus mode at 1440' }).toBe(1384);
  });
});

test('[ folds Parts, ] Properties and \\ both, and Esc leaves focus mode (R-04)', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1920, 1080);
    const parts = window.getByTestId('parts-list');
    const properties = window.getByTestId('property-panel');
    const rail = window.getByTestId('tool-rail');

    await window.keyboard.press('BracketLeft');
    await expect(window.getByTestId('parts-strip')).toBeVisible();
    await expect(parts).toBeHidden();
    await expect(window.getByTestId('toggle-parts')).toHaveClass(/hiding/);
    await window.keyboard.press('BracketLeft');
    await expect(parts).toBeVisible();
    await expect(window.getByTestId('parts-strip')).toHaveCount(0);

    await window.keyboard.press('BracketRight');
    await expect(window.getByTestId('properties-strip')).toBeVisible();
    await expect(properties).toBeHidden();
    await window.keyboard.press('BracketRight');
    await expect(properties).toBeVisible();

    // Focus mode over a folded Properties: leaving it restores exactly that.
    await window.keyboard.press('BracketRight');
    await window.keyboard.press('Backslash');
    await expect(parts).toBeHidden();
    await expect(window.getByTestId('properties-strip')).toHaveCount(0);
    await expect(rail).toHaveClass(/collapsed/);
    await expect(window.getByTestId('rail-toggle')).toHaveCount(0);
    for (const chip of ['toggle-parts', 'toggle-focus', 'toggle-properties']) {
      await expect(window.getByTestId(chip)).toHaveClass(/hiding/);
    }
    await window.keyboard.press('Escape');
    await expect(parts).toBeVisible();
    await expect(window.getByTestId('properties-strip')).toBeVisible();
    await expect(rail).not.toHaveClass(/collapsed/);
    await expect(window.getByTestId('toggle-focus')).not.toHaveClass(/hiding/);
  });
});

/** Where the tool row, the board and what stands beside them are, in CSS pixels. */
const frameEdges = (window: Page) =>
  window.evaluate(() => {
    const box = (selector: string) => {
      const found = document.querySelector(selector);
      return found === null || !found.checkVisibility() ? null : found.getBoundingClientRect();
    };
    const row = box('[data-testid="work-bar"]')!;
    const board = box('main.canvas-column')!;
    return {
      row: { left: row.left, top: row.top, right: row.right, bottom: row.bottom },
      board: { left: board.left, top: board.top },
      viewBottom: box('[data-testid="project-bar"]')!.bottom,
      windowRight: innerWidth,
      // What stands left of the row: each one there is, by the top of its column.
      beside: ['.rail', '.panel-slot .panel.parts', '.panel-strip.parts'].flatMap((selector) => {
        const found = box(selector);
        return found === null ? [] : [found.top];
      }),
    };
  });

test('the tool row starts where Parts ends, whatever Parts is, and runs to the window’s edge', async () => {
  // It ran over the tools and Parts too: an empty band across the window with a
  // tool that has no options, and Draw as far from the board it draws on.
  await withSample(async (window, app) => {
    const starts = async (where: string, columns: number): Promise<void> => {
      const { row, board, viewBottom, windowRight, beside } = await frameEdges(window);
      expect(row.left, `${where}: the row starts at the board`).toBe(board.left);
      expect(row.bottom, `${where}: the board is under it`).toBe(board.top);
      expect(row.right, `${where}: to the window's edge`).toBe(windowRight);
      // The tools and Parts take the height beside it, up to the view's bar.
      expect(row.top, where).toBe(viewBottom);
      expect(beside, where).toEqual(Array.from({ length: columns }, () => viewBottom));
    };

    await resize(app, window, 1440, 900);
    await starts('docked', 2);
    await window.keyboard.press('BracketLeft');
    await expect(window.getByTestId('parts-strip')).toBeVisible();
    await starts('folded', 2);
    await window.keyboard.press('BracketLeft');
    await window.keyboard.press('Backslash');
    await expect(window.getByTestId('parts-list')).toBeHidden();
    await starts('focus mode', 1);
    await window.keyboard.press('Backslash');
    await window.getByTestId('view-sheets').click();
    await expect(window.getByTestId('tool-rail')).toHaveCount(0);
    await starts('Sheets', 1);
    await window.getByTestId('view-design').click();
    await resize(app, window, 1024, 700);
    await starts('at 1024', 2);
    await resize(app, window, 860, 600);
    await starts('at 860', 1);
  });
});

test('a panel open over the board leaves the tool row in sight', async () => {
  await withSample(async (window, app) => {
    await window.getByTestId('tool-line').click();
    await resize(app, window, 860, 600);
    for (const panel of ['parts', 'properties'] as const) {
      await window.getByTestId(`toggle-${panel}`).click();
      const shown = window.getByTestId(panel === 'parts' ? 'parts-list' : 'property-panel');
      await expect(shown).toBeVisible();
      const top = await shown.evaluate((el) => el.closest('.panel')!.getBoundingClientRect().top);
      expect(top, panel).toBe((await frameEdges(window)).row.bottom);
    }
  });
});

test('the keys go from Parts to the tool row, then to the board, as they stand', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1440, 900);
    await window.getByTestId('tool-line').click();
    await window.getByTestId('draw-as-outline').focus();
    await window.keyboard.press('Shift+Tab');
    expect(
      await window.evaluate(() => document.activeElement?.closest('.panel.parts') !== null),
    ).toBe(true);
    await window.keyboard.press('Tab');
    await expect(window.getByTestId('draw-as-outline')).toBeFocused();
  });
});

/** A panel's fold, as it is drawn: what has to match for two to read as one control. */
const foldLook = (fold: Locator) =>
  fold.evaluate((button) => {
    const style = getComputedStyle(button);
    const { width, height } = button.getBoundingClientRect();
    return {
      drawn: button.querySelector('svg')!.innerHTML,
      border: style.borderTopColor,
      ground: style.backgroundColor,
      width,
      height,
    };
  });

test('the tools fold from their title, with the control Parts folds with', async () => {
  // It was a bordered box the rail's width at its foot, drawn as one more tool
  // and far from every other panel's fold.
  await withSample(async (window, app) => {
    await resize(app, window, 1440, 900);
    const rail = window.getByTestId('tool-rail');
    const fold = window.getByTestId('rail-toggle');
    await expect(rail.getByRole('heading', { level: 2 })).toHaveText('Tools');
    expect(await foldLook(fold)).toEqual(await foldLook(window.getByTestId('fold-parts')));

    const middle = async (control: Locator): Promise<number> => {
      const box = (await control.boundingBox())!;
      return box.y + box.height / 2;
    };
    const level = await middle(fold);

    // Pressed again where it was: only the names went, not the control.
    await fold.click();
    await expect(rail).toHaveClass(/collapsed/);
    expect(await middle(fold)).toBe(level);
    expect(level).toBeLessThan(await middle(window.getByTestId('tool-select')));
    // Parts folded too: one row of folds, as with both open.
    await window.getByTestId('fold-parts').click();
    expect(await middle(window.getByTestId('unfold-parts'))).toBe(level);
    await fold.click();
    await expect(rail).not.toHaveClass(/collapsed/);

    // The shortest window, where the rail is tight.
    await resize(app, window, 1280, 600);
    await expect(rail).toHaveClass(/tight/);
    expect(await middle(fold)).toBe(level);
  });
});

test('folding the tools by pointer leaves Enter to the drawing; by keyboard, focus stays', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1440, 900);
    const rail = window.getByTestId('tool-rail');
    const fold = window.getByTestId('rail-toggle');
    await fold.click();
    await expect(rail).toHaveClass(/collapsed/);
    await expect(fold).not.toBeFocused();

    await fold.focus();
    await window.keyboard.press('Enter');
    await expect(rail).not.toHaveClass(/collapsed/);
    await expect(fold).toBeFocused();
  });
});

test('the tools fit the shortest window again when focus mode ends', async () => {
  // Their title is not there in focus mode, and takes its room back after it.
  await withSample(async (window, app) => {
    const rail = window.getByTestId('tool-rail');
    const over = (): Promise<number> =>
      rail.evaluate((element) => element.scrollHeight - element.clientHeight);
    await resize(app, window, 860, 600);
    await expect.poll(over).toBe(0);
    await window.keyboard.press('Backslash');
    await expect(window.getByTestId('rail-toggle')).toHaveCount(0);
    await window.keyboard.press('Backslash');
    await expect(window.getByTestId('rail-toggle')).toBeVisible();
    await expect.poll(over).toBe(0);
  });
});

test('on a German keyboard the keys are ü, + and #, by their place', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1920, 1080);
    await press(window, 'BracketLeft', 'ü');
    await expect(window.getByTestId('parts-strip')).toBeVisible();
    await press(window, 'BracketRight', '+');
    await expect(window.getByTestId('properties-strip')).toBeVisible();
    await press(window, 'Backslash', '#');
    await expect(window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
    await expect(window.getByTestId('parts-strip')).toHaveCount(0);
    await press(window, 'Backslash', '#');
    await expect(window.getByTestId('parts-strip')).toBeVisible();
  });
});

test('Esc gives up a drawing in progress, then the tool, before it leaves focus mode (QA U11)', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1440, 900);
    await window.keyboard.press('Backslash');
    await window.getByTestId('tool-rectangle').click();
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    // A rectangle begun with a click, waiting for its second corner.
    await window.mouse.click(box.x + 200, box.y + 200);
    await window.mouse.move(box.x + 320, box.y + 300);

    await window.keyboard.press('Escape');
    await expect(window.getByTestId('toggle-focus')).toHaveAttribute('aria-pressed', 'true');
    await expect(window.getByTestId('tool-rectangle')).toHaveClass(/active/);
    // One press, one thing: the idle tool goes back to Select next.
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('tool-select')).toHaveClass(/active/);
    await expect(window.getByTestId('toggle-focus')).toHaveAttribute('aria-pressed', 'true');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('toggle-focus')).toHaveAttribute('aria-pressed', 'false');
    // And the rectangle was given up, not drawn.
    await expectPieces(window, '3');
  });
});

test('a folded Parts strip selects any piece, a locked one too; Properties’ strip names it', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1920, 1080);
    // Locked, the outline is out of the board's reach (F.2).
    await window.getByTestId('feature-locked-outer-outline').click();
    await window.getByTestId('fold-parts').click();
    const strip = window.getByTestId('parts-strip');
    await expect(strip.locator('[data-testid^="strip-part-"]')).toHaveCount(3);
    await expect(window.getByTestId('strip-part-pocket')).toHaveAccessibleName('Card pocket ×2');
    await expect(window.getByTestId('strip-part-pocket').locator('svg path')).toHaveAttribute(
      'd',
      /^M /,
    );

    await window.getByTestId('strip-part-outer').click();
    await expectSelected(window, '1', 'pieces');
    await expect(window.getByTestId('strip-part-outer')).toHaveAttribute('aria-pressed', 'true');
    const title = window.getByTestId('property-panel').getByTestId('part-name');
    await expect(title).toHaveValue('Outer');

    await window.getByTestId('fold-properties').click();
    await expect(window.getByTestId('strip-selection')).toHaveAccessibleName('Outer');
    await window.getByTestId('strip-part-pocket').click();
    await expect(window.getByTestId('strip-selection')).toHaveAccessibleName('Card pocket ×2');
    // From the strip, the panel opens docked again on a wide window.
    await window.getByTestId('strip-selection').click();
    await expect(window.getByTestId('properties-strip')).toHaveCount(0);
    await expect(title).toHaveValue('Card pocket');
  });
});

test('a panel over the board takes focus, gives it back, and closes on Esc or a press on the board', async () => {
  await withSample(async (window, app) => {
    // At 1024 Properties is a strip, and opens over the board (§5).
    await resize(app, window, 1024, 700);
    await window.getByTestId('tool-select').click();
    await window.getByTestId('part-heading-outer').click();
    const panel = window.getByTestId('property-panel');
    const chip = window.getByTestId('toggle-properties');
    await expect(window.getByTestId('properties-strip')).toBeVisible();
    await expect(panel).toBeHidden();

    await chip.focus();
    await window.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    await expect(panel).toBeFocused();
    // Still a strip: opening it over the board chose nothing.
    await expect(window.getByTestId('properties-strip')).toBeVisible();
    // The name first, which is a field, then its fold.
    await window.keyboard.press('Tab');
    await expect(panel.getByTestId('part-name')).toBeFocused();
    await window.keyboard.press('Tab');
    await expect(panel.getByTestId('fold-properties')).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(chip).toBeFocused();

    // By the pointer: from the strip, then a press on the board.
    await window.getByTestId('strip-selection').click();
    await expect(panel).toBeVisible();
    await expect(panel).toBeFocused();
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    await window.mouse.click(box.x + 40, box.y + box.height - 40);
    await expect(panel).toBeHidden();

    // `]` opens it too, and Esc in a field being typed in is the field's.
    await window.getByTestId('part-heading-outer').click();
    await window.keyboard.press('BracketRight');
    await expect(panel).toBeVisible();
    const name = panel.locator('input').first();
    await name.focus();
    await name.press('Escape');
    await expect(panel).toBeVisible();
    await panel.focus();
    await window.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });
});

test('three chips, always, and every panel reached by the keyboard at every size', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1920, 1080);
    await window.keyboard.press('BracketLeft');
    await window.keyboard.press('BracketRight');
    for (const [width, height] of SIZES) {
      await resize(app, window, width, height);
      for (const chip of ['toggle-parts', 'toggle-focus', 'toggle-properties']) {
        await expect(window.getByTestId(chip), `${chip} at ${String(width)}`).toBeInViewport();
      }
    }

    // Both folded on a wide window: Tab reaches each strip and each chip.
    await resize(app, window, 1920, 1080);
    const reached = new Set<string>();
    await window.getByTestId('tool-select').focus();
    for (let step = 0; step < 60; step++) {
      await window.keyboard.press('Tab');
      const id = await window.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      if (id !== null && id !== undefined) reached.add(id);
    }
    for (const id of [
      'unfold-parts',
      'strip-part-outer',
      'strip-part-lining',
      'strip-part-pocket',
      'unfold-properties',
      'toggle-parts',
      'toggle-focus',
      'toggle-properties',
    ]) {
      expect([...reached], id).toContain(id);
    }

    // At 860 both are only chips: from the keyboard, to a locked feature's row.
    await resize(app, window, 860, 600);
    await window.getByTestId('toggle-parts').focus();
    await window.keyboard.press('Enter');
    await expect(window.getByTestId('parts-list')).toBeFocused();
    await window.getByTestId('feature-row-outer-holes').focus();
    await window.keyboard.press('Enter');
    await expectSelected(window, '1', 'features');
  });
});

test('the maker’s folds survive a restart, and a narrow window’s never overwrite them', async () => {
  const first = await launch();
  try {
    await resize(first.app, first.window, 1920, 1080);
    await first.window.getByTestId('fold-parts').click();
    await expect(first.window.getByTestId('parts-strip')).toBeVisible();
    // Narrow: Properties folds by itself, and `]` opens it over the board.
    await resize(first.app, first.window, 1024, 700);
    await expect(first.window.getByTestId('properties-strip')).toBeVisible();
    await first.window.keyboard.press('BracketRight');
    await expect(first.window.getByTestId('property-panel')).toBeVisible();
    await first.window.keyboard.press('Escape');
  } finally {
    await closeApp(first.app);
  }
  const stored = JSON.parse(
    readFileSync(join(first.configHome, 'leathercad', 'preferences.json'), 'utf8'),
  ) as Record<string, unknown>;
  expect(stored).toMatchObject({ partsFolded: true, propertiesFolded: false });

  const second = await launch(first.configHome);
  try {
    await resize(second.app, second.window, 1920, 1080);
    await expect(second.window.getByTestId('parts-strip')).toBeVisible();
    await expect(second.window.getByTestId('property-panel')).toBeVisible();
    await expect(second.window.getByTestId('properties-strip')).toHaveCount(0);
  } finally {
    await closeApp(second.app);
  }
});

test('folding a panel, or focus mode, does not move the drawing (F.3)', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1440, 900);
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    // Right of the board's middle, on the board in every shape of the frame.
    const probe = { x: box.x + box.width - 120, y: box.y + 140 };
    const reading = (): Promise<string> => readoutAt(window, probe.x, probe.y);
    const before = await reading();

    await window.keyboard.press('BracketLeft');
    await expect(window.getByTestId('parts-strip')).toBeVisible();
    expect(await reading()).toBe(before);
    await window.keyboard.press('Backslash');
    await expect(window.getByTestId('parts-strip')).toHaveCount(0);
    expect(await reading()).toBe(before);
    await window.keyboard.press('Backslash');
    await window.keyboard.press('BracketLeft');
    await expect(window.getByTestId('parts-list')).toBeVisible();
    expect(await reading()).toBe(before);
  });
});

test('the status bar keeps its 28 px, chips and all, folded or not, at every width', async () => {
  // Its content set its height: 28 px before U.5, 29 with the chips, and the
  // pixel lost moved the board, the Sheets fit and every pixel reference. At
  // 860 its old narrow-window chips had made it 37.
  await withSample(async (window, app) => {
    const barHeight = (): Promise<number> =>
      window.getByTestId('status-bar').evaluate((bar) => bar.getBoundingClientRect().height);
    for (const keys of [[], ['BracketLeft'], ['BracketLeft', 'BracketRight'], ['Backslash']]) {
      await resize(app, window, 1920, 1080);
      for (const key of keys) await window.keyboard.press(key);
      for (const [width, height] of SIZES) {
        await resize(app, window, width, height);
        expect(await barHeight(), `${keys.join('+') || 'none'} at ${String(width)}`).toBe(28);
      }
      await resize(app, window, 1920, 1080);
      for (const key of [...keys].reverse()) await window.keyboard.press(key);
    }
  });
});

test('a feature’s name in Parts wraps only between words at 1024, where Parts is 208 px', async () => {
  // At 220 px "Stitch holes" fit on one line; at U.5's 208 it wrapped, and U.5
  // won it back. U.8 keeps every row's lock and eye room at rest, so a hole
  // set's count never moves when they show: the deepest "Stitch holes" and
  // "Cut-out mirrored" take two lines again — between their words, never
  // inside one (F.6) — and every other name keeps its one line.
  await withSample(async (window, app) => {
    await resize(app, window, 1024, 700);
    const lines = await window.getByTestId('parts-list').evaluate((parts) =>
      [...parts.querySelectorAll('.feature-name')].map((name) => {
        const range = document.createRange();
        range.selectNodeContents(name);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        const words = (name.textContent ?? '').split(' ').length;
        return { name: name.textContent ?? '', lines: tops.size, words };
      }),
    );
    expect(lines.length).toBeGreaterThan(8);
    for (const line of lines) expect(line.lines, line.name).toBeLessThanOrEqual(line.words);
    expect(lines.filter((line) => line.lines > 1).map((line) => line.name)).toEqual([
      'Stitch holes',
      'Cut-out mirrored',
    ]);
  });
});

test('no fold covers the zoom control or the legend, at any width', async () => {
  await withSample(async (window, app) => {
    /** Whether the middle of each is itself, where a press there lands. */
    const uncovered = (): Promise<boolean[]> =>
      window.evaluate(() =>
        ['zoom-control', 'canvas-legend'].map((id) => {
          const element = document.querySelector(`[data-testid="${id}"]`)!;
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return hit !== null && element.contains(hit);
        }),
      );
    const states: readonly (readonly string[])[] = [
      [],
      ['BracketLeft'],
      ['BracketRight'],
      ['BracketLeft', 'BracketRight'],
      ['Backslash'],
    ];
    for (const keys of states) {
      await resize(app, window, 1920, 1080);
      for (const key of keys) await window.keyboard.press(key);
      for (const [width, height] of SIZES) {
        await resize(app, window, width, height);
        await expect
          .poll(uncovered, { message: `${keys.join('+') || 'none'} at ${String(width)}` })
          .toEqual([true, true]);
      }
      await resize(app, window, 1920, 1080);
      for (const key of [...keys].reverse()) await window.keyboard.press(key);
    }
  });
});

test('the legend sits on the board, clear of the left ruler’s numbers, open or folded (U.19)', async () => {
  // U.10 put it 16 px from the canvas's edge, inside the 34 px ruler, so it
  // cut the ruler's numbers at its height to "−1". The ruler is the theme's
  // width, as the canvas draws it.
  await withSample(async (window, app) => {
    const toggle = window.getByTestId('canvas-legend-toggle');
    for (const [width, height] of SIZES) {
      await resize(app, window, width, height);
      for (const open of [true, false]) {
        if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click();
        const gap = await window.evaluate(() => {
          const ruler = Number.parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue('--ruler-left'),
          );
          const canvas = document.querySelector('[data-testid="editor-canvas"]')!;
          const legend = document.querySelector('[data-testid="canvas-legend"]')!;
          return legend.getBoundingClientRect().left - canvas.getBoundingClientRect().left - ruler;
        });
        expect(gap, `${open ? 'open' : 'folded'} at ${String(width)}`).toBeGreaterThan(0);
      }
    }
  });
});

test('both strips, an overlay and focus mode have no accessibility violations', async () => {
  await withSample(async (window, app) => {
    const scan = (what: string): Promise<void> => expectNoViolations(window, what);
    await resize(app, window, 1920, 1080);
    await window.getByTestId('part-heading-pocket').click();
    await window.keyboard.press('BracketLeft');
    await window.keyboard.press('BracketRight');
    await expect(window.getByTestId('strip-selection')).toBeVisible();
    await scan('both panels folded');
    await window.keyboard.press('Backslash');
    await window.keyboard.press('BracketLeft');
    await expect(window.getByTestId('parts-list')).toBeVisible();
    await scan('Parts over the board in focus mode');
  });
});

const fontSize = (locator: Locator): Promise<string> =>
  locator.evaluate((element) => getComputedStyle(element).fontSize);

test('panel titles step back for the selection', async () => {
  await withSample(async (window) => {
    for (const name of ['Tools', 'Parts']) {
      const title = window.locator('.panel-title').getByRole('heading', { name });
      await expect.poll(() => fontSize(title), { message: name }).toBe('12px');
    }
    // Properties does not say its own name: it opens with what it is about, the
    // job or what is selected, and is named to a screen reader.
    const panel = window.getByTestId('property-panel');
    await expect(panel).toHaveAccessibleName('Properties');
    await expect(panel.locator('h2')).toHaveText('Bifold wallet');
    expect(await fontSize(panel.locator('h2'))).toBe('16px');

    await window.getByTestId('part-heading-outer').click();
    await expect(panel.locator('h2')).toHaveText('Outer');
    const name = panel.getByTestId('part-name');
    await expect(name).toHaveValue('Outer');
    expect(await fontSize(name)).toBe('16px');

    // A pencil after the name says it can be typed in, and is pressed to do it.
    const pencil = panel.locator('.title-field [data-icon="rename"]');
    await pencil.click();
    await expect(name).toBeFocused();
    await expect(pencil).toBeHidden();
    // A locked feature's name cannot be, and shows none.
    await window.getByTestId('feature-locked-outer-outline').click();
    await window.getByTestId('feature-row-outer-holes').click();
    await expect(pencil).toBeVisible();
    await window.getByTestId('feature-locked-outer-holes').click();
    await expect(pencil).toHaveCount(0);
  });
});

test('the piece count survives Parts folding', async () => {
  await withSample(async (window, app) => {
    await resize(app, window, 1920, 1080);
    await expect(window.getByTestId('parts-count')).toHaveText('3 pieces');
    await window.keyboard.press('Backslash');
    await window.keyboard.press('Backslash');
    await window.getByTestId('fold-parts').click();
    await expect(window.getByTestId('parts-strip')).toHaveAccessibleName('Parts, folded, 3 pieces');
  });
});

test('the status bar says what is happening now', async () => {
  await withSample(async (window) => {
    const bar = window.getByTestId('status-bar');
    await expect(bar.getByTestId('tool-how-to')).toBeVisible();
    await expect(bar.getByTestId('cursor-readout')).toBeVisible();
    // The counts are the Parts panel's to show.
    await expect(bar).not.toContainText(/\d+ (pieces|features)/);
  });
});

test('the selection announcer says how many, and of what, in any language', async () => {
  await withSample(async (window) => {
    const said = window.getByTestId('announce-selection');
    await window.getByTestId('part-heading-outer').click();
    await expect(said).toHaveAttribute('data-of', 'pieces');
    await expect(said).toHaveAttribute('data-count', '1');
    await window.getByTestId('feature-row-pocket-stitch').click();
    await expect(said).toHaveAttribute('data-of', 'features');
    await expect(said).toHaveAttribute('data-count', '1');
  });
});

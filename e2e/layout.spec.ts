import { expect, test } from '@playwright/test';
import { readoutAt } from './cursorReadout.js';
import { withApp } from './launchApp.js';
import { renameProject } from './projectMenu.js';
import { resizeWindow } from './windowSize.js';
import { expectSelected, expectNothingSelected } from './counts.js';
import { expectChosen } from './select.js';
import { stitchedPanel } from './stitchedPanel.js';

/** Where things are in the window, and that they stay there: the bars, the rail, the panels and the board between them. */

test('the project bar holds the project and its output; the work bar holds the work (F.8)', async () => {
  await withApp(async (window) => {
    const project = window.getByTestId('project-bar');
    const work = window.getByTestId('work-bar');

    // The project's menu and name are the tab strip's since 8.12.
    const strip = window.getByTestId('tab-strip');
    for (const id of ['project-menu', 'project-name']) {
      await expect(strip.getByTestId(id), id).toHaveCount(1);
      await expect(project.getByTestId(id), id).toHaveCount(0);
    }
    // The sheets it prints on, printing, (8.7).
    for (const id of [
      'view-design',
      'view-sheets',
      'paper-button',
      'export-pdf',
      'print',
      'print-problems',
    ]) {
      await expect(project.getByTestId(id), id).toHaveCount(1);
      await expect(work.getByTestId(id), id).toHaveCount(0);
    }
    // The active tool's options; its guidance is the status bar's (MS.5).
    for (const id of ['tool-options', 'all-keys']) {
      await expect(work.getByTestId(id), id).toHaveCount(1);
      await expect(project.getByTestId(id), id).toHaveCount(0);
    }
    await expect(window.getByTestId('status-bar').getByTestId('tool-how-to')).toHaveCount(1);

    // Print is the one primary action in the window (7.6, R-06); Export PDF is not.
    await expect(window.locator('.primary')).toHaveCount(1);
    await expect(window.locator('.primary').getByTestId('print')).toHaveCount(1);
    await expect(window.locator('.primary').getByTestId('export-pdf')).toHaveCount(0);
  });
});

test('Draw as is offered only while a drawing tool is active (F.8)', async () => {
  await withApp(async (window) => {
    for (const tool of ['rectangle', 'circle', 'arc', 'line', 'polyline']) {
      await window.getByTestId(`tool-${tool}`).click();
      await expect(window.getByTestId('draw-as-outline'), tool).toBeVisible();
    }
    for (const tool of ['select', 'rotate', 'scale', 'text', 'measure', 'hardware']) {
      await window.getByTestId(`tool-${tool}`).click();
      await expect(window.getByTestId('tool-how-to')).toContainText(
        tool === 'select' ? 'Click selects' : '',
      );
      await expect(window.getByTestId('draw-as-outline'), tool).toHaveCount(0);
    }
  });
});

test('the window and the project bar say which project it is, and whether it is saved (F.8)', async () => {
  await withApp(async (window) => {
    await expect(window).toHaveTitle('Untitled — LeatherCAD');
    await expect(window.getByTestId('announce-save')).toHaveText('');

    await renameProject(window, 'Card holder');
    await expect(window).toHaveTitle('• Card holder — LeatherCAD');
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');

    // Undone back to where it started — one step for the whole name (U.7):
    // clean again, and untitled.
    await window.getByTestId('undo').click();
    await expect(window).toHaveTitle('Untitled — LeatherCAD');
    await expect(window.getByTestId('announce-save')).toHaveText('');
  });
});

test('no panel is ever removed, and a locked feature stays reachable at 860 × 600 (F.2)', async () => {
  // At 860 × 640 the parts panel used to vanish, and it is the only route to a
  // locked feature — locking takes it out of hit-testing (audit §3.3). Below
  // 900 px both panels open over the board from their chips in the status bar
  // (U.5); the rail always stays.
  await withApp(async (window, instance) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 270, { steps: 5 });
    await window.mouse.up();
    await window
      .getByTestId('parts-list')
      .locator('[data-testid^="feature-locked-"]')
      .first()
      .click();
    await window.getByTestId('tool-select').click();
    await window.mouse.click(box!.x + 40, box!.y + 40);
    await expectNothingSelected(window);

    await resizeWindow(instance, window, 860, 600);
    await expect(window.getByTestId('toggle-parts')).toBeVisible();
    await expect(window.getByTestId('toggle-properties')).toBeVisible();
    await expect(window.getByTestId('tool-rail')).toBeVisible();
    // All twelve tools fit the collapsed rail here, without scrolling. At
    // 36 px rows (F.6) it ran over the status bar and hid its buttons.
    const rail = await window
      .getByTestId('tool-rail')
      .evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(rail.scroll).toBeLessThanOrEqual(rail.client);
    for (const id of ['parts-list', 'property-panel', 'problems-panel']) {
      await expect(window.getByTestId(id)).toHaveCount(1);
    }

    // The way back to the locked outline: open Parts, pick it, read it.
    await window.getByTestId('toggle-parts').click();
    await window.getByTestId('parts-list').getByText('Outline').click();
    await expectSelected(window, '1', 'pieces');
    await window.getByTestId('toggle-properties').click();
    await expect(window.getByTestId('property-panel')).toBeVisible();
    await expect(window.getByTestId('locked-badge')).toBeVisible();
  });
});

test('the rail collapses below 1280 px, and the maker can open it (F.2, U.5)', async () => {
  await withApp(async (window, instance) => {
    const rail = window.getByTestId('tool-rail');
    await expect(rail).not.toHaveClass(/collapsed/);
    await expect(window.getByTestId('tool-rectangle')).toContainText('Rectangle');

    await instance.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1100, 760);
    });
    await expect(rail).toHaveClass(/collapsed/);
    // The shortcut is the face; the name is still what the button is called.
    await expect(window.getByTestId('tool-rectangle')).toHaveAccessibleName('Rectangle');

    await window.getByTestId('rail-toggle').click();
    await expect(rail).not.toHaveClass(/collapsed/);
  });
});

test('problems wait in a drawer that says the verdict, and part actions in a menu (F.2)', async () => {
  await withApp(async (window) => {
    const toggle = window.getByTestId('problems-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toContainText('Nothing to fix');

    const panel = await stitchedPanel(window);
    await window.getByTestId('parts-list').getByText('Stitch line').click();
    const inset = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
    await inset.fill('60');
    await inset.press('Enter');
    // Collapsed, it still says how many — closing it never hides trouble.
    await expect(toggle).toContainText('2 errors');
    const drawer = window.getByTestId('problems-panel');
    await expect(drawer.getByTestId('problem-row')).toHaveCount(0);
    await toggle.click();
    await expect(drawer.getByTestId('problem-row')).toHaveCount(2);

    // Severity is a colour plus a shape (F.5): the badge and every row carry
    // the glyph, so an orange warning can never be read as a red error.
    await expect(toggle.locator('[data-glyph="error"]')).toBeVisible();
    await expect(drawer.getByTestId('problem-row').first().locator('[data-glyph]')).toBeVisible();

    const menu = window.getByTestId('parts-list').locator('[data-testid^="part-menu-"]');
    await menu.click();
    await expect(window.getByRole('menu')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(window.getByRole('menu')).toHaveCount(0);
  });
});

test('the drawing stays put when the drawer opens or the rail collapses (F.3)', async () => {
  // The drawing moves only when the maker moves it. Holding the point at the
  // canvas centre was what moved it: open a drawer below the canvas and the
  // centre rises, and everything with it. Now the millimetre under any window
  // point is the same before and after the canvas's box changes.
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);
    await window.getByTestId('parts-list').getByText('Stitch line').click();
    const inset = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
    await inset.fill('60');
    await inset.press('Enter');

    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    const probe = { x: box.x + 400, y: box.y + 120 };
    const reading = (): Promise<string> => readoutAt(window, probe.x, probe.y);

    const before = await reading();

    await window.getByTestId('problems-toggle').click();
    await expect(window.getByTestId('problems-panel').getByTestId('problem-row')).toHaveCount(2);
    expect(await reading()).toBe(before);

    await window.getByTestId('rail-toggle').click();
    await expect(window.getByTestId('tool-rail')).toHaveClass(/collapsed/);
    expect(await reading()).toBe(before);
  });
});

test('every line is named by its mark, and no emoji is left (F.6)', async () => {
  // Emoji rendered in whatever colour font the platform had, ignored the text
  // colour, and could not show state by colour. Every tool now has an icon,
  // and every feature is named by the mark the tree, the property header and
  // the problems list all share.
  await withApp(async (window) => {
    const panel = await stitchedPanel(window);

    for (const tool of [
      'select',
      'rectangle',
      'circle',
      'arc',
      'line',
      'polyline',
      'hardware',
      'text',
      'measure',
      'rotate',
      'scale',
    ]) {
      await expect(window.getByTestId(`tool-${tool}`).locator('svg')).toHaveCount(1);
    }

    const tree = window.getByTestId('parts-list');
    // A piece is its own outline in small (U.8), drawn by the strip's thumbnail.
    await expect(tree.locator('svg.thumbnail')).toHaveCount(1);
    await expect(tree.locator('[data-mark="cut-edge"]')).toHaveCount(1);
    await expect(tree.locator('[data-mark="stitch-line"]')).toHaveCount(1);
    await expect(tree.locator('[data-mark="stitch-holes"]')).toHaveCount(1);
    await expect(
      panel.getByTestId('property-header').locator('[data-mark="cut-edge"]'),
    ).toBeVisible();

    // A problem row names its feature by the same mark.
    await tree.getByText('Stitch line').click();
    const inset = panel.locator('label', { hasText: /^Edge margin/ }).locator('input');
    await inset.fill('60');
    await inset.press('Enter');
    await window.getByTestId('problems-toggle').click();
    await expect(
      window
        .getByTestId('problems-panel')
        .getByTestId('problem-row')
        .first()
        .locator('[data-mark="stitch-line"]'),
    ).toBeVisible();

    const text = await window.evaluate(() => document.body.innerText);
    // Characters that render as colour emoji by default — 👁 🚫 🔒 🔓 were
    // here. Not the typographic arrows in "Flip ↔", which the vendored face has.
    // The pictograph planes as well: 👁 is text-presentation by default and
    // escapes Emoji_Presentation, and it rendered as an emoji all the same.
    expect(text.match(/[\u{1F000}-\u{1FAFF}]|\p{Emoji_Presentation}/gu) ?? []).toEqual([]);
  });
});

test('the canvas legend is the key to what is drawn, and moves nothing (F.7, U.10)', async () => {
  // UI Foundations §8.6: the drawing's own language, on the drawing. It lists
  // only what this document draws, opens with names on a window with room
  // (U.10, R-09), and floats over the canvas so opening it never moves the
  // drawing (§9.4).
  await withApp(async (window) => {
    const legend = window.getByTestId('canvas-legend');
    await expect(legend).toHaveCount(0);

    const panel = await stitchedPanel(window);
    const toggle = legend.getByTestId('canvas-legend-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const marks = () =>
      legend
        .locator('.feature-mark')
        .evaluateAll((all) => all.map((m) => m.getAttribute('data-mark')));
    // The stitch line follows the outline, so the link is in the key too.
    expect(await marks()).toEqual(['cut-edge', 'stitch-line', 'stitch-holes', 'linked']);

    const canvas = window.getByTestId('editor-canvas');
    const before = await canvas.boundingBox();
    // Fold it, then open it again under the pointer: the fold and the open swap
    // the marks for the title and back, and the tooltip's hover delay used to
    // survive that and open after the pointer had gone (found in F.7), so wait
    // well past the delay.
    await window.mouse.move(0, 0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await window.mouse.move(0, 0);
    await toggle.click();
    await window.mouse.move(0, 0);
    await window.waitForTimeout(700);
    await expect(window.getByRole('tooltip')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(legend.locator('li')).toHaveText([
      'Outline',
      'Stitch line',
      'Stitch holes',
      'Follows or mirrors another line',
    ]);
    expect(await canvas.boundingBox()).toEqual(before);

    // A hidden feature is not drawn, so it is not in the key.
    await window
      .getByTestId('parts-list')
      .locator('.feature-row', { hasText: /Stitch holes/ })
      .locator('[data-testid^="feature-visible-"]')
      .click();
    await expect(legend.locator('li')).toHaveText([
      'Outline',
      'Stitch line',
      'Follows or mirrors another line',
    ]);
    await expect(panel).toBeVisible();

    await toggle.click();
    await expect(legend.locator('li')).toHaveCount(0);
  });
});

test('the options row is always there, so the drawing never jumps (F.2)', async () => {
  // It used to render only for a tool with options, so the canvas grew and
  // shrank by its height on every tool change and the drawing moved ~8.7 mm
  // under the pointer. Reserved, it removes that at its source, and keeps the
  // Draw as setting — what the next drawing will be — always on screen.
  await withApp(async (window) => {
    const canvas = window.getByTestId('editor-canvas');

    await window.getByTestId('tool-rectangle').click();
    await expect(window.getByTestId('tool-options')).toHaveCount(1);
    await expect(window.getByTestId('draw-as-outline')).toHaveAttribute('aria-pressed', 'true');
    const drawing = await canvas.boundingBox();

    for (const tool of ['select', 'measure', 'text', 'rotate', 'line']) {
      await window.getByTestId(`tool-${tool}`).click();
      await expect(window.getByTestId('tool-options')).toHaveCount(1);
      expect(await canvas.boundingBox()).toEqual(drawing);
    }

    // The hardware tool asks a different question in the same row.
    await window.getByTestId('tool-hardware').click();
    await expectChosen(window.getByTestId('hardware-diameter'), '4');
    expect(await canvas.boundingBox()).toEqual(drawing);
  });
});

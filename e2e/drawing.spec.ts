import { expect, test } from '@playwright/test';
import { withApp } from './launchApp.js';
import { expectFeatures, expectPieces, expectSelected, expectNothingSelected } from './counts.js';

/** What each tool puts on the board, and what it says when it will not. */

test('draws a rectangle, moves it, and reverses both with undo', async () => {
  // The functional loop end to end: a drag makes a real cut contour, the
  // select tool moves it as one undoable step, and undo walks back through
  // both.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    expect(box).not.toBeNull();

    const drag = async (x1: number, y1: number, x2: number, y2: number): Promise<void> => {
      await window.mouse.move(box!.x + x1, box!.y + y1);
      await window.mouse.down();
      await window.mouse.move(box!.x + (x1 + x2) / 2, box!.y + (y1 + y2) / 2, { steps: 4 });
      await window.mouse.move(box!.x + x2, box!.y + y2, { steps: 4 });
      await window.mouse.up();
    };

    await window.getByTestId('tool-rectangle').click();
    await drag(140, 140, 340, 260);
    await expectPieces(window, '1');
    await expectSelected(window, '1', 'pieces');

    await window.getByTestId('tool-select').click();
    await drag(140, 140, 220, 220);
    await expect(window.getByTestId('undo')).toBeEnabled();

    // One undo reverses the whole move, not each intermediate position.
    await window.getByTestId('undo').click();
    await expectPieces(window, '1');

    await window.getByTestId('undo').click();
    await expectPieces(window, '0');

    await window.getByTestId('redo').click();
    await expectPieces(window, '1');
  });
});

test('draws a circle from its centre and retypes the diameter', async () => {
  // Centre-out, not corner-to-corner: a hole or a strap end is positioned by
  // where its middle goes, and the record stores a centre and a radius.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    expect(box).not.toBeNull();

    await window.getByTestId('tool-circle').click();
    await window.mouse.move(box!.x + 300, box!.y + 300);
    await window.mouse.down();
    await window.mouse.move(box!.x + 380, box!.y + 300, { steps: 5 });
    await window.mouse.up();

    await expectPieces(window, '1');
    await expectSelected(window, '1', 'pieces');

    const panel = window.getByTestId('property-panel');
    const diameter = panel.locator('label', { hasText: /^Diameter/ }).locator('input');
    await diameter.fill('40');
    await diameter.press('Enter');

    // pi x 40 = 125.66 mm, computed by the geometry engine rather than the panel.
    await expect(panel.locator('.readout').first()).toContainText('125.66 mm');
  });
});

test('draws an arc through three points and saves its parameters', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    expect(box).not.toBeNull();

    // An arc has two ends, so it is a run to mark rather than an outline to
    // cut — and since §3.8 that means drawing it in Marking mode, on a part.
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 200, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 560, box!.y + 460, { steps: 5 });
    await window.mouse.up();
    await expectPieces(window, '1');

    await window.getByTestId('tool-arc').click();
    await window.getByTestId('draw-as-marking').click();
    await expect(window.getByTestId('draw-as-marking')).toHaveAttribute('aria-pressed', 'true');

    // Start, end, then the bulge — the arc bends through the third click.
    await window.mouse.click(box!.x + 250, box!.y + 400);
    await window.mouse.click(box!.x + 450, box!.y + 400);
    await window.mouse.move(box!.x + 350, box!.y + 300);
    await window.mouse.click(box!.x + 350, box!.y + 300);

    // On the panel, not in a part of its own.
    await expectPieces(window, '1');
    await expectFeatures(window, '2');

    const panel = window.getByTestId('property-panel');
    await expect(panel).toContainText('Marking line');
    await expect(panel.locator('label', { hasText: /^Radius/ })).toBeVisible();
    await expect(panel.locator('label', { hasText: /^Sweep/ })).toBeVisible();

    const radius = panel.locator('label', { hasText: /^Radius/ }).locator('input');
    await radius.fill('30');
    await radius.press('Enter');

    await window.getByTestId('undo').click();
    await expectFeatures(window, '2');
    await window.getByTestId('undo').click();
    await expectFeatures(window, '1');
  });
});

test('a fold line joins the panel it is drawn on', async () => {
  // The reason 4.7 exists: a wallet body that folds needs to say where, and
  // that mark belongs to the panel — not to a "part" of its own that could
  // never be cut.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const drag = async (x1: number, y1: number, x2: number, y2: number): Promise<void> => {
      await window.mouse.move(box!.x + x1, box!.y + y1);
      await window.mouse.down();
      await window.mouse.move(box!.x + x2, box!.y + y2, { steps: 4 });
      await window.mouse.up();
    };
    const click = async (x: number, y: number): Promise<void> => {
      await window.mouse.move(box!.x + x, box!.y + y);
      await window.mouse.down();
      await window.mouse.up();
    };

    await window.getByTestId('tool-rectangle').click();
    await drag(160, 160, 460, 340);
    await expectPieces(window, '1');

    // The panel is selected from having just been drawn, so the fold has a home.
    await window.getByTestId('tool-line').click();
    await window.getByTestId('draw-as-fold').click();
    // Wait for the mode to actually be on: clicking and drawing in the same
    // breath races React, and a draw that lands while the mode is still Cut
    // makes a part and fails the assertion for the wrong reason.
    await expect(window.getByTestId('draw-as-fold')).toHaveAttribute('aria-pressed', 'true');

    // The line tool places a point per click and finishes at the second — it
    // is not a drag, and snapping puts each end on the panel edge it is aimed
    // at rather than near it.
    await click(310, 161);
    await click(310, 339);

    await expectPieces(window, '1');
    await expectFeatures(window, '2');
    await expect(window.getByTestId('parts-list')).toContainText('Fold (valley)');

    // The thickness is the piece's (9.1a), asked on its outline. It is not
    // set, and the field says so rather than claiming 0 mm; set it, then clear
    // it again.
    await window.getByTestId('parts-list').getByText('Outline').click();
    const thickness = window.getByTestId('property-panel').getByLabel('Thickness');
    await expect(thickness).toHaveValue('');
    await expect(thickness).toHaveAttribute('placeholder', 'not set');
    await thickness.fill('1.2');
    await thickness.press('Enter');
    await expect(thickness).toHaveValue('1.2');
    await thickness.fill('');
    await thickness.press('Enter');
    await expect(thickness).toHaveValue('');
  });
});

test('drawing a fold line with nothing selected changes nothing, and says why', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    await window.getByTestId('tool-line').click();
    await window.getByTestId('draw-as-fold').click();
    // Wait for the mode to actually be on: clicking and drawing in the same
    // breath races React, and a draw that lands while the mode is still Cut
    // makes a part and fails the assertion for the wrong reason.
    await expect(window.getByTestId('draw-as-fold')).toHaveAttribute('aria-pressed', 'true');

    // Two clicks: a finished line, with nowhere to put it.
    await window.mouse.move(box!.x + 200, box!.y + 200);
    await window.mouse.down();
    await window.mouse.up();
    await window.mouse.move(box!.x + 300, box!.y + 300);
    await window.mouse.down();
    await window.mouse.up();

    // Refused rather than guessed at: a fold line on the wrong panel is
    // invisible until the leather is cut. The message and the counts share the
    // status bar — any notice used to replace the counts, which hid "0 parts"
    // at exactly the moment it was the point.
    await expect(window.getByTestId('tool-notice')).toContainText('Select a part');
    await expectPieces(window, '0');
    await expect(window.getByTestId('parts-list')).toContainText('No parts yet');

    // And said beside the pointer, where the maker is looking — the status bar
    // alone is 700 px away (F.1). The same sentence, from the same problem.
    const notice = window.getByTestId('canvas-notice');
    await expect(notice).toContainText('Select a part');
    // Beside it on whichever side has room: near the canvas's right edge it
    // turns back to the pointer's left rather than running off.
    const at = (await notice.boundingBox())!;
    const pointer = { x: box!.x + 300, y: box!.y + 300 };
    const gapX = Math.max(at.x - pointer.x, pointer.x - (at.x + at.width), 0);
    const gapY = Math.max(at.y - pointer.y, pointer.y - (at.y + at.height), 0);
    expect(gapX).toBeLessThan(40);
    expect(gapY).toBeLessThan(40);
  });
});

test('the canvas cursor follows the tool at once, without a pointer move (Q3)', async () => {
  // The cursor was read off the tool manager during render, before the effect
  // that switches the manager ran, so it was right only because something
  // else re-rendered straight after. It now comes from the tool the props
  // name; this holds the behaviour, not the race, which no test can force.
  await withApp(async (window) => {
    const canvas = window.getByTestId('editor-canvas');
    // The app opens on Rectangle, while the manager starts on Select.
    await expect(canvas).toHaveCSS('cursor', 'crosshair');

    await window.getByTestId('tool-select').click();
    await expect(window.getByTestId('tool-select')).toHaveClass(/active/);
    await expect(canvas).toHaveCSS('cursor', 'default');

    await window.getByTestId('tool-text').click();
    await expect(canvas).toHaveCSS('cursor', 'text');
  });
});

test('every two-point tool takes a drag or two clicks (F.1)', async () => {
  // Rectangle and Circle were drag-only and Line click-only, while the header
  // said "drag to draw" for all of them. Now each takes either gesture, and the
  // header says how the active tool is used.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const click = async (x: number, y: number): Promise<void> => {
      await window.mouse.move(box!.x + x, box!.y + y);
      await window.mouse.down();
      await window.mouse.up();
    };

    await window.getByTestId('tool-rectangle').click();
    await expect(window.getByTestId('tool-how-to')).toContainText('click two corners');
    await click(150, 150);
    await expectPieces(window, '0');
    await click(300, 260);
    await expectPieces(window, '1');

    await window.getByTestId('tool-circle').click();
    await expect(window.getByTestId('tool-how-to')).toContainText('then the rim');
    await click(500, 200);
    await click(540, 230);
    await expectPieces(window, '2');

    // A fold on the selected circle, dragged rather than clicked.
    await window.getByTestId('tool-line').click();
    await expect(window.getByTestId('tool-how-to')).toContainText('Drag end to end');
    await window.getByTestId('draw-as-fold').click();
    await expect(window.getByTestId('draw-as-fold')).toHaveAttribute('aria-pressed', 'true');
    await window.mouse.move(box!.x + 490, box!.y + 215);
    await window.mouse.down();
    await window.mouse.move(box!.x + 510, box!.y + 215, { steps: 4 });
    await window.mouse.up();
    await expectFeatures(window, '3');

    // Polyline and Arc keep their click-by-click model, and say so.
    await window.getByTestId('tool-polyline').click();
    await expect(window.getByTestId('tool-how-to')).toContainText('Click each point');
    await window.getByTestId('tool-arc').click();
    await expect(window.getByTestId('tool-how-to')).toContainText('Click the start of the arc');
    await window.getByTestId('tool-select').click();
    await expect(window.getByTestId('tool-how-to')).toContainText('adds or removes');
  });
});

test('a tool says how it is used, on hover and on focus (F.1)', async () => {
  // A real tooltip replaces the native title: delayed on hover so sweeping the
  // rail does not flicker, immediate on focus, and tied to the control.
  await withApp(async (window) => {
    const polyline = window.getByTestId('tool-polyline');
    await polyline.hover();
    const tip = window.getByRole('tooltip', { name: /Enter finishes/ });
    await expect(tip).toBeVisible();
    await expect(polyline).toHaveAccessibleDescription(/Enter finishes/);

    await window.mouse.move(600, 600);
    await expect(tip).toBeHidden();

    await polyline.focus();
    await expect(tip).toBeVisible();

    // A mouse click focuses the button too, but is not asking for help: once
    // the pointer leaves, nothing may linger (found in F.2).
    await window.getByTestId('tool-line').click();
    await window.mouse.move(600, 600);
    await expect(window.getByRole('tooltip', { name: /Drag end to end/ })).toHaveCount(0);
  });
});

test('places a rivet hole on the selected panel, named for what it is', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 160, box!.y + 160);
    await window.mouse.down();
    await window.mouse.move(box!.x + 460, box!.y + 340, { steps: 4 });
    await window.mouse.up();

    await window.getByTestId('tool-hardware').click();
    await window.mouse.move(box!.x + 300, box!.y + 250);
    await window.mouse.down();
    await window.mouse.up();

    await expectPieces(window, '1');
    await expect(window.getByTestId('parts-list')).toContainText('Rivet 4 mm');

    // A 4 mm punch makes a 4 mm hole, and the panel says so in the units the
    // punch is stamped in.
    await expect(window.getByTestId('property-panel').getByLabel('Diameter')).toHaveValue('4');
  });
});

test('a cut-out joins the selected part, and an open one is refused', async () => {
  // Slice 4.3a. Each mode has one fixed result and selection only chooses the
  // part (X4); a cut-out has to enclose something (S6).
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    // Outline mode is the default, and never reads the selection.
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 600, box!.y + 450, { steps: 5 });
    await window.mouse.up();
    await expectPieces(window, '1');

    // The outline is selected, so the cut-out knows which part it belongs to.
    await window.getByTestId('draw-as-cut-out').click();
    await expect(window.getByTestId('draw-as-cut-out')).toHaveAttribute('aria-pressed', 'true');
    await window.mouse.move(box!.x + 330, box!.y + 280);
    await window.mouse.down();
    await window.mouse.move(box!.x + 430, box!.y + 360, { steps: 5 });
    await window.mouse.up();

    // One part, two features: a hole belongs to the piece it is cut in.
    await expectPieces(window, '1');
    await expectFeatures(window, '2');
    await expect(window.getByTestId('parts-list')).toContainText('Cut-out');
    // On the material, so nothing to report.
    await expect(window.getByTestId('problems-panel')).toContainText('Nothing to fix');

    // An open run cannot be cut out of anything, and says so rather than
    // quietly becoming a marking line, which is what used to happen.
    await window.getByTestId('tool-line').click();
    await expect(window.getByTestId('draw-as-cut-out')).toHaveAttribute('aria-pressed', 'true');
    await window.mouse.move(box!.x + 300, box!.y + 420);
    await window.mouse.down();
    await window.mouse.up();
    await window.mouse.move(box!.x + 420, box!.y + 420);
    await window.mouse.down();
    await window.mouse.up();

    await expect(window.getByTestId('tool-notice')).toContainText('nothing to cut');
    await expectFeatures(window, '2');
  });
});

test('a refused outline keeps its points, and closing it is the correction', async () => {
  // X10, from the 4.3a review. A refusal that discards eleven clicks round a
  // gusset is a correct rule delivered as a punishment: the run stays live
  // until the user closes it or gives it up.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const click = async (x: number, y: number) => {
      await window.mouse.move(box!.x + x, box!.y + y);
      await window.mouse.down();
      await window.mouse.up();
    };

    await window.getByTestId('tool-polyline').click();
    await expect(window.getByTestId('draw-as-outline')).toHaveAttribute('aria-pressed', 'true');

    await click(250, 200);
    await click(500, 200);
    await click(500, 400);
    // Enter finishes the run — open, which an outline may not be (S6).
    await window.keyboard.press('Enter');

    await expect(window.getByTestId('tool-notice')).toContainText('nothing to cut');
    await expectPieces(window, '0');

    // The points are still there: clicking back on the first one closes the
    // run that was refused, rather than starting a new one.
    await click(250, 200);

    await expectPieces(window, '1');
    await expectFeatures(window, '1');
    // The notice element only exists while there is something to say.
    await expect(window.getByTestId('tool-notice')).toHaveCount(0);
    // A cut contour, which is what an outline is — not the marking line an
    // open run used to be quietly filed as. Headed in the maker's word (F.1).
    // The trail under its name ends with what it is (R-05).
    await expect(window.getByTestId('property-trail')).toHaveText(/› Outline$/);
  });
});

test('selecting a part heading makes it the target for a cut-out', async () => {
  // X4 plus §3.1: selection chooses *where*, and a part heading is a way to
  // say where without picking something inside it first.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 600, box!.y + 450, { steps: 5 });
    await window.mouse.up();

    // Drop the selection the way reopening a file would.
    await window.getByTestId('tool-select').click();
    await window.mouse.click(box!.x + 100, box!.y + 550);
    await expectNothingSelected(window);

    const heading = window.getByTestId('parts-list').locator('[data-testid^="part-heading-"]');
    await heading.first().click();
    await expect(heading.first()).toHaveAttribute('aria-selected', 'true');

    await window.getByTestId('tool-circle').click();
    await window.getByTestId('draw-as-cut-out').click();
    await window.mouse.move(box!.x + 400, box!.y + 320);
    await window.mouse.down();
    await window.mouse.move(box!.x + 450, box!.y + 320, { steps: 5 });
    await window.mouse.up();

    await expectPieces(window, '1');
    await expectFeatures(window, '2');
  });
});

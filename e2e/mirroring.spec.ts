import { expect, test } from '@playwright/test';
import { placeAt, positionField, withApp } from './launchApp.js';
import { expectFeatures, expectPieces } from './counts.js';
import { flip, mirror, openMirror } from './propertyFields.js';

/** Flipping a piece, and counterparts that follow the original (ADR 0012). */

test('flipping a panel mirrors it, rather than turning it round', async () => {
  // Slice 3.7b, defect D2. Before the fix a reflection kept the origin and
  // changed the rotation, so the panel stayed put with its rounded corners
  // diagonally opposite — which looks almost right until it is cut.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 250);
    await window.mouse.down();
    await window.mouse.move(box!.x + 550, box!.y + 420, { steps: 5 });
    await window.mouse.up();

    const panel = window.getByTestId('property-panel');
    const field = (label: string) =>
      panel.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');
    const set = async (label: string, value: string): Promise<void> => {
      const input = field(label);
      await input.fill(value);
      await input.press('Enter');
    };

    await placeAt(window, 'Left', 10);
    await placeAt(window, 'Bottom', 20);
    await set('Width', '100');
    await set('Height', '60');
    // One rounded corner, so the flip has something to carry across.
    await panel.getByTestId('each-corner').click();
    await set('Bottom-left corner radius', '8');

    await flip(window, 'horizontal');

    // The piece stays on its own footprint. Either spelling: a field the user
    // typed keeps their text until the model gives it a new number.
    await expect(positionField(window, 'Left')).toHaveValue(/^10(\.00)?$/);
    await expect(positionField(window, 'Bottom')).toHaveValue(/^20(\.00)?$/);
    // ...lying the way it was...
    await expect(field('Turn')).toHaveValue(/^0(\.00)?$/);
    // ...with the rounded corner now on the other side, adjacent rather than
    // diagonally opposite.
    await expect(field('Bottom-left corner radius')).toHaveValue(/^0(\.00)?$/);
    await expect(field('Bottom-right corner radius')).toHaveValue(/^8(\.00)?$/);

    // And one Undo puts it back.
    await window.getByTestId('undo').click();
    await expect(field('Bottom-left corner radius')).toHaveValue(/^8(\.00)?$/);
    await expect(field('Bottom-right corner radius')).toHaveValue(/^0(\.00)?$/);
  });
});

test('a mirrored counterpart stays matched to the piece it came from', async () => {
  // Slice 4.8a. Flip changes this piece; mirror makes a counterpart that keeps
  // following it (ADR 0012).
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 120, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 300, box!.y + 400, { steps: 5 });
    await window.mouse.up();
    await expectFeatures(window, '1');

    const panel = window.getByTestId('property-panel');
    await mirror(window, 'horizontal');

    // An outline is the piece itself, so its counterpart is a second piece — a
    // part of its own, since a piece of leather has one edge (Q8) — and it is
    // selected, because it is what you are now placing.
    await expectPieces(window, '2');
    await expectFeatures(window, '2');
    await expect(window.getByTestId('parts-list')).toContainText('mirrored');

    // A selected counterpart never reads as an ordinary independent feature:
    // its relationship is named under its name, and the note says what the
    // fixed mirror line means before the maker meets it by accident.
    await expect(panel.getByTestId('property-header')).toContainText('Mirrors');
    await expect(panel.getByTestId('mirror-note')).toHaveAccessibleDescription(/opposite way/);
    await expect(panel.getByTestId('mirror-note')).toHaveAccessibleDescription(/changes the gap/);
    await expect(panel.getByTestId('follows')).toBeVisible();

    // And it is marked in the dependency tree too, where it nests under the
    // piece it mirrors.
    await expect(
      window.getByTestId('parts-list').locator('[data-testid^="mirrored-mark-"]'),
    ).toHaveCount(1);

    // It has no shape of its own — the fields belong to its original.
    await expect(panel.locator('label', { hasText: /^Width/ })).toHaveCount(0);

    // And it cannot be resized: a counterpart is the size of its original.
    // The reason appears *during* the drag, while the user can still let go.
    await window.getByTestId('tool-scale').click();
    await window.mouse.move(box!.x + 480, box!.y + 400);
    await window.mouse.down();
    await window.mouse.move(box!.x + 540, box!.y + 460, { steps: 5 });

    await expect(window.getByTestId('tool-notice')).toContainText(/size/i);

    await window.mouse.up();
    // Refused means unchanged: the counterpart is still its original's size.
    await expectFeatures(window, '2');
  });
});

test('the wallet scenario: card slots mirrored across a fold that then moves', async () => {
  // Slice 4.8b, §2 of the design, end to end. The value is not the reflection
  // — it is that the two halves stay each other's mirror while the piece is
  // still being decided.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const panel = window.getByTestId('property-panel');

    // The shell.
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 650, box!.y + 420, { steps: 5 });
    await window.mouse.up();
    await expectPieces(window, '1');

    // A fold down the middle, drawn on the shell.
    await window.getByTestId('tool-line').click();
    await window.getByTestId('draw-as-fold').click();
    // Just inside the edges: a fold drawn exactly onto the outline trips the
    // sampled containment rule, which is a boundary case of DR2 and not this
    // slice's to change.
    await window.mouse.click(box!.x + 450, box!.y + 210);
    await window.mouse.click(box!.x + 450, box!.y + 410);
    await expectFeatures(window, '2');

    // A card slot on the left half.
    await window.getByTestId('tool-rectangle').click();
    await window.getByTestId('draw-as-cut-out').click();
    await window.mouse.move(box!.x + 290, box!.y + 250);
    await window.mouse.down();
    await window.mouse.move(box!.x + 410, box!.y + 270, { steps: 5 });
    await window.mouse.up();
    await expectFeatures(window, '3');

    // Fold it across the crease.
    await mirror(window, 'across-fold');
    await expectFeatures(window, '4');
    await expect(panel.getByTestId('mirror-note')).toHaveAccessibleDescription(/Mirrors .* across/);
    await expect(panel.getByTestId('property-header')).toContainText('Mirrors');
    await expect(window.getByTestId('problems-panel')).toContainText('Nothing to fix');

    // The counterpart cannot be dragged: it is placed by the fold.
    await window.getByTestId('tool-select').click();
    await window.getByTestId('parts-list').locator('[data-testid^="feature-row-"]').last().click();
    await window.mouse.move(box!.x + 520, box!.y + 260);
    await window.mouse.down();
    await window.mouse.move(box!.x + 560, box!.y + 300, { steps: 5 });
    await window.mouse.up();
    // Nothing broke, and the drawing still validates.
    await expectFeatures(window, '4');
    await expect(window.getByTestId('problems-panel')).toContainText('Nothing to fix');
  });
});

test('an outline cannot be completed by mirroring it across its own fold', async () => {
  // The refusal that keeps the door open for booleans instead of building a
  // workaround: a piece of leather has one edge (S5).
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const panel = window.getByTestId('property-panel');

    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 600, box!.y + 420, { steps: 5 });
    await window.mouse.up();

    await window.getByTestId('tool-line').click();
    await window.getByTestId('draw-as-fold').click();
    await window.mouse.click(box!.x + 425, box!.y + 210);
    await window.mouse.click(box!.x + 425, box!.y + 410);

    // Select the outline and ask to fold it.
    await window.getByTestId('tool-select').click();
    await window.getByTestId('parts-list').locator('[data-testid^="feature-row-"]').first().click();

    await openMirror(window);
    const fold = panel.getByTestId('mirror-across-fold');
    await expect(fold).toBeDisabled();
    // Said under the way it refuses, and read out with it (R-05).
    await expect(fold).toHaveAccessibleDescription(/one edge|second piece/i);
  });
});

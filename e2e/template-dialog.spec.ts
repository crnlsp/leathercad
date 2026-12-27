import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { drawAPanel, expectNoViolations, withApp } from './launchApp.js';
import { fromProjectMenu } from './projectMenu.js';
import { expectPieces } from './counts.js';

async function saveTemplate(window: Page): Promise<void> {
  await drawAPanel(window, { parts: '1' });
  await fromProjectMenu(window, 'save-template');
  await window.getByTestId('template-name').fill('My panel');
  await window.getByTestId('template-save').click();
  await expect(window.getByTestId('save-template-dialog')).toHaveCount(0);
  await fromProjectMenu(window, 'new-template');
  await window.getByTestId('template-mine:My panel').click();
}

for (const key of ['Enter', 'Delete']) {
  test(`${key} while reading template details keeps the template and picker open`, async () => {
    await withApp(async (window) => {
      await saveTemplate(window);
      const dialog = window.getByTestId('template-dialog');
      const details = dialog.locator('.template-detail-body');
      await details.focus();
      await details.press(key);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByTestId('template-mine:My panel')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(dialog.getByTestId('template-removed')).toHaveCount(0);
      await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(1);
      await expect(details).toBeFocused();
      await details.press('Escape');
      await expect(dialog).toHaveCount(0);
    });
  });
}

test('the list still opens with Enter and removes with Delete, with Undo available', async () => {
  await withApp(async (window) => {
    await saveTemplate(window);
    const dialog = window.getByTestId('template-dialog');
    const list = dialog.getByTestId('template-list');
    await list.focus();
    await list.press('Delete');
    await expect(dialog.getByTestId('template-mine:My panel')).toHaveCount(0);
    await dialog.getByTestId('template-undo').click();
    await dialog.getByTestId('template-mine:My panel').click();
    await list.focus();
    await list.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);
    await expectPieces(window, '1');
  });
});

test('the highlighted row padding selects and double-clicks open the template', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    const option = window.getByTestId('template-builtin:key-fob');
    const row = option.locator('..');
    await row.click({ position: { x: 1, y: 1 } });
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expectNoViolations(window, 'template picker with a row selected by its padding');
    await row.dblclick({ position: { x: 1, y: 1 } });
    await expect(window.getByTestId('template-dialog')).toHaveCount(0);
    await expect(window.getByTestId('project-name')).toHaveText('Key fob');
  });
});

test('pinning another row leaves the selection and project unchanged', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    const chosen = dialog.getByTestId('template-builtin:card-holder');
    await chosen.click();
    const pin = dialog.getByTestId('template-row-pin-builtin:key-fob');
    await pin.click();
    await expect(pin).toHaveClass(/active/);
    await expect(chosen).toHaveAttribute('aria-selected', 'true');
    await pin.dblclick();
    await expect(dialog).toBeVisible();
    await expect(chosen).toHaveAttribute('aria-selected', 'true');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(1);
    await expectNoViolations(window, 'template picker with an independent pin button');
  });
});

/** The open dialog answers with `path`, as if the maker chose it. */
async function choosing(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
  }, path);
}

test('a file that is not a project is refused at import, with the reason, and not listed', async () => {
  await withApp(async (window, app) => {
    const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'not-a-project.lcp');
    writeFileSync(file, 'hello');
    await choosing(app, file);
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    // No templates of the maker's yet: Show and Sort are there, quiet (X11).
    await expect(dialog.locator('.template-bar')).toHaveClass(/quiet/);
    await dialog.getByTestId('template-import').click();
    await expect(dialog.getByTestId('template-import-problem')).toHaveText(
      '“not-a-project” wasn’t added to your templates. This file can’t be opened: it isn’t a LeatherCAD project, or it is damaged.',
    );
    await expect(dialog.locator('[data-template^="mine:"]')).toHaveCount(0);
    await expectNoViolations(window, 'template picker refusing an import');
  });
});

test('an imported project is listed under its own name, chosen and in view', async () => {
  await withApp(async (window, app) => {
    await choosing(app, join(import.meta.dirname, '..', 'fixtures', 'projects', 'card-holder.lcp'));
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    await dialog.getByTestId('template-show-builtin').click();
    await dialog.getByTestId('template-import').click();
    const imported = dialog.getByTestId('template-mine:Card holder');
    await expect(imported).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByTestId('template-show-all')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('.template-bar')).not.toHaveClass(/quiet/);
    await dialog.getByTestId('template-use').click();
    await expect(window.getByTestId('project-name')).toHaveText('Card holder');
  });
});

test('a template’s description is edited beside its drawing, at the smallest window', async () => {
  await withApp(
    async (window) => {
      await saveTemplate(window);
      const dialog = window.getByTestId('template-dialog');
      await expect(dialog.getByTestId('template-edit')).toHaveText('Edit pattern');
      await dialog.getByTestId('template-edit-details').click();
      const drawing = dialog.locator('.template-detail-body .template-preview');
      const form = dialog.locator('.template-words');
      await expect(drawing).toBeInViewport({ ratio: 1 });
      await expect(dialog.getByTestId('template-words-save')).toBeInViewport();
      const [a, b] = [(await drawing.boundingBox())!, (await form.boundingBox())!];
      expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
      expect(b.y).toBeLessThan(a.y + a.height);
      await expectNoViolations(window, 'template picker editing a description');
    },
    { size: [860, 600] },
  );
});

for (const unit of ['mm', 'in'] as const) {
  test(`the belt’s two steps to another size are read without scrolling at 860 × 600, in ${unit} (9.31)`, async () => {
    const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
    mkdirSync(join(config, 'leathercad'));
    writeFileSync(
      join(config, 'leathercad', 'preferences.json'),
      JSON.stringify({ version: 2, lengthUnit: unit }),
    );
    await withApp(
      async (window) => {
        await fromProjectMenu(window, 'new-template');
        const dialog = window.getByTestId('template-dialog');
        await dialog.getByTestId('template-builtin:belt').click();
        const note = dialog.locator('.template-detail-body .template-note').first();
        await expect(note).toContainText(unit === 'mm' ? '950 mm' : '37.402 in');
        await expect(note).toContainText('Hole line and Middle hole');
        await expect(note).toBeInViewport({ ratio: 1 });
      },
      { size: [860, 600], env: { XDG_CONFIG_HOME: config } },
    );
  });
}

test('details too long for the smallest window scroll by keyboard, keeping the choice', async () => {
  await withApp(
    async (window) => {
      await saveTemplate(window);
      const dialog = window.getByTestId('template-dialog');
      await dialog.getByTestId('template-edit-details').click();
      await dialog.getByTestId('template-description').fill('A long description. '.repeat(60));
      await dialog.getByTestId('template-words-save').click();
      await expect(dialog.getByTestId('template-description')).toHaveCount(0);

      const details = dialog.locator('.template-detail-body');
      const scrolled = () => details.evaluate((element) => element.scrollTop);
      await details.focus();
      for (const key of ['ArrowDown', 'End']) {
        await details.press(key);
        await expect.poll(scrolled).toBeGreaterThan(0);
      }
      await details.press('Home');
      await expect.poll(scrolled).toBe(0);
      await expect(dialog.getByTestId('template-mine:My panel')).toHaveAttribute(
        'aria-selected',
        'true',
      );
    },
    { size: [860, 600] },
  );
});

test('Save as template says so in the status bar, and offers the project as Untitled (QA10, U12)', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    // A second project: its tab reads Untitled 2, and the number is not offered.
    await window.keyboard.press('ControlOrMeta+N');
    await drawAPanel(window, { parts: '1' });
    await fromProjectMenu(window, 'save-template');
    await expect(window.getByTestId('template-name')).toHaveValue('Untitled');
    // Selected text is the theme's accent, not the system's blue (U.35).
    const selection = await window.getByTestId('template-name').evaluate((field) => {
      const styles = getComputedStyle(field, '::selection');
      return [styles.backgroundColor, styles.color];
    });
    expect(selection).toEqual(['rgb(201, 162, 39)', 'rgb(29, 33, 38)']);
    await window.getByTestId('template-save').click();
    await expect(window.getByTestId('save-template-dialog')).toHaveCount(0);
    await expect(window.getByTestId('written-note')).toHaveText(
      'Saved as a template. Find it under All templates › Mine',
    );
  });
});

for (const size of [
  [860, 600],
  [1440, 900],
] as const) {
  test(`Insert pieces shows its checklist without scrolling at ${size[0]} × ${size[1]} (QA10, U13)`, async () => {
    await withApp(
      async (window) => {
        await window.keyboard.press('ControlOrMeta+N');
        await fromProjectMenu(window, 'insert-pieces');
        const dialog = window.getByTestId('template-dialog');
        await dialog.getByTestId('template-builtin:card-holder').click();
        const boxes = dialog.getByTestId('template-pieces').getByRole('checkbox');
        expect(await boxes.count()).toBeGreaterThan(1);
        await expect(boxes.first()).toBeInViewport({ ratio: 1 });
        await expect(boxes.last()).toBeInViewport({ ratio: 1 });
        // The description is read without scrolling, and the two actions are
        // named on their buttons (U.35).
        await expect(dialog.locator('.template-detail-body .template-note').first()).toBeInViewport(
          {
            ratio: 1,
          },
        );
        await expect(dialog.getByTestId('template-pin')).toHaveText('Pin');
        await expect(dialog.getByTestId('template-export')).toHaveText('Export…');
        await expectNoViolations(window, 'template picker choosing pieces to insert');
      },
      { size: [size[0], size[1]] },
    );
  });
}

test('a search finds a pinned template though the pinned are folded away', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    await dialog.getByTestId('template-builtin:belt').click();
    await dialog.getByTestId('template-pin').click();
    await dialog.getByTestId('template-fold-pinned').click();
    await expect(dialog.getByTestId('template-builtin:belt')).toHaveCount(0);
    await dialog.getByTestId('template-search').fill('belt');
    await expect(dialog.getByTestId('template-builtin:belt')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expectNoViolations(window, 'a pinned template found by a search');
    // The fold is the maker's, and is back as they left it.
    await dialog.getByTestId('template-search').fill('');
    await expect(dialog.getByTestId('template-builtin:belt')).toHaveCount(0);
    await dialog.getByTestId('template-search').fill('belt');
    await dialog.getByTestId('template-search').press('Enter');
    await expect(window.getByTestId('project-name')).toHaveText('Belt');
  });
});

test('a description half typed is there again after looking at another template', async () => {
  await withApp(async (window) => {
    await saveTemplate(window);
    const dialog = window.getByTestId('template-dialog');
    const mine = dialog.getByTestId('template-mine:My panel');
    await dialog.getByTestId('template-edit-details').click();
    await expect(dialog.getByTestId('template-description')).toBeFocused();
    await dialog.getByTestId('template-description').fill('Three pockets');
    await dialog.getByTestId('template-builtin:belt').click();
    await expect(dialog.getByTestId('template-description')).toHaveCount(0);
    // Come back to by the keys, it does not take them from the list.
    await dialog.getByTestId('template-search').fill('My panel');
    await expect(dialog.getByTestId('template-description')).toHaveValue('Three pockets');
    await expect(dialog.getByTestId('template-search')).toBeFocused();
    await dialog.getByTestId('template-words-save').click();
    await expect(dialog.getByTestId('template-detail')).toContainText('Three pockets');

    // Cancelled, it is gone.
    await dialog.getByTestId('template-edit-details').click();
    await dialog.getByTestId('template-description').fill('Four');
    await dialog.getByTestId('template-words-discard').click();
    await dialog.getByTestId('template-search').fill('');
    await dialog.getByTestId('template-builtin:belt').click();
    await mine.click();
    await expect(dialog.getByTestId('template-description')).toHaveCount(0);
    await expect(dialog.getByTestId('template-detail')).toContainText('Three pockets');
  });
});

test('a duplicate is the one chosen, whatever the list showed', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    const dialog = window.getByTestId('template-dialog');
    await dialog.getByTestId('template-show-builtin').click();
    await dialog.getByTestId('template-builtin:key-fob').click();
    await dialog.getByTestId('template-duplicate').click();
    await expect(dialog.getByTestId('template-mine:Key fob copy')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(dialog.getByRole('region', { name: 'Key fob copy' })).toBeFocused();
    await expect(dialog.getByTestId('template-search')).toHaveValue('');
    await expect(dialog.getByTestId('template-show-all')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('a template removed and brought back leaves the focus on the list', async () => {
  await withApp(async (window) => {
    await saveTemplate(window);
    const dialog = window.getByTestId('template-dialog');
    const list = dialog.getByTestId('template-list');
    await dialog.getByTestId('template-delete').focus();
    await window.keyboard.press('Enter');
    await expect(dialog.getByTestId('template-removed')).toBeVisible();
    await expect(list).toBeFocused();
    await dialog.getByTestId('template-undo').focus();
    await window.keyboard.press('Enter');
    await expect(dialog.getByTestId('template-mine:My panel')).toBeVisible();
    await expect(list).toBeFocused();
  });
});

test('the focused list is ringed whole, not cut by the box it scrolls in', async () => {
  await withApp(async (window) => {
    await fromProjectMenu(window, 'new-template');
    await window.getByTestId('template-search').press('Tab');
    await expect(window.getByTestId('template-list')).toBeFocused();
    const box = window.locator('.template-lists');
    await expect(box).toHaveCSS('outline-style', 'solid');
    await expect(box).toHaveCSS('outline-offset', '1px');
  });
});

test('template details the disk will not give up are not written over, and are there at the next start', async () => {
  const config = mkdtempSync(join(tmpdir(), 'leathercad-e2e-'));
  const folder = join(config, 'leathercad', 'templates');
  mkdirSync(folder, { recursive: true });
  copyFileSync(
    join(import.meta.dirname, '..', 'fixtures', 'projects', 'card-holder.lcp'),
    join(folder, 'Mine.lcp'),
  );
  const details = join(folder, 'templates.json');
  const stored = JSON.stringify({ 'mine:Mine': { description: 'Two layers, 1.2 mm', tags: [] } });
  writeFileSync(details, stored);
  const env = { XDG_CONFIG_HOME: config };
  const refusal = { file: 'templates.json', code: 'EBUSY', times: 1e6 } as const;
  await withApp(
    async (window) => {
      await fromProjectMenu(window, 'new-template');
      const dialog = window.getByTestId('template-dialog');
      await dialog.getByTestId('template-row-pin-mine:Mine').click();
      await expect(dialog.getByTestId('template-import-problem')).toContainText(
        'The template couldn’t be changed: EBUSY',
      );
      await window.screenshot({ path: test.info().outputPath('template-unkept.png') });
      await dialog.getByTestId('template-mine:Mine').click();
      // A project is made from it all the same.
      await dialog.getByTestId('template-use').click();
      await expect(dialog).toHaveCount(0);
      await expect(window.getByTestId('project-name')).toHaveText('Card holder');
    },
    {
      env,
      refuse: [
        { call: 'readFileSync', ...refusal },
        { call: 'readFile', ...refusal },
      ],
    },
  );
  expect(readFileSync(details, 'utf8')).toBe(stored);
  await withApp(
    async (window) => {
      await fromProjectMenu(window, 'new-template');
      const dialog = window.getByTestId('template-dialog');
      await dialog.getByTestId('template-row-pin-mine:Mine').click();
      await dialog.getByTestId('template-mine:Mine').click();
      await expect(dialog).toContainText('Two layers, 1.2 mm');
      await expect.poll(() => readFileSync(details, 'utf8')).toContain('"pinned": true');
    },
    { env },
  );
  expect(readFileSync(details, 'utf8')).toContain('Two layers, 1.2 mm');
});

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { RESOURCE_LIMITS } from '../packages/core/src/index.js';
import {
  DocumentStore,
  acceptWarning,
  addHardwareHole,
  addPart,
  addStitchHoles,
  addStitchLine,
  emptyDocument,
  rectShape,
  rectanglePart,
} from '../packages/document/src/index.js';
import { saveProject } from '../packages/persist/src/index.js';
import { closeApp } from './closeApp.js';
import { drawAPanel, freshStateHome, recoveryDir, openApp } from './launchApp.js';
import { fromProjectMenu, renameProject } from './projectMenu.js';
import { expectPieces } from './counts.js';

test('an excessive project is refused and the unsaved project and its undo history stay (PERF-012)', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'lc-resource-'));
  const file = join(directory, 'large.lcp');
  const project = {
    ...emptyDocument('large').project,
    parts: [
      rectanglePart('part', 'outline', 'Large panel', rectShape({ x: 0, y: 0 }, 100_000, 100_000)),
    ],
  };
  writeFileSync(
    file,
    saveProject(project, {
      applicationVersion: '1.5.0',
      now: () => new Date('2026-01-01T00:00:00Z'),
    }),
  );
  const { app, window } = await openApp();
  const errors: string[] = [];
  window.on('pageerror', (error) => errors.push(error.message));
  try {
    await drawAPanel(window, { parts: '1' });
    await renameProject(window, 'Keep my work');
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, file);
    await fromProjectMenu(window, 'open');
    await expect(window.getByTestId('unopened')).toContainText('Too many sheets');
    await window.keyboard.press('Escape');
    await expectPieces(window, '1');
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(1);
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await expect(window.getByTestId('undo')).toBeEnabled();
    await window.screenshot({ path: test.info().outputPath('resource-refusal.png') });
    await window.getByTestId('undo').click();
    await expect(window.getByTestId('tab-strip').getByRole('tab')).not.toContainText(
      'Keep my work',
    );
    expect(errors).toEqual([]);
  } finally {
    await closeApp(app);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an excessive size edit leaves the last accepted size and undo intact (PERF-012)', async () => {
  const { app, window } = await openApp();
  const errors: string[] = [];
  window.on('pageerror', (error) => errors.push(error.message));
  try {
    await drawAPanel(window, { parts: '1' });
    const height = window.getByTestId('property-panel').getByLabel('Height');
    await height.fill('1000');
    await height.press('Enter');
    const width = window.getByTestId('property-panel').getByLabel('Width');
    const original = await width.inputValue();
    await width.fill('100000');
    await width.press('Enter');
    await expect(window.getByTestId('file-error')).toContainText('Too many sheets');
    await width.press('Escape');
    await expect(width).toHaveValue(original);
    await expectPieces(window, '1');
    await window.getByTestId('undo').click();
    await expect(height).not.toHaveValue('1000');
    await window.getByTestId('undo').click();
    await expectPieces(window, '0');
    expect(errors).toEqual([]);
  } finally {
    await closeApp(app);
  }
});

test('a refused recovery keeps its offer and the only copy on disk (PERF-012)', async () => {
  const state = freshStateHome();
  mkdirSync(recoveryDir(state), { recursive: true });
  const file = join(recoveryDir(state), '999999-1.lcp');
  const project = {
    ...emptyDocument('large').project,
    parts: [
      rectanglePart('part', 'outline', 'Large panel', rectShape({ x: 0, y: 0 }, 100_000, 100_000)),
    ],
  };
  writeFileSync(
    file,
    saveProject(project, {
      applicationVersion: '1.5.0',
      now: () => new Date('2026-01-01T00:00:00Z'),
    }),
  );
  const { app, window } = await openApp({ state });
  try {
    const dialog = window.getByTestId('recovery-dialog');
    await expect(dialog).toBeVisible();
    // Asked while it can be recovered: what *Not now* does then.
    await expect(dialog).toContainText('the saved copy is deleted when you quit');
    await dialog.getByTestId('recovery-recover').click();
    await expect(dialog.getByRole('alert')).toContainText('Too many sheets');
    // And once it cannot, the copy is no longer said to go (Q55).
    await expect(dialog).toContainText('The saved copy stays');
    await expect(dialog).not.toContainText('deleted');
    expect(existsSync(file)).toBe(true);
    await dialog.getByTestId('recovery-decline').click();
    await expect(dialog).toHaveCount(0);
    await closeApp(app);
    expect(existsSync(file)).toBe(true);
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('a resource-limited recovery file stays available after dismissing it (PERF-012)', async () => {
  const state = freshStateHome();
  mkdirSync(recoveryDir(state), { recursive: true });
  const file = join(recoveryDir(state), '999999-1.lcp');
  const bytes = saveProject(emptyDocument('large').project, {
    applicationVersion: '1.5.0',
    now: () => new Date('2026-01-01T00:00:00Z'),
  });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i <= bytes.length - 46; i++) {
    if (view.getUint32(i, true) === 0x02014b50) {
      view.setUint32(i + 24, 64 * 1024 * 1024, true);
      break;
    }
  }
  writeFileSync(file, bytes);
  const { app, window } = await openApp({ state });
  try {
    const dialog = window.getByTestId('recovery-dialog');
    await expect(dialog.getByRole('alert')).toContainText('Too many');
    await expect(dialog).toContainText(/^LeatherCAD did not close properlyUnsaved work was saved/);
    await expect(dialog).toContainText('The saved copy stays');
    await expect(dialog.getByTestId('recovery-recover')).toBeDisabled();
    await expect(dialog.getByTestId('recovery-decline')).toBeFocused();
    await dialog.getByTestId('recovery-decline').click();
    await expect(dialog).toHaveCount(0);
    await closeApp(app);
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.corrupt`)).toBe(false);
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

const saving = { applicationVersion: '1.8.0', now: () => new Date('2026-01-01T00:00:00Z') };

test('a project its file cannot hold is not saved over the one that opens, and the maker is told (9.16)', async () => {
  const state = freshStateHome();
  const file = join(state, 'Full.lcp');
  // As full as a file may be, of what an older version let warnings store.
  const values = (value: unknown): number =>
    typeof value === 'object' && value !== null
      ? Object.values(value).reduce((total: number, inner) => total + values(inner), 1)
      : 1;
  const filled = (zeros: number) => ({
    ...emptyDocument('full').project,
    name: 'Full',
    acceptedWarnings: [
      { problemKey: 'GONE:hole', cause: Array.from({ length: zeros }, (): number => 0) },
    ],
  });
  const project = filled(RESOURCE_LIMITS.nodes - values(filled(0)));
  writeFileSync(file, saveProject(project, saving));
  const before = readFileSync(file);
  const { app, window } = await openApp({
    args: [file],
    state,
    env: { LEATHERCAD_RECOVERY_INTERVAL_MS: '250' },
  });
  try {
    await drawAPanel(window, { parts: '1' });
    const said = window.getByTestId('file-error');
    await expect(said).toContainText('No recovery copy can be made');
    await window.screenshot({ path: test.info().outputPath('no-recovery-copy.png') });
    await window.keyboard.press('ControlOrMeta+s');
    await expect(said).toContainText('This project wasn’t saved');
    await expect(said).toContainText('values in a project document');
    await window.screenshot({ path: test.info().outputPath('not-saved.png') });
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    expect(readFileSync(file).equals(before)).toBe(true);
    await expectPieces(window, '1');

    // The panel undone, the project is as its file has it, and is worked on.
    await window.getByTestId('undo').click();
    await expectPieces(window, '0');
    const copies = recoveryDir(state);
    expect(existsSync(copies) ? readdirSync(copies) : []).toEqual([]);
  } finally {
    await closeApp(app);
    rmSync(state, { recursive: true, force: true });
  }
});

test('one accepted warning too many is not accepted, and the maker is told what to do (9.16)', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'lc-accepted-'));
  const file = join(directory, 'Accepted.lcp');
  const store = new DocumentStore(emptyDocument('accepted', 'Accepted'));
  store.dispatch(
    addPart(rectanglePart('panel', 'outline', 'Panel', rectShape({ x: 0, y: 0 }, 105, 70))),
  );
  store.dispatch(addStitchLine('panel', 'stitch', 'outline', 1));
  store.dispatch(addStitchHoles('panel', 'holes', 'stitch', { pitchMm: 3.85 }));
  store.dispatch(addHardwareHole('panel', 'rivet', { x: 102, y: 35 }, 2));
  store.dispatch(acceptWarning('HOLE_TOO_CLOSE_TO_EDGE:holes'));
  const { project } = store.getState().document;
  const note = 'x'.repeat(RESOURCE_LIMITS.acceptedSize - 1000);
  const acceptedWarnings = project.acceptedWarnings!.map((entry) => ({ ...entry, note }));
  writeFileSync(file, saveProject({ ...project, acceptedWarnings }, saving));
  const { app, window } = await openApp({ args: [file], size: [1440, 1000] });
  try {
    await window.getByTestId('feature-row-rivet').click();
    const problems = window.getByTestId('feature-problems');
    await problems.getByTestId('problem-accept').click();
    await expect(window.getByTestId('file-error')).toContainText('Not accepted');
    await expect(problems.getByTestId('problem-accept')).toBeVisible();
    await expect(window.getByTestId('undo')).toBeDisabled();
    await window.screenshot({ path: test.info().outputPath('not-accepted.png') });

    // Room made, as the words say, it is.
    await window.getByTestId('feature-row-holes').click();
    await problems.getByTestId('problem-unaccept').click();
    await expect(window.getByTestId('file-error')).toHaveCount(0);
    await window.getByTestId('feature-row-rivet').click();
    await problems.getByTestId('problem-accept').click();
    await expect(problems.getByTestId('problem-unaccept')).toBeVisible();
  } finally {
    await closeApp(app);
    rmSync(directory, { recursive: true, force: true });
  }
});

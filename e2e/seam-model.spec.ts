import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

import {
  addPart,
  addFeature,
  addSeam,
  addStitchHoles,
  addDrawnStitchLine,
  emptyDocument,
  rectShape,
  shapePart,
} from '../packages/document/src/index.js';
import { loadProject, saveProject } from '../packages/persist/src/index.js';
import { PathOps, Shapes } from '../packages/geometry/src/index.js';
import { closeApp } from './closeApp.js';
import { expectNoViolations, openApp } from './launchApp.js';
import { expectFeatures } from './counts.js';
import { openSelect } from './select.js';

test('a loaded seam is listed before deleting its holes, removed on consent and restored by undo (9.6a)', async () => {
  let document = emptyDocument('seam-project', 'Sewn panel');
  document = addPart(
    shapePart('panel', 'outline', 'Panel', rectShape({ x: 0, y: 0 }, 100, 60)),
  ).apply(document);
  document = addDrawnStitchLine('panel', 'line', {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 3, y: 57 },
        { x: 3, y: 3 },
        { x: 97, y: 3 },
        { x: 97, y: 57 },
      ],
      false,
    ),
  }).apply(document);
  document = addStitchHoles('panel', 'holes', 'line').apply(document);
  document = addSeam({
    id: 'seam',
    a: { holeSetId: 'holes', stretch: { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } },
    b: { holeSetId: 'holes', stretch: { kind: 'from', anchor: 'end', toward: 'previous' } },
  }).apply(document);
  document = addFeature('panel', {
    id: 'closed-line',
    name: 'Closed stitching',
    kind: 'stitch-line',
    visible: true,
    locked: false,
    source: { kind: 'path', path: Shapes.rect({ x: 20, y: 20 }, 20, 10) },
  }).apply(document);
  const path = join(mkdtempSync(join(tmpdir(), 'leathercad-seam-')), 'Sewn panel.lcp');
  writeFileSync(
    path,
    saveProject(document.project, {
      applicationVersion: '1.7.0',
      now: () => new Date('2026-11-10T00:00:00Z'),
    }),
  );
  const { app, window } = await openApp({ args: [path] });
  try {
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, path);
    await expectFeatures(window, '4');
    await window.getByTestId('parts-list').getByText('Stitch holes', { exact: true }).click();
    const sources = await openSelect(window.getByTestId('follows'));
    await expect(sources.locator('[data-value="closed-line"]')).toHaveCount(0);
    await window.keyboard.press('Escape');
    await window.getByTestId('delete-feature').click();
    const dialog = window.getByTestId('delete-dialog');
    await expect(dialog).toContainText('Seams');
    await expect(dialog).toContainText('Panel · Panel will be deleted');
    await expectNoViolations(window, 'delete a seam with its holes');
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window === undefined) throw new Error('The app window is missing');
      return (await window.webContents.capturePage()).toPNG().toString('base64');
    });
    const screenshot = test.info().outputPath('seam-delete.png');
    writeFileSync(screenshot, Buffer.from(png, 'base64'));
    await test.info().attach('seam-delete', { path: screenshot, contentType: 'image/png' });
    await dialog.getByTestId('delete-cancel').click();
    await expectFeatures(window, '4');
    await window.getByTestId('delete-feature').click();
    await dialog.getByTestId('delete-all').click();
    await expectFeatures(window, '3');
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect(loadProject(readFileSync(path)).project.seams).toEqual([]);
    await window.getByTestId('undo').click();
    await expectFeatures(window, '4');
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect(loadProject(readFileSync(path)).project.seams).toEqual(document.project.seams);
  } finally {
    await closeApp(app);
  }
});

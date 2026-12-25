import { createHash } from 'node:crypto';

import {
  addHardwareHole,
  addHoleRow,
  addMarkingLine,
  addFoldLine,
  emptyDocument,
  addPart,
  mirrorAcrossFold,
  rectShape,
  setFastener,
  shapePart,
  type Command,
} from '@leathercad/document';
import { evaluate, type Project } from '@leathercad/domain';
import {
  EXPORT_PRESETS,
  buildExportScene,
  exportDxf,
  exportPdf,
  exportSvg,
  pageSetupFor,
  planSheets,
} from '@leathercad/export';
import { PathOps } from '@leathercad/geometry';
import { loadProject, saveProject } from '@leathercad/persist';
import { buildDisplayList } from '@leathercad/render';
import { describe, expect, it } from 'vitest';

/**
 * What a hole's hardware changes and what it does not (9.3a, D5): it is on the
 * board, and a cutter never sees it. Lives in the app because it is the one
 * place that may import the commands, the board and the exports together.
 */

const now = () => new Date('2026-12-25T00:00:00.000Z');
const line = (x1: number, y1: number, x2: number, y2: number) =>
  ({
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
      ],
      false,
    ),
  }) as const;

const after = (project: Project, ...commands: Command[]): Project =>
  commands.reduce((document, next) => next.apply(document), { project }).project;

const plain = after(
  emptyDocument('p', 'Clasp').project,
  addPart(shapePart('flap', 'cut', 'Flap', rectShape({ x: 0, y: 0 }, 100, 60))),
  addFoldLine('flap', 'fold', line(50, 0, 50, 60)),
  // Its cap would hang 3 mm over the edge: the page is no larger for it.
  addHardwareHole('flap', 'snap', { x: 4, y: 30 }, 2),
  mirrorAcrossFold(['snap'], ['pair'], 'fold'),
  addMarkingLine('flap', 'mark', line(10, 10, 90, 10)),
  addHoleRow('flap', 'row', 'mark'),
);
const said = after(
  plain,
  setFastener('snap', { name: 'Line 24 snap', widthMm: 14.3 }),
  setFastener('row', { name: 'Concho', widthMm: 60 }),
);

/** Every file the project can become, by a digest of its bytes: quick to compare, and to fail. */
async function filesOf(project: Project): Promise<Record<string, string>> {
  const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
  const resolved = evaluate(project);
  const files: Record<string, string> = {};
  const whole = buildExportScene(resolved, project.name);
  const pdf = await exportPdf(planSheets(whole, pageSetupFor(project.settings)), {
    now,
    applicationVersion: 'test',
  });
  files['pdf'] = digest(pdf.bytes);
  // Not the stitch guide: this flap has no stitching to guide.
  for (const intent of ['template-print', 'laser-cut'] as const) {
    const scene = buildExportScene(resolved, project.name, EXPORT_PRESETS[intent]);
    files[`${intent}.svg`] = digest(exportSvg(scene).text);
    files[`${intent}.dxf`] = digest(exportDxf(scene).text);
  }
  return files;
}

const board = (project: Project) => buildDisplayList(evaluate(project), { pxPerMm: 4 }).items;

describe('a hole’s hardware (9.3a)', () => {
  it('the cap is on screen and in no export', async () => {
    // Two snaps' and four conchos'.
    expect(board(said).length - board(plain).length).toBe(2 + 4);

    const without = await filesOf(plain);
    expect(Object.keys(without)).toHaveLength(5);
    expect(await filesOf(said)).toEqual(without);
  });

  it('reopens the same, and draws the same', () => {
    const options = { applicationVersion: 'test', now };
    const saved = saveProject(said, options);
    const { project } = loadProject(saved);
    expect(project).toEqual(said);
    expect(saveProject(project, options)).toEqual(saved);
    expect(board(project)).toEqual(board(said));
  });
});

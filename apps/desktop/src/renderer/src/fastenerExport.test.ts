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
  setCountedElsewhere,
  setFastener,
  setFoldHardware,
  shapePart,
  type Command,
} from '@leathercad/document';
import {
  evaluate,
  findFeature,
  type Fastener,
  type Feature,
  type HardwareHole,
  type Project,
} from '@leathercad/domain';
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
import { loadProject, saveProject, UnsavableProjectError } from '@leathercad/persist';
import { buildDisplayList } from '@leathercad/render';
import fc from 'fast-check';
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

  it('counted with another hole, it is drawn, printed and cut as it was (9.38)', async () => {
    const ticked = after(said, setCountedElsewhere('snap', true));
    expect(ticked).not.toEqual(said);
    expect(board(ticked)).toEqual(board(said));
    expect(await filesOf(ticked)).toEqual(await filesOf(said));
  });

  it('a fold that goes round a ring is drawn, printed and cut as it was (9.39)', async () => {
    // Too wide for it, so there is a warning as well.
    const ring = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };
    const round = after(said, setFoldHardware('fold', ring));
    expect(round).not.toEqual(said);
    expect(board(round)).toEqual(board(said));
    expect(await filesOf(round)).toEqual(await filesOf(said));
  });

  // Format 21 cannot be tightened once shipped: what opens must be editable.
  it('a file may say just what the command takes, and every bit of it can then be edited', () => {
    const nameArb = fc.oneof(
      fc.constantFrom(
        '',
        ' ',
        '\t\n',
        '\u0007',
        '\u202e\u2066',
        ' \u0000 ',
        'Line\u0007 24',
        ' x ',
      ),
      fc.string({ maxLength: 6 }),
    );
    // Written to six decimals, so taken from those.
    const widthArb = fc.oneof(
      fc.constantFrom(-1, 0, 0.000_01, 0.000_049, 0.000_05, 1.000_04, 3.999_96, 4, 14.3),
      fc.constantFrom(100_000, 100_000.000_01, 100_001, 1e300),
      fc.integer({ min: -100, max: 20_000_000 }).map((n) => n / 1e6),
    );
    const taken = (fastener: Fastener): boolean => {
      try {
        setFastener('snap', fastener);
        return true;
      } catch (error) {
        if (error instanceof RangeError) return false;
        throw error;
      }
    };
    fc.assert(
      fc.property(nameArb, widthArb, (name, widthMm) => {
        const fastener = { name, widthMm };
        const project = {
          ...plain,
          parts: plain.parts.map((part) => ({
            ...part,
            features: part.features.map((f) =>
              f.id === 'snap' ? ({ ...f, fastener } as Feature) : f,
            ),
          })),
        };
        // Save checks a file as opening it does (`persist`'s own test holds the two together).
        const save = () => saveProject(project, { applicationVersion: 'test', now });
        if (!taken(fastener)) {
          expect(save).toThrow(UnsavableProjectError);
          return;
        }
        const opened = loadProject(save()).project;
        // As Properties edits it: one field changed, the other as the file has it.
        const read = (p: Project) => (findFeature(p, 'snap')!.feature as HardwareHole).fastener!;
        const stored = read(opened);
        expect(read(after(opened, setFastener('snap', { ...stored, name: 'Concho' }))).name).toBe(
          'Concho',
        );
        expect(read(after(opened, setFastener('snap', { ...stored, widthMm: 20 }))).widthMm).toBe(
          20,
        );
      }),
      { numRuns: 400 },
    );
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

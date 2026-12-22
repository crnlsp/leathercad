import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { layoutSheets, sheetsPages } from '@leathercad/export';
import { loadProject } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { sheetAlone } from './paintSheets.js';
import { sheetPlanFor } from './sheets.js';
import { sheetsWords } from './sheetWords.js';

const read = (path: string) =>
  loadProject(
    new Uint8Array(readFileSync(resolve(import.meta.dirname, '../../../../../fixtures', path))),
  ).project;
const i18n = createI18n('en');

const now = new Date(2026, 11, 22);

describe('one sheet alone, as Print draws it (U.29)', () => {
  it.each(['projects/print-test.lcp', 'perf/strap-5800.lcp'])(
    'is item for item the page the Sheets view draws of that sheet: %s',
    (path) => {
      const plan = sheetPlanFor(read(path));
      const layout = layoutSheets(plan);
      const all = sheetsPages(plan, layout, { now, words: sheetsWords(i18n) });
      expect(plan.sheets.length).toBeGreaterThan(1);
      layout.frames.forEach((frame, at) => {
        const { page, paperMm } = sheetAlone(plan, frame.index + 1, { now, i18n });
        expect(page).toEqual(all[at]);
        expect(paperMm).toEqual({
          minX: frame.origin.x,
          minY: frame.origin.y,
          maxX: frame.origin.x + frame.widthMm,
          maxY: frame.origin.y + frame.heightMm,
        });
      });
    },
  );

  it('refuses a sheet the plan does not have, naming it', () => {
    const plan = sheetPlanFor(read('projects/print-test.lcp'));
    expect(() => sheetAlone(plan, 0, { now, i18n })).toThrow(RangeError);
    expect(() => sheetAlone(plan, 4, { now, i18n })).toThrow(/sheet 4/);
  });
});

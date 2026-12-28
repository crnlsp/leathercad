import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { fitWorkRow, type WorkRowFit, type WorkRowWidths } from './workRow.js';

/**
 * Row 3 on a narrow window (MS.7): "? all keys" goes first, and only then do
 * the Draw as choices become the select — the spec's order, at every width and
 * in every language.
 */

const EVERYTHING: WorkRowFit = { allKeys: true, choices: 'chips' };

/** Widths near English's at 1024 px. */
const ENGLISH: WorkRowWidths = {
  frame: 42,
  drawAs: 60,
  choices: 640,
  allKeys: 64,
};

describe('fitWorkRow', () => {
  it('shows everything when the row has room for it, the edge itself included', () => {
    expect(fitWorkRow(ENGLISH, 806)).toEqual(EVERYTHING);
    expect(fitWorkRow(ENGLISH, 5000)).toEqual(EVERYTHING);
  });

  it('gives way one step at a time at each boundary', () => {
    expect(fitWorkRow(ENGLISH, 805)).toEqual({ allKeys: false, choices: 'chips' });
    expect(fitWorkRow(ENGLISH, 742)).toEqual({ allKeys: false, choices: 'chips' });
    expect(fitWorkRow(ENGLISH, 741)).toEqual({ allKeys: false, choices: 'select' });
  });

  const width = fc.integer({ min: 1, max: 600 });
  const widths = fc.record({
    frame: width,
    drawAs: width,
    choices: width,
    allKeys: width,
  });

  /** The steps in the spec's order: how many have given way. */
  const given = (fit: WorkRowFit): number =>
    [!fit.allKeys, fit.choices === 'select'].lastIndexOf(true) + 1;

  it("gives way in the spec's order", () => {
    fc.assert(
      fc.property(widths, (row) => {
        const full = row.frame + row.drawAs + row.choices + row.allKeys;
        expect(fitWorkRow(row, full)).toEqual(EVERYTHING);
        let before = 0;
        for (let room = full; room >= 0; room -= 1) {
          const fit = fitWorkRow(row, room);
          // The select comes only after "? all keys" has gone…
          if (fit.choices === 'select') expect(fit.allKeys, `${String(room)} px`).toBe(false);
          // …and nothing that has given way comes back as the room shrinks.
          expect(given(fit), `${String(room)} px`).toBeGreaterThanOrEqual(before);
          before = given(fit);
        }
        expect(before).toBe(2);
      }),
    );
  });
});

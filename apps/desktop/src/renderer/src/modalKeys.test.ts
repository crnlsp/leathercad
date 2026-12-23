import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { resumeTab, wrapTab } from './modalKeys.js';

describe('Tab inside an open dialog (U.20)', () => {
  it('goes round from the last stop to the first, and back from the first to the last', () => {
    expect(wrapTab(4, 5, false)).toBe(0);
    expect(wrapTab(0, 5, true)).toBe(4);
  });

  it('leaves every other step to the browser', () => {
    expect(wrapTab(0, 5, false)).toBeNull();
    expect(wrapTab(2, 5, true)).toBeNull();
    expect(wrapTab(3, 5, false)).toBeNull();
  });

  it('brings focus that is outside the dialog back in, at the end it was heading for', () => {
    expect(wrapTab(-1, 5, false)).toBe(0);
    expect(wrapTab(-1, 5, true)).toBe(4);
  });

  it('keeps a dialog with one stop on it', () => {
    expect(wrapTab(0, 1, false)).toBe(0);
    expect(wrapTab(0, 1, true)).toBe(0);
  });

  it('does nothing for a dialog with no stop at all', () => {
    expect(wrapTab(-1, 0, false)).toBeNull();
  });

  it('never sends focus outside the dialog', () => {
    fc.assert(
      fc.property(
        fc
          .integer({ min: 1, max: 50 })
          .chain((count) =>
            fc.tuple(fc.constant(count), fc.integer({ min: -1, max: count - 1 }), fc.boolean()),
          ),
        ([count, index, back]) => {
          const next = wrapTab(index, count, back);
          if (next === null) {
            // The browser's own step, from a stop inside to the next inside.
            expect(index).toBeGreaterThanOrEqual(0);
            expect(back ? index > 0 : index < count - 1).toBe(true);
          } else {
            expect(next).toBeGreaterThanOrEqual(0);
            expect(next).toBeLessThan(count);
          }
        },
      ),
    );
  });
});

/** A field that takes Enter lets the focus go, and a control may go with what it did. */
describe('Tab once the focus has gone to nothing', () => {
  const stops = ['x', 'margin', 'help', 'thickness'];

  it('goes on from the stop that had it, either way', () => {
    expect(resumeTab(stops, 'margin', stops, false)).toBe('help');
    expect(resumeTab(stops, 'help', stops, true)).toBe('margin');
  });

  it('goes round at the ends, as Tab does', () => {
    expect(resumeTab(stops, 'thickness', stops, false)).toBe('x');
    expect(resumeTab(stops, 'x', stops, true)).toBe('thickness');
  });

  it('goes on to what stood beside a stop that is gone', () => {
    const left = ['x', 'margin', 'thickness'];
    expect(resumeTab(stops, 'help', left, false)).toBe('thickness');
    expect(resumeTab(stops, 'help', left, true)).toBe('margin');
  });

  it('starts at an end where nothing had it', () => {
    expect(resumeTab([], null, stops, false)).toBe('x');
    expect(resumeTab([], null, stops, true)).toBe('thickness');
    expect(resumeTab(stops, 'x', [], false)).toBeNull();
  });

  it('gives a stop that is there, and there and back again where none has gone', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer(), { minLength: 1, maxLength: 20 }),
        fc.nat(),
        fc.func(fc.boolean()),
        fc.boolean(),
        (before, pick, stays, back) => {
          const last = before[pick % before.length]!;
          const now = before.filter((each) => stays(each));
          const next = resumeTab(before, last, now, back);
          if (now.length === 0) expect(next).toBeNull();
          else expect(now).toContain(next);
          const there = resumeTab(before, last, before, back)!;
          expect(resumeTab(before, there, before, !back)).toBe(last);
        },
      ),
    );
  });
});

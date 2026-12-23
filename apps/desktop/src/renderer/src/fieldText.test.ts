import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  COORDINATE_LIMIT_MM,
  formatEditable,
  formatEditableLength,
  isErr,
  quantise,
  unwrap,
} from '@leathercad/core';
import { setShape } from '@leathercad/document';
import { loadProject, saveProject } from '@leathercad/persist';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import {
  arrowStep,
  belowSmallest,
  beyondLimitRefusal,
  farthestMove,
  fieldErrorText,
  fieldUnit,
  readField,
  steppedFrom,
  typedOver,
} from './fieldText.js';

const english = createI18n('en').t;
const huge = '1' + '0'.repeat(305);

describe('readField', () => {
  it('refuses the sizes that blanked the window, rather than storing them (QA F1, F2, F6)', () => {
    // Height 1e10, Width 1e305, X 1e16, a guide at 1e305, a pitch of 1e305, 150 m.
    for (const text of ['10000000000', '99999999999999999999', huge, '1e16', '150000', '-200000'])
      expect(readField(text, 'mm'), text).toEqual({ ok: false, error: { kind: 'beyondLimit' } });
  });

  it('refuses a turn or a count past the same bound (QA F1: Turn 1e305)', () => {
    expect(readField(huge, null)).toEqual({ ok: false, error: { kind: 'beyondLimit' } });
    expect(readField('-200000', null)).toEqual({ ok: false, error: { kind: 'beyondLimit' } });
    expect(readField('45', null)).toEqual({ ok: true, value: 45 });
  });

  it('reads scientific notation in millimetres (QA F8)', () => {
    expect(readField('1e3', 'mm')).toEqual({ ok: true, value: 1000 });
    expect(readField('1e-9', 'mm')).toEqual({ ok: true, value: 1e-9 });
    expect(readField('1e6', 'mm')).toEqual({ ok: false, error: { kind: 'beyondLimit' } });
  });

  it('gives only values a project holds, which quantise to a finite value inside the limit', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.double().map(String), fc.string()),
        fc.constantFrom('mm' as const, 'in' as const, null),
        (text, unit) => {
          const read = readField(text, unit);
          if (isErr(read)) return true;
          const stored = quantise(read.value);
          return Number.isFinite(stored) && Math.abs(stored) <= COORDINATE_LIMIT_MM;
        },
      ),
    );
  });
});

describe('fieldErrorText', () => {
  it('names the limit, in millimetres for a size', () => {
    expect(fieldErrorText({ kind: 'beyondLimit' }, true, english)).toBe(
      'More than a project holds: up to 100,000 mm either way',
    );
    expect(fieldErrorText({ kind: 'beyondLimit' }, false, english)).toBe(
      'More than a field holds: up to 100,000 either way',
    );
  });

  it('says why for every other refusal as before', () => {
    expect(fieldErrorText({ kind: 'unit', unit: 'ft' }, true, english)).toBe(
      '“ft” is not a unit here. Use mm, cm or in',
    );
    expect(fieldErrorText({ kind: 'notFinite' }, true, english)).toBe(
      'That doesn’t come to a number',
    );
  });
});

describe('farthestMove', () => {
  const L = COORDINATE_LIMIT_MM;

  it('lets a move that stays within the limit go as typed', () => {
    expect(farthestMove(0, 100, 1000)).toBeNull();
    expect(farthestMove(0, 100, L - 100)).toBeNull();
    expect(farthestMove(0, 100, -L)).toBeNull();
  });

  it('offers the farthest that fits for a move past it (QA F2, F6: Move by 1e305)', () => {
    expect(farthestMove(50, 150, L)).toBe(L - 150);
    expect(farthestMove(50, 150, 1e305)).toBe(L - 150);
    expect(farthestMove(-50, 0, -L)).toBe(-L + 50);
  });

  it('keeps the moved box within the limit, on the grid', () => {
    const at = fc.double({ min: -L, max: L, noNaN: true });
    fc.assert(
      fc.property(at, at, fc.double({ min: -3 * L, max: 3 * L, noNaN: true }), (a, b, delta) => {
        const low = quantise(Math.min(a, b));
        const high = quantise(Math.max(a, b));
        const use = farthestMove(low, high, delta);
        const moved = use ?? delta;
        const inside = low + moved >= -L - 1e-6 && high + moved <= L + 1e-6;
        return inside && (use === null || quantise(use) === use);
      }),
    );
  });

  it('says what it offers, and how to take it', () => {
    expect(beyondLimitRefusal(99_850, { t: english, enter: 'Enter' })).toEqual({
      reason:
        'That takes the selection past what a project holds, 100,000 mm either way. Enter uses 99850.',
      use: 99_850,
    });
  });
});

describe('a field in inches (9.32)', () => {
  it('reads a bare number in the unit it shows beside it', () => {
    expect(readField('4', 'in')).toEqual({ ok: true, value: 101.6 });
    expect(readField('4mm', 'in')).toEqual({ ok: true, value: 4 });
    expect(readField('4', 'mm')).toEqual({ ok: true, value: 4 });
    expect(readField('4', null)).toEqual({ ok: true, value: 4 });
  });

  it('is the maker’s unit, unless the field names its own', () => {
    expect(fieldUnit(undefined, 'in')).toBe('in');
    expect(fieldUnit(undefined, 'mm')).toBe('mm');
    // A pitch, and what is measured off a printed page.
    expect(fieldUnit('mm', 'in')).toBe('mm');
    // Not lengths.
    for (const suffix of ['°', '', 'pairs']) expect(fieldUnit(suffix, 'in')).toBeNull();
  });

  it('reads what is typed over a size on the board in the unit the chip shows', () => {
    const stored = (text: string, unit: 'mm' | 'in') => {
      const read = typedOver(text, '3.75', unit);
      return read?.ok === true ? quantise(read.value) : read;
    };
    expect(stored('4', 'in')).toBe(101.6);
    expect(stored('4mm', 'in')).toBe(4);
    expect(stored('4', 'mm')).toBe(4);
    expect(stored('3-1/2', 'in')).toEqual({ ok: false, error: { kind: 'mixed' } });
  });

  it('takes a size opened and left as no edit, except in a shape being drawn', () => {
    // 1/16 in, 1.5875 mm, shows as 0.063: read back it would be 1.6002 mm.
    expect(typedOver('0.063', '0.063', 'in')).toBeNull();
    expect(typedOver(' ', '0.063', 'in')).toBeNull();
    expect(typedOver('0.063', null, 'in')?.ok).toBe(true);
  });

  /** Any value a project stores, in a field of any unit and precision, as that field shows it. */
  const shownField = fc
    .record({
      stored: fc
        .double({ min: -COORDINATE_LIMIT_MM, max: COORDINATE_LIMIT_MM, noNaN: true })
        .map(quantise),
      unit: fc.constantFrom('mm' as const, 'in' as const, null),
      precision: fc.integer({ min: 0, max: 3 }),
    })
    .map(({ stored, unit, precision }) => ({
      stored,
      unit,
      opened:
        unit === null
          ? formatEditable(stored, precision)
          : formatEditableLength(stored, unit, precision),
    }));

  it('takes any value edited back to the text it opened with as no edit', () => {
    fc.assert(
      fc.property(shownField, ({ opened, unit }) => {
        // As shown, and with the hyphen a keyboard has for its minus.
        for (const text of [opened, opened.replace('−', '-'), ` ${opened} `]) {
          expect(typedOver(text, opened, unit)).toBeNull();
        }
      }),
    );
  });

  it('steps from the stored value, never from its rounded text', () => {
    fc.assert(
      fc.property(shownField, ({ stored, opened, unit }) => {
        expect(steppedFrom(null, opened, unit, stored)).toBe(stored);
        expect(steppedFrom(opened, opened, unit, stored)).toBe(stored);
      }),
    );
    expect(steppedFrom('4', '7.874', 'in', 200)).toBe(101.6);
    expect(steppedFrom('4 +', '7.874', 'in', 200)).toBe(200);
  });

  it('steps by a round number of what the field shows', () => {
    const shown = (inches: number, stepMm: number, times = 1) =>
      formatEditableLength(quantise(inches * 25.4 + times * arrowStep(stepMm, 'in')), 'in');
    expect(shown(4, 1)).toBe('4.05');
    expect(shown(4.05, 1, 10)).toBe('4.55');
    expect(shown(4, 0.5)).toBe('4.01');
    expect(shown(4, 0.5, -10)).toBe('3.9');
    // A field in millimetres, and a turn, as they were.
    expect([arrowStep(1, 'mm'), arrowStep(0.05, 'mm'), arrowStep(5, null)]).toEqual([1, 0.05, 5]);
  });

  it('leaves nothing in the file: the same size typed in either unit saves the same bytes', () => {
    const fixture = resolve(
      import.meta.dirname,
      '../../../../../fixtures/projects/card-holder.lcp',
    );
    const { project } = loadProject(new Uint8Array(readFileSync(fixture)));
    const outline = project.parts[0]?.features[0];
    if (outline?.source.kind !== 'shape' || outline.source.shape.type !== 'rect') {
      throw new Error('the card holder starts with a rectangle');
    }
    const { shape } = outline.source;
    const saved = (text: string, unit: 'mm' | 'in'): Uint8Array => {
      const width = quantise(unwrap(readField(text, unit)));
      const document = setShape(outline.id, { ...shape, width }).apply({ project });
      return saveProject(document.project, { now: () => new Date(0), applicationVersion: '0.0.0' });
    };
    const inches = saved('3.75', 'in');
    expect(inches).toEqual(saved('95.25', 'mm'));
    expect(unwrap(readField('3.75', 'in'))).toBe(95.25);
  });

  it('names the limit and what fits in inches', () => {
    const { t } = createI18n('en', undefined, { length: 'in', area: 'ft2' });
    expect(fieldErrorText({ kind: 'beyondLimit' }, true, t)).toBe(
      'More than a project holds: up to 3,937.008 in either way',
    );
    expect(beyondLimitRefusal(25.4, { t, enter: 'Enter' }).reason).toContain('Enter uses 1.');
  });

  it('names the smallest size a field takes, in its unit, and typing that is taken', () => {
    const said = (min: number, unit: 'mm' | 'in' | null) =>
      belowSmallest(-2, min, unit, { t: english, enter: 'Enter' });
    expect(said(0.01, 'mm')).toEqual({
      reason: 'The smallest this takes is 0.01 mm. Enter uses it.',
      use: 0.01,
    });
    expect(said(0.01, 'in')?.reason).toContain('is 0.0004 in.');
    expect(said(0, 'in')?.reason).toContain('is 0 in.');
    expect(said(1, null)?.reason).toContain('is 1.');
    for (const min of [0, 0.01, 0.05, 0.1, 0.5]) {
      expect(belowSmallest(min, min, 'in', { t: english, enter: 'Enter' })).toBeNull();
      const shown = /is ([\d.]+) in/.exec(said(min, 'in')!.reason)![1]!;
      const back = unwrap(readField(shown, 'in'));
      expect(belowSmallest(back, min, 'in', { t: english, enter: 'Enter' }), shown).toBeNull();
    }
  });
});

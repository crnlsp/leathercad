import { COORDINATE_LIMIT_MM, parseLength } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createI18n } from './i18n.js';
import { METRIC, bare, pitch, reading, shortOf, typed, writeLength, written } from './lengths.js';

const inches = createI18n('en', undefined, { length: 'in', area: 'ft2' });
const metric = createI18n('en');

describe('a length in a message (9.32)', () => {
  it('is written in the maker’s unit, and names it', () => {
    expect(metric.length(reading(95.25))).toBe('95.25 mm');
    expect(inches.length(reading(95.25))).toBe('3.750 in');
    expect(inches.length(typed(95.25))).toBe('3.75 in');
    expect(inches.length(bare(typed(95.25)))).toBe('3.75');
    expect(metric.t('move.right', { distance: reading(12, 1) })).toContain('12.0 mm');
    expect(inches.t('move.right', { distance: reading(12, 1) })).toContain('0.47 in');
  });

  it('is written as the language writes a number, where it was', () => {
    const german = createI18n('de', undefined, { length: 'in', area: 'dm2' });
    expect(createI18n('de').length(written(85.6))).toBe('85,6 mm');
    expect(german.length(written(85.6))).toBe('3,37 in');
    expect(metric.length(written(COORDINATE_LIMIT_MM))).toBe('100,000 mm');
    expect(metric.length(written(40, 1, 1))).toBe('40.0 mm');
  });

  it('keeps a pitch in the millimetres an iron is sold by', () => {
    expect(inches.length(pitch(3.85))).toBe('3.85 mm');
  });

  it('never rounds a shortfall up to the figure it misses, in either unit', () => {
    const needed = fc.integer({ min: 100_000, max: 5_000_000 }).map((n) => n / 1e4);
    const short = fc.integer({ min: 5, max: 5000 }).map((n) => n / 1e4);
    fc.assert(
      fc.property(
        needed,
        short,
        fc.constantFrom('mm' as const, 'in' as const),
        (need, by, unit) => {
          const said = writeLength(shortOf(need - by, need), unit, 'en');
          const read = parseLength(said);
          return said !== writeLength(reading(need), unit, 'en') && read.ok && read.value < need;
        },
      ),
    );
  });

  it('is millimetres and dm² until a maker says otherwise', () => {
    expect(metric.units).toEqual(METRIC);
    expect(METRIC).toEqual({ length: 'mm', area: 'dm2' });
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { COORDINATE_LIMIT_MM, parseLength } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATALOGUES, createI18n } from './i18n.js';
import {
  METRIC,
  bare,
  pitch,
  reading,
  onPaper,
  pastBy,
  shortOf,
  thickness,
  toolSize,
  typed,
  writeLength,
  written,
} from './lengths.js';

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

  it('is written the same in every language, with a point and nothing between thousands (QA-8)', () => {
    const german = createI18n('de', undefined, { length: 'in', area: 'dm2' });
    expect(createI18n('de').length(written(85.6))).toBe('85.6 mm');
    expect(german.length(written(85.6))).toBe('3.37 in');
    expect(metric.length(written(COORDINATE_LIMIT_MM))).toBe('100000 mm');
    expect(createI18n('de').length(written(1620))).toBe('1620 mm');
    expect(metric.length(written(40, 1, 1))).toBe('40.0 mm');
  });

  it('keeps a tool’s sizes and leather’s thickness in millimetres', () => {
    expect(inches.length(pitch(3.85))).toBe('3.85 mm');
    expect(inches.length(toolSize(typed(4)))).toBe('4 mm');
    expect(inches.length(thickness(1.2))).toBe('1.20 mm');
    expect(inches.length(onPaper(written(10)))).toBe('10 mm');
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
          const said = writeLength(shortOf(need - by, need), unit);
          const read = parseLength(said);
          return said !== writeLength(reading(need), unit) && read.ok && read.value < need;
        },
      ),
    );
  });

  it('says a length past a limit in figures that are not nothing, in either unit (9.23b)', () => {
    expect(metric.length(pastBy(3.55))).toBe('3.55 mm');
    expect(metric.length(pastBy(0.0023))).toBe('0.0023 mm');
    const past = fc.integer({ min: 3, max: 500 }).map((n) => n / 1e4);
    fc.assert(
      fc.property(past, fc.constantFrom('mm' as const, 'in' as const), (mm, unit) => {
        const read = parseLength(writeLength(pastBy(mm), unit));
        return read.ok && read.value > 0;
      }),
    );
  });

  it('is millimetres and dm² until a maker says otherwise', () => {
    expect(metric.units).toEqual(METRIC);
    expect(METRIC).toEqual({ length: 'mm', area: 'dm2' });
  });
});

describe('no length is written past the maker’s unit', () => {
  /** Words about something printed, which stays in millimetres and is compared with them. */
  const PRINTED = /^(sheets\.physical|calibration\.(horizontal|vertical|printStep))$/;

  it('no message names a unit after a placeholder, which would say “3.75 mm” of inches', () => {
    for (const [tag, messages] of Object.entries(CATALOGUES)) {
      const named = Object.entries(messages).filter(([, text]) =>
        /\}\}\s*(mm|мм)(?!\p{L})/u.test(text),
      );
      expect(
        named.map(([key]) => key).filter((key) => !PRINTED.test(key)),
        tag,
      ).toEqual([]);
    }
  });

  it('no component writes “mm” itself, or formats millimetres past the translator', () => {
    const root = resolve(import.meta.dirname, '../renderer/src');
    // Paper's own words: the sizes of sheets, and of what is taped across them.
    const paper = ['PaperButton.tsx', 'sheetWords.ts'];
    const wrote = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file) && !paper.includes(file))
      .filter((file) =>
        /formatMm\(|\} mm\b|>\s*mm\s*</.test(readFileSync(join(root, file), 'utf8')),
      );
    expect(wrote).toEqual([]);
  });
});

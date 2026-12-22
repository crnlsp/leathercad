import {
  COORDINATE_LIMIT_MM,
  approxEq,
  err,
  ok,
  parseLength,
  parseNumber,
  quantiseAtLeast,
  quantiseAtMost,
  type LengthError,
  type LengthUnit,
  type Result,
} from '@leathercad/core';

import type { Translate } from '../../shared/i18n.js';
import { bare, typed, written } from '../../shared/lengths.js';
import { type Refusal, type RefusalWords } from './outlineSizes.js';

/**
 * The unit a field's bare number is in, which is the one it shows beside it
 * (9.32): the maker's, unless the field names its own — a pitch, and what is
 * measured off a printed page, stay in millimetres. Null for a field that is
 * no length: a count, an angle.
 */
export function fieldUnit(suffix: string | undefined, chosen: LengthUnit): LengthUnit | null {
  if (suffix === undefined) return chosen;
  return suffix === 'mm' || suffix === 'in' ? suffix : null;
}

/**
 * What a field's text comes to. A field of lengths takes a size as a maker
 * types it — `95-2*3.5`, `3.75in`, `9,5 cm`, `1e3` (U.15) — so the same text
 * means the same thing in every one that shows the same unit, up to what a
 * project holds; any other
 * field (a count, an angle) a plain number.
 *
 * That other field is held to the same magnitude. No count or angle comes near
 * it, and past it what is stored stops being finite in the geometry: a turn of
 * 1e305° drew a NaN and blanked the window (QA F1).
 */
export function readField(text: string, unit: LengthUnit | null): Result<number, LengthError> {
  if (unit !== null) return parseLength(text, unit);
  const value = parseNumber(text);
  if (!Number.isFinite(value)) return err({ kind: 'syntax' });
  return Math.abs(value) > COORDINATE_LIMIT_MM ? err({ kind: 'beyondLimit' }) : ok(value);
}

/**
 * What was typed over a size that opened as `opened`, in the unit it shows
 * (9.32): null for a blank, or for the text it opened with, which is no edit —
 * read back, it would put the size back rounded to what is shown. `opened` is
 * null where even that text counts as typed.
 */
export function typedOver(
  text: string,
  opened: string | null,
  unit: LengthUnit,
): Result<number, LengthError> | null {
  return text.trim() === '' || text === opened ? null : readField(text, unit);
}

/** Why a field's text was not taken, in the interface's words (ADR 0018). */
export function fieldErrorText(error: LengthError, isLength: boolean, t: Translate): string {
  switch (error.kind) {
    case 'unit':
      return t('editor.lengthError.unit', { unit: error.unit });
    case 'beyondLimit':
      return isLength
        ? t('editor.lengthError.beyondLimit', { limit: written(COORDINATE_LIMIT_MM) })
        : t('editor.numberError.beyondLimit', { limit: COORDINATE_LIMIT_MM });
    default:
      return t(`editor.lengthError.${error.kind}`);
  }
}

/**
 * The farthest a box from `low` to `high` along one axis may move towards
 * `deltaMm` and stay within what a project holds, on the storage grid; `null`
 * when the whole move stays within it. A typed place or distance is within the
 * limit on its own, but a piece already 50 mm along and moved by 100 000 mm
 * would not be (QA F2).
 */
export function farthestMove(low: number, high: number, deltaMm: number): number | null {
  const fits = Math.min(COORDINATE_LIMIT_MM - high, Math.max(-COORDINATE_LIMIT_MM - low, deltaMm));
  if (approxEq(fits, deltaMm)) return null;
  return fits < deltaMm ? quantiseAtMost(fits) : quantiseAtLeast(fits);
}

/** A place or a move past the limit, offering what fits: "… Enter uses 99,900.0." */
export function beyondLimitRefusal(use: number, { t, enter }: RefusalWords): Refusal {
  return {
    reason: t('arrange.beyondLimit', {
      limit: written(COORDINATE_LIMIT_MM),
      size: bare(typed(use)),
      enter,
    }),
    use,
  };
}

import {
  COORDINATE_LIMIT_MM,
  EPS_RATIO,
  MINUS,
  MM_PER_INCH,
  approxEq,
  approxGte,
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

/** Text as it is compared: a minus typed as a hyphen, or a space around it, is no different. */
const asShown = (text: string): string => text.trim().replaceAll('-', MINUS);

/**
 * What was typed over a value that opened as `opened`, in the unit it shows
 * (9.32): null for a blank, or for the text it opened with, typed again or not.
 * That is no edit: read back, it would put the value back rounded to what is
 * shown, 200 mm as 199.9996 in inches. `opened` is null where even that text
 * counts as typed.
 */
export function typedOver(
  text: string,
  opened: string | null,
  unit: LengthUnit | null,
): Result<number, LengthError> | null {
  const typed = asShown(text);
  return typed === '' || (opened !== null && typed === asShown(opened))
    ? null
    : readField(text, unit);
}

/**
 * The value an arrow key steps from: what is typed, when that reads and is an
 * edit (`typedOver`), else `stored` itself and never its rounded text.
 */
export function steppedFrom(
  draft: string | null,
  opened: string,
  unit: LengthUnit | null,
  stored: number,
): number {
  const typed = draft === null ? null : typedOver(draft, opened, unit);
  return typed?.ok === true ? typed.value : stored;
}

/** What an arrow key adds in a field shown in inches, for a step of 1 mm and up, and for a finer one. */
const INCH_STEP = 0.05;
const FINE_INCH_STEP = 0.01;

/**
 * What an arrow key adds, in millimetres, where a millimetre field adds
 * `stepMm`: a round number of what the field shows. 1 mm in inches took 4 to
 * 4.039.
 */
export function arrowStep(stepMm: number, unit: LengthUnit | null): number {
  if (unit !== 'in') return stepMm;
  return (stepMm < 1 ? FINE_INCH_STEP : INCH_STEP) * MM_PER_INCH;
}

/** Decimals of an inch that tell a field's smallest size, 0.01 mm at the least, from nothing. */
const SMALLEST_INCH_PLACES = 4;

/**
 * What is typed below the least a field takes, `min`: the least it takes, and
 * that Enter uses it. Null at or above it. In inches the size is rounded up,
 * so that typing it is taken too.
 */
export function belowSmallest(
  value: number,
  min: number,
  unit: LengthUnit | null,
  { t, enter }: RefusalWords,
): Refusal | null {
  if (approxGte(value, min)) return null;
  const perInch = 10 ** SMALLEST_INCH_PLACES;
  const shown =
    unit === 'in'
      ? (Math.ceil((min / MM_PER_INCH) * perInch - EPS_RATIO) / perInch) * MM_PER_INCH
      : min;
  const size = unit === null ? min : { ...typed(shown, SMALLEST_INCH_PLACES - 1), always: unit };
  return { reason: t('editor.belowSmallest', { size, enter }), use: min };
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

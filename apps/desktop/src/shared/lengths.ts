import {
  formatEditableLength,
  formatLength,
  lengthIn,
  lengthPrecision,
  roundAsWritten,
  type LengthUnit,
} from '@leathercad/core';
import type { LeatherAreaUnit } from '@leathercad/platform';

/**
 * Lengths as the interface says them (9.32): a message is given millimetres
 * and how they are written, and the translator — which knows the maker's unit —
 * writes the number and names the unit. So no caller asks which unit is
 * chosen, and none can put "mm" after inches.
 */

/** The units the interface shows. The document knows neither. */
export interface Units {
  readonly length: LengthUnit;
  readonly area: LeatherAreaUnit;
}

export const METRIC: Units = { length: 'mm', area: 'dm2' };

/** A length to be written in the maker's unit; its decimals are those it has in millimetres. */
export interface Length {
  readonly mm: number;
  /**
   * `reading`: fixed decimals, so figures line up. `typed`: as a field shows
   * it, trimmed. `written`: trimmed, as the language writes a number.
   */
  readonly as: 'reading' | 'typed' | 'written';
  readonly places: number;
  /** The fewest decimals of a `written` one. */
  readonly least?: number;
  /** Without its unit, where the words or a field beside it name it. */
  readonly bare?: true;
  /** In this unit whatever the maker chose. */
  readonly always?: LengthUnit;
  /** What it is not: where the two would read the same, it is given the digits it differs in. */
  readonly under?: number;
}

/** `95.25 mm`, `3.750 in`. */
export const reading = (mm: number, places = 2): Length => ({ mm, as: 'reading', places });

/** `95.25 mm`, `3.75 in`. */
export const typed = (mm: number, places = 2): Length => ({ mm, as: 'typed', places });

/** `95,25 mm` where the language writes a comma. */
export const written = (mm: number, places = 2, least = 0): Length => ({
  mm,
  as: 'written',
  places,
  least,
});

/** The number alone. */
export const bare = (length: Length): Length => ({ ...length, bare: true });

/** A measurement under `neededMm`, never written as the figure it misses. */
export const shortOf = (mm: number, neededMm: number): Length => ({
  ...reading(mm),
  under: neededMm,
});

/** A measurement over `limitMm`, never written as the figure it passes. */
export const longerThan = (mm: number, limitMm: number): Length => ({
  ...reading(mm),
  under: limitMm,
});

/**
 * A length past a limit: where it would read as none it is given more digits,
 * four places of a millimetre or five of an inch. Under those it reads as none.
 */
export const pastBy = (mm: number): Length => ({ ...reading(mm), under: 0 });

/**
 * The unit of a tool's sizes, whatever lengths are shown in: an iron's pitch
 * and the spacing it achieves, its teeth, a punch's diameter, and the width a
 * watch's lugs or a strap's buckle are sold as. They are made, sold and stamped
 * in millimetres, and 3.85 mm is a tool's name where 0.152 in is no one's (the
 * maintainer, 2026-12-22).
 */
export const TOOL_UNIT: LengthUnit = 'mm';

/** A tool's size, in the unit it is sold by. */
export const toolSize = (length: Length): Length => ({ ...length, always: TOOL_UNIT });

/** A pitch or a spacing: `3.85 mm`. */
export const pitch = (mm: number): Length => toolSize(reading(mm));

/**
 * The unit of leather's thickness, and of what lies between two layers of it.
 * Apart from `TOOL_UNIT`, because its reason is: US leather is sold in ounces,
 * which inches would not say either. Until the app has those, millimetres.
 */
export const THICKNESS_UNIT: LengthUnit = 'mm';

/** How thick leather is: `1.20 mm`. */
export const thickness = (mm: number): Length => ({ ...reading(mm), always: THICKNESS_UNIT });

/**
 * The unit of what quotes a printed sheet — its margins, how far two overlap
 * — which is measured against the paper, and that says millimetres.
 */
export const PAPER_UNIT: LengthUnit = 'mm';

/** A length on a sheet, as the sheet says it: `10 mm`. */
export const onPaper = (length: Length): Length => ({ ...length, always: PAPER_UNIT });

/**
 * `length` in the maker's `unit`. The same in every language (ADR 0018): a
 * decimal point, and no mark between thousands — "1.620 mm" for 1620 reads as
 * a millimetre and a half beside a field that says "1.62" (QA-8).
 */
export function writeLength(length: Length, unit: LengthUnit): string {
  const { mm, as, places, under } = length;
  const shown = length.always ?? unit;
  let text: string;
  switch (as) {
    case 'reading':
      text = formatLength(mm, shown, places);
      if (under !== undefined && text === formatLength(under, shown, places)) {
        // The digits it differs in, cut off rather than rounded, so it stays under.
        const step = 10 ** lengthPrecision(shown, 4);
        const cut = Math.floor(lengthIn(mm, shown) * step) / step;
        text = `${cut.toFixed(lengthPrecision(shown, 4))} ${shown}`;
      }
      break;
    case 'typed':
      text = `${formatEditableLength(mm, shown, places)} ${shown}`;
      break;
    case 'written':
      text = `${new Intl.NumberFormat('en', {
        useGrouping: false,
        minimumFractionDigits: length.least === 0 ? 0 : lengthPrecision(shown, length.least ?? 0),
        maximumFractionDigits: lengthPrecision(shown, places),
      }).format(roundAsWritten(lengthIn(mm, shown), lengthPrecision(shown, places)))} ${shown}`;
      break;
  }
  return length.bare === true ? text.slice(0, -shown.length - 1) : text;
}

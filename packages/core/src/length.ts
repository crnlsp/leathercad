import { MINUS, MM_PER_INCH, type LengthUnit } from './format.js';
import { COORDINATE_LIMIT_MM } from './quantise.js';
import { err, ok, type Result } from './result.js';

/**
 * Why a typed size could not be read — facts, which the app words (ADR 0018).
 *
 * - `syntax`: not a sum this reads — a missing number, a stray symbol, an
 *   unclosed parenthesis.
 * - `unit`: a word that is not one of mm, cm, in, inch or `"`; `unit` is the word.
 * - `mixed`: a sum where some numbers have a unit and some do not. `3-1/2"`
 *   is 3½ inches in American notation and 3 mm less half an inch as a sum;
 *   either guess would store a wrong size without a word, so neither is made.
 *   With inches shown, a bare `3-1/2` is the same guess, and refused the same.
 * - `notALength`: it reads, but comes to an area or a ratio — a unit on what
 *   already has one, a length times a length, a division by a length.
 * - `notFinite`: it comes to no number at all: a division by zero, or digits
 *   past what a number holds.
 * - `beyondLimit`: a length past `COORDINATE_LIMIT_MM` either way, which no
 *   project can hold.
 */
export type LengthError =
  | { readonly kind: 'syntax' }
  | { readonly kind: 'unit'; readonly unit: string }
  | { readonly kind: 'mixed' }
  | { readonly kind: 'notALength' }
  | { readonly kind: 'notFinite' }
  | { readonly kind: 'beyondLimit' };

const UNITS = {
  mm: 1,
  cm: 10,
  in: MM_PER_INCH,
  inch: MM_PER_INCH,
  inches: MM_PER_INCH,
  '"': MM_PER_INCH,
  // The marks a phone or a word processor puts in its place, and the true one.
  '\u201c': MM_PER_INCH,
  '\u201d': MM_PER_INCH,
  '\u2033': MM_PER_INCH,
} as const;

/** The fractions a keyboard or a pasted size may have as one character. */
const FRACTIONS: Readonly<Record<string, number>> = {
  '½': 1 / 2,
  '¼': 1 / 4,
  '¾': 3 / 4,
  '⅛': 1 / 8,
  '⅜': 3 / 8,
  '⅝': 5 / 8,
  '⅞': 7 / 8,
};

/** How many millimetres a typed word is, or `undefined` when it names no unit here. */
const unitScale = (word: string): number | undefined =>
  Object.hasOwn(UNITS, word) ? UNITS[word as keyof typeof UNITS] : undefined;

/**
 * A whole number, a dash and a fraction: `3-1/2`, which is 3½ to a maker who
 * thinks in inches. Not a fraction's own bottom number: `5 1/2-1/4` is a sum.
 * For text whose runs of space are each one space, so it never scans a run.
 */
const DASHED_FRACTION = /(?<![\d.,]|\/ ?)\d+ ?[-\u2212] ?(?:\d+ ?\/ ?\d|[½¼¾⅛⅜⅝⅞])/;
const hasDashedFraction = (text: string): boolean =>
  DASHED_FRACTION.test(text.split(/\s/).filter(Boolean).join(' '));

/** Deeper than any sum a person types; a guard against the stack, not a rule. */
const MAX_DEPTH = 64;

/** A value as it is worked out: a length, or a plain number (a count, a ratio). */
interface Quantity {
  readonly mm: number;
  readonly length: boolean;
}

/** Thrown inside the parser only; `parseLength` turns it into a `Result`. */
class Refusal {
  constructor(readonly error: LengthError) {}
}

/**
 * A size as a maker types it, in millimetres (R-12, U.15): `95`, `95-2*3.5`,
 * `3.75in`, `9,5 cm`, `1/2"`, `1 1/2`, `2½ in`.
 *
 * - `+ − * /` and parentheses, in the usual order; either minus, and a decimal
 *   comma as well as a point, as `parseNumber` reads them — so every number
 *   `parseNumber` reads, this reads the same.
 * - A whole number, a space and a fraction under one is a mixed number, `1 1/2`,
 *   and so is `1½`: two numbers side by side mean nothing else.
 * - A unit — mm, cm, in, inch, inches or an inch mark, in any case — applies to everything multiplied
 *   or divided before it in its term, so `1/2in` is half an inch and `2*3.5mm`
 *   is 7 mm; what follows it scales the length (`10cm/2`).
 * - A number may have an exponent, `1e3` or `2.5E−2`: an `e` with no digits
 *   after it is a word, and so not a unit.
 * - A number with no unit is in `bare`, the unit shown beside the field it is
 *   typed in (9.32): millimetres, unless the maker reads inches. But a sum
 *   gives every number a unit or none (`mixed`), and a count or a scale
 *   multiplies or divides.
 *
 * Not quantised: the field that stores it does that (CLAUDE.md invariant 8).
 * Bounded: what it reads is a length a project can hold.
 */
export function parseLength(text: string, bare: LengthUnit = 'mm'): Result<number, LengthError> {
  try {
    const parser = new Parser(text);
    const value = parser.whole();
    if (bare === 'in' && !value.length && hasDashedFraction(text)) return err({ kind: 'mixed' });
    const mm = value.length ? value.mm : value.mm * UNITS[bare];
    if (!Number.isFinite(mm)) return err({ kind: 'notFinite' });
    return Math.abs(mm) > COORDINATE_LIMIT_MM ? err({ kind: 'beyondLimit' }) : ok(mm);
  } catch (thrown) {
    if (thrown instanceof Refusal) return err(thrown.error);
    throw thrown;
  }
}

class Parser {
  private at = 0;
  private depth = 0;
  // Sticky, and the parser's own: a module-wide one would carry its
  // `lastIndex` from one call to the next.
  private readonly number = /(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[-+\u2212]?\d+)?/iy;
  private readonly unitWord = /[a-z]+|["\u201c\u201d\u2033]/iy;
  private readonly digits = /\d+/y;

  constructor(private readonly text: string) {}

  whole(): Quantity {
    const value = this.sum();
    this.skipSpace();
    if (this.at < this.text.length) throw new Refusal({ kind: 'syntax' });
    return value;
  }

  /** term (('+' | '−') term)* — every term a length, or none. */
  private sum(): Quantity {
    let value = this.term();
    for (;;) {
      const op = this.peek();
      if (op !== '+' && op !== '-') return value;
      this.at += 1;
      const next = this.term();
      if (next.length !== value.length) throw new Refusal({ kind: 'mixed' });
      value = {
        mm: op === '+' ? value.mm + next.mm : value.mm - next.mm,
        length: value.length || next.length,
      };
    }
  }

  /** factor (('*' | '/') factor | unit)* — a unit takes what came before it. */
  private term(): Quantity {
    let value = this.factor();
    for (;;) {
      const op = this.peek();
      if (op === '*' || op === '/') {
        this.at += 1;
        const next = this.factor(op === '*');
        if (op === '*') {
          if (value.length && next.length) throw new Refusal({ kind: 'notALength' });
          value = { mm: value.mm * next.mm, length: value.length || next.length };
        } else {
          if (next.length) throw new Refusal({ kind: 'notALength' });
          value = { mm: value.mm / next.mm, length: value.length };
        }
        continue;
      }
      const unit = this.word();
      if (unit === null) return value;
      const scale = unitScale(unit.toLowerCase());
      if (scale === undefined) throw new Refusal({ kind: 'unit', unit });
      if (value.length) throw new Refusal({ kind: 'notALength' });
      value = { mm: value.mm * scale, length: true };
    }
  }

  /** ('+' | '−') factor | number fraction? | fraction | '(' sum ')'. `mixed`: not under a `/`, where `1/2 1/2` is a slip. */
  private factor(mixed = true): Quantity {
    const next = this.peek();
    if (next === '+' || next === '-') {
      this.at += 1;
      const value = this.factor(mixed);
      return next === '-' ? { mm: -value.mm, length: value.length } : value;
    }
    if (next === '(') {
      this.depth += 1;
      if (this.depth > MAX_DEPTH) throw new Refusal({ kind: 'syntax' });
      this.at += 1;
      const value = this.sum();
      if (this.peek() !== ')') throw new Refusal({ kind: 'syntax' });
      this.at += 1;
      this.depth -= 1;
      return value;
    }
    const alone = this.fractionSign();
    if (alone !== null) return { mm: alone, length: false };
    this.number.lastIndex = this.at;
    const match = this.number.exec(this.text);
    if (match === null) throw new Refusal({ kind: 'syntax' });
    this.at = this.number.lastIndex;
    const value = Number.parseFloat(match[0].replace(',', '.').replace(MINUS, '-'));
    const whole = mixed && /^\d+$/.test(match[0]);
    return { mm: whole ? value + this.fractionAfter() : value, length: false };
  }

  /** The fraction of a mixed number, after its whole one: `1/2` past a space, or `½`. 0 without one. */
  private fractionAfter(): number {
    const before = this.at;
    this.skipSpace();
    // `3½` needs no space; `31/2` is thirty-one halves.
    const fraction = this.fractionSign() ?? (this.at > before ? this.fraction() : null);
    if (fraction === null) this.at = before;
    return fraction ?? 0;
  }

  /** `1/2` at this point, consumed, or `null`: under one, since `1 3/2` is a slip and not a number. */
  private fraction(): number | null {
    const top = this.wholeNumber();
    if (top === null || this.peek() !== '/') return null;
    this.at += 1;
    this.skipSpace();
    const bottom = this.wholeNumber();
    if (bottom === null || top >= bottom || /[.,]/.test(this.text[this.at] ?? '')) return null;
    return top / bottom;
  }

  private wholeNumber(): number | null {
    this.digits.lastIndex = this.at;
    const match = this.digits.exec(this.text);
    if (match === null) return null;
    this.at = this.digits.lastIndex;
    return Number(match[0]);
  }

  /** A one-character fraction at this point, consumed, or `null`. */
  private fractionSign(): number | null {
    const value = FRACTIONS[this.text[this.at] ?? ''];
    if (value === undefined) return null;
    this.at += 1;
    return value;
  }

  /** The next symbol after any space, with either minus read as `-`. */
  private peek(): string | undefined {
    this.skipSpace();
    const char = this.text[this.at];
    return char === MINUS ? '-' : char;
  }

  /** A unit's word at this point, consumed, or `null`. */
  private word(): string | null {
    this.skipSpace();
    this.unitWord.lastIndex = this.at;
    const match = this.unitWord.exec(this.text);
    if (match === null) return null;
    this.at = this.unitWord.lastIndex;
    return match[0];
  }

  private skipSpace(): void {
    while (this.at < this.text.length && /\s/.test(this.text[this.at] ?? '')) this.at += 1;
  }
}

/**
 * How a number is written for a person to read.
 *
 * One place, so the ruler, the cursor readout, the tool previews and the
 * property panel cannot disagree about what a negative looks like. A proper
 * minus (U+2212) is as wide as a digit in the vendored face, so a column of
 * signed values lines up; the ASCII hyphen is narrower and does not
 * (UI Foundations §4.3, rule 4). The glyph is in the extracted set, so text
 * that prints can carry it too.
 *
 * Display only. Nothing here is ever stored: the file keeps numbers, not
 * their spelling.
 */

/** U+2212 MINUS SIGN. */
export const MINUS = '−';

/**
 * `value` to `precision` decimals, with a true minus, and without a minus on
 * anything that rounds to zero — "−0.00" reads as a real, if small, negative.
 * Decimals are fixed rather than trimmed, so figures stay in columns. Rounded
 * by `roundAsWritten`, as every number a person reads is.
 */
export function formatNumber(value: number, precision: number): string {
  return signed(value, roundAsWritten(Math.abs(value), precision).toFixed(precision));
}

/**
 * A number as an entry field shows it: trailing zeros trimmed, so 105 reads
 * "105" and not "105.00" — a field shows the number that was typed, not a
 * column of them. A whole number keeps its own zeros: 10 is not "1", and 0 is
 * not blank.
 */
export function formatEditable(value: number, precision: number): string {
  const fixed = formatNumber(value, precision);
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

/**
 * `value` to `precision` decimals, **rounded as written, half away from zero**:
 * the one rule for every number a person reads, so a field, a caption, a
 * dimension and the paper never disagree about one length.
 *
 * As written — the decimal the number is, not its binary approximation: 1/8 in
 * is 3.175 mm, stored as 3.17499999…, which `toFixed(2)` turns into 3.17,
 * 0.005 mm short of what was typed (U.15). Read to nine decimals, which clears
 * what turning, moving and dividing leave in the last bits: 40.75 mm measured
 * between two corners is 40.74999999999999. Shifting by an exponent in the text
 * (`"3.175e2"` is exactly 317.5) keeps the tie a tie. Exponent notation is
 * left to `toFixed`: there is no tie at a reading's precision there.
 */
export function roundAsWritten(value: number, precision: number): number {
  const written = String(Number(Math.abs(value).toFixed(9)));
  const rounded = written.includes('e')
    ? Number(Math.abs(value).toFixed(precision))
    : Math.round(Number(`${written}e${String(precision)}`)) / 10 ** precision;
  return value < 0 ? -rounded : rounded;
}

/** A true minus, and none on anything that rounds to zero. */
function signed(value: number, fixed: string): string {
  const isZero = /^[0.]*$/.test(fixed);
  return value < 0 && !isZero ? `${MINUS}${fixed}` : fixed;
}

/**
 * A length in millimetres, with its unit: `−3.85 mm`. What is printed and
 * exported says millimetres whatever a maker reads on screen; a reading on
 * screen goes through `formatLength`.
 */
export function formatMm(value: number, precision = 2): string {
  return formatLength(value, 'mm', precision);
}

/**
 * The unit lengths are shown in (9.32). Display only: the model, the file and
 * every calculation are millimetres. Always a parameter, never read here.
 */
export type LengthUnit = 'mm' | 'in';

/** An inch, by definition (1959): exactly 25.4 mm. */
export const MM_PER_INCH = 25.4;

/**
 * The decimals a length has in `unit` where it has `mmPrecision` in
 * millimetres: one more in inches, whose thousandth (0.025 mm) is the nearest
 * decade to the hundredth of a millimetre a reading shows.
 */
export function lengthPrecision(unit: LengthUnit, mmPrecision: number): number {
  return unit === 'in' ? mmPrecision + 1 : mmPrecision;
}

/**
 * `mm` as a number of `unit`, for showing and never for storing. Cleared of
 * the division's noise, to twelve figures, so that 1/16 in — kept as 1.5875 mm
 * — is the tie 0.0625 and rounds as one.
 */
export function lengthIn(mm: number, unit: LengthUnit): number {
  return unit === 'in' ? Number((mm / MM_PER_INCH).toPrecision(12)) : mm;
}

/**
 * A length as a reading shows it, with its unit: `95.25 mm`, `3.750 in`.
 * `mmPrecision` is the decimals it has in millimetres.
 */
export function formatLength(mm: number, unit: LengthUnit, mmPrecision = 2): string {
  const shown = formatNumber(lengthIn(mm, unit), lengthPrecision(unit, mmPrecision));
  return `${shown} ${unit}`;
}

/** A length as an entry field shows it, trimmed and without its unit: `95.25`, `3.75`. */
export function formatEditableLength(mm: number, unit: LengthUnit, mmPrecision = 2): string {
  return formatEditable(lengthIn(mm, unit), lengthPrecision(unit, mmPrecision));
}

/** An angle in degrees, with its unit: `−90.0°`. */
export function formatAngle(degrees: number, precision = 1): string {
  return `${formatNumber(degrees, precision)}°`;
}

/**
 * A typed number back to a value: either minus, and a decimal comma as well as
 * a point. `NaN` when it is not a number, so the caller decides what a typo
 * means.
 */
export function parseNumber(text: string): number {
  const normal = text.trim().replace(MINUS, '-').replace(',', '.');
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(normal)) return Number.NaN;
  return Number.parseFloat(normal);
}

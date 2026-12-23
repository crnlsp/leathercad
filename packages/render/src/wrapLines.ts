/**
 * Breaks `text` at its spaces into lines no wider than `width` by `measure`,
 * filling each line before starting the next. A word wider than the width
 * keeps a line of its own rather than being cut. Units are the caller's: the
 * screen backends measure CSS pixels.
 */
export function wrapLines(
  text: string,
  width: number,
  measure: (line: string) => number,
): string[] {
  const [first = '', ...rest] = text.split(' ');
  const lines: string[] = [];
  let line = first;
  for (const word of rest) {
    const longer = `${line} ${word}`;
    if (measure(longer) <= width) {
      line = longer;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines;
}

/** The room a sheet's caption has in the world, and what it says with less. */
export interface CaptionWrap {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly lineHeightPx: number;
  /** What is said where the whole has no room: a sheet's number. */
  readonly short?: string;
}

/**
 * The lines a caption is drawn as at `perMm` CSS pixels to the millimetre:
 * wrapped to its width, or its short form, or none, whichever first has room.
 */
export function captionLines(
  text: string,
  wrap: CaptionWrap,
  perMm: number,
  measure: (line: string) => number,
): string[] {
  const width = wrap.widthMm * perMm;
  const fits = (lines: readonly string[]): boolean =>
    lines.length * wrap.lineHeightPx <= wrap.heightMm * perMm &&
    lines.every((line) => measure(line) <= width);
  const whole = wrapLines(text, width, measure);
  if (fits(whole)) return whole;
  const { short } = wrap;
  return short !== undefined && fits([short]) ? [short] : [];
}

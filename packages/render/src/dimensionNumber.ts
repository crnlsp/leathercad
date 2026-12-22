import { formatNumber, lengthIn, lengthPrecision, type LengthUnit } from '@leathercad/core';
import type { MeasureSource } from '@leathercad/domain';
import { SegmentOps, type Path } from '@leathercad/geometry';

/**
 * A dimension's number on screen, without its unit (9.32). In millimetres it is
 * `printed`, the very text evaluation laid out for the paper, so the two cannot
 * round apart. In inches it is the length of the dimension line, the middle of
 * the three segments evaluation builds, at one decimal more than the maker's.
 */
export function dimensionNumber(
  printed: string,
  path: Path,
  { precision }: Pick<MeasureSource, 'precision'>,
  unit: LengthUnit,
): string {
  const line = path.segments[1];
  if (unit === 'mm' || line === undefined) return printed;
  return formatNumber(lengthIn(SegmentOps.length(line), unit), lengthPrecision(unit, precision));
}

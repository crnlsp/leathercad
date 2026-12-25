import { MM_PER_INCH, formatNumber, type LengthUnit } from '@leathercad/core';

export const MM2_PER_CM2 = 100;
export const MM2_PER_IN2 = MM_PER_INCH ** 2;
export const MM2_PER_DM2 = 100 * MM2_PER_CM2;
export const MM2_PER_FT2 = 144 * MM2_PER_IN2;

/** What a closed line encloses, in the square of the unit lengths are read in: `57.15 cm²`, `8.86 in²`. */
export function pieceArea(mm2: number, unit: LengthUnit): string {
  return unit === 'in'
    ? `${formatNumber(mm2 / MM2_PER_IN2, 2)} in²`
    : `${formatNumber(mm2 / MM2_PER_CM2, 2)} cm²`;
}

import { quantise } from '@leathercad/core';
import { fastenerCovers, type Fastener } from '@leathercad/domain';

import { toolSize, typed } from '../../shared/lengths.js';
import type { Refusal, RefusalWords } from './outlineSizes.js';

/** What a hole's hardware still lacks: a name, a width, or a width its hole is no wider than. */
type Lacks = 'name' | 'width' | 'wider';

/**
 * What is said of a hole's hardware: what the hole keeps, or what was typed so
 * far while that is not whole. `whole` is what the document can take, or null.
 */
export function saidOf(
  stored: Fastener | undefined,
  waiting: Partial<Fastener>,
  radiusMm: number | null,
): { said: Partial<Fastener>; whole: Fastener | null; lacks: Lacks | null } {
  const covers = (widthMm: number): boolean =>
    radiusMm === null || fastenerCovers(widthMm, radiusMm);
  const said: Partial<Fastener> =
    stored !== undefined && covers(stored.widthMm) ? stored : { ...stored, ...waiting };
  const { name, widthMm } = said;
  if (name === undefined && widthMm === undefined) return { said, whole: null, lacks: null };
  if (name === undefined) return { said, whole: null, lacks: 'name' };
  if (widthMm === undefined) return { said, whole: null, lacks: 'width' };
  if (!covers(widthMm)) return { said, whole: null, lacks: 'wider' };
  return { said, whole: { ...said, name, widthMm }, lacks: null };
}

/** Hardware narrower than its hole, which would fall through it: refused, offering the hole's width. */
export function widthRefusal(
  widthMm: number,
  radiusMm: number,
  { t, enter }: RefusalWords,
): Refusal | null {
  if (fastenerCovers(widthMm, radiusMm)) return null;
  const size = toolSize(typed(radiusMm * 2));
  return { reason: t('fastener.narrowerThanHole', { size, enter }), use: quantise(radiusMm * 2) };
}

/** A hole wider than the hardware it is for: refused, offering the hardware's width. */
export function diameterRefusal(
  diameterMm: number,
  fastener: Fastener | undefined,
  { t, enter }: RefusalWords,
): Refusal | null {
  if (fastener === undefined || fastenerCovers(fastener.widthMm, quantise(diameterMm / 2))) {
    return null;
  }
  const size = toolSize(typed(fastener.widthMm));
  return {
    reason: t('fastener.widerThanHardware', { name: fastener.name, size, enter }),
    use: fastener.widthMm,
  };
}

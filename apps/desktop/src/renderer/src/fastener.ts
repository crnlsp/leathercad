import { quantise } from '@leathercad/core';
import { fastenerCovers, type Fastener } from '@leathercad/domain';

import { toolSize, typed } from '../../shared/lengths.js';
import type { Refusal, RefusalWords } from './outlineSizes.js';

/** What a hole's hardware still lacks: a name, a width, or a width its hole is no wider than. */
type Lacks = 'name' | 'width' | 'wider';

/**
 * What is said of a hole's hardware, and what it still lacks: what the hole
 * keeps or, until it keeps any, the half typed so far. A waiting width its hole
 * has since outgrown is no answer any more.
 */
export function saidOf(
  stored: Fastener | undefined,
  waiting: Partial<Fastener>,
  radiusMm: number | null,
): { readonly said: Partial<Fastener>; readonly lacks: Lacks | null } {
  const covers = (widthMm: number): boolean =>
    radiusMm === null || fastenerCovers(widthMm, radiusMm);
  if (stored !== undefined) return { said: stored, lacks: covers(stored.widthMm) ? null : 'wider' };

  const { widthMm, ...named } = waiting;
  if (widthMm !== undefined && covers(widthMm)) {
    return { said: waiting, lacks: named.name === undefined ? 'name' : null };
  }
  return { said: named, lacks: named.name === undefined ? null : 'width' };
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

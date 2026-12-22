import type { Mm } from '@leathercad/core';

import { findFeature, type FeatureId, type Part, type Project } from './feature.js';

/** Two layers folded together, half a turn, one round the other. */
export interface NestedLayers {
  /** The outer layer's thickness. */
  readonly outerMm: Mm;
  /** The inner layer's thickness. */
  readonly innerMm: Mm;
  /** What the fold must close round, between them: notes, cards, or 0 for nothing. */
  readonly betweenMm: Mm;
}

/**
 * How much longer the outer of two layers must be than the inner to fold 180°
 * round it and lie flat (9.1a, E2): `π·(t_o/2 + t_i/2 + s)`.
 *
 * Each layer bends about its neutral axis, taken at half its thickness, so the
 * two axes run round concentric half circles `t_o/2 + t_i/2 + s` apart, and
 * half circles that far apart differ in length by π times it — whatever the
 * radius of the bend, which cancels out. Compression at the bend and the
 * stitching's pull are not counted. The reasoning and its sources are in
 * docs/geometry.md §9a.
 */
export function foldAllowanceMm({ outerMm, innerMm, betweenMm }: NestedLayers): Mm {
  for (const [name, mm] of Object.entries({ outerMm, innerMm })) {
    if (!(Number.isFinite(mm) && mm > 0)) {
      throw new RangeError(`foldAllowanceMm: ${name} must be more than zero, received ${mm}`);
    }
  }
  if (!(Number.isFinite(betweenMm) && betweenMm >= 0)) {
    throw new RangeError(`foldAllowanceMm: betweenMm must be zero or more, received ${betweenMm}`);
  }
  return Math.PI * (outerMm / 2 + innerMm / 2 + betweenMm);
}

/** What a fold reads of its allowance, or the one thing it is missing to read it. */
export type FoldAllowance =
  | {
      readonly kind: 'reading';
      readonly allowanceMm: Mm;
      /** The piece that must be longer, by `allowanceMm`. */
      readonly outer: Part;
      readonly inner: Part;
    }
  /** The fold does not say which piece it folds with. */
  | { readonly kind: 'not-said' }
  /** The piece it folds with is no longer in the project. */
  | { readonly kind: 'other-piece-gone' }
  /** These pieces do not say how thick they are, the outer one first. */
  | { readonly kind: 'thickness-not-said'; readonly parts: readonly Part[] };

/**
 * A fold's allowance (9.1a), read from its pieces' thickness and what it says
 * lies between them. A reading only: it moves no outline, and is stored
 * nowhere. Null when `foldId` names no fold in the project.
 *
 * ponytail: a piece is one thickness throughout. A skive band across the fold
 * makes it thinner there and is not read yet: its `thicknessLeftMm` is the way.
 */
export function foldAllowance(project: Project, foldId: FeatureId): FoldAllowance | null {
  const found = findFeature(project, foldId);
  if (found === null || found.feature.kind !== 'fold-line') return null;
  const { nesting } = found.feature;
  if (nesting === undefined) return { kind: 'not-said' };

  const own = found.part;
  const other = project.parts.find((part) => part.id === nesting.otherPartId);
  if (other === undefined || other.id === own.id) return { kind: 'other-piece-gone' };

  const [outer, inner] = nesting.layer === 'outer' ? [own, other] : [other, own];
  const outerMm = outer.leatherThicknessMm;
  const innerMm = inner.leatherThicknessMm;
  if (outerMm === undefined || innerMm === undefined) {
    return {
      kind: 'thickness-not-said',
      parts: [outer, inner].filter((part) => part.leatherThicknessMm === undefined),
    };
  }
  const allowanceMm = foldAllowanceMm({ outerMm, innerMm, betweenMm: nesting.betweenMm });
  return { kind: 'reading', allowanceMm, outer, inner };
}

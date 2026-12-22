import { formatEditableLength, type LengthUnit, type Mm } from '@leathercad/core';

import type { ToolContext } from './tool.js';

const unitOf = (ctx: ToolContext): LengthUnit => ctx.lengthUnit?.() ?? 'mm';

/** A length beside a shape being drawn, in the unit the maker reads: `95.25 mm`, `3.75 in`. */
export function lengthReadout(ctx: ToolContext, mm: Mm): string {
  const unit = unitOf(ctx);
  return `${formatEditableLength(mm, unit)} ${unit}`;
}

/** A width and a height, the unit said once: `100 × 50 mm`. */
export function sizeReadout(ctx: ToolContext, widthMm: Mm, heightMm: Mm): string {
  return `${formatEditableLength(widthMm, unitOf(ctx))} × ${lengthReadout(ctx, heightMm)}`;
}

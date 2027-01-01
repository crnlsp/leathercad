import { quantise } from '@leathercad/core';
import { addHardwareHole } from '@leathercad/document';
import { problem, type Fastener, type HardwareHole } from '@leathercad/domain';
import { Shapes, type Vec2 } from '@leathercad/geometry';
import { pathItem, type DisplayList } from '@leathercad/render';

import type { FeatureId } from '@leathercad/domain';
import type { Tool } from '../tool.js';
import { drawTargetNotice, pieceUnder, targetPart } from './commitDrawn.js';

/** What the panel asks for and the tool places. */
export type HardwareOptions =
  | {
      readonly diameterMm: number;
      readonly hardwareType: HardwareHole['hardwareType'];
      /** The hardware the hole is for, picked from the maker's list (9.3b); absent for just a hole. */
      readonly fastener?: Fastener;
    }
  /** Hardware whose hole or width the maker has not typed yet, by name: it places nothing, and says so. */
  | { readonly unsized: string };

export const DEFAULT_HARDWARE: Exclude<HardwareOptions, { unsized: string }> = {
  diameterMm: 4,
  hardwareType: 'rivet',
};

/**
 * Places one hole for one piece of hardware.
 *
 * A click, not a drag: a punch has a size the user owns, so the diameter is
 * chosen rather than dragged out. That is the difference between this and the
 * circle tool, and the reason it is worth being a separate tool rather than a
 * mode of that one.
 *
 * Rows of holes — a belt's adjustment holes, rivets along a strap — are
 * deliberately not here. A row is a *set* distributed along a path at a pitch,
 * so it is a `HoleRow` derived from a marking line (4.14), not repeated single
 * holes.
 */
export function createHardwareTool(
  nextId: () => string,
  options: () => HardwareOptions = () => DEFAULT_HARDWARE,
): Tool {
  let hoverMm: Vec2 | null = null;

  return {
    id: 'hardware',
    label: 'Hardware',
    cursor: 'crosshair',
    crosshair: 'clicks',

    onPointerMove(ctx, event) {
      hoverMm = event.at;
      ctx.invalidate();
    },

    onPointerDown(ctx, event) {
      if (event.button !== 0) return;

      const chosen = options();
      if ('unsized' in chosen) return;
      const partId = pieceUnder(ctx, [event.at]);
      if (partId === null) return;

      const featureId = nextId() as FeatureId;
      ctx.dispatch(
        addHardwareHole(
          partId,
          featureId,
          event.at,
          radiusOf(chosen.diameterMm),
          chosen.hardwareType,
          chosen.fastener,
        ),
      );
      ctx.store.select([featureId]);
    },

    notice(ctx) {
      const chosen = options();
      return 'unsized' in chosen
        ? problem('HARDWARE_NOT_SIZED', { name: chosen.unsized })
        : drawTargetNotice(ctx);
    },

    onKey(ctx) {
      hoverMm = null;
      ctx.invalidate();
    },

    buildOverlay(ctx): DisplayList {
      const chosen = options();
      if (hoverMm === null || 'unsized' in chosen || targetPart(ctx) === null) return { items: [] };

      // At true diameter, so what is previewed is what lands. A preview drawn
      // at a fixed pixel size would look the same for a 2 mm eyelet and a 6 mm
      // rivet, which are not remotely the same hole. The hardware's own width
      // goes round it, so an edge it would hang over is seen before the click.
      const radii = [
        radiusOf(chosen.diameterMm),
        ...(chosen.fastener === undefined ? [] : [quantise(chosen.fastener.widthMm / 2)]),
      ];
      const at = hoverMm;
      return {
        items: radii.map((radius) =>
          pathItem('hardware', Shapes.circle(at, radius), { widthPx: 1 }),
        ),
      };
    },

    onDeactivate(ctx) {
      hoverMm = null;
      ctx.invalidate();
    },
  };
}

/**
 * The radius, quantised.
 *
 * Halve **then** quantise: the stored number is the radius, so the radius is
 * what has to land on the 1e-4 mm grid. Quantising the typed diameter first
 * puts the radius on a 5e-5 grid whenever the last digit is odd — off the
 * quantum, in violation of CLAUDE.md invariant 8.
 */
function radiusOf(diameterMm: number): number {
  return quantise(diameterMm / 2);
}

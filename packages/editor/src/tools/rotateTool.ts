import { formatAngle } from '@leathercad/core';
import {
  pieceScope,
  selectedFeatureIds,
  transformFeatures,
  transformRefusal,
} from '@leathercad/document';
import type { FeatureId, Problem } from '@leathercad/domain';
import { MatOps, type Vec2 } from '@leathercad/geometry';
import { CANVAS, textItem, type DisplayList } from '@leathercad/render';

import type { Tool, ToolContext } from '../tool.js';
import { ANGLE_STEP } from './angleConstraint.js';
import { selectionPivot } from './selectionPivot.js';

/**
 * Turns the selection about its own centre.
 *
 * The angle is the angle *swept by the pointer* around that centre, not the
 * angle to the pointer — so grabbing anywhere and dragging turns the shape by
 * how far you went round, which is what a physical hand does to a piece of
 * leather on a bench.
 *
 * A parametric shape turns through its parameters and stays parametric: a
 * rotated rectangle is still a rectangle whose width you can retype.
 *
 * A piece's outline, or a part picked by its heading, turns the whole piece
 * about the outline's centre (Q30) — its slots and holes with it.
 */
type State =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'turning';
      readonly pivot: Vec2;
      /** The selection, each piece in it made whole: what turns. */
      readonly turning: readonly FeatureId[];
      readonly from: number;
      readonly angle: number;
      /** Why part of the selection is not turning, while it is not (X3). */
      readonly refusal: Problem | null;
    };

export function createRotateTool(): Tool {
  let state: State = { kind: 'idle' };

  const reset = (ctx: ToolContext): void => {
    if (state.kind === 'turning') ctx.store.rollback();
    state = { kind: 'idle' };
    ctx.invalidate();
  };

  return {
    id: 'rotate',
    label: 'Rotate',
    cursor: 'crosshair',
    crosshair: 'drags',

    onPointerDown(ctx, event) {
      if (event.button !== 0) return;

      const { document, selection } = ctx.store.getState();
      const scope = pieceScope(document.project, selectedFeatureIds(document.project, selection));
      const pivot = selectionPivot(document.project, new Set(scope.about));
      if (pivot === null) return;

      ctx.store.begin({ action: 'rotate' });
      state = {
        kind: 'turning',
        pivot,
        turning: scope.features,
        from: angleFrom(pivot, event.at),
        angle: 0,
        refusal: null,
      };
      ctx.invalidate();
    },

    onPointerMove(ctx, event) {
      if (state.kind !== 'turning') return;
      // Undo, or a command, cancelled the gesture under the pointer.
      if (!ctx.store.inTransaction) {
        state = { kind: 'idle' };
        ctx.invalidate();
        return;
      }

      const swept = angleFrom(state.pivot, event.at) - state.from;
      const angle = event.shiftKey ? Math.round(swept / ANGLE_STEP) * ANGLE_STEP : swept;
      const matrix = MatOps.fromRotationAround(state.pivot, angle);
      const { document } = ctx.store.getState();
      state = {
        ...state,
        angle,
        refusal: transformRefusal(document.project, state.turning, matrix),
      };

      ctx.store.preview(transformFeatures(state.turning, matrix, { action: 'rotate' }));
      ctx.invalidate();
    },

    onPointerUp(ctx) {
      if (state.kind !== 'turning') return;
      ctx.store.commit();
      state = { kind: 'idle' };
      ctx.invalidate();
    },

    onKey(ctx, event) {
      if (event.key !== 'Escape') return false;
      // Claimed only when it gives something up (U.5).
      const busy = state.kind !== 'idle';
      reset(ctx);
      return busy;
    },

    notice() {
      return state.kind === 'turning' ? state.refusal : null;
    },

    buildOverlay(): DisplayList {
      if (state.kind !== 'turning') return { items: [] };

      return {
        items: [
          textItem(
            'annotation',
            { x: state.pivot.x, y: state.pivot.y },
            formatAngle((state.angle * 180) / Math.PI),
            12,
            CANVAS.overlay.preview,
          ),
        ],
      };
    },

    onDeactivate(ctx) {
      reset(ctx);
    },
  };
}

function angleFrom(pivot: Vec2, at: Vec2): number {
  return Math.atan2(at.y - pivot.y, at.x - pivot.x);
}

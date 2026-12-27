import type { ArrangeAxis, ArrangeMode, FlipAxis } from '@leathercad/document';

import type { IconName } from './names.js';

/**
 * The faces of Flip in the right-click menu, beside its words. Drawn about an
 * axis in the fold's rhythm: one side solid, the other open, where it goes.
 * `horizontal` is left to right, about an upright axis.
 */
export const FLIP_ICON: Readonly<Record<FlipAxis, IconName>> = {
  horizontal: 'flip-lr',
  vertical: 'flip-ud',
};

/**
 * The faces of Align and Distribute (U.24c), one row per axis. `min` on the
 * vertical row is the bottom, as the board's Y goes up: the same drawing as
 * the left, turned a quarter.
 */
export const ARRANGE_ICON: Readonly<Record<ArrangeAxis, Readonly<Record<ArrangeMode, IconName>>>> =
  {
    x: {
      min: 'align-left',
      centre: 'align-centre-x',
      max: 'align-right',
      distribute: 'distribute-x',
    },
    y: {
      min: 'align-bottom',
      centre: 'align-centre-y',
      max: 'align-top',
      distribute: 'distribute-y',
    },
  };

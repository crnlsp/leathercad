import type { EdgeOf } from '@leathercad/render';

import { PointerValue } from './pointerValue.js';

/**
 * The edge the board lights up (9.24b): set while a field that measures a hole
 * from it has focus, or it is pointed at in the list of edges. One per window,
 * as the board is.
 */
export const edgeFocus = new PointerValue<EdgeOf | null>(null);

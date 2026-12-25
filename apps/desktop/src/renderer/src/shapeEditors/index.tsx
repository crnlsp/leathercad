import type { ParametricShape } from '@leathercad/domain';

import type { Refusal } from '../outlineSizes.js';
import { ArcEditor } from './ArcEditor.js';
import { CircleEditor } from './CircleEditor.js';
import { RectEditor } from './RectEditor.js';

/**
 * Picks the editor for a parametric shape.
 *
 * One switch, in one small file, and the shape-specific fields live in their
 * own modules — so `PropertyPanel` does not need to know what a rectangle is,
 * and a new leathercraft shape is a new file rather than another branch in a
 * component that already does five other things.
 *
 * A switch rather than a `Record<type, Component>` lookup on purpose: the
 * switch narrows `shape` for free, so an editor cannot be handed the wrong
 * variant, and the `never` check below turns a missing editor into a **compile
 * error** rather than something noticed in review. When a new shape lands, the
 * build stops here until it has a panel.
 */
export function ShapeEditor({
  shape,
  punched,
  refuseSize,
  refuseDiameter,
  onChange,
}: {
  shape: ParametricShape;
  /** A hole a punch makes, not a line cut or drawn. */
  punched?: boolean;
  /** Why a rectangle's new width or height is refused by the piece it is the outline of. */
  refuseSize?: (side: 'width' | 'height', size: number) => Refusal | null;
  /** Why a circle's new diameter is refused by what it is a hole for. */
  refuseDiameter?: (diameterMm: number) => Refusal | null;
  onChange: (shape: ParametricShape) => void;
}) {
  switch (shape.type) {
    case 'rect':
      return <RectEditor shape={shape} refuseSize={refuseSize} onChange={onChange} />;
    case 'circle':
      return (
        <CircleEditor
          shape={shape}
          punched={punched}
          refuseDiameter={refuseDiameter}
          onChange={onChange}
        />
      );
    case 'arc':
      return <ArcEditor shape={shape} onChange={onChange} />;
    default:
      return assertNever(shape);
  }
}

/**
 * Reached only if a `ParametricShape` variant has no case above — which the
 * compiler rejects, so this never runs. It exists to make that rejection
 * happen.
 */
function assertNever(shape: never): never {
  throw new Error(`No shape editor for ${JSON.stringify(shape)}`);
}

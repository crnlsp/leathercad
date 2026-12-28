import type { ParametricShape } from '@leathercad/domain';
import { cornerRoom, roundedRect, uniformRadii, type CornerRadii } from '@leathercad/geometry';
import { thumbnailPath } from '@leathercad/render';
import { useState } from 'react';

import { useI18n } from '../i18n.js';
import { Icon } from '../icons/Icon.js';
import { useKeysInSentences } from '../keyCaps.js';
import { NumberField } from '../NumberField.js';
import {
  CORNERS,
  cornerRefusal,
  sharedRadius,
  sizeRefusal,
  type Refusal,
} from '../outlineSizes.js';
import { Tooltip } from '../Tooltip.js';

type Rect = Extract<ParametricShape, { type: 'rect' }>;

/**
 * Size, corners and turn — where it is, *Position* says (QA U9). A corner larger than the corners
 * beside it leave is refused, with the largest that fits to take instead, and
 * a width or height its corners do not fit in, with the least they do — as
 * the chips on the board refuse them (U.14): stored, a radius that is never
 * the one drawn would be a size the pattern does not have.
 */
export function RectEditor({
  shape,
  refuseSize,
  onChange,
}: {
  shape: Rect;
  /** Why the piece cannot take a size its corners fit in: something locked would have to move. */
  refuseSize?: ((side: 'width' | 'height', size: number) => Refusal | null) | undefined;
  onChange: (shape: Rect) => void;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const words = { t, enter: keys['enter'] ?? '' };
  const shared = sharedRadius(shape.radii);
  // A rectangle whose corners differ opens showing each. From there it is the
  // maker's to say, so the four never fold away as the last is typed the same.
  const [each, setEach] = useState(shared === null);
  /** What `corners` leave for a radius they all take. */
  const refuse =
    (corners: readonly (keyof CornerRadii)[]) =>
    (radius: number): Refusal | null =>
      cornerRefusal(cornerRoom(shape.width, shape.height, shape.radii, corners), radius, words);
  const refuseSide =
    (side: 'width' | 'height') =>
    (size: number): Refusal | null =>
      sizeRefusal(shape.radii, side, size, words) ?? refuseSize?.(side, size) ?? null;
  const corner = (name: keyof CornerRadii) => (
    <NumberField
      key={name}
      label={t(`editor.${name}Radius`)}
      hideLabel
      value={shape.radii[name]}
      min={0}
      step={0.5}
      refuse={refuse([name])}
      onCommit={(radius) => onChange({ ...shape, radii: { ...shape.radii, [name]: radius } })}
    />
  );

  return (
    <>
      <NumberField
        label={t('editor.width')}
        value={shape.width}
        min={0.01}
        refuse={refuseSide('width')}
        onCommit={(width) => onChange({ ...shape, width })}
      />
      <NumberField
        label={t('editor.height')}
        value={shape.height}
        min={0.01}
        refuse={refuseSide('height')}
        onCommit={(height) => onChange({ ...shape, height })}
      />

      {/* One radius for all four, as the board's chip sets it; the button at its
          side asks for each. A div around both: a button in the label would
          join the field's name. */}
      <div className="field-with-action">
        <NumberField
          label={t('editor.corners')}
          value={shared}
          placeholder={t('editor.cornersDiffer')}
          min={0}
          step={0.5}
          refuse={refuse(CORNERS)}
          onCommit={(radius) => onChange({ ...shape, radii: uniformRadii(radius) })}
        />
        <Tooltip text={t('editor.eachCorner')}>
          <button
            type="button"
            className="field-action"
            data-testid="each-corner"
            aria-label={t('editor.eachCorner')}
            aria-pressed={each}
            onClick={() => setEach(!each)}
          >
            <Icon of="focus" size={14} />
          </button>
        </Tooltip>
      </div>
      <NumberField
        label={t('editor.turn')}
        value={(shape.rotation * 180) / Math.PI}
        suffix="°"
        step={5}
        precision={1}
        onCommit={(deg) => onChange({ ...shape, rotation: (deg * Math.PI) / 180 })}
      />

      {each && (
        // The piece itself says which radius is which: each field is at its corner.
        <div className="corner-map" role="group" aria-label={t('editor.cornerRadii')}>
          {corner('topLeft')}
          {corner('topRight')}
          <CornerMap shape={shape} />
          {corner('bottomLeft')}
          {corner('bottomRight')}
        </div>
      )}
    </>
  );
}

/** The box the rectangle is drawn into between its corners' fields. */
const MAP = { width: 84, height: 56 } as const;

/** The rectangle as it is drawn, its corners as round as they are typed. */
function CornerMap({ shape }: { shape: Rect }) {
  const outline = roundedRect({ x: 0, y: 0 }, shape.width, shape.height, shape.radii);
  return (
    <svg
      className="corner-map-shape"
      width={MAP.width}
      height={MAP.height}
      viewBox={`0 0 ${String(MAP.width)} ${String(MAP.height)}`}
      aria-hidden
    >
      <path d={thumbnailPath(outline, MAP)} />
    </svg>
  );
}

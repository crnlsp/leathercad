import type { CrosshairStop } from '@leathercad/editor';

import type { MessageKey, Translate } from '../../shared/i18n.js';
import { reading } from '../../shared/lengths.js';

/** Where the crosshair is, by what it caught (U.37). The grid is never snapped to. */
const PLACE: Readonly<Record<NonNullable<CrosshairStop['on']>, MessageKey>> = {
  endpoint: 'crosshair.on.endpoint',
  midpoint: 'crosshair.on.midpoint',
  centre: 'crosshair.on.centre',
  intersection: 'crosshair.on.intersection',
  guide: 'crosshair.on.guide',
  'on-path': 'crosshair.on.onPath',
  grid: 'crosshair.at',
};

/** What the live region says when the crosshair stops or clicks: "x 12.0 mm, y 40.0 mm, on a midpoint". */
export function announceCrosshair({ at, on, did }: CrosshairStop, t: Translate): string {
  const place = t(on === null ? 'crosshair.at' : PLACE[on], {
    x: reading(at.x, 1),
    y: reading(at.y, 1),
  });
  if (did === 'moved') return place;
  return t(`crosshair.${did}`, { place });
}

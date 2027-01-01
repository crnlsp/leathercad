import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { announceCrosshair } from './crosshairWords.js';

/** What the live region says of the crosshair (U.37): where a click there lands. */

const { t } = createI18n('en');

describe('the crosshair in words', () => {
  it('says its place to the tenth, as a move is said, and what it is on', () => {
    expect(announceCrosshair({ at: { x: 12, y: -3.04 }, on: null, did: 'moved' }, t)).toBe(
      'x 12.0 mm, y −3.0 mm',
    );
    expect(announceCrosshair({ at: { x: 0, y: 60 }, on: 'midpoint', did: 'moved' }, t)).toBe(
      'x 0.0 mm, y 60.0 mm, on a midpoint',
    );
  });

  it('says a point placed, and what is held', () => {
    const at = { x: 1, y: 2 };
    expect(announceCrosshair({ at, on: null, did: 'placed' }, t)).toBe(
      'Placed at x 1.0 mm, y 2.0 mm',
    );
    expect(announceCrosshair({ at, on: 'endpoint', did: 'held' }, t)).toBe(
      'Holding at x 1.0 mm, y 2.0 mm, on a corner or an end',
    );
  });

  it('says it in inches to a maker who works in them', () => {
    const inches = createI18n('en', undefined, { length: 'in', area: 'ft2' }).t;
    expect(announceCrosshair({ at: { x: 25.4, y: 0 }, on: null, did: 'moved' }, inches)).toMatch(
      /^x 1\.0+ in, y 0\.0+ in$/,
    );
  });
});

import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { diameterRefusal, saidOf, widthRefusal } from './fastener.js';

const words = { t: createI18n('en').t, enter: 'Enter' };

describe('what is said of a hole’s hardware so far (9.3a)', () => {
  const stored = { name: 'Line 24 snap', widthMm: 14.3, line: 24 };

  it('is what the hole keeps, whatever was once waiting', () => {
    expect(saidOf(stored, { name: 'Old' }, 2)).toEqual({ said: stored, lacks: null });
  });

  it('waits for the half that is missing', () => {
    expect(saidOf(undefined, {}, 2)).toEqual({ said: {}, lacks: null });
    expect(saidOf(undefined, { name: 'Snap' }, 2)).toMatchObject({ lacks: 'width' });
    expect(saidOf(undefined, { widthMm: 9 }, 2)).toMatchObject({ lacks: 'name' });
  });

  it('is still what the hole keeps when the hole is wider, and says so', () => {
    // A file may hold it, and a hole scaled by itself comes to it.
    expect(saidOf(stored, {}, 10)).toEqual({ said: stored, lacks: 'wider' });
  });

  it('forgets a waiting width its hole has outgrown, and not the name', () => {
    expect(saidOf(undefined, { widthMm: 9 }, 10)).toEqual({ said: {}, lacks: null });
    expect(saidOf(undefined, { name: 'Snap' }, 10).said).toEqual({ name: 'Snap' });
  });
});

describe('a hole and its hardware, typed at odds (9.3a)', () => {
  it('refuses hardware its hole would let through, and offers the hole’s width', () => {
    expect(widthRefusal(14.3, 2, words)).toBeNull();
    expect(widthRefusal(4, 2, words)).toBeNull();
    expect(widthRefusal(3.5, 2, words)).toEqual({
      reason: 'The hole is 4 mm, and hardware is at least as wide. Enter uses 4 mm.',
      use: 4,
    });
  });

  it('refuses a hole wider than its hardware, and offers the hardware’s width', () => {
    const fastener = { name: 'Line 24 snap', widthMm: 14.3 };
    expect(diameterRefusal(20, undefined, words)).toBeNull();
    expect(diameterRefusal(14.3, fastener, words)).toBeNull();
    expect(diameterRefusal(15, fastener, words)).toEqual({
      reason: 'Line 24 snap is 14.3 mm, and its hole is no wider. Enter uses 14.3 mm.',
      use: 14.3,
    });
  });
});

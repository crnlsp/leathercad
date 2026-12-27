import { FIRST_PIECE_STEPS, type FirstPiece } from '@leathercad/platform';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  broughtBack,
  changed,
  isFinished,
  kept,
  lineFor,
  localDay,
  measured,
  moved,
  picked,
  pieceAt,
  postponed,
  sampled,
} from './firstPiece.js';

const WALLET = '/p/Wallet.lcp';
const OTHER = '/p/Other.lcp';
const start: FirstPiece = { shown: true, done: 0, path: null, askAfter: null };
const saved = changed(picked(start), WALLET);
const printed = measured(saved, '2026-12-27', WALLET);

describe('the first piece, step by step (9.42)', () => {
  it('goes from a template to one of the maker’s own', () => {
    expect(picked(start).done).toBe(1);
    expect(saved).toEqual({ ...start, done: 2, path: WALLET });
    expect(printed).toEqual({ ...saved, done: 3, askAfter: '2026-12-27' });
    expect(sampled(printed).done).toBe(4);
    expect(isFinished(kept(sampled(printed)))).toBe(true);
  });

  it('counts a piece the maker drew from nothing as picked too', () => {
    expect(changed(start, WALLET)).toEqual({ ...start, done: 2, path: WALLET });
  });

  it('leaves a step already done, or not reached yet, as it is', () => {
    expect(picked(saved)).toBe(saved);
    // Another project saved later is not the first piece.
    expect(changed(saved, OTHER)).toBe(saved);
    expect(measured(start, '2026-12-27', WALLET)).toBe(start);
    expect(sampled(saved)).toBe(saved);
    // A template saved before the sample was made is not a tested one.
    expect(kept(printed)).toBe(printed);
  });

  it('does nothing once the maker has closed it', () => {
    const closed = { ...start, shown: false };
    expect(picked(closed)).toBe(closed);
    expect(changed(closed, WALLET)).toBe(closed);
  });

  it('comes back where it was, or from the start once finished', () => {
    expect(broughtBack({ ...printed, shown: false })).toEqual(printed);
    expect(broughtBack({ ...kept(sampled(printed)), shown: false })).toEqual(start);
  });
});

describe('where the piece is (9.42)', () => {
  it('follows its file when it is renamed or saved elsewhere', () => {
    expect(moved(saved, WALLET, OTHER).path).toBe(OTHER);
    expect(moved(saved, OTHER, '/p/Third.lcp')).toBe(saved);
  });

  it('is here, elsewhere, or the project in front when its file is gone', () => {
    expect(pieceAt(saved, { open: true, active: WALLET, known: [WALLET] })).toBe('here');
    expect(pieceAt(saved, { open: true, active: OTHER, known: [WALLET, OTHER] })).toBe('elsewhere');
    expect(pieceAt(saved, { open: false, active: null, known: [WALLET] })).toBe('elsewhere');
    expect(pieceAt(saved, { open: true, active: OTHER, known: [OTHER] })).toBe('here');
    expect(pieceAt(saved, { open: false, active: null, known: [] })).toBe('none');
  });

  it('becomes the project that was measured in its place', () => {
    expect(measured(saved, '2026-12-27', OTHER).path).toBe(OTHER);
    expect(measured(saved, '2026-12-27', null).path).toBe(WALLET);
  });
});

describe('the line over the board (9.42)', () => {
  it('asks how it turned out from the next day, over that project only', () => {
    expect(lineFor(printed, WALLET, '2026-12-27')).toBeNull();
    expect(lineFor(printed, WALLET, '2026-12-28')).toBe('ask');
    expect(lineFor(printed, WALLET, '2027-01-03')).toBe('ask');
    expect(lineFor(printed, OTHER, '2026-12-28')).toBeNull();
    expect(lineFor(printed, null, '2026-12-28')).toBeNull();
    // The clock set back.
    expect(lineFor(printed, WALLET, '2026-12-01')).toBeNull();
  });

  it('asks again the day after a Not yet', () => {
    const later = postponed(printed, '2026-12-28');
    expect(lineFor(later, WALLET, '2026-12-28')).toBeNull();
    expect(lineFor(later, WALLET, '2026-12-29')).toBe('ask');
  });

  it('says when it is finished, until it is closed', () => {
    const finished = kept(sampled(printed));
    expect(lineFor(finished, OTHER, '2026-12-28')).toBe('finished');
    expect(lineFor({ ...finished, shown: false }, WALLET, '2026-12-28')).toBeNull();
    expect(lineFor({ ...printed, shown: false }, WALLET, '2026-12-28')).toBeNull();
  });
});

it('reads the day by this computer’s own calendar', () => {
  expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
});

it('never goes back a step, nor past the last, nor asks on the day it was printed', () => {
  const day = fc.integer({ min: 1, max: 28 }).map((n) => `2026-12-${String(n).padStart(2, '0')}`);
  const path = fc.constantFrom(WALLET, OTHER);
  const event = fc.oneof(
    fc.constant(picked),
    fc.constant(sampled),
    fc.constant(kept),
    path.map((to) => (at: FirstPiece) => changed(at, to)),
    fc.tuple(day, path).map(
      ([on, to]) =>
        (at: FirstPiece) =>
          measured(at, on, to),
    ),
    day.map((on) => (at: FirstPiece) => postponed(at, on)),
    fc.tuple(path, path).map(
      ([from, to]) =>
        (at: FirstPiece) =>
          moved(at, from, to),
    ),
  );
  fc.assert(
    fc.property(fc.array(event), day, (events, today) => {
      let at = start;
      for (const apply of events) {
        const next = apply(at);
        expect(next.done).toBeGreaterThanOrEqual(at.done);
        expect(next.done).toBeLessThanOrEqual(FIRST_PIECE_STEPS);
        at = next;
      }
      // From the second step on, there is a file to go back to.
      expect(at.path === null).toBe(at.done < 2);
      if (lineFor(at, at.path, today) === 'ask') expect(today > (at.askAfter ?? '')).toBe(true);
    }),
  );
});

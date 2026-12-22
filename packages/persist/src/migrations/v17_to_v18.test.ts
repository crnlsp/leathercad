import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { MigrationNote } from './note.js';
import { v17ToV18 } from './v17_to_v18.js';

/**
 * Thickness moves from each fold to its piece (9.1a, E1). What matters is that
 * the maker's number is kept, and that they are told where two folds of a
 * piece said different ones.
 */

const fold = (id: string, materialThicknessMm?: unknown) => ({
  id,
  kind: 'fold-line',
  name: id,
  ...(materialThicknessMm === undefined ? {} : { materialThicknessMm }),
});
const piece = (features: readonly object[]) => ({ id: 'p1', name: 'Shell', quantity: 1, features });

/** One piece migrated, with what was noted on the way. */
function migrated(features: readonly object[]) {
  const notes: MigrationNote[] = [];
  const document = v17ToV18({ id: 'doc', parts: [piece(features)] }, (note) => notes.push(note));
  const [part] = (document as { parts: Record<string, unknown>[] }).parts;
  return { part: part!, notes };
}

const said = fc.option(
  fc.integer({ min: 1, max: 100_000 }).map((n) => n / 10_000),
  { nil: undefined },
);

describe('v17 → v18: a piece says its thickness, not its folds', () => {
  it('gives the piece its folds’ largest thickness, and leaves none on a fold', () => {
    fc.assert(
      fc.property(fc.array(said, { maxLength: 6 }), (thicknesses) => {
        const { part, notes } = migrated(thicknesses.map((mm, i) => fold(`f${i}`, mm)));
        const values = thicknesses.filter((mm) => mm !== undefined);

        expect(part['leatherThicknessMm']).toBe(
          values.length === 0 ? undefined : Math.max(...values),
        );
        expect('leatherThicknessMm' in part).toBe(values.length > 0);
        // The folds are what they were, in their order, without the thickness.
        expect(part['features']).toEqual(thicknesses.map((_, i) => fold(`f${i}`)));
        // Noted exactly when two folds said different things.
        expect(notes).toHaveLength(new Set(values).size > 1 ? 1 : 0);
      }),
    );
  });

  it('says which piece, what its folds said and what was kept, when they disagree', () => {
    const { notes } = migrated([fold('a', 0.8), fold('b', 1.6), fold('c', 0.8)]);
    expect(notes).toEqual([
      {
        kind: 'fold-thickness-differed',
        partId: 'p1',
        partName: 'Shell',
        saidMm: [0.8, 1.6],
        keptMm: 1.6,
      },
    ]);
  });

  it('takes a fold that said nothing for no disagreement', () => {
    const { part, notes } = migrated([fold('a', 1.2), fold('b')]);
    expect(part['leatherThicknessMm']).toBe(1.2);
    expect(notes).toEqual([]);
  });

  it('reads a thickness of 0, which the old format allowed, as not said', () => {
    // The new one refuses 0 on a piece, and a file that opened must still open.
    const { part, notes } = migrated([fold('a', 0)]);
    expect('leatherThicknessMm' in part).toBe(false);
    expect(notes).toEqual([]);
    expect(migrated([fold('a', 0), fold('b', 1.2)])).toMatchObject({
      part: { leatherThicknessMm: 1.2 },
      notes: [],
    });
  });

  it('hands on a thickness the old format refused, for the schema to refuse', () => {
    for (const bad of ['1.2', -1, null]) {
      expect(migrated([fold('a', bad), fold('b', 1.2)])).toMatchObject({
        part: { leatherThicknessMm: bad },
        notes: [],
      });
    }
  });

  it('touches nothing but folds, and never the document it was given', () => {
    const marking = { id: 'm', kind: 'marking-line', materialThicknessMm: 'a newer build’s' };
    const before = { id: 'doc', later: 1, parts: [piece([marking, fold('a', 1.2)])] };
    const copy = structuredClone(before);
    expect(v17ToV18(before, () => undefined)).toEqual({
      id: 'doc',
      later: 1,
      parts: [{ ...piece([marking, fold('a')]), leatherThicknessMm: 1.2 }],
    });
    expect(before).toEqual(copy);
  });

  it('survives a document that is not shaped like one', () => {
    for (const odd of [null, 'text', [], { parts: 'none' }, { parts: [null, { features: 3 }] }]) {
      expect(v17ToV18(odd, () => undefined)).toEqual(odd);
    }
    expect(v17ToV18({ parts: [{ features: [null, 7] }] }, () => undefined)).toEqual({
      parts: [{ features: [null, 7] }],
    });
  });
});

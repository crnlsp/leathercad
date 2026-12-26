import { QUANTUM_MM, approxEq } from '@leathercad/core';
import type { Vec2 } from '@leathercad/geometry';

import type { Cause } from './feature.js';

/**
 * A plain copy of `value` as JSON would hold it, absent fields left out, and a
 * path's segments written as one text: what an acceptance stores of it.
 *
 * An outline drawn as a path is the bulk of a cause, and each warning accepted
 * on its piece stores it again. As objects, a hundred of a traced outline were
 * more values than a file may hold; as text each is one, a quarter as long. The
 * values are the ones the project stores, written exactly. A cause from an older
 * file, segments and all, comes out as one written now.
 *
 * Copied once for as long as `value` lives: the model never changes a value in
 * place, and every warning, on every edit, reads the same few.
 */
export function asCause(value: unknown): Cause {
  if (typeof value !== 'object' || value === null) return plain(value);
  const known = copies.get(value);
  if (known !== undefined) return known;
  const copy = plain(value);
  copies.set(value, copy);
  return copy;
}

const copies = new WeakMap<object, Cause>();

function plain(value: unknown): Cause {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, inner]) => inner !== undefined)
        .map(([key, inner]) => [
          key,
          (key === 'segments' ? segmentsText(inner) : null) ?? plain(inner),
        ]),
    );
  }
  return null;
}

/** What each kind of segment is written as, in order, after its kind. */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  line: ['a', 'b'],
  arc: ['centre', 'radius', 'startAngle', 'sweepAngle'],
  cubic: ['p0', 'p1', 'p2', 'p3'],
};

/** Stands for the point the segment before ended at: most start there, and it is half an outline. */
const JOINED = '~';

/**
 * A path's segments as text: `line 0,0 100,0 line ~ 100,50 …`, each number in
 * the shortest form that reads back as the same one. Null for anything else a
 * file may hold, or for more than is written here.
 */
function segmentsText(segments: unknown): string | null {
  if (!Array.isArray(segments)) return null;
  const words: string[] = [];
  for (const segment of segments as readonly unknown[]) {
    if (!isRecord(segment)) return null;
    const kind = segment['kind'];
    const fields = typeof kind === 'string' && Object.hasOwn(FIELDS, kind) ? FIELDS[kind] : null;
    if (!fields || Object.keys(segment).length !== fields.length + 1) return null;
    words.push(String(kind));
    for (const field of fields) {
      const value = segment[field];
      if (!isPoint(value) && typeof value !== 'number') return null;
      const word = isPoint(value) ? `${value.x},${value.y}` : String(value);
      const before = words.at(-2);
      words.push(field === fields[0] && before === word ? JOINED : word);
    }
  }
  return words.join(' ');
}

/** The words of a segments text, each segment's start written out. */
const wordsOf = (text: string): readonly string[] =>
  text.split(' ').map((word, i, all) => (word === JOINED ? (all[i - 2] ?? word) : word));

/** How far the points of one outline lie from another's: the first, and between which. */
export interface Shift {
  readonly first: Vec2;
  readonly least: Vec2;
  readonly most: Vec2;
}

/**
 * How far each point of one segments text lies from the same point of another,
 * or null where they are not alike in all else, to the storage quantum.
 */
export function shiftBetween(was: string, is: string): Shift | null {
  if (was === is) return STILL;
  const [before, now] = [wordsOf(was), wordsOf(is)];
  if (before.length !== now.length) return null;
  const by: Vec2[] = [];
  for (const [i, word] of before.entries()) {
    const other = now[i]!;
    const [a, b] = [pointOf(word), pointOf(other)];
    if (a !== null && b !== null) by.push({ x: b.x - a.x, y: b.y - a.y });
    else if (word !== other && !approxEq(Number(word), Number(other), QUANTUM_MM)) return null;
  }
  const [first] = by;
  if (first === undefined) return STILL;
  const across = (of: (a: number, b: number) => number): Vec2 =>
    by.reduce((most, { x, y }) => ({ x: of(most.x, x), y: of(most.y, y) }), first);
  return { first, least: across(Math.min), most: across(Math.max) };
}

const NOWHERE: Vec2 = { x: 0, y: 0 };
const STILL: Shift = { first: NOWHERE, least: NOWHERE, most: NOWHERE };

/** A word that is a point, `x,y`; null for a kind or a number. */
function pointOf(word: string): Vec2 | null {
  const comma = word.indexOf(',');
  return comma < 0 ? null : { x: Number(word.slice(0, comma)), y: Number(word.slice(comma + 1)) };
}

export const isRecord = (value: unknown): value is { readonly [key: string]: Cause } =>
  value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);

/** A point as the model stores one: exactly `x` and `y`. */
export function isPoint(value: unknown): value is Vec2 {
  return (
    isRecord(value) &&
    Object.keys(value).length === 2 &&
    typeof value['x'] === 'number' &&
    typeof value['y'] === 'number'
  );
}

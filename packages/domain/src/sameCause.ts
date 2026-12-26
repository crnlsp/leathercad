import { FILE_STEP, QUANTUM_MM, approxEq, type Mm } from '@leathercad/core';
import { MatOps, Vec2Ops, type Vec2 } from '@leathercad/geometry';

import { isPoint, isRecord, shiftBetween, type Shift } from './cause.js';
import type { Cause, FeatureId } from './feature.js';

/**
 * One stored feature a warning was found from, as an acceptance holds it.
 * Every value in it is one the project stores.
 */
export interface CauseFeature {
  readonly [more: string]: Cause;
  readonly id: FeatureId;
  readonly kind: string;
  readonly source: Cause;
}

/**
 * Whether two causes are the same, wherever each piece in them lies: every
 * piece may have moved by a translation of its own.
 *
 * A mirror may tie two pieces together, and holds in its axis and glide where
 * both lie. So it is the same mirror when it is the old one with both moves
 * taken into it. A counterpart moved whole has another axis and the same
 * leather; an original moved under what is drawn on its counterpart has the
 * same axis, and is a change.
 *
 * Numbers compare within the storage quantum: no stored parameter differs by
 * less. A mirror's angle is no such number: a file rounds it, and how far off
 * that puts an image grows with how far it was moved, so that is reckoned in.
 *
 * Both are as `asCause` writes them. One comparison is made for a run over many
 * warnings, because those of one piece hold the same outline.
 */
export function causeComparison(): (a: Cause, b: Cause) => boolean {
  const shifts = shiftsOnce();
  return (a, b) => sameCause(a, b, shifts);
}

function sameCause(a: Cause, b: Cause, shifts: Shifts): boolean {
  const before = featuresIn(a);
  const now = featuresIn(b);
  if (before === null || now === null) return sameWithin(a, b, { by: null, within: 0 }, shifts);
  if (before.length !== now.length) return false;

  // By piece; the one the warning is about is not named.
  const moves = new Map<Cause | undefined, Move>();
  const moveOf = ({ piece }: CauseFeature): Move => {
    const move = moves.get(piece) ?? { by: null, within: 0 };
    moves.set(piece, move);
    return move;
  };

  let ties: Tie[] = [];
  for (const [i, was] of before.entries()) {
    const is = now[i]!;
    const to = moveOf(is);
    const onItsOriginal = (key: string, holder: Cause | undefined, carry: Carry = asItIs) => {
      const original = now.find(({ id }) => id === field(holder, key));
      const from = original === undefined ? to : moveOf(original);
      // On one piece, only a mirror holds where it lies in numbers of its own.
      if (from !== to || carry !== asItIs) ties.push({ from, to, carry });
    };
    const [wasMirror, isMirror] = [mirrorOf(was), mirrorOf(is)];
    if (wasMirror !== null && isMirror !== null) {
      if (!sameWithin(withoutPlace(was), withoutPlace(is), to, shifts)) return false;
      const carry = carriedBetween(wasMirror, isMirror);
      if (carry === null) return false;
      onItsOriginal('sourceId', is.source, carry);
    } else {
      if (!sameWithin(was, is, to, shifts)) return false;
      onItsOriginal('sourceId', is.source);
      onItsOriginal('foldId', field(field(is.source, 'op'), 'axis'));
    }
  }

  // Each once its original's move is known: a counterpart with nothing drawn
  // on it has only its mirror to say where it went.
  while (ties.length > 0) {
    const ready = ties.filter((tie) => tie.from.by !== null);
    if (ready.length === 0) return false;
    for (const { from, to, carry } of ready) {
      const carried = carry(from.by!);
      const within = from.within + carried.within;
      if (to.by === null) {
        to.by = carried.by;
        to.within = within;
      } else if (!alike(to.by, carried.by, to.within + within)) return false;
    }
    ties = ties.filter((tie) => !ready.includes(tie));
  }
  return true;
}

/** How far a piece moved, once a point of it has said, and how far off that may be. */
interface Move {
  by: Vec2 | null;
  within: Mm;
}

/** Where a move of the original takes what is made from it, and how far off that may be. */
type Carry = (by: Vec2) => { readonly by: Vec2; readonly within: Mm };

/** It lies on it. Across two pieces only in a file from before Q11, and then they are not apart. */
const asItIs: Carry = (by) => ({ by, within: 0 });

/** What holds one piece's move to another's. */
interface Tie {
  readonly from: Move;
  readonly to: Move;
  readonly carry: Carry;
}

/** A feature's reflection about a line of its own, as the model stores it. */
interface Mirror {
  readonly origin: Vec2;
  readonly angleRad: number;
  readonly glideMm: Mm;
}

/**
 * How far a piece may have been from both places when a save rounded its mirror
 * line's angle: carried off, saved, and brought back, the net move says nothing
 * of the journey. A board's reach; what it lets by is a file's step of it,
 * 0.002 mm between the two sides.
 */
const AWAY_MM: Mm = 2000;

/**
 * How a counterpart moved, its mirror line and glide having gone from one to
 * the other, for each way its original may have. Null when it was turned.
 *
 * With `R` the reflection's turn about a point, a point `p` was imaged at
 * `R(p - o) + o + g`, and now at `R(p + by - o') + o' + g'`: apart by
 * `R(by + o - o') + (o' - o) + (g' - g)`, which no `p` is in.
 *
 * Both angles are taken as one, and it is up to half a file's step from the
 * angle the lines were moved at. `R` turns what it is given by twice that, and
 * a glide goes along the line, by once. A save on the way, further out than
 * either, turned it there: hence `AWAY_MM`.
 */
function carriedBetween(was: Mirror, now: Mirror): Carry | null {
  // A line half a turn round is the same line, its glide the other way.
  const halfTurns = Math.round((now.angleRad - was.angleRad) / Math.PI);
  if (!approxEq(now.angleRad - halfTurns * Math.PI, was.angleRad, FILE_STEP)) return null;
  const glideMm = (halfTurns % 2 === 0 ? now.glideMm : -now.glideMm) - was.glideMm;

  const along = Vec2Ops.vec(Math.cos(was.angleRad), Math.sin(was.angleRad));
  const turn = MatOps.fromMirror({ x: 0, y: 0 }, was.angleRad);
  const line = Vec2Ops.sub(now.origin, was.origin);
  return (by) => {
    const reflected = Vec2Ops.sub(by, line);
    const image = MatOps.applyDirection(turn, reflected);
    return {
      by: Vec2Ops.add(Vec2Ops.add(image, line), Vec2Ops.scale(along, glideMm)),
      within: FILE_STEP * (AWAY_MM + Vec2Ops.len(reflected) + Math.abs(glideMm) / 2),
    };
  };
}

/** Whether two moves are one, to the storage quantum and `within` more. */
function alike(a: Vec2, b: Vec2, within: Mm): boolean {
  return approxEq(a.x, b.x, QUANTUM_MM + within) && approxEq(a.y, b.y, QUANTUM_MM + within);
}

/** A cause that is a list of features, or null when it is anything else a file may hold. */
function featuresIn(cause: Cause): readonly CauseFeature[] | null {
  if (!Array.isArray(cause)) return null;
  const all: readonly Cause[] = cause;
  return all.every(isFeature) ? all : null;
}

const isFeature = (cause: Cause): cause is CauseFeature =>
  typeof field(cause, 'id') === 'string' &&
  typeof field(cause, 'kind') === 'string' &&
  field(cause, 'source') !== undefined;

function field(cause: Cause | undefined, key: string): Cause | undefined {
  return isRecord(cause) ? cause[key] : undefined;
}

/** The reflection of a feature mirrored about a line of its own; null for any other. */
function mirrorOf({ source }: CauseFeature): Mirror | null {
  const op = field(source, 'op');
  const axis = field(op, 'axis');
  const [origin, angleRad, glideMm] = [
    field(axis, 'origin'),
    field(axis, 'angleRad'),
    field(op, 'glideMm'),
  ];
  return origin !== undefined &&
    isPoint(origin) &&
    typeof angleRad === 'number' &&
    typeof glideMm === 'number'
    ? { origin, angleRad, glideMm }
    : null;
}

/** A mirrored feature without the line and the glide, which `mirrorOf` reads as one. */
function withoutPlace(feature: CauseFeature): Cause {
  return { ...feature, source: { sourceId: field(feature.source, 'sourceId') ?? null } };
}

/**
 * Whether two causes are the same with every point of `a` moved as the first
 * one was. `shifts` holds how two outlines lie, once that has been worked out.
 */
function sameWithin(a: Cause, b: Cause, move: Move, shifts: Shifts): boolean {
  if (isPoint(a) && isPoint(b)) {
    const by = (move.by ??= { x: b.x - a.x, y: b.y - a.y });
    return approxEq(a.x + by.x, b.x, QUANTUM_MM) && approxEq(a.y + by.y, b.y, QUANTUM_MM);
  }
  if (typeof a === 'number' && typeof b === 'number') return approxEq(a, b, QUANTUM_MM);
  if (Array.isArray(a) && Array.isArray(b)) {
    const right: readonly Cause[] = b;
    return (
      a.length === right.length &&
      a.every((item: Cause, i) => sameWithin(item, right[i] ?? null, move, shifts))
    );
  }
  if (!isRecord(a) || !isRecord(b)) return a === b;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const [was, is] = [a[key] ?? null, b[key] ?? null];
      return key === 'segments' && typeof was === 'string' && typeof is === 'string'
        ? sameOutline(shifts(was, is), move)
        : key in b && sameWithin(was, is, move, shifts);
    })
  );
}

/** Whether an outline is the same, every point of it moved as the piece was. */
function sameOutline(shift: Shift | null, move: Move): boolean {
  if (shift === null) return false;
  const by = (move.by ??= shift.first);
  return [shift.least, shift.most].every(
    ({ x, y }) => approxEq(x, by.x, QUANTUM_MM) && approxEq(y, by.y, QUANTUM_MM),
  );
}

/** How one outline lies from another, as text (`shiftBetween`). */
type Shifts = (was: string, is: string) => Shift | null;

/** `shiftBetween`, each two outlines worked out once. */
function shiftsOnce(): Shifts {
  const known = new Map<string, Map<string, Shift | null>>();
  return (was, is) => {
    if (was === is) return shiftBetween(was, is);
    const from = known.get(is) ?? new Map<string, Shift | null>();
    known.set(is, from);
    const found = from.get(was);
    if (found !== undefined) return found;
    const shift = shiftBetween(was, is);
    from.set(was, shift);
    return shift;
  };
}

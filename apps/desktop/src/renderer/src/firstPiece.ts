import { FIRST_PIECE_STEPS, type FirstPiece } from '@leathercad/platform';

/**
 * The first piece's checklist (9.42): five steps, always in order, from a
 * template to one of the maker's own. The first day ends with a print to cut;
 * the next one asks how the sample turned out, which is the reason to come
 * back. Each function answers `at` itself where its step does not apply, so a
 * caller can tell that nothing changed.
 */

/** The steps, by the words they are shown with. */
export const FIRST_PIECE = ['pick', 'change', 'measure', 'sample', 'keep'] as const;
export type FirstPieceStep = (typeof FIRST_PIECE)[number];

/** The templates the first step suggests: small enough to make in an evening. */
export const FIRST_PIECE_TEMPLATES = [
  'builtin:card-holder',
  'builtin:key-fob',
  'builtin:coaster',
] as const;

/** `at` with one more step done, if that step is the one it has reached. */
function after(at: FirstPiece, step: FirstPieceStep, changes?: Partial<FirstPiece>): FirstPiece {
  if (!at.shown || FIRST_PIECE[at.done] !== step) return at;
  return { ...at, ...changes, done: at.done + 1 };
}

/** A project was started from a template. */
export const picked = (at: FirstPiece): FirstPiece => after(at, 'pick');

/** A project was changed and saved at `path`: drawn from nothing, it was picked too. */
export function changed(at: FirstPiece, path: string): FirstPiece {
  const from = picked(at);
  const next = after(from, 'change', { path });
  return next === from ? at : next;
}

/** The print measured true. `path` is the project it was printed from, when it has a file. */
export const measured = (at: FirstPiece, today: string, path: string | null): FirstPiece =>
  after(at, 'measure', { askAfter: today, path: path ?? at.path });

/** The sample is not made yet: asked about again from tomorrow. */
export const postponed = (at: FirstPiece, today: string): FirstPiece =>
  FIRST_PIECE[at.done] === 'sample' ? { ...at, askAfter: today } : at;

/** The sample was made, and the maker has said how it turned out. */
export const sampled = (at: FirstPiece): FirstPiece => after(at, 'sample');

/** The project was saved as a template. */
export const kept = (at: FirstPiece): FirstPiece => after(at, 'keep');

/** The piece's file is at `to` now: renamed, or saved elsewhere. */
export const moved = (at: FirstPiece, from: string, to: string): FirstPiece =>
  at.path === from && from !== to ? { ...at, path: to } : at;

export const isFinished = (at: FirstPiece): boolean => at.done >= FIRST_PIECE_STEPS;

/** Asked for from Help: where it was left, or from the start once it was finished. */
export const broughtBack = (at: FirstPiece): FirstPiece =>
  isFinished(at) ? { shown: true, done: 0, path: null, askAfter: null } : { ...at, shown: true };

/**
 * Whether a step about the piece can be done in the window as it is: `here`,
 * `elsewhere` when its project has to be opened first, or `none`. A piece
 * whose file is no longer known of is whichever project is in front, so a file
 * moved outside the app never strands the maker.
 */
export function pieceAt(
  at: FirstPiece,
  window: {
    /** Whether a project is in front, and its file if it has one. */
    readonly open: boolean;
    readonly active: string | null;
    /** The files that can be opened: the recent projects, and the open tabs'. */
    readonly known: readonly string[];
  },
): 'here' | 'elsewhere' | 'none' {
  if (at.path !== null && at.path === window.active) return 'here';
  if (at.path !== null && window.known.includes(at.path)) return 'elsewhere';
  return window.open ? 'here' : 'none';
}

/** What is said over the board, if anything: `active` is the file of the project in front. */
export function lineFor(
  at: FirstPiece,
  active: string | null,
  today: string,
): 'ask' | 'finished' | null {
  if (!at.shown) return null;
  if (isFinished(at)) return 'finished';
  const due = at.askAfter !== null && today > at.askAfter;
  return FIRST_PIECE[at.done] === 'sample' && due && at.path !== null && at.path === active
    ? 'ask'
    : null;
}

/** The day by this computer's calendar, as `2026-12-27`, which compares as days do. */
export function localDay(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

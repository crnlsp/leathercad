/**
 * What a dialog is for, which decides where its focus starts (U.27): one
 * rule for every dialog, so Enter does what a maker learnt it does.
 *
 * - `destroys`: one of its actions loses work — Delete, *Don't save*, Move to
 *   Trash. Focus starts on Cancel, so Enter loses nothing (ADR 0009).
 * - `acts`: it does one thing and nothing is lost — Export, Print, Recover.
 *   Focus starts on that main action, so Enter does it.
 * - `asks`: it needs words or a choice before anything — a name, a search,
 *   a section of Settings. Focus starts on its first control.
 * - `tells`: something to read, and Close.
 */
export type DialogKind = 'destroys' | 'acts' | 'asks' | 'tells';

/** The places a dialog's focus can start: its main action, Cancel (or Close), its body's first stop, the ✕. */
export type FocusStop = 'main' | 'cancel' | 'body' | 'close';

const ORDER: Record<DialogKind, readonly FocusStop[]> = {
  destroys: ['cancel', 'body', 'close'],
  acts: ['main', 'cancel', 'body', 'close'],
  asks: ['body', 'main', 'cancel', 'close'],
  tells: ['cancel', 'body', 'close'],
};

/**
 * Where focus starts in a dialog of `kind`, among the stops it has that can
 * take it — a disabled main action cannot. The ✕ is always there, last.
 */
export function firstFocus(kind: DialogKind, available: ReadonlySet<FocusStop>): FocusStop {
  return ORDER[kind].find((stop) => available.has(stop)) ?? 'close';
}

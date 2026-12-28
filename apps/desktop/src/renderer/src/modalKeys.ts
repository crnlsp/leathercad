/** Keys that belong to the dialog on top (U.20). */

/**
 * Where Tab goes from stop `index` of a dialog's `count` (U.20): round from
 * the last to the first and back, and into the dialog from outside it (-1),
 * at the end Tab was heading for. Null where the browser's own step stays
 * inside, and for a dialog with nothing to stop on.
 */
export function wrapTab(index: number, count: number, back: boolean): number | null {
  if (count === 0) return null;
  if (index < 0) return back ? count - 1 : 0;
  if (back) return index === 0 ? count - 1 : null;
  return index === count - 1 ? 0 : null;
}

/**
 * Where Tab goes when nothing in the dialog has the focus, `last` having had
 * it among the stops `before`: on from there. Enter in a field lets the focus
 * go, and a control can go with what it did; starting again from the ✕ lost
 * the maker their place. A `last` that is gone gives way to what stood beside
 * it. Null for a dialog with nothing to stop on.
 */
export function resumeTab<T>(
  before: readonly T[],
  last: T | null,
  now: readonly T[],
  back: boolean,
): T | null {
  const step = back ? -1 : 1;
  const round = now.at(back ? -1 : 0) ?? null;
  if (last === null) return round;
  const at = now.indexOf(last);
  if (at !== -1) return now[at + step] ?? round;
  for (let i = before.indexOf(last) + step; i >= 0 && i < before.length; i += step) {
    if (now.includes(before[i]!)) return before[i]!;
  }
  return round;
}

/**
 * A field's edit is over, by Enter or Escape. In a panel the window's keys are
 * wanted next — a tool's letter, an arrow — so the field lets the focus go; in
 * a dialog there is nothing behind it, and it stays where the maker is.
 */
export function editOver(field: HTMLElement): void {
  if (field.closest('[aria-modal="true"]') === null) field.blur();
}

/**
 * A button that goes once it is pressed leaves the focus on the cell of the
 * field it was about: in the panel still, with Tab going on into the field. Not
 * in the field, which would keep the Ctrl+Z meant for what the button did.
 */
export function restOnCellOf(field: HTMLElement | null): void {
  const cell = field?.closest('label');
  if (cell === null || cell === undefined) return;
  cell.tabIndex = -1;
  cell.focus();
}

const STOPS = 'a[href], button, input, textarea, [tabindex]';

/** A dialog's tab stops, in order: enabled, shown, and not taken out of Tab's way. */
export function stopsIn(dialog: Element): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(STOPS)].filter(
    (element) =>
      element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0,
  );
}

/** The dialog on top: the one opened last (`Dialog`). */
function topDialog(document: Document): Element | null {
  return [...document.querySelectorAll('[aria-modal="true"]')].at(-1) ?? null;
}

/** The last stop to have the focus in a dialog, and the stops there were then. */
interface Held {
  readonly stop: HTMLElement;
  readonly stops: HTMLElement[];
}

/**
 * Notes, for each dialog, what in it had the focus last: where the focus goes
 * back to when a key finds it on nothing. Installed before the rules below.
 */
export function noteFocusInDialogs(document: Document): WeakMap<Element, Held> {
  const held = new WeakMap<Element, Held>();
  document.addEventListener(
    'focusin',
    ({ target }) => {
      const dialog = target instanceof HTMLElement ? target.closest('[aria-modal="true"]') : null;
      if (dialog !== null)
        held.set(dialog, { stop: target as HTMLElement, stops: stopsIn(dialog) });
    },
    true,
  );
  return held;
}

/**
 * Keeps Tab inside the dialog on top (U.20). Every dialog says it is modal,
 * and its backdrop takes the pointer, but Tab walked out of it into the
 * window behind, where a key could act on what the dialog hides. Installed
 * once, for every dialog. A menu open in it keeps its own Tab, which closes it.
 */
export function keepTabInDialogs(document: Document, held: WeakMap<Element, Held>): void {
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      const dialog = topDialog(document);
      if (dialog === null) return;
      const active = document.activeElement;
      if (active?.closest('[role="menu"], [role="listbox"]')) return;
      const stops = stopsIn(dialog);
      const had = held.get(dialog);
      if (had !== undefined && (active === null || active === document.body)) {
        event.preventDefault();
        resumeTab(had.stops, had.stop, stops, event.shiftKey)?.focus();
        return;
      }
      const next = wrapTab(stops.indexOf(active as HTMLElement), stops.length, event.shiftKey);
      if (next === null) return;
      event.preventDefault();
      stops[next]?.focus();
    },
    true,
  );
}

/**
 * Keeps the window's keys out from behind the dialog on top (X19, U.25). A
 * dialog stops the keys pressed inside it, but one whose focused button went
 * away or was disabled — *Print* while its job goes — left the focus on the
 * page, where Escape no longer closed it and Ctrl+N opened a tab under it. A
 * key pressed outside the dialog is taken from the window, the focus goes back
 * to what last had it there, and the dialog hears the key as if it had been
 * pressed there. Installed once, on the window, before anything else hears a
 * key.
 *
 * Enter and Space never press a button this way: the maker was not on one.
 * A field lets the focus go at Enter, and a second Enter pressed the ✕ — in
 * Print's calibration, throwing away what had been measured (QA2-1).
 */
export function keepKeysInDialogs(window: Window, held: WeakMap<Element, Held>): void {
  const { document } = window;
  window.addEventListener(
    'keydown',
    (event) => {
      // Tab has its own rule, which brings the focus back the same way; and
      // the copy sent below is not taken a second time.
      if (event.key === 'Tab' || !event.isTrusted) return;
      const dialog = topDialog(document);
      if (dialog === null) return;
      const target = event.target instanceof Element ? event.target : null;
      // A menu opened from the dialog is drawn outside it, and keeps its keys.
      if (target !== null && (dialog.contains(target) || target.closest('[role="menu"]') !== null))
        return;
      event.stopImmediatePropagation();
      // A modifier alone asks for nothing yet: Shift before Tab must leave Tab its place.
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      const stops = stopsIn(dialog).filter((each) => each.dataset['aside'] === undefined);
      const had = held.get(dialog)?.stop;
      const stop = had !== undefined && stops.includes(had) ? had : stops[0];
      stop?.focus();
      const presses = event.key === 'Enter' || event.key === ' ';
      if (presses && stop?.matches('input[type="text"], textarea') !== true) event.preventDefault();
      const copy = new KeyboardEvent('keydown', event);
      (stop ?? dialog).dispatchEvent(copy);
      if (copy.defaultPrevented) event.preventDefault();
    },
    true,
  );
}

/**
 * Gives the focus back to what had it before a dialog opened, once the last
 * dialog has closed (U.19). Without it, Esc out of Print or Settings left the
 * focus on nothing, and a maker on the keys started again from the top of
 * the window. Installed once, for every dialog. A dialog that sends the focus
 * somewhere itself, or whose opener is gone, is left as it is. One that came
 * over another by itself gives it back to what had it there (QA2-7) — and
 * until then the one under it is out of reach of the keys and a screen reader:
 * one dialog at a time.
 */
export function returnFocusFromDialogs(document: Document, held: WeakMap<Element, Held>): void {
  let before: HTMLElement | null = null;
  let top: Element | null = null;
  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('[aria-modal="true"]') === null) {
        before = target;
      }
    },
    true,
  );
  new MutationObserver(() => {
    const now = topDialog(document);
    // Before the focus is given back: what is inert takes none.
    for (const under of document.querySelectorAll<HTMLElement>('.dialog-backdrop')) {
      under.inert = now !== null && !under.contains(now);
    }
    const closed = top !== null && !top.isConnected;
    top = now;
    const to = now === null ? before : (held.get(now)?.stop ?? null);
    if (!closed || to === null || !to.isConnected) return;
    const active = document.activeElement;
    if (active === null || active === document.body) to.focus();
  }).observe(document.body, { childList: true, subtree: true });
}

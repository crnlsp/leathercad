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

const STOPS = 'a[href], button, input, textarea, [tabindex]';

/** A dialog's tab stops, in order: enabled, shown, and not taken out of Tab's way. */
export function stopsIn(dialog: Element): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(STOPS)].filter(
    (element) =>
      element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0,
  );
}

/**
 * Keeps Tab inside the dialog on top (U.20). Every dialog says it is modal,
 * and its backdrop takes the pointer, but Tab walked out of it into the
 * window behind, where a key could act on what the dialog hides. Installed
 * once, for every dialog. A menu open in it keeps its own Tab, which closes it.
 */
export function keepTabInDialogs(document: Document): void {
  // The last stop to have the focus, and the stops there were then (`resumeTab`).
  let held: { dialog: Element; stop: HTMLElement; stops: HTMLElement[] } | null = null;
  document.addEventListener(
    'focusin',
    ({ target }) => {
      const dialog = target instanceof HTMLElement ? target.closest('[aria-modal="true"]') : null;
      if (dialog === null) return;
      held = { dialog, stop: target as HTMLElement, stops: stopsIn(dialog) };
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      const dialog = dialogs[dialogs.length - 1];
      if (dialog === undefined) return;
      const active = document.activeElement;
      if (active?.closest('[role="menu"], [role="listbox"]')) return;
      const stops = stopsIn(dialog);
      if (held?.dialog === dialog && (active === null || active === document.body)) {
        event.preventDefault();
        resumeTab(held.stops, held.stop, stops, event.shiftKey)?.focus();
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
 * into the dialog, and the dialog hears the key as if it had been pressed
 * there. Installed once, on the window, before anything else hears a key.
 */
export function keepKeysInDialogs(window: Window): void {
  const { document } = window;
  window.addEventListener(
    'keydown',
    (event) => {
      // Tab has its own rule, which brings the focus back the same way; and
      // the copy sent below is not taken a second time.
      if (event.key === 'Tab' || !event.isTrusted) return;
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      const dialog = dialogs[dialogs.length - 1];
      if (dialog === undefined) return;
      const target = event.target instanceof Element ? event.target : null;
      // A menu opened from the dialog is drawn outside it, and keeps its keys.
      if (target !== null && (dialog.contains(target) || target.closest('[role="menu"]') !== null))
        return;
      event.stopImmediatePropagation();
      // A modifier alone asks for nothing yet: Shift before Tab must leave Tab its place.
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      // Never the report's button beside the ✕: a second Enter would press it.
      const stop = stopsIn(dialog).find((each) => each.dataset['aside'] === undefined);
      stop?.focus();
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
 * somewhere itself, or whose opener is gone, is left as it is.
 */
export function returnFocusFromDialogs(document: Document): void {
  let before: HTMLElement | null = null;
  let open = false;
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
    const now = document.querySelector('[aria-modal="true"]') !== null;
    const closed = open && !now;
    open = now;
    if (!closed || before === null || !before.isConnected) return;
    const active = document.activeElement;
    if (active === null || active === document.body) before.focus();
  }).observe(document.body, { childList: true, subtree: true });
}

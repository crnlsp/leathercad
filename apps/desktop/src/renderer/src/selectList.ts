/**
 * What a `Select`'s list does that needs no React (U.28): which keys open it,
 * what typing finds in it, and where it opens.
 */

/** The keys that open a closed list: a letter or a digit too, which is then typed into it. */
export function opensList(event: {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  return (
    ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key) ||
    event.key.length === 1
  );
}

/**
 * The option that what has been typed finds, from the one at hand, or -1.
 * One letter, or the same one repeated, moves on through the labels it begins;
 * more is a label's start, and the one at hand keeps it while it matches.
 */
export function typedIndex(labels: readonly string[], current: number, typed: string): number {
  const wanted = typed.toLocaleLowerCase();
  const first = wanted.charAt(0);
  const repeated = [...wanted].every((each) => each === first);
  const prefix = repeated ? first : wanted;
  const from = repeated ? current + 1 : Math.max(current, 0);
  for (let step = 0; step < labels.length; step += 1) {
    const index = (from + step) % labels.length;
    if (labels[index]?.toLocaleLowerCase().startsWith(prefix)) return index;
  }
  return -1;
}

/** The space between the button and its list, and between the list and the window's edge. */
const GAP = 4;
const EDGE = 8;

/**
 * Where a list opens, in CSS pixels from the window's top left: under its
 * button and at least as wide, over it where there is no room under, turned
 * back from the right edge, and never taller than the room it opens into.
 */
export function placeList(
  button: {
    readonly left: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
  },
  list: { readonly width: number; readonly height: number },
  view: { readonly width: number; readonly height: number },
): { left: number; top: number; minWidth: number; maxHeight: number } {
  const below = view.height - button.bottom - GAP - EDGE;
  const above = button.top - GAP - EDGE;
  const under = list.height <= below || below >= above;
  const maxHeight = under ? below : above;
  const width = Math.max(list.width, button.width);
  return {
    left: Math.max(EDGE, Math.min(button.left, view.width - width - EDGE)),
    top: under ? button.bottom + GAP : button.top - GAP - Math.min(list.height, maxHeight),
    minWidth: button.width,
    maxHeight,
  };
}

/** What the list is portalled into: the dialog or landmark its button is in. */
export const HOMES =
  '[role="dialog"], [role="alertdialog"], header, main, aside, footer, nav, [role="region"]';

import type { MessageKey } from '../../shared/i18n.js';
import {
  currentKeymap,
  type Binding,
  type Command,
  type CommandId,
  type ShortcutGroupId,
} from './keymap.js';

/** Keys, or a gesture of the pointer, and what they do. */
export interface Shortcut {
  /** The keymap's command; absent for a gesture of the pointer. */
  readonly id?: CommandId;
  /** Shown one by one, joined by "or". */
  readonly keys: readonly Binding[];
  /** What it does, in the catalogue (ADR 0018). */
  readonly does: MessageKey;
  /** Its keys cannot be changed (U.12). */
  readonly fixed?: true;
}

export interface ShortcutGroup {
  /** Its heading is `shortcuts.group.<id>`. */
  readonly id: ShortcutGroupId;
  readonly shortcuts: readonly Shortcut[];
}

/**
 * Every key the app answers to, as Settings › Keyboard shortcuts lists it
 * (8.2) — **drawn from the keymap** (U.3), the maker's keys in it (U.12), so
 * it cannot describe a key the app does not have, and a test holds the top
 * bar's menus and macOS's to it. The pointer's gestures are the only rows of
 * its own: they are not keys.
 */
export function shortcutGroups(keymap: readonly Command[] = currentKeymap()): ShortcutGroup[] {
  const listed = (group: ShortcutGroupId): Shortcut[] =>
    keymap
      .filter((command) => command.group === group)
      .map(({ id, keys, does, fixed }) => ({ id, keys, does, ...(fixed ? { fixed } : {}) }));
  return [
    { id: 'file', shortcuts: listed('file') },
    { id: 'edit', shortcuts: listed('edit') },
    { id: 'nudge', shortcuts: listed('nudge') },
    { id: 'field', shortcuts: listed('field') },
    {
      id: 'view',
      shortcuts: [
        ...listed('view'),
        { keys: [{ code: 'Scroll' }], does: 'shortcuts.zoom' },
        { keys: [{ code: 'MiddleDrag' }, { code: 'Drag', alt: true }], does: 'shortcuts.pan' },
      ],
    },
    { id: 'window', shortcuts: listed('window') },
    { id: 'tools', shortcuts: listed('tools') },
    {
      id: 'drawing',
      shortcuts: [{ keys: [{ code: 'Shift' }], does: 'shortcuts.square' }, ...listed('drawing')],
    },
    { id: 'editingPoints', shortcuts: listed('editingPoints') },
    { id: 'parts', shortcuts: listed('parts') },
  ];
}

/** A tick box: an input that is pressed, as a button is, and never typed into. */
function isTickBox(element: { readonly tagName?: string; readonly type?: string }): boolean {
  return element.tagName === 'INPUT' && element.type === 'checkbox';
}

/**
 * Whether a key is going into something the maker is typing in (8.7): a
 * field, a text area, a select — whose letters are its type-ahead, and which
 * Delete must not reach past — or anything editable. The window's shortcuts
 * leave those keys alone, so a `?` typed in a name is a question mark. A tick
 * leaves the focus on its box, where Ctrl+Z next is meant for the tick.
 */
export function isTyping(target: EventTarget | null): boolean {
  if (target === null || !('tagName' in target)) return false;
  const element = target as {
    readonly tagName: string;
    readonly type?: string;
    readonly isContentEditable?: boolean;
    readonly getAttribute?: (name: string) => string | null;
  };
  if (isTickBox(element)) return false;
  return (
    ['INPUT', 'TEXTAREA'].includes(element.tagName) ||
    element.getAttribute?.('role') === 'combobox' ||
    element.isContentEditable === true
  );
}

/**
 * Whether a key press is what the maker is typing in (`isTyping`), and so not
 * the window's. A field has its own Ctrl keys — undo, copy, select all — but
 * the app's select has none: a choice leaves the focus on it, and Ctrl+Z next
 * is meant for the choice.
 */
export function typesInto(event: {
  readonly target: EventTarget | null;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}): boolean {
  if (!isTyping(event.target)) return false;
  const isSelect = (event.target as { readonly tagName?: string }).tagName === 'BUTTON';
  return !(isSelect && (event.ctrlKey || event.metaKey));
}

/** The roles a focused control is pressed by Space in, as a button is. */
const PRESSED_BY_SPACE = new Set([
  'button',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'checkbox',
  'switch',
  'radio',
  'option',
]);

/**
 * Whether a key press is a focused control's own (U.12): Space alone presses
 * a button, a tab or a menu item, as Enter does, and turns a tick box. No shortcut can take Enter;
 * one moved to Space leaves it to the control that has the focus.
 */
export function pressesControl(event: {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly target: EventTarget | null;
}): boolean {
  if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
    return false;
  }
  const target = event.target as {
    tagName?: string;
    type?: string;
    getAttribute?: (name: string) => string | null;
  } | null;
  if (target?.tagName === undefined) return false;
  return (
    ['BUTTON', 'SUMMARY'].includes(target.tagName) ||
    isTickBox(target) ||
    PRESSED_BY_SPACE.has(target.getAttribute?.('role') ?? '')
  );
}

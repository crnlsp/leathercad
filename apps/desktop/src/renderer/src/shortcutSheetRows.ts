import type { CommandId, KeyNames, ShortcutGroupId } from './keymap.js';
import type { Shortcut, ShortcutGroup } from './shortcuts.js';

/**
 * How the shortcut sheet (U.32, E12) lays the list out: by where the maker
 * works — the board, the paper, editing — and then what belongs to the
 * project and the window, which is none of the three.
 */
export type SheetArea = 'design' | 'sheets' | 'editing' | 'app';

const AREAS: readonly SheetArea[] = ['design', 'sheets', 'editing', 'app'];

/** A group added to the keymap does not compile until it is placed here. */
const AREA_OF_GROUP: Readonly<Record<ShortcutGroupId, SheetArea>> = {
  view: 'design',
  tools: 'design',
  drawing: 'design',
  editingPoints: 'design',
  parts: 'design',
  edit: 'editing',
  nudge: 'editing',
  field: 'editing',
  file: 'app',
  window: 'app',
};

/** What takes a project to paper, out of the groups Settings lists it in. */
const ON_SHEETS: ReadonlySet<CommandId> = new Set(['exportPdf', 'print', 'sheets']);

export interface SheetSection {
  /** Settings' group, whose heading it takes; null under Sheets, which needs none. */
  readonly group: ShortcutGroupId | null;
  readonly shortcuts: readonly Shortcut[];
}

export interface SheetAreaRows {
  readonly id: SheetArea;
  readonly sections: readonly SheetSection[];
}

const onSheets = (shortcut: Shortcut): boolean =>
  shortcut.id !== undefined && ON_SHEETS.has(shortcut.id);

/** Every row of `groups`, each once, in its area. */
export function sheetAreas(groups: readonly ShortcutGroup[]): readonly SheetAreaRows[] {
  return AREAS.map((id) => ({
    id,
    sections:
      id === 'sheets'
        ? [{ group: null, shortcuts: groups.flatMap((group) => group.shortcuts.filter(onSheets)) }]
        : groups
            .filter((group) => AREA_OF_GROUP[group.id] === id)
            .map((group) => ({
              group: group.id,
              shortcuts: group.shortcuts.filter((shortcut) => !onSheets(shortcut)),
            })),
  }));
}

/** The rows `keep` says yes to; a section or an area left with none is not shown. */
export function narrowedTo(
  areas: readonly SheetAreaRows[],
  keep: (shortcut: Shortcut) => boolean,
): readonly SheetAreaRows[] {
  return areas
    .map(({ id, sections }) => ({
      id,
      sections: sections
        .map(({ group, shortcuts }) => ({ group, shortcuts: shortcuts.filter(keep) }))
        .filter((section) => section.shortcuts.length > 0),
    }))
    .filter((area) => area.sections.length > 0);
}

/** Whether a typed word is one of a key's names, or the start of one at least `atLeast` long. */
const names = (key: readonly string[], word: string, atLeast: number): boolean =>
  key.some((name) => name === word || (word.length >= atLeast && name.startsWith(word)));

/**
 * Whether a row has every word typed: in what it shows, or as the name of one
 * of its `keys`, so *cmd* finds ⌘ and *arrow* finds ←. Once a modifier is
 * typed the words are one key press, in any order, with or without a plus:
 * `shift ctrl s` is Ctrl+Shift+S, and not every row with an s in it. Keys
 * typed spaced out, `Ctrl + S`, are the keys: a plus is joined up only with
 * something on both sides, so “zoom +” stays two words.
 */
export function matchesFilter(
  row: string,
  typed: string,
  locale: string,
  keys: readonly KeyNames[] = [],
): boolean {
  const lower = row.toLocaleLowerCase(locale);
  const query = typed.toLocaleLowerCase(locale);

  const parts = query
    .replace(/[⌘⇧⌥]/g, ' $& ')
    .split(/[\s+]+/)
    .filter((part) => part !== '');
  const pressed = keys.flatMap(({ modifiers, key }) => {
    const others = parts.filter((part) => !modifiers.some((modifier) => names(modifier, part, 3)));
    return others.length === parts.length ? [] : [{ key, others }];
  });
  if (pressed.length > 0) {
    return pressed.some(({ key, others }) =>
      others.every((part) => names(key, part, 2) || (part.length > 1 && lower.includes(part))),
    );
  }

  return query
    .replace(/(?<=\S)\s*\+\s*(?=\S)/g, '+')
    .trim()
    .split(/\s+/)
    .every((word) => lower.includes(word) || keys.some(({ key }) => names(key, word, 3)));
}

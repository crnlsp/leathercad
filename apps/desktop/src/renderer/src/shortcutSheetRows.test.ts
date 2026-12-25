import { describe, expect, it } from 'vitest';

import { keyLabel, keyNames, KEYMAP, searchedKeys, shownKeys, type Binding } from './keymap.js';
import { CZECH, GERMAN, US } from './layouts.fixture.js';
import { matchesFilter, narrowedTo, sheetAreas } from './shortcutSheetRows.js';
import { shortcutGroups, type Shortcut } from './shortcuts.js';

const areas = sheetAreas(shortcutGroups(KEYMAP));

const rows = (id: string): readonly Shortcut[] =>
  areas.find((area) => area.id === id)?.sections.flatMap((section) => section.shortcuts) ?? [];

describe('the shortcut sheet (U.32)', () => {
  it('lists every command of the keymap in one area, once', () => {
    const listed = areas.flatMap((area) => rows(area.id)).flatMap((row) => row.id ?? []);
    expect([...listed].sort()).toEqual(KEYMAP.map((command) => command.id).sort());
  });

  it('keeps every row of Settings’ list, the pointer’s gestures too', () => {
    const all = areas.flatMap((area) => rows(area.id)).map((row) => row.does);
    const listed = shortcutGroups(KEYMAP).flatMap((group) =>
      group.shortcuts.map((row) => row.does),
    );
    expect([...all].sort()).toEqual([...listed].sort());
  });

  it('is Design, Sheets, Editing, then the project’s and the window’s', () => {
    expect(areas.map((area) => area.id)).toEqual(['design', 'sheets', 'editing', 'app']);
  });

  it('puts what takes a project to paper under Sheets', () => {
    expect(rows('sheets').map((row) => row.id)).toEqual(['exportPdf', 'print', 'sheets']);
  });
});

describe('the sheet’s filter', () => {
  const save = 'Save as Ctrl+Shift+S';

  it('matches a row’s name or its keys, whatever the case', () => {
    expect(matchesFilter(save, 'SAVE', 'en')).toBe(true);
    expect(matchesFilter(save, 'ctrl+shift', 'en')).toBe(true);
    expect(matchesFilter(save, 'undo', 'en')).toBe(false);
  });

  it('asks for every word, in any order, and takes keys typed spaced out', () => {
    expect(matchesFilter(save, 'as save', 'en')).toBe(true);
    expect(matchesFilter(save, 'ctrl + shift + s', 'en')).toBe(true);
    expect(matchesFilter(save, 'save paste', 'en')).toBe(false);
  });

  it.each(['zoom +', '+', 'Ctrl +', 'ctrl + shift + s'])(
    'takes a plus still being typed, or spaced out: “%s”',
    (typed) => {
      expect(matchesFilter('Zoom in Ctrl+Shift+S', typed, 'en')).toBe(true);
    },
  );

  it('lower-cases as the interface’s language does', () => {
    expect(matchesFilter('Zmień nazwę', 'ZMIEŃ', 'pl')).toBe(true);
    expect(matchesFilter('Отменить', 'отмен', 'ru')).toBe(true);
  });

  describe('by the names on the keycaps', () => {
    const t = (key: string): string => key.replace('keys.', '');
    /** Whether a row of that name and those keys is found. */
    const finds = (typed: string, name: string, keys: readonly Binding[], isMac = false) =>
      matchesFilter(
        name,
        typed,
        'en',
        keys.map((key) => keyNames(key, isMac, null, t)),
      );
    const S = { code: 'KeyS', mod: true };
    const shiftS = { code: 'KeyS', mod: true, shift: true };

    it.each(['cmd+s', 'command s', '⌘S', '⌘ s', 'CMD + S'])('finds ⌘S by “%s”', (typed) => {
      expect(finds(typed, 'Save ⌘S', [S], true)).toBe(true);
      expect(finds(typed, 'Show Design ⌘1', [{ code: 'Digit1', mod: true }], true)).toBe(false);
    });

    it.each(['⌘⇧S', '⇧⌘S', 'shift+cmd+s', 'cmd shift s'])('finds ⇧⌘S by “%s”', (typed) => {
      expect(finds(typed, 'Save as ⇧⌘S', [shiftS], true)).toBe(true);
      expect(finds(typed, 'Save ⌘S', [S], true)).toBe(false);
    });

    it.each(['shift+ctrl+s', 'control shift s', 's ctrl shift', 'ctrl+shift+'])(
      'finds Ctrl+Shift+S by “%s”',
      (typed) => {
        expect(finds(typed, 'Save as Ctrl+Shift+S', [shiftS])).toBe(true);
      },
    );

    it('finds a key whose cap is a symbol or cut short', () => {
      expect(finds('arrow', 'Move ←', [{ code: 'ArrowLeft' }])).toBe(true);
      expect(finds('shift left arrow', 'Move Shift+←', [{ code: 'ArrowLeft', shift: true }])).toBe(
        true,
      );
      expect(finds('page down', 'Next tab Ctrl+PgDn', [{ code: 'PageDown', mod: true }])).toBe(
        true,
      );
      expect(finds('page down', 'Previous tab Ctrl+PgUp', [{ code: 'PageUp', mod: true }])).toBe(
        false,
      );
      expect(finds('escape', 'Cancel Esc', [{ code: 'Escape' }])).toBe(true);
      expect(finds('option', 'Move ⌥←', [{ code: 'ArrowLeft', alt: true }], true)).toBe(true);
    });

    it('finds zoom in by its +, where the row shows ⌘= (U.32)', () => {
      const row = (id: 'zoomIn' | 'zoomOut' | 'keyboardShortcuts', typed: string, layout = US) =>
        matchesFilter(
          [id, ...shownKeys(id, layout, true).map((key) => keyLabel(key, true, layout, t))].join(
            ' ',
          ),
          typed,
          'en',
          searchedKeys(id, layout, true).map((key) => keyNames(key, true, layout, t)),
        );
      expect(row('zoomIn', 'zoom +')).toBe(true);
      expect(row('zoomIn', 'zoom =')).toBe(true);
      expect(row('zoomOut', 'zoom +')).toBe(false);
      // Not by a key that runs another command on this keyboard.
      expect(row('zoomIn', 'zoom +', CZECH)).toBe(false);
      expect(row('keyboardShortcuts', '/')).toBe(true);
      expect(row('keyboardShortcuts', '/', GERMAN)).toBe(false);
    });

    it('still finds a name beside a modifier, and does not take a word for a key too soon', () => {
      expect(finds('save ctrl', 'Save Ctrl+S', [S])).toBe(true);
      expect(finds('co', 'Save Ctrl+S', [S])).toBe(false);
    });
  });

  it('leaves out the sections and areas with nothing that matches', () => {
    const narrowed = narrowedTo(areas, (row) => row.id === 'undo');
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0]).toMatchObject({ id: 'editing', sections: [{ group: 'edit' }] });
    expect(narrowedTo(areas, () => false)).toEqual([]);
  });
});

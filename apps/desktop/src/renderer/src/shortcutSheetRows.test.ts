import { describe, expect, it } from 'vitest';

import { KEYMAP } from './keymap.js';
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

  it('leaves out the sections and areas with nothing that matches', () => {
    const narrowed = narrowedTo(areas, (row) => row.id === 'undo');
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0]).toMatchObject({ id: 'editing', sections: [{ group: 'edit' }] });
    expect(narrowedTo(areas, () => false)).toEqual([]);
  });
});

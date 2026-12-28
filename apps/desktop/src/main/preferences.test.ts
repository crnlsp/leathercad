import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

import { DEFAULT_PREFERENCES, STARTER_HARDWARE, STARTER_IRONS } from '@leathercad/platform';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

vi.mock('node:fs', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['readFileSync']);
});

import {
  PreferencesStore,
  RECENT_LIMIT,
  SESSION_LIMIT,
  firstRunPreferences,
  parsePreferences,
  readSession,
  shownPath,
  validChanges,
  withRecent,
} from './preferences.js';
import { refusals } from './refusals.js';

/**
 * `preferences.json` (slice 8.2): how the maker likes the app, and the
 * projects they opened last. Nothing here may ever stop the app starting.
 */

let dir: string;
let file: string;

beforeEach(() => {
  refusals.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'leathercad-prefs-'));
  file = join(dir, 'preferences.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('reading preferences.json', () => {
  it('starts from the defaults on a first launch', () => {
    const store = new PreferencesStore(file);

    expect(store.preferences).toEqual(DEFAULT_PREFERENCES);
    expect(store.recentFiles).toEqual([]);
  });

  it('falls back to the defaults for a file that is not JSON', () => {
    expect(parsePreferences('{ not json')).toMatchObject({
      ...DEFAULT_PREFERENCES,
      recentFiles: [],
    });
    expect(parsePreferences('null')).toMatchObject({ recentFiles: [] });
  });

  it('keeps each usable field and drops only the damaged ones', () => {
    const parsed = parsePreferences(
      JSON.stringify({
        version: 2,
        legendOpen: true,
        toolRailCollapsed: 'yes',
        language: 'xx',
        recentFiles: ['/p/a.lcp', 'relative.lcp', '/p/notes.txt', 7, '/p/a.lcp', '/p/b.LCP'],
        fromANewerVersion: { anything: 1 },
      }),
    );

    expect(parsed.legendOpen).toBe(true);
    expect(parsed.toolRailCollapsed).toBe(DEFAULT_PREFERENCES.toolRailCollapsed);
    // A language this version does not ship follows the system.
    expect(parsed.language).toBe('system');
    // Only absolute project paths, once each.
    expect(parsed.recentFiles).toEqual(['/p/a.lcp', '/p/b.LCP']);
  });

  it('takes only preferences, of the right type, from the renderer', () => {
    expect(validChanges({ legendOpen: true, toolRailCollapsed: 1, path: '/etc' })).toEqual({
      legendOpen: true,
    });
    expect(validChanges('legendOpen')).toEqual({});
  });

  it('keeps the panels the maker folded, each falling back on its own (U.5)', () => {
    // A file from before U.5 has neither: both panels open, as they always did.
    expect(parsePreferences(JSON.stringify({ legendOpen: true }))).toMatchObject({
      partsFolded: false,
      propertiesFolded: false,
    });
    expect(
      parsePreferences(JSON.stringify({ partsFolded: true, propertiesFolded: 'yes' })),
    ).toMatchObject({ partsFolded: true, propertiesFolded: false });
    expect(validChanges({ partsFolded: true, propertiesFolded: 0 })).toEqual({ partsFolded: true });
    expect(validChanges({ propertiesFolded: false })).toEqual({ propertiesFolded: false });
  });

  it('keeps the selection bar on unless the maker turned it off (U.17)', () => {
    // On a first launch, and in a file from before U.17, which has no field.
    expect(DEFAULT_PREFERENCES.selectionBar).toBe(true);
    expect(parsePreferences(null).selectionBar).toBe(true);
    expect(parsePreferences(JSON.stringify({ version: 2, legendOpen: false })).selectionBar).toBe(
      true,
    );
    expect(parsePreferences(JSON.stringify({ selectionBar: false })).selectionBar).toBe(false);
    expect(parsePreferences(JSON.stringify({ selectionBar: 'off' })).selectionBar).toBe(true);
    expect(validChanges({ selectionBar: false })).toEqual({ selectionBar: false });
    expect(validChanges({ selectionBar: 0 })).toEqual({});
  });

  it('keeps smart guides on unless the maker turned them off (3.20)', () => {
    // On a first launch, and in a file from before 3.20, which has no field.
    expect(DEFAULT_PREFERENCES.smartGuides).toBe(true);
    expect(parsePreferences(null).smartGuides).toBe(true);
    expect(parsePreferences(JSON.stringify({ version: 2 })).smartGuides).toBe(true);
    expect(parsePreferences(JSON.stringify({ smartGuides: false })).smartGuides).toBe(false);
    expect(parsePreferences(JSON.stringify({ smartGuides: 'off' })).smartGuides).toBe(true);
    expect(validChanges({ smartGuides: false })).toEqual({ smartGuides: false });
    expect(validChanges({ smartGuides: 0 })).toEqual({});
  });

  it('keeps no switch for checking for a new version: only the maker asks (8.9)', () => {
    expect(DEFAULT_PREFERENCES).not.toHaveProperty('updateCheck');
    expect(parsePreferences(JSON.stringify({ updateCheck: true }))).not.toHaveProperty(
      'updateCheck',
    );
    expect(validChanges({ updateCheck: true })).toEqual({});
  });

  it('keeps the interface language: following the system, or one the app ships', () => {
    expect(parsePreferences(JSON.stringify({ language: 'en' })).language).toBe('en');
    expect(parsePreferences(JSON.stringify({ language: 'system' })).language).toBe('system');
    expect(validChanges({ language: 'en' })).toEqual({ language: 'en' });
    expect(validChanges({ language: 'system' })).toEqual({ language: 'system' });
    expect(validChanges({ language: 'xx' })).toEqual({});
    expect(validChanges({ language: 7 })).toEqual({});
  });
});

describe('the layers an export keeps (6.4)', () => {
  it('is every layer until the maker chooses, in a file written before the dialog too', () => {
    expect(DEFAULT_PREFERENCES.exportRoles).toBeNull();
    expect(parsePreferences(null).exportRoles).toBeNull();
    expect(parsePreferences(JSON.stringify({ selectionBar: false })).exportRoles).toBeNull();
  });

  it('keeps the names that are layer roles, once each, and drops the rest', () => {
    const read = (exportRoles: unknown) =>
      parsePreferences(JSON.stringify({ exportRoles })).exportRoles;
    expect(read(['cut', 'hardware'])).toEqual(['cut', 'hardware']);
    expect(read(['hardware', 'cut', 'cut', 'rivets', 7])).toEqual(['hardware', 'cut']);
    // Nothing at all is a choice a maker can make, and the dialog says so.
    expect(read([])).toEqual([]);
    expect(read('cut')).toBeNull();
  });

  it('takes the same change from the renderer, by the same rules, and keeps it over a restart', async () => {
    expect(validChanges({ exportRoles: ['cut', 'x'] })).toEqual({ exportRoles: ['cut'] });
    expect(validChanges({ exportRoles: null })).toEqual({ exportRoles: null });
    expect(validChanges({ exportRoles: 'cut' })).toEqual({});

    const store = new PreferencesStore(file);
    await store.update({ exportRoles: ['cut', 'hardware'] });
    expect(new PreferencesStore(file).preferences.exportRoles).toEqual(['cut', 'hardware']);
    await store.update({ exportRoles: null });
    expect(new PreferencesStore(file).preferences.exportRoles).toBeNull();
  });
});

describe('the legend opens with names by default (U.10, R-09)', () => {
  it('starts open on a first launch, and over a damaged file', () => {
    expect(DEFAULT_PREFERENCES.legendOpen).toBe(true);
    expect(parsePreferences(null).legendOpen).toBe(true);
    expect(parsePreferences('not json').legendOpen).toBe(true);
  });

  it('resets a version 1 file once: it never recorded a real choice', () => {
    // Version 1 wrote `legendOpen: false` out whenever any preference changed,
    // so a stored false cannot be told from the old default. Version 2 records
    // a choice; a version 1 file is reset to the new default.
    const parsed = parsePreferences(JSON.stringify({ version: 1, legendOpen: false }));
    expect(parsed.legendOpen).toBe(true);
    expect(parsed.version).toBe(2);
  });

  it('honours the maker’s choice in a version 2 file', () => {
    const parsed = parsePreferences(JSON.stringify({ version: 2, legendOpen: false }));
    expect(parsed.legendOpen).toBe(false);
    expect(parsed.version).toBe(2);
  });

  it('keeps a folded legend across a restart, once version 2 has recorded it', async () => {
    writeFileSync(file, JSON.stringify({ version: 1, legendOpen: false, toolRailCollapsed: true }));
    const first = new PreferencesStore(file);
    // The reset opens it, and the old choice did not survive.
    expect(first.preferences.legendOpen).toBe(true);
    // Everything else the file held is kept.
    expect(first.preferences.toolRailCollapsed).toBe(true);

    // The maker folds it: the choice is written as version 2 and survives.
    await first.update({ legendOpen: false });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ version: 2, legendOpen: false });
    expect(new PreferencesStore(file).preferences.legendOpen).toBe(false);
  });

  it('does not reset again on the next restart', async () => {
    writeFileSync(file, JSON.stringify({ version: 2, legendOpen: false }));
    const first = new PreferencesStore(file);
    expect(first.preferences.legendOpen).toBe(false);

    // A later change must not re-open it: version 2 is not the version that is
    // reset once, and it stays version 2 as the file is written again.
    await first.update({ toolRailCollapsed: true });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      version: 2,
      legendOpen: false,
      toolRailCollapsed: true,
    });
    expect(new PreferencesStore(file).preferences.legendOpen).toBe(false);
  });
});

describe('My tools (U.13)', () => {
  const iron = (id: string, name: string, pitchMm: number) => ({ id, name, pitchMm });

  it('lists the starter irons for a file written before My tools, and keeps a list emptied on purpose', () => {
    const before = parsePreferences(JSON.stringify({ legendOpen: true }));
    expect(before.irons).toEqual(STARTER_IRONS);
    expect(before.defaultIronId).toBe('ks-3.85');
    expect(before.stitchMarginMm).toBe(3.5);
    expect(before.leatherThicknessMm).toBeNull();

    const emptied = parsePreferences(JSON.stringify({ irons: [], defaultIronId: 'ks-3.85' }));
    expect(emptied.irons).toEqual([]);
    expect(emptied.defaultIronId).toBeNull();
  });

  it('keeps each usable iron, tidied, and drops only the damaged ones', () => {
    const parsed = parsePreferences(
      JSON.stringify({
        irons: [
          iron('a', '  Diamond 3.85  ', 3.85),
          iron('a', 'Same id again', 3),
          iron('b', '', 3),
          iron('c', 'No pitch at all', 0),
          { id: 'd', name: 'No pitch' },
          iron('e', 'French 3.38', 3.380_04),
          'not an iron',
        ],
        defaultIronId: 'e',
      }),
    );
    expect(parsed.irons).toEqual([iron('a', 'Diamond 3.85', 3.85), iron('e', 'French 3.38', 3.38)]);
    expect(parsed.defaultIronId).toBe('e');
  });

  it('keeps an iron’s style, and lets a style it does not know go, so the iron reads as French (9.26)', () => {
    const parsed = parsePreferences(
      JSON.stringify({
        irons: [
          { ...iron('a', 'Japanese 3.0', 3), style: 'japanese' },
          { ...iron('b', 'Round 4', 4), style: 'round' },
          { ...iron('c', 'From a later version', 3.85), style: 'olive' },
        ],
        defaultIronId: 'a',
      }),
    );
    expect(parsed.irons).toEqual([
      { ...iron('a', 'Japanese 3.0', 3), style: 'japanese' },
      { ...iron('b', 'Round 4', 4), style: 'round' },
      iron('c', 'From a later version', 3.85),
    ]);
  });

  it('makes the first iron the default when the default names none of them', () => {
    const irons = [iron('a', 'Diamond 3.85', 3.85), iron('b', 'Diamond 2.7', 2.7)];
    expect(parsePreferences(JSON.stringify({ irons, defaultIronId: 'gone' })).defaultIronId).toBe(
      'a',
    );
    expect(parsePreferences(JSON.stringify({ irons, defaultIronId: null })).defaultIronId).toBe(
      'a',
    );
  });

  it('keeps a margin and a thickness that are real lengths, quantised, and falls back otherwise', () => {
    const kept = parsePreferences(
      JSON.stringify({ stitchMarginMm: 4.000_04, leatherThicknessMm: 1.2 }),
    );
    expect(kept.stitchMarginMm).toBe(4);
    expect(kept.leatherThicknessMm).toBe(1.2);

    // 1e305 and 150 m: past what a project holds, so past what a field takes (QA F2).
    for (const bad of [0, -3, '4', null, Number.MAX_VALUE * 10, 1e305, 150_000])
      expect(parsePreferences(JSON.stringify({ stitchMarginMm: bad })).stitchMarginMm).toBe(3.5);
    for (const bad of [0, -1, 'thick'])
      expect(
        parsePreferences(JSON.stringify({ leatherThicknessMm: bad })).leatherThicknessMm,
      ).toBeNull();
  });

  it('keeps a pocket ease that is a real length, quantised, and leaves it not set otherwise (9.14b)', () => {
    expect(parsePreferences('{}').pocketEaseMm).toBeNull();
    expect(parsePreferences(JSON.stringify({ pocketEaseMm: 4.000_04 })).pocketEaseMm).toBe(4);
    for (const bad of [0, -1, 'loose', null])
      expect(parsePreferences(JSON.stringify({ pocketEaseMm: bad })).pocketEaseMm).toBeNull();
    expect(validChanges({ pocketEaseMm: 3 })).toEqual({ pocketEaseMm: 3 });
    expect(validChanges({ pocketEaseMm: null })).toEqual({ pocketEaseMm: null });
    expect(validChanges({ pocketEaseMm: -2 })).toEqual({});
  });

  it('takes the same changes from the renderer, by the same rules', () => {
    expect(
      validChanges({
        irons: [iron('x', 'Mine', 3.2), iron('y', '', 3)],
        defaultIronId: 'x',
        stitchMarginMm: 4,
        leatherThicknessMm: null,
      }),
    ).toEqual({
      irons: [iron('x', 'Mine', 3.2)],
      defaultIronId: 'x',
      stitchMarginMm: 4,
      leatherThicknessMm: null,
    });
    expect(validChanges({ stitchMarginMm: -1, leatherThicknessMm: 'x', irons: 'all' })).toEqual({});
  });

  it('keeps the default on an iron the maker still has, whatever the renderer sends', async () => {
    const store = new PreferencesStore(file);
    await store.update({ irons: [iron('a', 'Diamond 3.85', 3.85)], defaultIronId: 'a' });
    await store.update({ irons: [iron('b', 'Diamond 2.7', 2.7)] });
    expect(store.preferences.defaultIronId).toBe('b');
    expect(new PreferencesStore(file).preferences.irons).toEqual([iron('b', 'Diamond 2.7', 2.7)]);
  });
});

describe('My hardware (9.3b)', () => {
  const rivet = { id: 'a', name: 'Rivet 9 mm', type: 'rivet', holeMm: 3, widthMm: 9 };
  const read = (hardware: unknown, lastHardwareId: unknown = null) =>
    parsePreferences(JSON.stringify({ hardware, lastHardwareId }));

  it('lists the starter hardware for a file written before it, on just a hole, and keeps an emptied list', () => {
    const before = parsePreferences(JSON.stringify({ legendOpen: true }));
    expect(before.hardware).toEqual(STARTER_HARDWARE);
    expect(before.lastHardwareId).toBeNull();
    expect(read([], 'a')).toMatchObject({ hardware: [], lastHardwareId: null });
  });

  it('keeps every usable entry of a damaged list, tidied, and what was last chosen', () => {
    const { hardware, lastHardwareId } = read(
      [
        { ...rivet, name: '  Rivet 9 mm ', holeMm: 3.000_04 },
        { ...rivet, name: 'Same id again' },
        { ...rivet, id: 'b', name: '   ' },
        { ...rivet, id: 'c', type: 'from a later version' },
        'no hardware',
        null,
      ],
      'c',
    );
    expect(hardware).toEqual([rivet, { ...rivet, id: 'c', type: 'other' }]);
    expect(lastHardwareId).toBe('c');
  });

  it('leaves a size it cannot use to be typed, and keeps the rest of the entry', () => {
    for (const bad of [0, -3, 'wide', null, undefined, 1e305]) {
      expect(read([{ ...rivet, holeMm: bad }]).hardware).toEqual([{ ...rivet, holeMm: null }]);
      expect(read([{ ...rivet, widthMm: bad }]).hardware).toEqual([{ ...rivet, widthMm: null }]);
    }
    // A hole wider than its hardware: which of the two is wrong is the maker's to say.
    expect(read([{ ...rivet, holeMm: 10 }]).hardware).toEqual([{ ...rivet, holeMm: null }]);
    expect(read([{ ...rivet, holeMm: 9 }]).hardware).toEqual([{ ...rivet, holeMm: 9 }]);
  });

  it('takes the same from the renderer, and goes back to just a hole when the chosen one is deleted', async () => {
    expect(validChanges({ hardware: 'all', lastHardwareId: 4 })).toEqual({});
    const store = new PreferencesStore(file);
    await store.update({ hardware: [rivet], lastHardwareId: 'a' });
    expect(new PreferencesStore(file).preferences).toMatchObject({
      hardware: [rivet],
      lastHardwareId: 'a',
    });
    await store.update({ hardware: [] });
    expect(store.preferences.lastHardwareId).toBeNull();
  });
});

describe('the maker’s keys (U.12)', () => {
  const stored = (keyBindings: unknown) =>
    parsePreferences(JSON.stringify({ version: 2, keyBindings })).keyBindings;

  it('has none changed in a file written before keys could be', () => {
    expect(parsePreferences(JSON.stringify({ version: 2 })).keyBindings).toEqual({});
    expect(DEFAULT_PREFERENCES.keyBindings).toEqual({});
  });

  it('preserves the maker’s F8 when 9.15 introduces problem-navigation defaults', () => {
    expect(stored({ selectionBar: [{ code: 'F8' }] })).toEqual({
      selectionBar: [{ code: 'F8' }],
      nextProblem: [],
    });
  });

  it('keeps a usable change, and drops an unknown command, a malformed key, Enter and a clash', () => {
    expect(
      stored({
        save: [{ code: 'F5' }],
        nonsense: [{ code: 'F6' }],
        print: [{ code: 'f7' }],
        exportPdf: [{ code: 'Enter' }],
        help: [{ code: 'F5' }],
        sheets: 'F8',
      }),
    ).toEqual({ save: [{ code: 'F5' }] });
  });

  it('drops a map that is not one, and keeps the rest of the file', () => {
    for (const keyBindings of [null, 'F5', 3, [{ code: 'F5' }]]) {
      const parsed = parsePreferences(
        JSON.stringify({ version: 2, keyBindings, partsFolded: true }),
      );
      expect(parsed.keyBindings).toEqual({});
      expect(parsed.partsFolded).toBe(true);
    }
  });

  it('takes the same changes from the renderer, by the same rules, and keeps them over a restart', async () => {
    expect(
      validChanges({ keyBindings: { save: [{ code: 'F5' }], quit: [{ code: 'KeyB' }] } }),
    ).toEqual({ keyBindings: { save: [{ code: 'F5' }] } });
    expect(validChanges({ legendOpen: true })).toEqual({ legendOpen: true });
    const store = new PreferencesStore(file);
    await store.update({ keyBindings: { 'tool.rectangle': [{ code: 'KeyQ' }] } });
    expect(new PreferencesStore(file).preferences.keyBindings).toEqual({
      'tool.rectangle': [{ code: 'KeyQ' }],
    });
    // Reset all is an empty map, written as one.
    await store.update({ keyBindings: {} });
    expect(new PreferencesStore(file).preferences.keyBindings).toEqual({});
  });
});

describe('the recent list', () => {
  it('puts the latest first, once, and lets the oldest go', () => {
    let list: string[] = [];
    for (let i = 0; i < RECENT_LIMIT + 3; i++) list = withRecent(list, `/p/${String(i)}.lcp`);
    list = withRecent(list, '/p/5.lcp');

    expect(list).toHaveLength(RECENT_LIMIT);
    expect(list[0]).toBe('/p/5.lcp');
    expect(list.filter((path) => path === '/p/5.lcp')).toHaveLength(1);
    expect(list).not.toContain('/p/0.lcp');
  });
});

describe('keeping preferences', () => {
  it('survives a restart', async () => {
    const first = new PreferencesStore(file);
    await first.update({ legendOpen: true });
    await first.noteRecent('/p/wallet.lcp');
    await first.noteRecent('/p/belt.lcp');

    const second = new PreferencesStore(file);

    expect(second.preferences.legendOpen).toBe(true);
    expect(second.recentFiles).toEqual(['/p/belt.lcp', '/p/wallet.lcp']);
  });

  it('writes the last of several quick changes last', async () => {
    const store = new PreferencesStore(file);
    void store.update({ legendOpen: true });
    void store.update({ legendOpen: false });
    await store.update({ toolRailCollapsed: true });

    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      legendOpen: false,
      toolRailCollapsed: true,
    });
  });

  it('refuses a path that is not a project, and forgets and clears on request', async () => {
    const store = new PreferencesStore(file);
    await store.noteRecent('/etc/passwd');
    await store.noteRecent('/p/a.lcp');
    await store.noteRecent('/p/b.lcp');

    expect(store.recentFiles).toEqual(['/p/b.lcp', '/p/a.lcp']);
    await store.forgetRecent('/p/b.lcp');
    expect(store.recentFiles).toEqual(['/p/a.lcp']);
    await store.clearRecent();
    expect(new PreferencesStore(file).recentFiles).toEqual([]);
  });

  it('starts, with the defaults, over a damaged file', () => {
    writeFileSync(file, '\u0000\u0001garbage');
    expect(new PreferencesStore(file).preferences).toEqual(DEFAULT_PREFERENCES);
  });

  it('has every change asked for on disk once a quit has waited for them', async () => {
    // Asked for as the window closes, and awaited by no one: still being
    // written when the quit comes, and cut off unless the quit waits.
    const store = new PreferencesStore(file);
    void store.update({ partsFolded: true });
    void store.keepSession({
      tabs: [{ path: '/p/belt.lcp', kept: null, view: 'design', camera: null }],
      active: 0,
    });
    await store.settled();

    const next = new PreferencesStore(file);
    expect(next.preferences.partsFolded).toBe(true);
    expect(next.session.tabs.map((tab) => tab.path)).toEqual(['/p/belt.lcp']);
  });

  it('tells a quit that waits when the last change could not be written', async () => {
    writeFileSync(join(dir, 'blocked'), 'a file where the folder should be');
    const store = new PreferencesStore(join(dir, 'blocked', 'preferences.json'));
    store.update({ partsFolded: true }).catch(() => undefined);
    await expect(store.settled()).rejects.toThrow();
  });
});

describe('a recent project as the maker reads it (8.7)', () => {
  const home = ['', 'home', 'maker'].join(sep);

  it('writes the home directory as ~', () => {
    expect(shownPath([home, 'Leather', 'Wallet.lcp'].join(sep), home)).toBe(
      ['~', 'Leather', 'Wallet.lcp'].join(sep),
    );
  });

  it('leaves a path outside it, and a sibling that only starts the same, whole', () => {
    const elsewhere = ['', 'srv', 'Wallet.lcp'].join(sep);
    expect(shownPath(elsewhere, home)).toBe(elsewhere);
    const sibling = `${home}2${sep}Wallet.lcp`;
    expect(shownPath(sibling, home)).toBe(sibling);
  });

  it('leaves every path whole when there is no home directory', () => {
    const path = ['', 'home', 'maker', 'Wallet.lcp'].join(sep);
    expect(shownPath(path, '')).toBe(path);
  });
});

describe('the open tabs, for the next start (8.12)', () => {
  const WALLET = '01JB5M00000000000000WALLET';
  const tab = (path: string | null, kept: string | null = null) => ({
    path,
    kept,
    view: 'design' as const,
    camera: null,
  });

  it('has none in a file written before tabs', () => {
    expect(new PreferencesStore(file).session).toEqual({ tabs: [], active: null });
  });

  it('keeps project paths and kept copies only, each path once, and an active one among them', () => {
    expect(
      readSession({
        tabs: [
          tab('/p/wallet.lcp'),
          tab('relative.lcp'),
          tab('/p/notes.txt'),
          tab('/p/wallet.lcp'),
          tab(null, WALLET),
          tab(null, '../escape'),
          7,
        ],
        active: 9,
      }),
    ).toEqual({ tabs: [tab('/p/wallet.lcp'), tab(null, WALLET)], active: null });
    expect(readSession({ tabs: 'nope' })).toEqual({ tabs: [], active: null });
    expect(readSession(null)).toEqual({ tabs: [], active: null });
    expect(
      readSession({ tabs: Array.from({ length: 50 }, (_, i) => tab(`/p/${String(i)}.lcp`)) }).tabs,
    ).toHaveLength(SESSION_LIMIT);
  });

  it('keeps a view and a camera only when they are ones a maker could have left', () => {
    const read = readSession({
      tabs: [
        { path: '/p/a.lcp', kept: null, view: 'sheets', camera: { x: 12.5, y: -3, percent: 150 } },
        {
          path: '/p/b.lcp',
          kept: null,
          view: 'upside',
          camera: { x: Infinity, y: 0, percent: 100 },
        },
      ],
      active: 1,
    });
    expect(read.tabs.map((each) => [each.view, each.camera])).toEqual([
      ['sheets', { x: 12.5, y: -3, percent: 150 }],
      ['design', null],
    ]);
    expect(read.active).toBe(1);
  });

  it('keeps every tab with unsaved work, however many: only saved projects are counted (QA3)', () => {
    const keptAs = (i: number) => `01JB5M00000000000000000${String(i).padStart(3, '0')}`;
    const session = {
      tabs: Array.from({ length: 80 }, (_, i) => ({
        ...tab(`/p/${String(i)}.lcp`),
        kept: i >= 40 ? keptAs(i) : null,
      })),
      active: 79,
    };
    const read = readSession(session);
    expect(read.tabs.filter((each) => each.kept !== null)).toHaveLength(40);
    expect(read.tabs.filter((each) => each.kept === null)).toHaveLength(30);
    // The one in front is still the one in front, though tabs before it went.
    expect(read.tabs[read.active!]?.kept).toBe(keptAs(79));
  });

  it('reads a session written before views and kept work as its tabs', () => {
    expect(readSession({ projects: ['/p/a.lcp', '/p/b.lcp'], active: '/p/b.lcp' })).toEqual({
      tabs: [tab('/p/a.lcp'), tab('/p/b.lcp')],
      active: 1,
    });
  });

  it('survives a restart, beside the recent list, and is not a preference', async () => {
    const first = new PreferencesStore(file);
    await first.noteRecent('/p/wallet.lcp');
    await first.keepSession({ tabs: [tab('/p/wallet.lcp'), tab('/p/belt.lcp')], active: 1 });

    const second = new PreferencesStore(file);
    expect(second.session).toEqual({ tabs: [tab('/p/wallet.lcp'), tab('/p/belt.lcp')], active: 1 });
    expect(second.recentFiles).toEqual(['/p/wallet.lcp']);
    expect(second.preferences).not.toHaveProperty('session');
    await second.update({ legendOpen: false });
    expect(new PreferencesStore(file).session.tabs).toHaveLength(2);
  });

  it('writes nothing when the tabs are as they were', async () => {
    const store = new PreferencesStore(file);
    await store.keepSession({ tabs: [tab('/p/wallet.lcp')], active: 0 });
    writeFileSync(file, 'left alone');
    await store.keepSession({ tabs: [tab('/p/wallet.lcp')], active: 0 });
    expect(readFileSync(file, 'utf8')).toBe('left alone');
  });
});

/** The list of open tabs is all that names the unsaved work kept for them. */
describe('a list of open tabs that cannot be read, or written', () => {
  const kept = {
    tabs: [
      { path: null, kept: '01JB5M00000000000000WALLET', view: 'design' as const, camera: null },
    ],
    active: 0,
  };

  it('is not the same as no open tabs', async () => {
    writeFileSync(file, '{ "version": 2, "sess');
    const store = new PreferencesStore(file);
    expect(store.sessionLost).toBe(true);
    // Another preference written does not make the empty list the maker's.
    await store.update({ smartGuides: false });
    expect(store.sessionLost).toBe(true);
    expect(new PreferencesStore(file).sessionLost).toBe(true);
    await store.keepSession({ tabs: [], active: null });
    expect(store.sessionLost).toBe(false);
    expect(new PreferencesStore(file).sessionLost).toBe(false);
  });

  it('is not said to be kept while the write that keeps it may still fail', async () => {
    const store = new PreferencesStore(file);
    mkdirSync(join(file, 'in the way'), { recursive: true });
    const asked = [store.keepSession(kept), store.keepSession(kept)];
    expect((await Promise.allSettled(asked)).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
  });

  it('is written again when asked for again, after a write that failed', async () => {
    const store = new PreferencesStore(file);
    // In the way of the file, and not to be replaced.
    mkdirSync(join(file, 'in the way'), { recursive: true });
    await expect(store.keepSession(kept)).rejects.toThrow();
    await expect(store.keepSession(kept)).rejects.toThrow();
    rmSync(file, { recursive: true });
    await store.keepSession(kept);
    expect(new PreferencesStore(file).session).toEqual(kept);
  });
});

/** The file is only ever written over once what it said is known, or set aside. */
describe('preferences that could not be read', () => {
  const mine = {
    version: 2,
    lengthUnit: 'in',
    recentFiles: ['/p/a.lcp'],
    pinnedFiles: ['/p/b.lcp'],
    session: { tabs: [{ path: '/p/a.lcp', kept: null, view: 'design', camera: null }], active: 0 },
  };
  const onDisk = () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const refuse = (code: string, times: number) => {
    for (let i = 0; i < times; i++) refusals.push({ call: 'readFileSync', code });
  };

  it.each(['EBUSY', 'EMFILE'])('once, with %s, are read again before they matter', (code) => {
    writeFileSync(file, JSON.stringify(mine));
    refuse(code, 1);
    const store = new PreferencesStore(file);
    expect(store.trouble).toMatch(new RegExp(`^${code}`));
    expect(store.sessionLost).toBe(false);
    expect(store.session).toEqual(mine.session);
    expect(store.preferences.lengthUnit).toBe('in');
    expect(store.trouble).toBeNull();
  });

  it.each(['EMFILE', 'EPERM', 'EACCES'])(
    'are not written over, nor moved, while the disk refuses them with %s',
    async (code) => {
      writeFileSync(file, JSON.stringify(mine));
      refuse(code, 99);
      const store = new PreferencesStore(file);
      const none = { tabs: [], active: null };
      expect(store.sessionLost).toBe(true);
      await expect(store.keepSession(none)).rejects.toThrow(code);
      await expect(store.update({ smartGuides: false })).rejects.toThrow(code);
      await expect(store.noteRecent('/p/new.lcp')).rejects.toThrow(code);
      // For this session, all the same.
      expect(store.preferences.smartGuides).toBe(false);
      expect(store.recentFiles).toEqual(['/p/new.lcp']);
      refusals.length = 0;
      expect(onDisk()).toEqual(mine);
      expect(readdirSync(dir)).toEqual(['preferences.json']);
    },
  );

  it('keep the tabs the window could not be given, beside those open in it', async () => {
    writeFileSync(file, JSON.stringify(mine));
    refuse('EBUSY', 3);
    const store = new PreferencesStore(file);
    expect(store.sessionLost).toBe(true);
    await expect(store.keepSession({ tabs: [], active: null })).rejects.toThrow('EBUSY');
    // Read again by now: the tabs of the window, which never had the others.
    await store.noteRecent('/p/new.lcp');
    expect(onDisk()).toMatchObject({
      session: mine.session,
      recentFiles: ['/p/new.lcp', '/p/a.lcp'],
    });
    const open = { path: '/p/new.lcp', kept: null, view: 'design', camera: null } as const;
    await store.keepSession({ tabs: [open], active: 0 });
    expect(onDisk()['session']).toEqual({ tabs: [open, ...mine.session.tabs], active: 0 });
  });

  it('are kept again once read, when a change was refused and the tabs are the same', async () => {
    writeFileSync(file, JSON.stringify(mine));
    refuse('EBUSY', 2);
    const store = new PreferencesStore(file);
    await expect(store.update({ smartGuides: false })).rejects.toThrow('EBUSY');
    await store.keepSession(readSession(mine.session));
    await store.settled();
    expect(onDisk()).toEqual(mine);
  });

  it('take no change from a window that was shown others, until it has seen them', async () => {
    const irons = [{ ...STARTER_IRONS[0]!, name: 'Mine' }];
    writeFileSync(file, JSON.stringify({ ...mine, irons }));
    refuse('EBUSY', 2);
    const store = new PreferencesStore(file);
    const shown = store.shown().irons;
    expect(shown).toEqual(STARTER_IRONS);
    await expect(store.update({ irons: [...shown, irons[0]!] })).rejects.toThrow();
    expect(onDisk()['irons']).toEqual(irons);
    expect(store.shown().irons.map((each) => each.name)).toEqual(['Mine']);
    await store.update({ smartGuides: false });
    expect(onDisk()).toMatchObject({ irons, lengthUnit: 'in', smartGuides: false });
  });

  it('are set aside, not lost, when they are damaged', async () => {
    const damaged = '{ "version": 2, "recentFiles": ["/p/a.lcp"], "sess';
    writeFileSync(file, damaged);
    const store = new PreferencesStore(file);
    expect(readFileSync(file, 'utf8')).toBe(damaged);
    await store.keepSession({ tabs: [], active: null });
    await store.update({ smartGuides: false });
    expect(readdirSync(dir).sort()).toEqual(['preferences.json', 'preferences.json.corrupt']);
    expect(readFileSync(`${file}.corrupt`, 'utf8')).toBe(damaged);
    expect(onDisk()).toMatchObject({ smartGuides: false });
  });

  it('are not written over when they cannot be set aside', async () => {
    writeFileSync(file, 'damaged');
    const store = new PreferencesStore(file);
    vi.mocked(rename).mockRejectedValueOnce(new Error('EBUSY: refused, rename'));
    await expect(store.update({ smartGuides: false })).rejects.toThrow('set aside');
    expect(readFileSync(file, 'utf8')).toBe('damaged');
    expect(readdirSync(dir)).toEqual(['preferences.json']);
  });
});

describe('pinned projects (8.12)', () => {
  it('stay at the top, kept by Clear list, never pushed off by newer ones', async () => {
    const store = new PreferencesStore(file);
    await store.noteRecent('/p/wallet.lcp');
    await store.pin('/p/wallet.lcp', true);
    for (let i = 0; i < RECENT_LIMIT + 3; i++) await store.noteRecent(`/p/${String(i)}.lcp`);
    expect(store.pinnedFiles).toEqual(['/p/wallet.lcp']);
    expect(store.recentFiles).toHaveLength(RECENT_LIMIT);
    expect(store.recentFiles).not.toContain('/p/wallet.lcp');

    await store.clearRecent();
    expect(store.recentFiles).toEqual([]);
    expect(new PreferencesStore(file).pinnedFiles).toEqual(['/p/wallet.lcp']);
  });

  it('pins only a project on the list, and an unpinned one goes back first', async () => {
    const store = new PreferencesStore(file);
    await store.pin('/p/never-opened.lcp', true);
    expect(store.pinnedFiles).toEqual([]);

    await store.noteRecent('/p/belt.lcp');
    await store.noteRecent('/p/wallet.lcp');
    await store.pin('/p/belt.lcp', true);
    await store.pin('/p/belt.lcp', false);
    expect(store.pinnedFiles).toEqual([]);
    expect(store.recentFiles).toEqual(['/p/belt.lcp', '/p/wallet.lcp']);
  });

  it('takes one project off the list, pinned or not, and leaves the rest', async () => {
    const store = new PreferencesStore(file);
    await store.noteRecent('/p/belt.lcp');
    await store.noteRecent('/p/wallet.lcp');
    await store.pin('/p/belt.lcp', true);
    await store.forgetRecent('/p/belt.lcp');
    await store.forgetRecent('/p/wallet.lcp');
    expect(store.pinnedFiles).toEqual([]);
    expect(store.recentFiles).toEqual([]);
  });
});

describe('units and the paper of new projects (9.32)', () => {
  const metric = {
    lengthUnit: 'mm',
    leatherAreaUnit: 'dm2',
    newProjectPaper: 'A4',
    newProjectOrientation: 'portrait',
  };
  const american = {
    lengthUnit: 'in',
    leatherAreaUnit: 'ft2',
    newProjectPaper: 'Letter',
    newProjectOrientation: 'portrait',
  };

  it('starts a first run in the US or Canada in inches, square feet and on Letter', async () => {
    for (const locale of ['en-US', 'en-CA', 'en_US.UTF-8']) {
      rmSync(file, { force: true });
      const store = new PreferencesStore(file);
      await store.seedFirstRun([locale, 'de-DE']);
      expect(store.preferences, locale).toEqual({
        ...DEFAULT_PREFERENCES,
        ...american,
        firstPiece: { ...DEFAULT_PREFERENCES.firstPiece, shown: true },
      });
      expect(new PreferencesStore(file).preferences, locale).toMatchObject(american);
    }
  });

  it('starts a first run anywhere else in millimetres, dm² and on A4', () => {
    for (const locales of [['en-GB', 'en-US'], ['pl-PL'], ['en'], ['en-USA'], ['C'], ['fr-CA'], []])
      expect({ ...DEFAULT_PREFERENCES, ...firstRunPreferences(locales) }).toEqual(
        DEFAULT_PREFERENCES,
      );
  });

  it('changes no one’s units on updating: a file from before them stays metric', async () => {
    writeFileSync(file, JSON.stringify({ version: 2, legendOpen: true, recentFiles: [] }));
    const before = readFileSync(file, 'utf8');
    const store = new PreferencesStore(file);
    await store.seedFirstRun(['en-US']);
    expect(store.preferences).toMatchObject(metric);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('is not a first run over a damaged file, or one that cannot be read', async () => {
    writeFileSync(file, '{ not json');
    const damaged = new PreferencesStore(file);
    await damaged.seedFirstRun(['en-US']);
    expect(damaged.preferences).toMatchObject(metric);
    // A directory where the file should be: there, and unreadable.
    const unreadable = new PreferencesStore(dir);
    await unreadable.seedFirstRun(['en-US']);
    expect(unreadable.preferences).toMatchObject(metric);
  });

  it('happens once: a later start under another locale changes nothing', async () => {
    await new PreferencesStore(file).seedFirstRun(['pl-PL']);
    const later = new PreferencesStore(file);
    await later.seedFirstRun(['en-US']);
    expect(later.preferences).toMatchObject(metric);
  });

  it('keeps each one the maker chose, and lets go of what it does not know', async () => {
    const store = new PreferencesStore(file);
    await store.update({ lengthUnit: 'in', newProjectPaper: 'A3', leatherAreaUnit: 'acres' });
    expect(new PreferencesStore(file).preferences).toMatchObject({
      ...metric,
      lengthUnit: 'in',
      newProjectPaper: 'A3',
    });
    expect(
      parsePreferences(JSON.stringify({ version: 2, lengthUnit: 'cm', newProjectPaper: 'B4' })),
    ).toMatchObject(metric);
  });
});

describe('the first piece', () => {
  const none = { shown: false, done: 0, path: null, askAfter: null };
  const wallet = resolve('/p/Wallet.lcp');

  it('is offered on a first run in any language, and kept', async () => {
    for (const locale of ['en-US', 'pl-PL']) {
      rmSync(file, { force: true });
      await new PreferencesStore(file).seedFirstRun([locale]);
      expect(new PreferencesStore(file).preferences.firstPiece).toEqual({ ...none, shown: true });
    }
  });

  it('is not offered to a maker who was here before it', async () => {
    writeFileSync(file, JSON.stringify({ version: 2, recentFiles: [] }));
    const store = new PreferencesStore(file);
    await store.seedFirstRun(['en-US']);
    expect(store.preferences.firstPiece).toEqual(none);
  });

  it('is kept over a restart, however far it got', async () => {
    const firstPiece = { shown: true, done: 3, path: wallet, askAfter: '2026-12-27' };
    await new PreferencesStore(file).update({ firstPiece });
    expect(new PreferencesStore(file).preferences.firstPiece).toEqual(firstPiece);
  });

  it('lets go of a damaged one, and keeps the rest of the file', () => {
    for (const firstPiece of [
      7,
      null,
      {},
      { ...none, shown: 'yes' },
      { ...none, done: 6 },
      { ...none, done: -1 },
      { ...none, done: 1.5 },
      { ...none, path: 'Wallet.lcp' },
      { ...none, path: resolve('/p/notes.txt') },
      { ...none, askAfter: 'yesterday' },
    ]) {
      const kept = parsePreferences(
        JSON.stringify({ version: 2, selectionBar: false, firstPiece }),
      );
      expect(kept).toMatchObject({ firstPiece: none, selectionBar: false });
      expect(validChanges({ firstPiece })).toEqual({});
    }
  });
});

describe('the printer last used', () => {
  it('is none until a job is sent, and a damaged one is none', () => {
    expect(DEFAULT_PREFERENCES.lastPrinter).toBeNull();
    expect(parsePreferences(JSON.stringify({ selectionBar: false })).lastPrinter).toBeNull();
    for (const lastPrinter of [7, '', {}, 'x'.repeat(256)]) {
      expect(parsePreferences(JSON.stringify({ lastPrinter })).lastPrinter).toBeNull();
      expect(validChanges({ lastPrinter })).toEqual({});
    }
  });

  it('is kept over a restart', async () => {
    const store = new PreferencesStore(file);
    await store.update({ lastPrinter: 'Workshop' });
    expect(new PreferencesStore(file).preferences.lastPrinter).toBe('Workshop');
  });
});

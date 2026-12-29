import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import en from '../../locales/en.json';
import { createI18n, flatten } from '../../shared/i18n.js';
import {
  KEYMAP,
  applyBindings,
  commandFor,
  commandsHearing,
  currentKeymap,
  keysInSentences,
  meaningsForTools,
  meaningsOnBoard,
  subscribeKeymap,
  withBindings,
  keyForTools,
  keyLabel,
  keysOf,
  matches,
  shownKeys,
  type Binding,
  type CommandId,
  type KeyPress,
  type KeyboardLayout,
} from './keymap.js';
import { CZECH, FRENCH, GERMAN, LETTERS, RUSSIAN, US } from './layouts.fixture.js';
import { shortcutGroups } from './shortcuts.js';
import { ALL_TOOLS } from './tools.js';

/**
 * The keymap (U.3, §2 *Shortcuts*): every key the window answers to, matched
 * by where it is on the keyboard, shown as this keyboard prints it.
 *
 * A key's letter or symbol moves between layouts — `[` is `ü` on a German
 * keyboard and needs AltGr there to type — so a key is matched by its
 * `KeyboardEvent.code`, its place. A letter is the exception: R is Rectangle
 * because R is the word's first letter, so it follows its letter to wherever a
 * French or German keyboard puts it.
 */

const { t } = createI18n('en');

const NO_MODIFIERS = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };

/**
 * The press a maker makes for a binding on a layout: the key where the layout
 * types a binding's letter — at its own place when no key does — and for any
 * other binding the key at its place, typing whatever the layout has there.
 */
function press(binding: Binding, layout: KeyboardLayout, isMac = false): KeyPress {
  if ('char' in binding) {
    // Where the layout types it with no Shift; otherwise as Shift with some key.
    const code = [...layout].find(([, typed]) => typed === binding.char)?.[0];
    return {
      ...NO_MODIFIERS,
      code: code ?? 'Slash',
      key: binding.char,
      shiftKey: code === undefined,
      ctrlKey: binding.mod === true && !isMac,
      metaKey: binding.mod === true && isMac,
    };
  }
  const letter = /^Key([A-Z])$/.exec(binding.code)?.[1]?.toLowerCase();
  const code =
    letter === undefined
      ? binding.code
      : ([...layout].find(([, typed]) => typed === letter)?.[0] ?? binding.code);
  const typed = layout.get(code) ?? binding.code;
  return {
    code,
    key: binding.shift === true ? typed.toUpperCase() : typed,
    ctrlKey: binding.mod === true && !isMac,
    metaKey: binding.mod === true && isMac,
    shiftKey: binding.shift === true,
    altKey: binding.alt === true,
  };
}

const windowCommands = KEYMAP.filter((command) => command.scope === 'window');
const everyBinding = (command: (typeof KEYMAP)[number]): readonly Binding[] => [
  ...command.keys,
  ...(command.aliases ?? []),
];

describe('matching a key, by where it is (U.3)', () => {
  it('answers every key it has, typed on a US keyboard, with its own command', () => {
    for (const isMac of [false, true]) {
      for (const command of windowCommands) {
        for (const binding of everyBinding(command)) {
          expect(commandFor(press(binding, US, isMac), isMac), JSON.stringify(binding)).toBe(
            command.id,
          );
        }
      }
    }
  });

  it('on a German, French or Russian keyboard, does with every key what it does on a US one', () => {
    // One exception, and only one: German types − where a US keyboard has
    // `/`, so Ctrl there zooms out, and the list is reached by `?` (U.3, on
    // review). Any other key that changed its command would be a new one.
    const taken: string[] = [];
    for (const [name, layout] of [
      ['German', GERMAN],
      ['French', FRENCH],
      ['Russian', RUSSIAN],
    ] as const) {
      for (const command of windowCommands) {
        for (const binding of everyBinding(command)) {
          const heard = commandFor(press(binding, layout), false);
          if (heard !== command.id) taken.push(`${name} ${JSON.stringify(binding)} → ${heard}`);
        }
      }
    }
    expect(taken).toEqual(['German {"code":"Slash","mod":true} → zoomOut']);
  });

  it('reads Ctrl as the command key off macOS, and ⌘ on it', () => {
    const save = { ...NO_MODIFIERS, code: 'KeyS', key: 's' };
    expect(commandFor({ ...save, ctrlKey: true }, false)).toBe('save');
    expect(commandFor({ ...save, metaKey: true }, false)).toBeNull();
    expect(commandFor({ ...save, metaKey: true }, true)).toBe('save');
    expect(commandFor({ ...save, ctrlKey: true }, true)).toBeNull();
  });

  it('holds the modifiers exactly: Shift+R is not R, Ctrl+Alt+S does not save', () => {
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyR', key: 'r' }, false)).toBe('tool.rectangle');
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyR', key: 'R', shiftKey: true }, false)).toBe(
      null,
    );
    expect(
      commandFor({ ...NO_MODIFIERS, code: 'KeyS', key: 's', ctrlKey: true, altKey: true }, false),
    ).toBeNull();
    // Caps Lock types a capital with no Shift held: still the key.
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyR', key: 'R' }, false)).toBe('tool.rectangle');
  });

  it('matches a punctuation key by its place, not by the character it types', () => {
    const left: Binding = { code: 'BracketLeft' };
    // German: the key right of P types ü, and `[` needs AltGr+8.
    expect(matches({ ...NO_MODIFIERS, code: 'BracketLeft', key: 'ü' }, left, false)).toBe(true);
    expect(matches({ ...NO_MODIFIERS, code: 'Digit8', key: '[' }, left, false)).toBe(false);
    // Ctrl+, opens Settings from the key right of M, whatever it prints.
    expect(commandFor({ ...NO_MODIFIERS, code: 'Comma', key: ';', ctrlKey: true }, false)).toBe(
      'settings',
    );
  });

  it('follows a letter to where the layout puts it (French AZERTY, German QWERTZ)', () => {
    // French: A is where a US keyboard has Q, and Q where it has A.
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyQ', key: 'a' }, false)).toBe('tool.arc');
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyA', key: 'q' }, false)).toBeNull();
    // French M is right of L, where its comma key would have been Measure.
    expect(commandFor({ ...NO_MODIFIERS, code: 'Semicolon', key: 'm' }, false)).toBe(
      'tool.measure',
    );
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyM', key: ',' }, false)).toBeNull();
    // German Z and Y trade places, and Ctrl+Z still undoes.
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyY', key: 'z', ctrlKey: true }, false)).toBe(
      'undo',
    );
    expect(
      commandFor({ ...NO_MODIFIERS, code: 'KeyZ', key: 'y', ctrlKey: true }, false),
    ).toBeNull();
  });

  it('gives a key that types a letter to that letter, not to the punctuation at its place', () => {
    // Dvorak types z where a US keyboard has /: Ctrl+Z undoes, and is not Ctrl+/.
    expect(commandFor({ ...NO_MODIFIERS, code: 'Slash', key: 'z', ctrlKey: true }, false)).toBe(
      'undo',
    );
    expect(
      matches(
        { ...NO_MODIFIERS, code: 'Slash', key: 'z', ctrlKey: true },
        { code: 'Slash', mod: true },
        false,
      ),
    ).toBe(false);
    // fast-check's shrunk counterexamples, kept: ⌘ with a key typing p where
    // a US keyboard has a comma is Print, not Settings; Shift with a key typing
    // ? is the list, whatever key it is.
    expect(commandFor({ ...NO_MODIFIERS, code: 'Comma', key: 'p', metaKey: true }, true)).toBe(
      'print',
    );
    expect(
      matches(
        { ...NO_MODIFIERS, code: 'Comma', key: 'p', metaKey: true },
        { code: 'Comma', mod: true },
        true,
      ),
    ).toBe(false);
    expect(commandFor({ ...NO_MODIFIERS, code: 'F10', key: '?', shiftKey: true }, false)).toBe(
      'keyboardShortcuts',
    );
  });

  it('on a keyboard with no Latin letters, finds a letter at its US place', () => {
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyR', key: 'к' }, false)).toBe('tool.rectangle');
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyZ', key: 'я', ctrlKey: true }, false)).toBe(
      'undo',
    );
  });

  it('never takes a Latin letter with a mark for the plain letter at its place', () => {
    // Polish: AltGr+A types ą. Nothing should change tool.
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyA', key: 'ą' }, false)).toBeNull();
    // A dead key types nothing yet.
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyE', key: 'Dead' }, false)).toBeNull();
    // Turkish ı upper-cases to I; ſ to S. Neither is the key S.
    expect(commandFor({ ...NO_MODIFIERS, code: 'KeyI', key: 'ſ' }, false)).toBeNull();
  });

  it('gives a tool the letter the window reads, so a tool’s claim and the window agree', () => {
    // The polyline claims A mid-run. On a Cyrillic keyboard the window reads
    // the key at A's place as A, so the polyline must hear `a` there too, or
    // the press would throw its run away for the Arc tool.
    expect(keyForTools({ ...NO_MODIFIERS, code: 'KeyA', key: 'ф' })).toBe('a');
    expect(keyForTools({ ...NO_MODIFIERS, code: 'KeyQ', key: 'a' })).toBe('a');
    expect(keyForTools({ ...NO_MODIFIERS, code: 'KeyA', key: 'ą' })).toBe('ą');
    for (const key of ['Escape', 'Enter', 'Backspace', 'Delete', 'R']) {
      expect(keyForTools({ ...NO_MODIFIERS, code: 'KeyR', key })).toBe(key);
    }
  });

  it('opens the shortcut list on ?, wherever the layout puts it', () => {
    for (const code of ['Slash', 'Minus', 'Comma', 'KeyM']) {
      expect(commandFor({ ...NO_MODIFIERS, code, key: '?', shiftKey: true }, false), code).toBe(
        'keyboardShortcuts',
      );
    }
    // A `/` typed is not a `?`.
    expect(commandFor({ ...NO_MODIFIERS, code: 'Slash', key: '/' }, false)).toBeNull();
  });

  it('opens Help on F1 alone (U.7)', () => {
    expect(commandFor({ ...NO_MODIFIERS, code: 'F1', key: 'F1' }, false)).toBe('help');
    expect(commandFor({ ...NO_MODIFIERS, code: 'F1', key: 'F1' }, true)).toBe('help');
    expect(commandFor({ ...NO_MODIFIERS, code: 'F1', key: 'F1', ctrlKey: true }, false)).toBeNull();
  });

  it('leaves Space and F2 to the Parts tree: the window hears neither (U.8)', () => {
    const space = { ...NO_MODIFIERS, code: 'Space', key: ' ' };
    const f2 = { ...NO_MODIFIERS, code: 'F2', key: 'F2' };
    expect(commandFor(space, false)).toBeNull();
    expect(commandFor(f2, false)).toBeNull();
    expect(keysOf('toggleVisible').some((binding) => matches(space, binding, false))).toBe(true);
    expect(keysOf('rename').some((binding) => matches(f2, binding, false))).toBe(true);
    expect(
      KEYMAP.filter((command) => command.scope === 'tree').map((command) => command.id),
    ).toEqual(['toggleVisible', 'rename']);
  });

  describe('zoom follows the + and − a keyboard prints (U.3, on review)', () => {
    // Zoom is named by its symbols, like a tool by its letter, and + and −
    // need no AltGr anywhere — unlike [ ] \ — so they are matched by what the
    // key types. Before U.3 the window matched every key that way, and these
    // are the presses that worked then on German and French keyboards.
    const ctrl = (code: string, key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
      ...NO_MODIFIERS,
      code,
      key,
      ctrlKey: true,
      ...extra,
    });

    it('zooms from the keys printed + and − on a German keyboard, not from ´ and ß', () => {
      expect(commandFor(ctrl('BracketRight', '+'), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Slash', '-'), false)).toBe('zoomOut');
      expect(commandFor(ctrl('Equal', 'Dead'), false)).toBeNull();
      expect(commandFor(ctrl('Equal', '´'), false)).toBeNull();
      expect(commandFor(ctrl('Minus', 'ß'), false)).toBeNull();
    });

    it('never opens the shortcut list from the German − key, at the US / place', () => {
      expect(matches(ctrl('Slash', '-'), { code: 'Slash', mod: true }, false)).toBe(false);
      expect(commandFor({ ...NO_MODIFIERS, code: 'Minus', key: '?', shiftKey: true }, false)).toBe(
        'keyboardShortcuts',
      );
    });

    it('zooms out from the − on a French keyboard’s 6 key, and in from =', () => {
      expect(commandFor(ctrl('Digit6', '-'), false)).toBe('zoomOut');
      expect(commandFor(ctrl('Equal', '='), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Equal', '+', { shiftKey: true }), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Minus', ')'), false)).toBeNull();
    });

    it('keeps the US keys: Ctrl+=, Shift for +, Ctrl+−, the keypad, and Ctrl+/', () => {
      expect(commandFor(ctrl('Equal', '='), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Equal', '+', { shiftKey: true }), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Minus', '-'), false)).toBe('zoomOut');
      expect(commandFor(ctrl('NumpadAdd', '+'), false)).toBe('zoomIn');
      expect(commandFor(ctrl('NumpadSubtract', '-'), false)).toBe('zoomOut');
      expect(commandFor(ctrl('Slash', '/'), false)).toBe('keyboardShortcuts');
    });

    it('leaves a digit key its digit where it types + (Czech): Ctrl+1 is Design', () => {
      expect(commandFor(ctrl('Digit1', '+'), false)).toBe('design');
      expect(commandFor(ctrl('Minus', '='), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Slash', '-'), false)).toBe('zoomOut');
      // German = is Shift with 0: that zooms in, and Ctrl+0 is still true size (U.4).
      expect(commandFor(ctrl('Digit0', '=', { shiftKey: true }), false)).toBe('zoomIn');
      expect(commandFor(ctrl('Digit0', '0'), false)).toBe('trueSize');
    });

    it('wants the command key and only it: not bare, not with Alt or AltGr', () => {
      // Bare, the German + key is the place of `]`, which folds Properties (U.5): never zoom.
      expect(commandFor({ ...NO_MODIFIERS, code: 'BracketRight', key: '+' }, false)).toBe(
        'toggleProperties',
      );
      expect(commandFor(ctrl('BracketRight', '+', { altKey: true }), false)).toBeNull();
      expect(commandFor(ctrl('BracketRight', '+', { metaKey: true }), false)).toBeNull();
      expect(
        commandFor({ ...NO_MODIFIERS, code: 'BracketRight', key: '+', metaKey: true }, true),
      ).toBe('zoomIn');
      expect(commandFor(ctrl('BracketRight', '+'), true)).toBeNull();
    });
  });

  describe('fit and true size (U.4, R-03)', () => {
    // Shift+1 and Shift+2 by their place, whatever the key types with Shift:
    // ! and @ in the US, ! and " in Germany, 1 and 2 in France and Czechia.
    const shifted = (code: string, key: string): KeyPress => ({
      ...NO_MODIFIERS,
      code,
      key,
      shiftKey: true,
    });

    it('fits the drawing on Shift+1 on a US, German, French or Czech keyboard', () => {
      for (const key of ['!', '1']) {
        expect(commandFor(shifted('Digit1', key), false), key).toBe('fit');
        expect(commandFor(shifted('Digit1', key), true), key).toBe('fit');
      }
    });

    it('fits the selection on Shift+2, whatever the key types', () => {
      for (const key of ['@', '"', '2']) {
        expect(commandFor(shifted('Digit2', key), false), key).toBe('fitSelection');
      }
    });

    it('zooms to true size on Ctrl+0, which fitted before, and on the keypad’s 0', () => {
      const ctrl0 = { ...NO_MODIFIERS, code: 'Digit0', key: '0', ctrlKey: true };
      expect(commandFor(ctrl0, false)).toBe('trueSize');
      expect(commandFor({ ...ctrl0, code: 'Numpad0' }, false)).toBe('trueSize');
      // French types à on the 0 key: by its place, still true size.
      expect(commandFor({ ...ctrl0, key: 'à' }, false)).toBe('trueSize');
      expect(commandFor({ ...ctrl0, ctrlKey: false, metaKey: true }, true)).toBe('trueSize');
    });

    it('holds the modifiers exactly: 1 alone, Ctrl+Shift+1 and Alt+Shift+1 do not fit', () => {
      expect(commandFor({ ...NO_MODIFIERS, code: 'Digit1', key: '1' }, false)).toBeNull();
      expect(commandFor({ ...shifted('Digit1', '!'), ctrlKey: true }, false)).toBeNull();
      expect(commandFor({ ...shifted('Digit1', '!'), altKey: true }, false)).toBeNull();
    });

    it('never takes a ? typed on the 1 key for the shortcut list: the digit keeps its place', () => {
      expect(commandFor(shifted('Digit1', '?'), false)).toBe('fit');
    });

    it('shows them as Shift+1, Shift+2 and Ctrl+0, and ⇧1, ⇧2 and ⌘0 on macOS', () => {
      for (const layout of [US, GERMAN, FRENCH, CZECH, null]) {
        const label = (id: CommandId, isMac = false): string =>
          keyLabel(shownKeys(id, layout, isMac)[0]!, isMac, layout, t);
        expect(label('fit')).toBe('Shift+1');
        expect(label('fitSelection')).toBe('Shift+2');
        expect(label('trueSize')).toBe('Ctrl+0');
        expect(label('fit', true)).toBe('⇧1');
        expect(label('fitSelection', true)).toBe('⇧2');
        expect(label('trueSize', true)).toBe('⌘0');
      }
    });
  });

  describe('the panels and focus mode (U.5, R-04)', () => {
    const bare = (code: string, key: string): KeyPress => ({ ...NO_MODIFIERS, code, key });

    it('folds Parts on [, Properties on ] and both on \\, by their place', () => {
      // US; German ü + #, which need no AltGr there; French ^ $ *.
      for (const [left, right, back] of [
        ['[', ']', '\\'],
        ['ü', '+', '#'],
        ['^', '$', '*'],
        ['Dead', 'Dead', '*'],
      ] as const) {
        expect(commandFor(bare('BracketLeft', left), false), left).toBe('toggleParts');
        expect(commandFor(bare('BracketRight', right), false), right).toBe('toggleProperties');
        expect(commandFor(bare('Backslash', back), false), back).toBe('focusMode');
      }
    });

    it('takes focus mode from the \\ beside Z on an ISO keyboard too', () => {
      // A British keyboard prints \ left of Z and # where a US one has \.
      expect(commandFor(bare('IntlBackslash', '\\'), false)).toBe('focusMode');
    });

    it('wants the key alone: Ctrl+[ and Shift+] fold nothing', () => {
      expect(commandFor({ ...bare('BracketLeft', '['), ctrlKey: true }, false)).toBeNull();
      expect(commandFor({ ...bare('BracketRight', '}'), shiftKey: true }, false)).toBeNull();
    });

    it('shows each as this keyboard prints it', () => {
      const label = (id: CommandId, layout: KeyboardLayout | null): string =>
        keyLabel(shownKeys(id, layout, false)[0]!, false, layout, t);
      expect(
        ['toggleParts', 'toggleProperties', 'focusMode'].map((id) => label(id as CommandId, null)),
      ).toEqual(['[', ']', '\\']);
      expect(
        ['toggleParts', 'toggleProperties', 'focusMode'].map((id) =>
          label(id as CommandId, GERMAN),
        ),
      ).toEqual(['ü', '+', '#']);
    });
  });

  it('never runs two commands for one key press', () => {
    const codes = [...new Set([...US.keys(), ...GERMAN.keys(), 'NumpadAdd', 'F10', 'Delete'])];
    fc.assert(
      fc.property(
        fc.constantFrom(...codes),
        fc.constantFrom(...LETTERS, 'ü', 'ß', 'к', 'я', '?', '+', '-', '=', 'Dead', 'Delete'),
        fc.record({
          ctrlKey: fc.boolean(),
          metaKey: fc.boolean(),
          shiftKey: fc.boolean(),
          altKey: fc.boolean(),
        }),
        fc.boolean(),
        (code, key, modifiers, isMac) => {
          const event = { code, key, ...modifiers };
          const heard = windowCommands.filter((command) =>
            everyBinding(command).some((binding) => matches(event, binding, isMac)),
          );
          expect(heard.length).toBeLessThanOrEqual(1);
        },
      ),
      // Cheap, and the space of codes × keys × modifiers is wide.
      { numRuns: 5000 },
    );
  });

  it('gives each tool the key makers know it by', () => {
    // Written out: read from the list itself, a letter changed by mistake would agree with it.
    expect(ALL_TOOLS.map((tool) => `${tool.id} ${tool.key}`)).toEqual([
      'select V',
      'rectangle R',
      'circle C',
      'arc A',
      'line L',
      'polyline P',
      'hardware H',
      'text X',
      'measure M',
      'guide G',
      'points N',
      'rotate T',
      'scale S',
    ]);
  });

  it('binds no two commands alike in one scope', () => {
    const scopes = new Map<string, Map<string, CommandId>>();
    for (const command of KEYMAP) {
      const taken = scopes.get(command.scope) ?? new Map<string, CommandId>();
      for (const binding of everyBinding(command)) {
        const name =
          'char' in binding
            ? [binding.char, binding.mod === true].join()
            : [
                binding.code,
                binding.mod === true,
                binding.shift === true,
                binding.alt === true,
              ].join();
        expect(taken.get(name), `${name} in ${command.scope}`).toBeUndefined();
        taken.set(name, command.id);
      }
      scopes.set(command.scope, taken);
    }
  });
});

describe('showing a key, as this keyboard prints it (U.3)', () => {
  // A command's first key as a tooltip shows it: the first this keyboard can press.
  const label = (id: CommandId, layout: KeyboardLayout | null, isMac = false): string =>
    keyLabel(shownKeys(id, layout, isMac)[0]!, isMac, layout, t);

  it('shows a punctuation key as the character this layout has there', () => {
    expect(keyLabel({ code: 'BracketLeft' }, false, GERMAN, t)).toBe('ü');
    expect(keyLabel({ code: 'Slash', mod: true }, false, FRENCH, t)).toBe('Ctrl+!');
    expect(label('settings', FRENCH)).toBe('Ctrl+;');
  });

  it('shows zoom as the + and − this keyboard prints (U.3, on review)', () => {
    expect(label('zoomIn', US)).toBe('Ctrl+=');
    expect(label('zoomIn', FRENCH)).toBe('Ctrl+=');
    expect(label('zoomIn', GERMAN)).toBe('Ctrl++');
    expect(label('zoomOut', GERMAN)).toBe('Ctrl+-');
    // Czech types + on its 1 key, which stays Design's; = is beside it.
    expect(label('zoomIn', CZECH)).toBe('Ctrl+=');
    expect(label('zoomIn', GERMAN, true)).toBe('⌘+');
  });

  it('leaves out a key another command takes on this keyboard', () => {
    // German − sits where US has /, and zooms out: the list is reached by ? there.
    expect(shownKeys('keyboardShortcuts', GERMAN, false)).toEqual([{ char: '?' }]);
    expect(shownKeys('keyboardShortcuts', US, false)).toEqual(keysOf('keyboardShortcuts'));
  });

  it('shows only keys that, pressed on that keyboard, run their command, and one at least', () => {
    for (const isMac of [false, true]) {
      for (const layout of [US, GERMAN, FRENCH, RUSSIAN, CZECH]) {
        for (const command of windowCommands) {
          const shown = shownKeys(command.id, layout, isMac);
          expect(shown.length, command.id).toBeGreaterThan(0);
          for (const binding of shown) {
            expect(commandFor(press(binding, layout, isMac), isMac), JSON.stringify(binding)).toBe(
              command.id,
            );
          }
        }
      }
    }
  });

  it('shows its US character when the layout is not known', () => {
    expect(keyLabel({ code: 'BracketLeft' }, false, null, t)).toBe('[');
    expect(label('zoomIn', null)).toBe('Ctrl+=');
    expect(keyLabel({ code: 'Slash', mod: true }, false, null, t)).toBe('Ctrl+/');
    // The list's first key is ?, the work bar's "all keys" (U.11), on any layout.
    expect(label('keyboardShortcuts', null)).toBe('?');
  });

  it('keeps a letter its letter, and a digit its digit, on any layout', () => {
    for (const layout of [US, GERMAN, FRENCH, RUSSIAN, null]) {
      expect(label('tool.rectangle', layout)).toBe('R');
      expect(label('undo', layout)).toBe('Ctrl+Z');
      expect(label('design', layout)).toBe('Ctrl+1');
    }
    expect(keyLabel({ char: '?' }, false, GERMAN, t)).toBe('?');
  });

  it('writes the modifiers as macOS does: ⌥ ⇧ ⌘, in that order, joined', () => {
    expect(label('saveAs', null, true)).toBe('⇧⌘S');
    expect(label('saveAs', null, false)).toBe('Ctrl+Shift+S');
    expect(label('settings', FRENCH, true)).toBe('⌘;');
    expect(keyLabel({ code: 'KeyS', mod: true, alt: true }, true, null, t)).toBe('⌥⌘S');
    expect(keyLabel({ code: 'KeyS', mod: true, alt: true }, false, null, t)).toBe('Ctrl+Alt+S');
  });

  it('names its keys in the interface’s language', () => {
    const named = ((key: string) => `«${key}»`) as typeof t;
    expect(keyLabel({ code: 'KeyS', mod: true, shift: true }, false, null, named)).toBe(
      '«keys.Ctrl»+«keys.Shift»+S',
    );
    expect(keyLabel({ code: 'Delete' }, true, null, named)).toBe('«keys.Delete»');
    expect(keyLabel({ code: 'ContextMenu' }, false, null, named)).toBe('«keys.Menu»');
    expect(keyLabel({ code: 'F10', shift: true }, false, null, t)).toBe('Shift+F10');
  });
});

describe('the shortcut list (8.2) is the keymap (U.3)', () => {
  const listed = shortcutGroups().flatMap((group) =>
    group.shortcuts.map((shortcut) => ({ group: group.id, ...shortcut })),
  );

  it('lists every key the keymap has, under its command', () => {
    for (const command of KEYMAP) {
      expect(listed).toContainEqual({
        group: command.group,
        id: command.id,
        keys: command.keys,
        does: command.does,
        ...(command.fixed ? { fixed: true } : {}),
      });
    }
  });

  it('lists nothing the keymap lacks but the pointer’s gestures', () => {
    const gestures = listed.filter((row) => row.id === undefined);
    expect(gestures.map((row) => row.does).sort()).toEqual([
      'shortcuts.pan',
      'shortcuts.square',
      'shortcuts.zoom',
    ]);
  });
});

describe('the maker’s keys (U.12)', () => {
  const f5 = { ...NO_MODIFIERS, code: 'F5', key: 'F5' };
  const ctrlS = { ...NO_MODIFIERS, code: 'KeyS', key: 's', ctrlKey: true };

  it('are heard in place of the defaults by every function, or by the keymap it is handed', () => {
    const keymap = withBindings({ save: [{ code: 'F5' }] });
    expect(commandFor(f5, false, keymap)).toBe('save');
    expect(commandFor(ctrlS, false, keymap)).toBeNull();
    expect(commandFor(f5, false)).toBeNull();
    try {
      applyBindings({ save: [{ code: 'F5' }] });
      expect(commandFor(f5, false)).toBe('save');
      expect(keysOf('save')).toEqual([{ code: 'F5' }]);
      expect(shownKeys('save', US, false)).toEqual([{ code: 'F5' }]);
      expect(shortcutGroups()[0]!.shortcuts.find((row) => row.id === 'save')?.keys).toEqual([
        { code: 'F5' },
      ]);
    } finally {
      applyBindings({});
    }
    expect(commandFor(ctrlS, false)).toBe('save');
  });

  it('tell whoever listens, with a new keymap each time', () => {
    const before = currentKeymap();
    let told = 0;
    const stop = subscribeKeymap(() => (told += 1));
    try {
      applyBindings({ help: [{ code: 'F4' }] });
      expect(told).toBe(1);
      expect(currentKeymap()).not.toBe(before);
    } finally {
      applyBindings({});
      stop();
    }
    applyBindings({});
    expect(told).toBe(2);
  });

  it('drop a changed command’s numpad twin with its old key', () => {
    const keymap = withBindings({ design: [{ code: 'F7' }] });
    expect(
      commandFor({ ...NO_MODIFIERS, code: 'Numpad1', key: '1', ctrlKey: true }, false, keymap),
    ).toBeNull();
  });

  it('name sentences’ keys from the keymap in effect', () => {
    const keys = keysInSentences(
      (binding) => keyLabel(binding, false, null, t),
      t,
      withBindings({ arc: [{ code: 'KeyQ' }], delete: [{ code: 'KeyD', alt: true }] }),
    );
    expect(keys['arc']).toBe('Q');
    expect(keys['straight']).toBe('L');
    expect(keys['delete']).toBe('Alt+D');
  });
});

describe('every command a press is, in some scopes (U.12)', () => {
  it('finds the board’s, the polyline’s and Edit Points’ commands for one key', () => {
    const backspace = { ...NO_MODIFIERS, code: 'Backspace', key: 'Backspace' };
    expect(commandsHearing(backspace, ['canvas', 'polyline', 'points'], false)).toEqual([
      'delete',
      'takeBack',
      'removePoint',
    ]);
    expect(commandsHearing(backspace, ['window'], false)).toEqual([]);
  });

  it('gives the board’s tools their keys with Shift held too, as drawing holds it', () => {
    const shiftA = { ...NO_MODIFIERS, code: 'KeyA', key: 'A', shiftKey: true };
    expect([...meaningsForTools(shiftA, false)]).toEqual(['arc']);
    const del = { ...NO_MODIFIERS, code: 'Delete', key: 'Delete' };
    expect([...meaningsForTools(del, false)]).toEqual(['delete', 'removePoint']);
    expect([...meaningsForTools({ ...del, ctrlKey: true }, false)]).toEqual([]);
    // A key bound as pressed is its command's alone: Shift+Delete given to
    // the Circle tool is not also Delete held with Shift (on review).
    const circle = withBindings({ 'tool.circle': [{ code: 'Delete', shift: true }] });
    const shiftDelete = { ...del, shiftKey: true };
    expect([...meaningsForTools(shiftDelete, false, circle)]).toEqual([]);
    expect(commandFor(shiftDelete, false, circle)).toBe('tool.circle');
    // Moved, the old key means nothing to them.
    const moved = withBindings({ delete: [{ code: 'KeyD', alt: true }] });
    expect([...meaningsForTools(del, false, moved)]).toEqual(['removePoint']);
  });

  it('hears the polyline’s A and L as two commands, by the letter typed', () => {
    const scopes = ['polyline'] as const;
    expect(commandsHearing({ ...NO_MODIFIERS, code: 'KeyQ', key: 'a' }, scopes, false)).toEqual([
      'arc',
    ]);
    // Shift is held while drawing, and a tool's key counts with it — in dispatch
    // and in finding a clash alike (U.12, on review).
    expect(
      commandsHearing({ ...NO_MODIFIERS, code: 'KeyL', key: 'L', shiftKey: true }, scopes, false),
    ).toEqual(['straight']);
    // The window's keys stay exact.
    expect(
      commandsHearing(
        { ...NO_MODIFIERS, code: 'KeyR', key: 'R', shiftKey: true },
        ['window'],
        false,
      ),
    ).toEqual([]);
    expect(commandsHearing({ ...NO_MODIFIERS, code: 'KeyL', key: 'l' }, scopes, false)).toEqual([
      'straight',
    ]);
  });
});

describe('no sentence in the catalogue names a key (U.3)', () => {
  // Keys come from the keymap, so they follow a rebinding (U.12) and show as
  // ⌘ on macOS. Named keys — Ctrl, Shift — are the key catalogue's words. A
  // letter at either end of a range — the sort's "Name (A–Z)" — is not a key,
  // nor the pronoun a message opens with: "I have an idea" (U.36).
  const KEY_IN_A_SENTENCE =
    /(?<![\p{L}\p{N}–])(?!^I )[B-Z](?![\p{L}\p{N}–])|\b(?:Ctrl|Cmd|Alt|Shift|Del|Esc|Backspace|F\d{1,2})\b|[⌘⇧⌥]|\p{L}\+[\p{L}\p{N}=,\-/]/u;

  it('holds none in en.json outside the names of the keys themselves', () => {
    const naming = Object.entries(flatten(en)).filter(
      ([path, text]) => !path.startsWith('keys.') && KEY_IN_A_SENTENCE.test(text),
    );
    expect(naming).toEqual([]);
  });
});

describe('the board’s own keys: nudging, and picking every piece (3.14)', () => {
  const arrow = (code: string, held: Partial<typeof NO_MODIFIERS> = {}): KeyPress => ({
    ...NO_MODIFIERS,
    code,
    key: code,
    ...held,
  });

  it.each(['Left', 'Right', 'Up', 'Down'] as const)(
    'an arrow alone is the 1 mm step %s, with Shift the big one, with Alt the fine one',
    (direction) => {
      const code = `Arrow${direction}`;
      for (const isMac of [false, true]) {
        expect(meaningsOnBoard(arrow(code), isMac)).toEqual([`nudge${direction}`]);
        expect(meaningsOnBoard(arrow(code, { shiftKey: true }), isMac)).toEqual([
          `nudge${direction}Big`,
        ]);
        expect(meaningsOnBoard(arrow(code, { altKey: true }), isMac)).toEqual([
          `nudge${direction}Fine`,
        ]);
      }
    },
  );

  it('an arrow with the command key, or with two modifiers, is no nudge', () => {
    expect(meaningsOnBoard(arrow('ArrowLeft', { ctrlKey: true }), false)).toEqual([]);
    expect(meaningsOnBoard(arrow('ArrowLeft', { metaKey: true }), true)).toEqual([]);
    expect(meaningsOnBoard(arrow('ArrowLeft', { shiftKey: true, altKey: true }), false)).toEqual(
      [],
    );
  });

  it('the command key with A picks every piece: Ctrl, and ⌘ on macOS', () => {
    const a = { ...NO_MODIFIERS, code: 'KeyA', key: 'a' };
    expect(meaningsOnBoard({ ...a, ctrlKey: true }, false)).toEqual(['selectAllPieces']);
    expect(meaningsOnBoard({ ...a, metaKey: true }, true)).toEqual(['selectAllPieces']);
    expect(meaningsOnBoard(a, false)).toEqual([]);
  });

  it('is the board’s alone: not the window’s, and not a tool’s wherever the focus is', () => {
    for (const command of KEYMAP.filter((entry) => entry.scope === 'board')) {
      for (const binding of command.keys) {
        const made = press(binding, US);
        expect(commandFor(made, false), command.id).toBeNull();
        expect([...meaningsForTools(made, false)], command.id).toEqual([]);
      }
    }
  });

  it('clicks the crosshair with either Enter, alone or with Shift or the command key (U.37)', () => {
    for (const code of ['Enter', 'NumpadEnter']) {
      const enter = { ...NO_MODIFIERS, code, key: 'Enter' };
      expect(meaningsOnBoard(enter, false)).toEqual(['crosshairClick']);
      expect(meaningsOnBoard({ ...enter, shiftKey: true }, false)).toEqual(['crosshairClick']);
      expect(meaningsOnBoard({ ...enter, ctrlKey: true }, false)).toEqual(['crosshairClick']);
      expect(meaningsOnBoard({ ...enter, metaKey: true }, true)).toEqual(['crosshairClick']);
    }
  });

  it('follows a key the maker moved', () => {
    const map = withBindings({ nudgeLeft: [{ code: 'KeyH', alt: true }] });
    const altH = { ...NO_MODIFIERS, code: 'KeyH', key: 'h', altKey: true };
    expect(meaningsOnBoard(altH, false, map)).toEqual(['nudgeLeft']);
    expect(meaningsOnBoard(arrow('ArrowLeft'), false, map)).toEqual([]);
  });

  it('lists the twelve nudges under their own heading, and Select all under Edit', () => {
    const groups = shortcutGroups(KEYMAP);
    expect(groups.find((group) => group.id === 'nudge')?.shortcuts).toHaveLength(12);
    expect(
      groups.find((group) => group.id === 'edit')?.shortcuts.map((shortcut) => shortcut.id),
    ).toContain('selectAllPieces');
  });

  it('shows an arrow as an arrow, with the platform’s modifiers', () => {
    expect(keyLabel({ code: 'ArrowLeft', shift: true }, false, null, t)).toBe('Shift+←');
    expect(keyLabel({ code: 'ArrowUp', alt: true }, true, null, t)).toBe('⌥↑');
  });
});

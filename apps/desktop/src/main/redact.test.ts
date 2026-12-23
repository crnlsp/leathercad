import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { redactLog } from './redact.js';

const linux = { home: '/home/marta', userName: 'marta' };
const windows = { home: 'C:\\Users\\Jan Kowalski', userName: 'Jan Kowalski' };
const mac = { home: '/Users/zoë', userName: 'zoë' };

describe('the log, before it leaves in a report (U.36)', () => {
  it('writes the home folder as ~, however a path is written', () => {
    expect(redactLog('saved /home/marta/bags/a.lcp\n', linux)).toBe('saved ~/bags/a.lcp\n');
    for (const [written, expected] of [
      ['C:\\Users\\Jan Kowalski\\Bags', '~\\Bags'],
      // As `JSON.stringify` writes it in a log line.
      ['"C:\\\\Users\\\\Jan Kowalski\\\\Bags"', '"~\\\\Bags"'],
      ['c:/users/jan kowalski/Bags', '~/Bags'],
      ['file:///C:/Users/Jan%20Kowalski/Bags', 'file:///~/Bags'],
    ] as const) {
      expect(redactLog(written, windows)).toBe(expected);
    }
    // macOS names files in decomposed letters.
    expect(redactLog('/Users/zoë/a'.normalize('NFD'), mac)).toBe('~/a');
  });

  it('takes out the user name wherever else it stands', () => {
    expect(redactLog('printer marta-desk, owner MARTA', linux)).toBe(
      'printer <user>-desk, owner <user>',
    );
    expect(redactLog('smartaleck', linux)).toBe('smartaleck');
  });

  it('takes out another account’s name too', () => {
    for (const [written, expected] of [
      ['/home/piotr/x', '/home/<user>/x'],
      ['/var/home/piotr/x', '/var/home/<user>/x'],
      ['/run/media/piotr/USB/x', '/run/media/<user>/USB/x'],
      ['/Users/Anna Nowak/x', '/Users/<user>/x'],
      ['D:\\\\Users\\\\Anna Nowak\\\\x', 'D:\\\\Users\\\\<user>\\\\x'],
      ['C:\\Users\\JANKOW~1\\x', 'C:\\Users\\<user>\\x'],
    ] as const) {
      expect(redactLog(written, linux)).toBe(expected);
    }
  });

  it('does not leave the end of a longer name behind', () => {
    expect(redactLog('/home/martanne/x', linux)).toBe('/home/<user>/x');
  });

  it('leaves a log with no one in it as it was', () => {
    const line = '[info] LeatherCAD 1.8.0 starting — Electron 45.7.0, linux x64\n';
    expect(redactLog(line, linux)).toBe(line);
    expect(redactLog(line, { home: '/', userName: '' })).toBe(line);
  });

  it('leaves no trace of the home folder or the name, whatever they are', () => {
    // Marked, so that a name never happens to be a word of the line round it.
    const name = fc
      .string({ unit: fc.constantFrom('a', 'B', 'é', 'ż', 'я', ' ', '.', '-', '_', '(', '+') })
      .map((middle) => `Qx${middle}xQ`);
    const shape = fc.constantFrom(
      { root: ['', 'home'], join: '/' },
      { root: ['', 'Users'], join: '/' },
      { root: ['C:', 'Users'], join: '\\' },
      { root: ['C:', 'Users'], join: '\\\\' },
      { root: ['C:', 'Users'], join: '/' },
    );
    fc.assert(
      fc.property(name, shape, fc.boolean(), (userName, { root, join }, quoted) => {
        const home = [...root, userName].join(join === '\\\\' ? '\\' : join);
        const path = [...root, userName, 'bags', 'a.lcp'].join(join);
        const line = quoted ? `opened ${JSON.stringify(path)} by ${userName}` : `at ${path}:1`;
        const out = redactLog(line, { home, userName });
        expect(out.toLowerCase()).not.toContain('qx');
        expect(out).toContain('a.lcp');
      }),
    );
  });
});

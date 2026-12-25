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

  it('takes out the home folder’s name as it does the account’s, where they differ', () => {
    const differ = { home: 'C:\\Users\\janko', userName: 'jan.kowalski' };
    for (const [written, expected] of [
      ['\\\\nas\\homes\\janko\\Bags', '\\\\nas\\homes\\<user>\\Bags'],
      ['D:\\backup janko\\x', 'D:\\backup <user>\\x'],
      ['\\\\nas\\homes\\jan.kowalski\\x', '\\\\nas\\homes\\<user>\\x'],
      ['share%5Cjanko%5Cx', 'share%5C<user>%5Cx'],
    ] as const) {
      expect(redactLog(written, differ)).toBe(expected);
    }
  });

  it('takes out either name, composed or decomposed, plain or percent-encoded', () => {
    const who = { home: '/Users/zoë', userName: 'Żółć' };
    for (const name of ['zoë', 'Żółć']) {
      for (const form of ['NFC', 'NFD'] as const) {
        const written = name.normalize(form);
        for (const each of [written, encodeURIComponent(written)]) {
          expect(redactLog(`file:///Volumes/${each}/a`, who)).toBe('file:///Volumes/<user>/a');
          expect(redactLog(`file:///Volumes/${each.toLowerCase()}/a`, who)).toBe(
            'file:///Volumes/<user>/a',
          );
        }
      }
    }
  });

  it('takes out the whole of another account’s name with an apostrophe in it', () => {
    expect(redactLog("open '/home/o'brien/a.lcp'", linux)).toBe("open '/home/<user>/a.lcp'");
    expect(redactLog("open '/home/anna'", linux)).toBe("open '/home/<user>'");
  });

  it('takes a very short name out as a word of its own, never out of the middle of one', () => {
    const short = { home: '/home/an', userName: 'a' };
    // Which `a` is the name cannot be told, so every one goes.
    expect(redactLog('a panel can fail: an area, by a at /srv/an/x', short)).toBe(
      '<user> panel can fail: <user> area, by <user> at /srv/<user>/x',
    );
  });

  it('writes <user> once, for an account called user', () => {
    const user = { home: '/home/user', userName: 'user' };
    expect(redactLog('/home/anna/x by user', user)).toBe('/home/<user>/x by <user>');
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
      fc.property(name, name, shape, fc.boolean(), (folder, userName, { root, join }, quoted) => {
        const home = [...root, folder].join(join === '\\\\' ? '\\' : join);
        const path = [...root, folder, 'bags', 'a.lcp'].join(join);
        const line = quoted
          ? `opened ${JSON.stringify(path)} by ${userName}`
          : `at ${path}:1, /srv/${folder}/x, file:///srv/${encodeURIComponent(userName.normalize('NFD'))}/x`;
        const out = redactLog(line, { home, userName });
        expect(out.toLowerCase()).not.toContain('qx');
        expect(out).toContain('a.lcp');
      }),
    );
  });
});

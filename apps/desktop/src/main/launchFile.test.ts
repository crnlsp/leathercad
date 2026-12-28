import { posix, resolve, win32 } from 'node:path';

import { describe, expect, it } from 'vitest';

import { otherFilesFromArgs, projectPathsFromArgs } from './launchFile.js';

/**
 * Double-click a project to open it (slice 8.5): which argument is the project.
 *
 * Each case names the path rules it is written in, so every case passes on
 * every platform, and Windows paths are checked on Linux too.
 */
describe('the projects a launch opens', () => {
  describe('on Linux and macOS', () => {
    it('is the argument naming a .lcp, as a double-click passes it', () => {
      expect(
        projectPathsFromArgs(['/opt/LeatherCAD/leathercad', '/home/m/Wallet.lcp'], '/', posix),
      ).toEqual(['/home/m/Wallet.lcp']);
    });

    it('skips Electron’s own arguments and switches, in development too', () => {
      expect(
        projectPathsFromArgs(
          ['/usr/bin/electron', '.', '--no-sandbox', 'Patterns/Belt.LCP'],
          '/home/m',
          posix,
        ),
      ).toEqual(['/home/m/Patterns/Belt.LCP']);
    });

    it('is nothing when no argument names a project', () => {
      expect(
        projectPathsFromArgs(['/opt/LeatherCAD/leathercad', 'notes.txt', '.'], '/', posix),
      ).toEqual([]);
      expect(projectPathsFromArgs([], '/', posix)).toEqual([]);
    });

    it('is every project named, in order, as several selected and opened together are', () => {
      expect(projectPathsFromArgs(['/a/two.lcp', 'notes.txt', '/a/one.lcp'], '/', posix)).toEqual([
        '/a/two.lcp',
        '/a/one.lcp',
      ]);
    });

    it('is the file a file:// address names, as PCManFM and a Flatpak pass it', () => {
      // The desktop entry's `%U` is a list of URLs: a launcher may give either.
      expect(
        projectPathsFromArgs(
          ['file:///home/m/Moja%20sk%C3%B3ra/Portfel%20100%25%20%231.lcp'],
          '/',
          posix,
        ),
      ).toEqual(['/home/m/Moja skóra/Portfel 100% #1.lcp']);
    });

    it('reads a percent sign in a plain path as itself', () => {
      expect(projectPathsFromArgs(['/home/m/100%25.lcp'], '/', posix)).toEqual([
        '/home/m/100%25.lcp',
      ]);
    });

    it('keeps an address of no file here, for opening it to say so', () => {
      for (const address of ['file://nas/share/Belt.lcp', 'smb://nas/Belt.lcp']) {
        expect(projectPathsFromArgs([address], '/', posix)).toHaveLength(1);
      }
    });
  });

  describe('on Windows', () => {
    it('is the argument naming a .lcp, as the installer’s file association passes it', () => {
      expect(
        projectPathsFromArgs(
          [
            'C:\\Users\\m\\AppData\\Local\\Programs\\LeatherCAD\\LeatherCAD.exe',
            'C:\\Users\\m\\Documents\\Wallet.lcp',
          ],
          'C:\\Windows\\System32',
          win32,
        ),
      ).toEqual(['C:\\Users\\m\\Documents\\Wallet.lcp']);
    });

    it('is read from a second launch’s line too, Chromium’s switches and all (8.11)', () => {
      expect(
        projectPathsFromArgs(
          [
            'C:\\Program Files\\LeatherCAD\\LeatherCAD.exe',
            '--allow-file-access-from-files',
            '--original-process-start-time=13372204800000000',
            'Wallet.lcp',
          ],
          'C:\\Users\\m\\Documents',
          win32,
        ),
      ).toEqual(['C:\\Users\\m\\Documents\\Wallet.lcp']);
    });

    it('resolves a relative name against the directory the launch came from', () => {
      expect(
        projectPathsFromArgs(
          ['electron.exe', '.', '--inspect', 'Patterns\\Belt.LCP'],
          'D:\\Leather',
          win32,
        ),
      ).toEqual(['D:\\Leather\\Patterns\\Belt.LCP']);
    });
  });

  it('reads a file:// address by the rules it is given on Windows too', () => {
    expect(projectPathsFromArgs(['file:///C:/Leather/My%20Belt.lcp'], 'C:\\', win32)).toEqual([
      'C:\\Leather\\My Belt.lcp',
    ]);
  });

  it('reads the running platform’s paths when given no rules, as the app does', () => {
    const cwd = process.cwd();
    expect(projectPathsFromArgs(['Wallet.lcp'], cwd)).toEqual([resolve(cwd, 'Wallet.lcp')]);
  });
});

/** Q55: *Open with* on a drawing started the app, which said nothing of it. */
describe('the files of another kind a launch names', () => {
  const there = (...files: string[]) => ({
    appFolder: null,
    isFile: (p: string) => files.includes(p),
  });

  it('are those that are there, by path or address, and never the program, a switch or a word', () => {
    const files = there(
      '/opt/LeatherCAD/leathercad',
      '/home/m/My bag.svg',
      '/home/m/notes',
      '/home/m/--x',
    );
    expect(
      otherFilesFromArgs(
        [
          '/opt/LeatherCAD/leathercad',
          '--no-sandbox',
          '--x',
          'file:///home/m/My%20bag.svg',
          'Belt.lcp',
          'gone.svg',
          'https://example.org/a.svg',
          '.',
          'notes',
        ],
        '/home/m',
        files,
        posix,
      ),
    ).toEqual(['/home/m/My bag.svg', '/home/m/notes']);
  });

  it('are read by Windows’ rules too, past the switches a second launch’s line gains', () => {
    const files = there('C:\\LeatherCAD\\LeatherCAD.exe', 'C:\\Leather\\Bag.svg');
    expect(
      otherFilesFromArgs(
        [
          'C:\\LeatherCAD\\LeatherCAD.exe',
          '--original-process-start-time=13372204800000000',
          'Bag.svg',
        ],
        'C:\\Leather',
        files,
        win32,
      ),
    ).toEqual(['C:\\Leather\\Bag.svg']);
  });

  it('are none of what comes before the app’s folder in development: that is Electron’s', () => {
    const dev = {
      ...there('/bin/electron', '/tmp/loader.js', '/src/app/a.svg'),
      appFolder: '/src/app',
    };
    const line = ['/bin/electron', '-r', '/tmp/loader.js', '.', '--no-sandbox', 'a.svg'];
    expect(otherFilesFromArgs(line, '/src/app', dev, posix)).toEqual(['/src/app/a.svg']);
    // Its folder not on the line, nothing on it can be told from Electron's own.
    expect(otherFilesFromArgs(line, '/elsewhere', dev, posix)).toEqual([]);
  });
});

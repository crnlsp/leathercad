import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['stat']);
});

import { DROP_LIMIT, REFUSAL } from '../shared/refusals.js';
import { takeDropped } from './droppedFiles.js';
import { PathGrants } from './pathGrants.js';
import { refusals } from './refusals.js';

let dir: string;
let grants: PathGrants;
beforeEach(() => {
  refusals.length = 0;
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'leathercad-dropped-')));
  grants = new PathGrants();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function file(name: string): string {
  const path = join(dir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, name);
  return path;
}
const files = (count: number, of = 'Pattern'): string[] =>
  Array.from({ length: count }, (_, i) => file(`${of} ${String(i)}.lcp`));
const drop = (paths: unknown, open: readonly string[] = []) =>
  takeDropped(paths, grants, (path) => open.includes(path));

/** 1.8's QA, L13 and L16: what a drop left out was never mentioned. */
describe('files dropped on the window', () => {
  it('are granted in the order dropped, and only they', async () => {
    const [belt, bag, other] = [file('Belt.lcp'), file('Bag.LCP'), file('Other.lcp')];
    expect(await drop([belt, bag])).toEqual({ granted: [belt, bag], left: [] });
    expect(grants.allows(belt, 'write')).toBe(true);
    expect(grants.allows(other, 'read')).toBe(false);
  });

  it('that are no project or are not there are left, with why, wherever they stand among the good', async () => {
    const [drawing, good, gone] = [file('a.svg'), file('Good.lcp'), join(dir, 'Gone.lcp')];
    const left = [
      { path: drawing, refusal: REFUSAL.otherKind },
      { path: gone, refusal: expect.stringMatching(/^ENOENT/) },
    ];
    for (const paths of [
      [drawing, gone, good],
      [good, drawing, gone],
      [drawing, good, gone],
    ]) {
      expect(await drop(paths)).toEqual({ granted: [good], left });
    }
    expect(grants.allows(drawing, 'read')).toBe(false);
    expect(grants.allows(gone, 'read')).toBe(false);
  });

  it('that the disk refuses are left with what it said, not said to be gone', async () => {
    const locked = file('Locked.lcp');
    refusals.push({ call: 'stat', code: 'EACCES' });
    const { granted, left } = await drop([locked]);
    expect(granted).toEqual([]);
    expect(left).toEqual([{ path: locked, refusal: expect.stringMatching(/^EACCES/) }]);
    expect(grants.allows(locked, 'read')).toBe(false);
  });

  it('are opened up to a limit, and each one past it is left', async () => {
    const paths = files(DROP_LIMIT + 5);
    const { granted, left } = await drop(paths);
    expect(granted).toEqual(paths.slice(0, DROP_LIMIT));
    expect(left).toEqual(
      paths.slice(DROP_LIMIT).map((path) => ({ path, refusal: REFUSAL.tooManyDropped })),
    );
    for (const { path } of left) expect(grants.allows(path, 'read')).toBe(false);
  });

  it('that are not opened, or are open already, take no place from the rest', async () => {
    const open = files(3, 'Open');
    const good = files(DROP_LIMIT);
    const { granted, left } = await drop([file('a.txt'), ...open, open[0], ...good, good[0]], open);
    expect(granted).toEqual([...open, ...good]);
    expect(left.map(({ path }) => basename(path))).toEqual(['a.txt']);
  });

  it('that are open already are never said to be left out, whatever comes before them', async () => {
    const open = files(1, 'Open');
    const good = files(DROP_LIMIT);
    expect(await drop([...good, ...open], open)).toEqual({ granted: [...good, ...open], left: [] });
  });

  it('are one file by two paths: the file’s real one, once', async () => {
    const belt = file('Projects/Belt.lcp');
    const linked = join(dir, 'Linked');
    symlinkSync(join(dir, 'Projects'), linked, 'junction');
    expect(await drop([join(linked, 'Belt.lcp'), belt])).toEqual({ granted: [belt], left: [] });
  });

  it('are judged by what a link leads to, never by the link’s name', async () => {
    const secret = file('Secrets/secret.txt');
    // Few Windows accounts may link to a file; to a folder, any may.
    const target = process.platform === 'win32' ? dirname(secret) : secret;
    const disguised = join(dir, 'Belt.lcp');
    symlinkSync(target, disguised, 'junction');
    expect(await drop([disguised])).toEqual({
      granted: [],
      left: [{ path: target, refusal: REFUSAL.otherKind }],
    });
    expect(grants.allows(target, 'read')).toBe(false);
    expect(grants.allows(target, 'write')).toBe(false);
  });

  it('are nothing where the renderer names none', async () => {
    const nothing = { granted: [], left: [] };
    expect(await drop(undefined)).toEqual(nothing);
    expect(await drop('Belt.lcp')).toEqual(nothing);
    expect(await drop([1, null, { path: file('Belt.lcp') }])).toEqual(nothing);
  });

  it('are never granted by a path from no folder', async () => {
    const { granted, left } = await drop(['Belt.lcp']);
    expect(granted).toEqual([]);
    expect(left).toEqual([{ path: 'Belt.lcp', refusal: REFUSAL.noPlace }]);
  });
});

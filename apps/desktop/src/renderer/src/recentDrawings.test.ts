import { readFileSync } from 'node:fs';

import type { RecentFile } from '@leathercad/platform';
import { describe, expect, it } from 'vitest';

import { drawRecent } from './recentDrawing.js';
import { drawRecents, type DrawingCache } from './recentDrawings.js';

const fixture = (name: string): Uint8Array =>
  new Uint8Array(
    readFileSync(new URL(`../../../../../fixtures/projects/${name}`, import.meta.url)),
  );

const file = (path: string, modified: number | null = 1): RecentFile => ({
  path,
  shown: path,
  pinned: false,
  modified,
});

/** Draws a path as its own name, and says what it was asked to read and draw. */
function world(read: (path: string) => Promise<Uint8Array | null>) {
  const asked: string[] = [];
  const got: (readonly [string, string | null])[] = [];
  const cache: DrawingCache = new Map();
  const draw = (files: readonly RecentFile[], cancelled: () => boolean = () => false) =>
    drawRecents(files, cache, {
      read: (path) => {
        asked.push(path);
        return read(path);
      },
      draw: (bytes) => Promise.resolve(`drawn ${String(bytes[0])}`),
      found: (path, drawing) => got.push([path, drawing]),
      cancelled,
    });
  return { asked, got, cache, draw };
}

describe('drawRecent', () => {
  it('draws a project’s pieces', () => {
    expect(drawRecent(fixture('bifold-wallet.lcp'))).toMatch(/^data:image\/svg\+xml/);
  });

  it('leaves the bytes it read alone', () => {
    const bytes = fixture('bifold-wallet.lcp');
    const before = Uint8Array.from(bytes);
    drawRecent(bytes);
    expect(bytes).toEqual(before);
  });

  // A newer version's file is refused by `loadProject` too, and comes the same way.
  it('is null, never an error, for a file that is not a project', () => {
    expect(drawRecent(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(drawRecent(new Uint8Array())).toBeNull();
    expect(drawRecent(fixture('bifold-wallet.lcp').slice(0, 200))).toBeNull();
  });
});

describe('drawRecents', () => {
  const bytesOf = (path: string) => Promise.resolve(new Uint8Array([path.length]));

  it('draws each in the list’s order', async () => {
    const { draw, got } = world(bytesOf);
    await draw([file('a'), file('bb')]);
    expect(got).toEqual([
      ['a', 'drawn 1'],
      ['bb', 'drawn 2'],
    ]);
  });

  it('draws those with a date first, so a dead drive holds up none of them', async () => {
    const { draw, asked } = world(bytesOf);
    await draw([file('dead', null), file('a'), file('gone', null), file('bb')]);
    expect(asked).toEqual(['a', 'bb', 'dead', 'gone']);
  });

  it('gives no drawing for one that cannot be read, and goes on to the next', async () => {
    const { draw, got } = world((path) =>
      path === 'gone'
        ? Promise.resolve(null)
        : path === 'broken'
          ? Promise.reject(new Error('x'))
          : bytesOf(path),
    );
    await draw([file('gone'), file('broken'), file('a')]);
    expect(got).toEqual([
      ['gone', null],
      ['broken', null],
      ['a', 'drawn 1'],
    ]);
  });

  it('reads an unchanged project once, and a saved one again', async () => {
    const { draw, asked } = world(bytesOf);
    await draw([file('a')]);
    await draw([file('a')]);
    expect(asked).toEqual(['a']);
    await draw([file('a', 2)]);
    expect(asked).toEqual(['a', 'a']);
  });

  it('asks again for one that could not be read, or has no date', async () => {
    let there = false;
    const { draw, asked } = world((path) => (there ? bytesOf(path) : Promise.resolve(null)));
    await draw([file('a'), file('b', null)]);
    there = true;
    await draw([file('a'), file('b', null)]);
    expect(asked).toEqual(['a', 'b', 'a', 'b']);
  });

  it('forgets what is no longer listed', async () => {
    const { draw, cache } = world(bytesOf);
    await draw([file('a'), file('b')]);
    await draw([file('b')]);
    expect([...cache.keys()]).toEqual(['b']);
  });

  it('keeps nothing drawn as the screen went: the worker was ended under it', async () => {
    const { draw, cache, got } = world(bytesOf);
    let asks = 0;
    await draw([file('a')], () => ++asks > 1);
    expect(got).toEqual([]);
    expect(cache.size).toBe(0);
  });

  it('stops when the screen has gone', async () => {
    const { draw, asked } = world(bytesOf);
    let asks = 0;
    await draw([file('a'), file('b')], () => ++asks > 2);
    expect(asked).toEqual(['a']);
  });
});

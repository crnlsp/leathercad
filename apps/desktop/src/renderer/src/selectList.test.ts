import { describe, expect, it } from 'vitest';

import { opensList, placeList, typedIndex } from './selectList.js';

const SIZES = ['KS 3.85', 'KS 3.38', 'Crimson 3.0', 'amy 3.0', 'Amy 2.7'];

describe('type-ahead', () => {
  it('finds the next label beginning with a letter, round from the end', () => {
    expect(typedIndex(SIZES, 0, 'c')).toBe(2);
    expect(typedIndex(SIZES, 4, 'k')).toBe(0);
  });

  it('cycles through the labels a repeated letter begins, whatever their case', () => {
    expect(typedIndex(SIZES, 2, 'a')).toBe(3);
    expect(typedIndex(SIZES, 3, 'aa')).toBe(4);
    expect(typedIndex(SIZES, 4, 'aaa')).toBe(3);
  });

  it('keeps the label at hand while it still begins with what is typed', () => {
    expect(typedIndex(SIZES, 1, 'ks 3.')).toBe(1);
    expect(typedIndex(SIZES, 1, 'ks 3.8')).toBe(0);
  });

  it('finds nothing for what no label begins with', () => {
    expect(typedIndex(SIZES, 0, 'z')).toBe(-1);
    expect(typedIndex([], -1, 'a')).toBe(-1);
  });
});

describe('the keys that open a closed list', () => {
  const key = (value: string, more: Partial<Parameters<typeof opensList>[0]> = {}) =>
    opensList({ key: value, altKey: false, ctrlKey: false, metaKey: false, ...more });

  it('are the arrows, Home, End, Enter and Space', () => {
    for (const each of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ']) {
      expect(key(each)).toBe(true);
    }
  });

  it('and a letter or a digit, but not a shortcut with a modifier, Tab or Escape', () => {
    expect(key('k')).toBe(true);
    expect(key('3')).toBe(true);
    expect(key('k', { ctrlKey: true })).toBe(false);
    expect(key('s', { metaKey: true })).toBe(false);
    expect(key('Tab')).toBe(false);
    expect(key('Escape')).toBe(false);
    expect(key('Delete')).toBe(false);
  });
});

describe('where the list opens', () => {
  const view = { width: 800, height: 600 };
  const button = { left: 100, top: 100, bottom: 126, width: 140 };

  it('opens under its button, at least as wide', () => {
    expect(placeList(button, { width: 90, height: 120 }, view)).toEqual({
      left: 100,
      top: 130,
      minWidth: 140,
      maxHeight: 462,
    });
  });

  it('opens over its button where there is no room under it', () => {
    const low = { ...button, top: 540, bottom: 566 };
    expect(placeList(low, { width: 90, height: 120 }, view)).toMatchObject({ top: 416 });
  });

  it('turns back from the right edge', () => {
    const right = { ...button, left: 720, width: 60 };
    expect(placeList(right, { width: 200, height: 120 }, view)).toMatchObject({ left: 592 });
  });

  it('scrolls a list longer than the room on either side, on the side with more', () => {
    const middle = { ...button, top: 200, bottom: 226 };
    expect(placeList(middle, { width: 90, height: 900 }, view)).toMatchObject({
      top: 230,
      maxHeight: 362,
    });
    const low = { ...button, top: 500, bottom: 526 };
    expect(placeList(low, { width: 90, height: 900 }, view)).toMatchObject({
      top: 8,
      maxHeight: 488,
    });
  });
});

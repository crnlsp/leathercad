import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { firstFocus, type DialogKind, type FocusStop } from './dialogFocus.js';

const ALL: ReadonlySet<FocusStop> = new Set(['main', 'cancel', 'body', 'close']);
const without = (...gone: FocusStop[]): ReadonlySet<FocusStop> =>
  new Set([...ALL].filter((stop) => !gone.includes(stop)));

describe('where a dialog’s focus starts (U.27)', () => {
  it('starts on Cancel where an action destroys, even with the main action there', () => {
    expect(firstFocus('destroys', ALL)).toBe('cancel');
  });

  it('starts on the main action where nothing is destroyed', () => {
    expect(firstFocus('acts', ALL)).toBe('main');
  });

  it('starts in the body where the dialog asks for words or a choice first', () => {
    expect(firstFocus('asks', ALL)).toBe('body');
  });

  it('starts on Close where there is only something to read', () => {
    expect(firstFocus('tells', without('main'))).toBe('cancel');
  });

  it('falls back to Cancel while the main action cannot be taken', () => {
    expect(firstFocus('acts', without('main'))).toBe('cancel');
  });

  it('falls back to the body, then the ✕, where there is no Cancel', () => {
    expect(firstFocus('acts', without('main', 'cancel'))).toBe('body');
    expect(firstFocus('destroys', new Set(['close']))).toBe('close');
  });

  it('never leaves the focus outside the dialog: the ✕ is always there', () => {
    const kinds: DialogKind[] = ['destroys', 'acts', 'asks', 'tells'];
    for (const kind of kinds) expect(firstFocus(kind, new Set(['close']))).toBe('close');
  });
});

describe('the one dialog frame (U.27)', () => {
  it('is the only place a modal is built: no component draws its own backdrop', () => {
    const builders = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.tsx'))
      .filter((name) =>
        /className="dialog-backdrop"|aria-modal="true"(?!\])/.test(
          readFileSync(join(import.meta.dirname, name), 'utf8'),
        ),
      );
    expect(builders).toEqual(['Dialog.tsx']);
  });
});

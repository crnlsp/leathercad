import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['readFileSync']);
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['access', 'unlink']);
});

import { REFUSAL } from '../shared/refusals.js';
import { refusals } from './refusals.js';
import { Templates } from './templates.js';

/** Project templates (8.12): the built-in ones and the maker's own, on real files. */

let root: string;
let mine: string;
let wallet: string;
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (data: Uint8Array | null): string | null =>
  data === null ? null : new TextDecoder().decode(data);

beforeEach(() => {
  refusals.length = 0;
  root = mkdtempSync(join(tmpdir(), 'leathercad-templates-'));
  mine = join(root, 'templates');
  wallet = join(root, 'bifold-wallet.lcp');
  writeFileSync(wallet, 'the wallet');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('templates', () => {
  it('lists the built-in ones, then the maker’s by name', async () => {
    const templates = new Templates({ 'bifold-wallet': wallet }, mine);
    await templates.save('Watch strap', bytes('strap'), false);
    await templates.save('Belt', bytes('belt'), false);
    expect((await templates.list()).map((entry) => entry.id)).toEqual([
      'builtin:bifold-wallet',
      'mine:Belt',
      'mine:Watch strap',
    ]);
    expect(text(await templates.read('builtin:bifold-wallet'))).toBe('the wallet');
    expect(text(await templates.read('mine:Belt'))).toBe('belt');
  });

  it('never saves over one of the same name unless asked to replace it', async () => {
    const templates = new Templates({}, mine);
    await templates.save('Belt', bytes('first'), false);
    expect(await templates.save('Belt', bytes('second'), false)).toEqual({
      kind: 'exists',
      name: 'Belt',
    });
    expect(readFileSync(join(mine, 'Belt.lcp'), 'utf8')).toBe('first');
    expect(await templates.save('Belt', bytes('second'), true)).toEqual({
      kind: 'saved',
      name: 'Belt',
    });
    expect(readFileSync(join(mine, 'Belt.lcp'), 'utf8')).toBe('second');
  });

  it('names nothing outside its folder: a name is a file name, an id is a template', async () => {
    const templates = new Templates({ 'bifold-wallet': wallet }, mine);
    expect(await templates.save('../escape', bytes('x'), false)).toEqual({ kind: 'invalid' });
    expect(await templates.read('mine:../bifold-wallet')).toBeNull();
    expect(await templates.read(wallet)).toBeNull();
    expect(await templates.read('builtin:unknown')).toBeNull();
  });

  it('removes one of the maker’s, never a built-in one', async () => {
    const templates = new Templates({ 'bifold-wallet': wallet }, mine);
    await templates.save('Belt', bytes('belt'), false);
    await templates.remove('mine:Belt');
    await templates.remove('builtin:bifold-wallet');
    expect(existsSync(join(mine, 'Belt.lcp'))).toBe(false);
    expect(existsSync(wallet)).toBe(true);
  });
});

describe('managing templates (8.14)', () => {
  it('renames one of the maker’s, never over another, and what is kept about it follows', async () => {
    const templates = new Templates({}, mine);
    await templates.save('Belt', bytes('belt'), false);
    await templates.save('Strap', bytes('strap'), false);
    await templates.describe('mine:Belt', 'Brown, 38 mm', ['belts']);
    expect(await templates.rename('mine:Belt', 'Strap')).toEqual({ kind: 'exists', name: 'Strap' });
    expect(await templates.rename('mine:Belt', 'Belt 38')).toEqual({
      kind: 'saved',
      name: 'Belt 38',
    });
    const renamed = (await templates.list()).find((entry) => entry.id === 'mine:Belt 38');
    expect(renamed).toMatchObject({ description: 'Brown, 38 mm', tags: ['belts'] });
    expect(await templates.rename('builtin:x', 'Anything')).toEqual({ kind: 'invalid' });
  });

  it('duplicates any template under the first free name, its words along, not its pin', async () => {
    const templates = new Templates({ 'bifold-wallet': wallet }, mine);
    expect(await templates.duplicate('builtin:bifold-wallet', 'Bifold wallet')).toEqual({
      kind: 'saved',
      name: 'Bifold wallet',
    });
    await templates.describe('mine:Bifold wallet', 'Mine now', ['wallets']);
    await templates.pin('mine:Bifold wallet', true);
    expect(await templates.duplicate('mine:Bifold wallet', 'Bifold wallet')).toEqual({
      kind: 'saved',
      name: 'Bifold wallet 2',
    });
    const copy = (await templates.list()).find((entry) => entry.id === 'mine:Bifold wallet 2');
    expect(copy).toMatchObject({ description: 'Mine now', tags: ['wallets'], pinned: false });
    expect(text(await templates.read('mine:Bifold wallet 2'))).toBe('the wallet');
  });

  it('imports under the first free name, and exports a template to a file', async () => {
    const templates = new Templates({ 'bifold-wallet': wallet }, mine);
    expect(await templates.importAs('Watch strap', bytes('a strap'))).toEqual({
      kind: 'saved',
      name: 'Watch strap',
    });
    expect(await templates.importAs('Watch strap', bytes('another'))).toEqual({
      kind: 'saved',
      name: 'Watch strap 2',
    });
    expect(text(await templates.read('mine:Watch strap'))).toBe('a strap');
    const shared = join(root, 'shared.lcp');
    await templates.exportTo('builtin:bifold-wallet', shared);
    expect(readFileSync(shared, 'utf8')).toBe('the wallet');
  });

  it('pins, remembers use, and keeps tidy words; forgets them with the template', async () => {
    let clock = 1000;
    const templates = new Templates({ 'bifold-wallet': wallet }, mine, () => clock);
    await templates.pin('builtin:bifold-wallet', true);
    await templates.used('builtin:bifold-wallet');
    clock = 2000;
    await templates.save('Belt', bytes('belt'), false);
    await templates.describe('mine:Belt', '  Brown  ', [' belts ', 'belts', '', 'leather']);
    await templates.used('mine:Belt');
    const [built, belt] = await templates.list();
    expect(built).toMatchObject({ pinned: true, usedAt: 1000 });
    expect(belt).toMatchObject({ description: 'Brown', tags: ['belts', 'leather'], usedAt: 2000 });
    expect(belt?.created).not.toBeNull();

    await templates.remove('mine:Belt');
    await templates.save('Belt', bytes('belt again'), false);
    expect((await templates.list()).find((entry) => entry.id === 'mine:Belt')).toMatchObject({
      description: '',
      usedAt: null,
    });
  });

  it('gives a file only for one of the maker’s, and never lists its own index', async () => {
    const templates = new Templates({ 'bifold-wallet': wallet }, mine);
    await templates.save('Belt', bytes('belt'), false);
    await templates.pin('mine:Belt', true);
    expect(templates.fileOf('mine:Belt')).toBe(join(mine, 'Belt.lcp'));
    expect(templates.fileOf('builtin:bifold-wallet')).toBeNull();
    expect((await templates.list()).map((entry) => entry.id)).toEqual([
      'builtin:bifold-wallet',
      'mine:Belt',
    ]);
  });
});

/** What the maker wrote about each template is in one file, read whole before it is written. */
describe('details that cannot be read', () => {
  const details = () => join(mine, 'templates.json');
  const refuse = (code: string, times: number) => {
    for (let i = 0; i < times; i++) refusals.push({ call: 'readFileSync', code });
  };
  let templates: Templates;
  const of = async (id: string) => (await templates.list()).find((entry) => entry.id === id);
  beforeEach(async () => {
    templates = new Templates({ 'bifold-wallet': wallet }, mine);
    await templates.save('Belt', bytes('belt'), false);
    await templates.describe('mine:Belt', 'Two layers', ['belt']);
  });

  it.each(['EBUSY', 'EMFILE'])('once, with %s, are read again before a change', async (code) => {
    refuse(code, 1);
    templates = new Templates({}, mine);
    await templates.pin('mine:Belt', true);
    expect(await of('mine:Belt')).toMatchObject({ description: 'Two layers', pinned: true });
  });

  it.each([
    ['pin', () => templates.pin('builtin:bifold-wallet', true)],
    ['rename', () => templates.rename('mine:Belt', 'Strap')],
    ['duplicate', () => templates.duplicate('mine:Belt', 'Strap')],
    ['remove', () => templates.remove('mine:Belt')],
  ])('stop a %s, and nothing changes, while they cannot be read', async (_what, change) => {
    const before = readFileSync(details(), 'utf8');
    refuse('EACCES', 9);
    await expect(change()).rejects.toThrow('EACCES');
    refusals.length = 0;
    expect(readFileSync(details(), 'utf8')).toBe(before);
    expect(readdirSync(mine).sort()).toEqual(['Belt.lcp', 'templates.json']);
  });

  it('are not described anew by a maker who was not shown them', async () => {
    refuse('EBUSY', 1);
    expect(await of('mine:Belt')).toMatchObject({ description: '' });
    await expect(templates.describe('mine:Belt', 'One layer', [])).rejects.toThrow('EBUSY');
    // Read since, for a change of another kind, but still not shown.
    await templates.pin('mine:Belt', true);
    await expect(templates.describe('mine:Belt', 'One layer', [])).rejects.toThrow(
      REFUSAL.notShown,
    );
    expect(await of('mine:Belt')).toMatchObject({ description: 'Two layers' });
    await templates.describe('mine:Belt', 'One layer', []);
    expect(await of('mine:Belt')).toMatchObject({ description: 'One layer' });
  });

  it('are kept with a template the disk would not remove', async () => {
    refusals.push({ call: 'unlink', code: 'EBUSY' });
    await expect(templates.remove('mine:Belt')).rejects.toThrow('EBUSY');
    expect(await of('mine:Belt')).toMatchObject({ description: 'Two layers', tags: ['belt'] });
    await templates.remove('mine:Belt');
    expect(await of('mine:Belt')).toBeUndefined();
  });

  it('are kept when a template is given the name it has', async () => {
    await templates.rename('mine:Belt', 'Belt');
    expect(await of('mine:Belt')).toMatchObject({ description: 'Two layers', tags: ['belt'] });
  });

  it('are set aside when damaged, whichever of two changes comes first', async () => {
    writeFileSync(details(), 'damaged');
    await Promise.all([templates.pin('mine:Belt', true), templates.used('mine:Belt')]);
    expect(readFileSync(`${details()}.corrupt`, 'utf8')).toBe('damaged');
    expect(readdirSync(mine).sort()).toEqual([
      'Belt.lcp',
      'templates.json',
      'templates.json.corrupt',
    ]);
    const { pinned, usedAt } = (await of('mine:Belt'))!;
    expect([pinned, usedAt]).toEqual([true, expect.any(Number)]);
  });

  it('do not let a template be saved over because it could not be looked for', async () => {
    refusals.push({ call: 'access', code: 'EBUSY' });
    await expect(templates.save('Belt', bytes('another'), false)).rejects.toThrow('EBUSY');
    expect(readFileSync(join(mine, 'Belt.lcp'), 'utf8')).toBe('belt');
  });
});

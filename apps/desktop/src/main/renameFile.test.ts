import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { projectFileName, renameProjectFile } from './renameFile.js';

/**
 * Renaming a project renames its file (8.12) — never over another one. Run
 * on real files, as the recovery store's tests are.
 */

// The real file system, with `stat` open to a test that needs Windows' file ids.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return { ...actual, stat: vi.fn(actual.stat) };
});

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'leathercad-rename-'));
});

afterEach(() => {
  vi.mocked(stat).mockReset();
  rmSync(dir, { recursive: true, force: true });
});

function aProject(name: string, content = name): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

describe('the file name a project name gives', () => {
  it('is the name, trimmed, with the project extension', () => {
    expect(projectFileName('  Wallet v1.2 ')).toBe('Wallet v1.2.lcp');
    expect(projectFileName('Portfel na karty')).toBe('Portfel na karty.lcp');
  });

  it('is none for a name no file can have, by Windows’ rules everywhere', () => {
    for (const name of ['', '  ', '.', '..', 'a/b', 'a\\b', 'Belt: brown', 'why?', '\u0007']) {
      expect(projectFileName(name), name).toBeNull();
    }
    for (const name of ['CON', 'nul', 'Com1', 'LPT9.old', 'Wallet.', 'x'.repeat(201)]) {
      expect(projectFileName(name), name).toBeNull();
    }
    // Cleaned as a project's name is (QA F9): a control dropped, a tab a space.
    expect(projectFileName('tab\there')).toBe('tab here.lcp');
    expect(projectFileName('Belt\u202e tlb.lcp')).toBe('Belt tlb.lcp.lcp');
    expect(projectFileName('Proj A\u0000B\u0007C\u001bD\u202eE')).toBe('Proj ABCDE.lcp');
    // Spaces around a name are the field's, not the name's.
    expect(projectFileName('Wallet ')).toBe('Wallet.lcp');
  });
});

describe('renaming a project’s file', () => {
  it('moves it to the new name, in the same folder, with its contents', async () => {
    const from = aProject('Belt.lcp', 'the belt');
    const outcome = await renameProjectFile(from, 'Watch strap');
    expect(outcome).toEqual({ kind: 'renamed', path: join(dir, 'Watch strap.lcp') });
    expect(existsSync(from)).toBe(false);
    expect(readFileSync(join(dir, 'Watch strap.lcp'), 'utf8')).toBe('the belt');
  });

  it('never replaces another file of that name: both stay as they were', async () => {
    const from = aProject('Belt.lcp', 'the belt');
    aProject('Wallet.lcp', 'the wallet');
    expect(await renameProjectFile(from, 'Wallet')).toEqual({ kind: 'exists', file: 'Wallet.lcp' });
    expect(readFileSync(from, 'utf8')).toBe('the belt');
    expect(readFileSync(join(dir, 'Wallet.lcp'), 'utf8')).toBe('the wallet');
  });

  it('never replaces another file whose id differs only past what a number holds', async () => {
    const from = aProject('Belt.lcp', 'the belt');
    const other = aProject('Wallet.lcp', 'the wallet');
    // Windows' file ids are 64 bits; a number keeps 53 of them. These two
    // round to one number, as two files on a GitHub Windows runner did, and
    // only a bigint tells them apart.
    const ids = new Map([
      [from, 2n ** 60n],
      [other, 2n ** 60n + 1n],
    ]);
    const { stat: actual } = await vi.importActual<typeof FsPromises>('node:fs/promises');
    vi.mocked(stat).mockImplementation(async (path, options) => {
      const id = ids.get(String(path));
      if (options?.bigint === true) {
        const stats = await actual(path, { bigint: true });
        return id === undefined ? stats : Object.assign(stats, { ino: id });
      }
      const stats = await actual(path);
      return id === undefined ? stats : Object.assign(stats, { ino: Number(id) });
    });
    expect(await renameProjectFile(from, 'Wallet')).toEqual({ kind: 'exists', file: 'Wallet.lcp' });
    expect(readFileSync(from, 'utf8')).toBe('the belt');
    expect(readFileSync(other, 'utf8')).toBe('the wallet');
  });

  it('touches nothing for a name no file can have', async () => {
    const from = aProject('Belt.lcp');
    expect(await renameProjectFile(from, 'Belt/../../etc')).toEqual({ kind: 'invalid' });
    expect(existsSync(from)).toBe(true);
  });

  it('has nothing to do for the name it has', async () => {
    const from = aProject('Belt.lcp');
    expect(await renameProjectFile(from, ' Belt ')).toEqual({ kind: 'unchanged', path: from });
  });

  it('changes the case alone', async () => {
    const from = aProject('belt.lcp', 'the belt');
    const outcome = await renameProjectFile(from, 'Belt');
    expect(outcome).toEqual({ kind: 'renamed', path: join(dir, 'Belt.lcp') });
    expect(readFileSync(join(dir, 'Belt.lcp'), 'utf8')).toBe('the belt');
  });
});

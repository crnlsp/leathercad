import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { readListed, type OpenToRead } from './readListed.js';

const folder = mkdtempSync(join(tmpdir(), 'leathercad-read-listed-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const file = (name: string, content: string): string => {
  const path = join(folder, name);
  writeFileSync(path, content);
  return path;
};
const bytes = (text: string) => new TextEncoder().encode(text);
const all = () => true;

/** A file that says `size` and gives `content`: one that changed after it was asked. */
function changing(size: number, content: string): OpenToRead {
  const data = bytes(content);
  return () =>
    Promise.resolve({
      stat: () => Promise.resolve({ size, isFile: () => true }),
      read: (into: Uint8Array, offset: number, length: number, position: number) => {
        const part = data.subarray(position, position + length);
        into.set(part, offset);
        return Promise.resolve({ bytesRead: part.length });
      },
      close: () => Promise.resolve(),
    });
}

describe('readListed', () => {
  it('reads a listed file up to the limit, whole', async () => {
    await expect(readListed(file('a', 'abc'), all, 3)).resolves.toEqual(bytes('abc'));
    await expect(readListed(file('empty', ''), all, 3)).resolves.toEqual(new Uint8Array());
  });

  it('is null for a readable file that is not on the list', async () => {
    const other = file('other', 'abc');
    const listed = file('listed', 'abc');
    await expect(readListed(other, (path) => path === listed, 3)).resolves.toBeNull();
    await expect(readListed(42, all, 3)).resolves.toBeNull();
  });

  it('is null for a file over the limit', async () => {
    await expect(readListed(file('big', 'abcd'), all, 3)).resolves.toBeNull();
  });

  it('is null for one that grows past the limit after it was asked its size', async () => {
    await expect(readListed('grown', all, 3, changing(2, 'abcdefgh'))).resolves.toBeNull();
  });

  it('reads all there is of one that grows within the limit', async () => {
    await expect(readListed('grown', all, 8, changing(2, 'abcde'))).resolves.toEqual(
      bytes('abcde'),
    );
  });

  it('is null for a folder', async () => {
    await expect(readListed(folder, all, 1000)).resolves.toBeNull();
  });

  it('rejects for a listed file that is not there', async () => {
    await expect(readListed(join(folder, 'gone'), all, 3)).rejects.toThrow();
  });
});

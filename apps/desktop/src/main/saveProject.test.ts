import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectWatch } from './projectWatch.js';
import { refusals } from './refusals.js';
import { saveProjectFile } from './saveProject.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['stat']);
});

/** A project saved over its own file (QA3): never over another program's version without being told to. */

let dir: string;
let path: string;
let watch: ProjectWatch;
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const onDisk = (): string => readFileSync(path, 'utf8');

/** Another program's save: its own content, at a time of its own. */
function elsewhere(text: string, at = 5_000_000): void {
  writeFileSync(path, text);
  utimesSync(path, new Date(at), new Date(at));
}

beforeEach(async () => {
  refusals.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'leathercad-save-'));
  path = join(dir, 'Belt.lcp');
  writeFileSync(path, 'as opened');
  watch = new ProjectWatch(() => undefined);
  await watch.saw(path);
});

afterEach(() => {
  watch.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('saving a project over its file', () => {
  it('writes it, again and again: the app’s own save is no change', async () => {
    expect(await saveProjectFile(watch, path, bytes('one'), false)).toBe('saved');
    expect(await saveProjectFile(watch, path, bytes('two'), false)).toBe('saved');
    expect(onDisk()).toBe('two');
  });

  it('writes nothing over a version another program left, and says so', async () => {
    elsewhere('from the other computer');
    expect(await saveProjectFile(watch, path, bytes('mine'), false)).toBe('changed');
    expect(onDisk()).toBe('from the other computer');
    // Still so after the watch has told of it: only an answer settles it.
    await watch.watch([path]);
    await watch.look(path);
    expect(await saveProjectFile(watch, path, bytes('mine'), false)).toBe('changed');
  });

  it('writes over it once told to, and the next save asks nothing', async () => {
    elsewhere('from the other computer');
    expect(await saveProjectFile(watch, path, bytes('mine'), true)).toBe('saved');
    expect(await saveProjectFile(watch, path, bytes('mine too'), false)).toBe('saved');
    expect(onDisk()).toBe('mine too');
  });

  it('writes a deleted file back: nothing is there to lose', async () => {
    rmSync(path);
    expect(await saveProjectFile(watch, path, bytes('mine'), false)).toBe('saved');
    expect(onDisk()).toBe('mine');
  });

  it('writes a file it never read, as Save as does', async () => {
    const other = join(dir, 'New.lcp');
    expect(await saveProjectFile(watch, other, bytes('new'), false)).toBe('saved');
  });

  it('knows a renamed file as the same one', async () => {
    watch.moved(path, join(dir, 'Strap.lcp'));
    path = join(dir, 'Strap.lcp');
    elsewhere('someone else’s');
    expect(await saveProjectFile(watch, path, bytes('mine'), false)).toBe('changed');
  });

  it('refuses a file marked read-only, and leaves it whole', async () => {
    chmodSync(path, 0o444);
    await expect(saveProjectFile(watch, path, bytes('mine'), true)).rejects.toThrow(/^EACCES/);
    expect(onDisk()).toBe('as opened');
    expect(statSync(path).mode & 0o222).toBe(0);
    chmodSync(path, 0o644);
  });

  // A file the disk would not tell of was taken for none, and written over.
  it('writes nothing over a file it could not look at', async () => {
    elsewhere('from the other computer');
    refusals.push({ call: 'stat', code: 'EBUSY' });
    await expect(saveProjectFile(watch, path, bytes('mine'), false)).rejects.toThrow(/^EBUSY/);
    expect(onDisk()).toBe('from the other computer');
    expect(await saveProjectFile(watch, path, bytes('mine'), false)).toBe('changed');
  });

  it('nor when it could not tell whether the file is read-only', async () => {
    chmodSync(path, 0o444);
    refusals.push({ call: 'stat', code: 'EIO' });
    await expect(saveProjectFile(watch, path, bytes('mine'), true)).rejects.toThrow(/^EIO/);
    expect(onDisk()).toBe('as opened');
    chmodSync(path, 0o644);
  });

  it('still asks about another version when its own last write could not be looked at', async () => {
    // Asked of a change, then of the read-only mark; refused as it looks at what it wrote.
    const looks = vi.spyOn(watch, 'saw').mockImplementationOnce((written) => {
      refusals.push({ call: 'stat', code: 'EBUSY' });
      return watch.saw(written);
    });
    expect(await saveProjectFile(watch, path, bytes('mine'), false)).toBe('saved');
    looks.mockRestore();
    elsewhere('from the other computer');
    expect(await saveProjectFile(watch, path, bytes('mine too'), false)).toBe('changed');
  });
});

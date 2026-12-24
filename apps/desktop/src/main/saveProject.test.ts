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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ProjectWatch } from './projectWatch.js';
import { saveProjectFile } from './saveProject.js';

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
});

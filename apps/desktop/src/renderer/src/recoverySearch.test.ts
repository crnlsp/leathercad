import { RESOURCE_LIMITS, ResourceLimitError } from '@leathercad/core';
import { emptyDocument } from '@leathercad/document';
import {
  InvalidProjectFileError,
  NewerFormatError,
  loadProject,
  saveProject,
} from '@leathercad/persist';
import type * as Persist from '@leathercad/persist';
import type { RecoveredCopy } from '@leathercad/platform';
import { describe, expect, it, vi } from 'vitest';

import { findRecovery } from './recoverySearch.js';

vi.mock('@leathercad/persist', async (importOriginal) => {
  const actual = await importOriginal<typeof Persist>();
  return { ...actual, loadProject: vi.fn(actual.loadProject) };
});

const savedAt = '2026-12-24T10:00:00.000Z';
const good = saveProject(emptyDocument('wallet').project, {
  applicationVersion: '1.8.1',
  now: () => new Date(savedAt),
});
const copy = (id: string, data: Uint8Array | null): RecoveredCopy => ({
  id,
  savedAt,
  data,
  refusal: data === null ? 'EBUSY: resource busy or locked, open' : null,
});

/** The main process's side: copies found newest first, none twice once answered for. */
function hostWith(copies: RecoveredCopy[]) {
  const aside: string[] = [];
  const kept: string[] = [];
  return {
    aside,
    kept,
    findRecovery: () =>
      Promise.resolve(copies.find(({ id }) => ![...aside, ...kept].includes(id)) ?? null),
    setRecoveryAside: (id: string) => {
      aside.push(id);
      return Promise.resolve(`/state/${id}.lcp.corrupt`);
    },
    resolveRecovery: (id: string, how: 'adopt' | 'keep') => {
      if (how === 'keep') kept.push(id);
      return Promise.resolve();
    },
  };
}

describe('looking for what a crash left', () => {
  it('names each copy that is damaged, with where it is now and why, and offers the next', async () => {
    const host = hostWith([copy('1-1', new Uint8Array(9)), copy('3-1', good)]);
    const { offer, error, left } = await findRecovery(host);
    expect(offer?.id).toBe('3-1');
    expect(offer?.project?.id).toBe('wallet');
    expect(error).toBeNull();
    expect(left).toEqual([
      {
        of: 'crash',
        project: null,
        fate: { at: '/state/1-1.lcp.corrupt' },
        error: expect.any(InvalidProjectFileError) as unknown,
      },
    ]);
  });

  it('leaves for the next start a copy that was not read, or is a newer version’s', async () => {
    vi.mocked(loadProject).mockImplementationOnce(() => {
      throw new NewerFormatError(999, '9.0.0');
    });
    const host = hostWith([copy('1-1', null), copy('2-1', good), copy('3-1', good)]);
    const { offer, left } = await findRecovery(host);
    expect(offer?.id).toBe('3-1');
    expect(host.aside).toEqual([]);
    expect(host.kept).toEqual(['1-1', '2-1']);
    expect(left.map(({ fate, error }) => [fate, error])).toEqual([
      ['next-start', new Error('EBUSY: resource busy or locked, open')],
      ['next-start', expect.any(NewerFormatError)],
    ]);
  });

  it('offers work this build has no room for, and never sets it aside', async () => {
    const host = hostWith([
      copy('1-1', { length: RESOURCE_LIMITS.archiveBytes + 1 } as Uint8Array),
    ]);
    const { offer, error, left } = await findRecovery(host);
    expect(offer).toMatchObject({ id: '1-1', project: null });
    expect(error).toBeInstanceOf(ResourceLimitError);
    expect(left).toEqual([]);
    expect([host.aside, host.kept]).toEqual([[], []]);
  });

  it('gives up on none, however many are damaged before the good one', async () => {
    const damaged = Array.from({ length: 12 }, (_, i) => copy(`${String(i)}-1`, new Uint8Array(9)));
    const { offer, left } = await findRecovery(hostWith([...damaged, copy('99-1', good)]));
    expect(offer?.id).toBe('99-1');
    expect(left).toHaveLength(12);
  });

  it('says that it could not look, rather than finding nothing', async () => {
    const refused = new Error('EACCES: permission denied, scandir');
    const host = { ...hostWith([]), findRecovery: () => Promise.reject(refused) };
    expect(await findRecovery(host)).toEqual({
      offer: null,
      error: null,
      left: [{ of: 'crash', project: null, fate: null, error: refused }],
    });
  });

  it('has nothing to say when nothing was left', async () => {
    expect(await findRecovery(hostWith([]))).toEqual({ offer: null, error: null, left: [] });
  });
});

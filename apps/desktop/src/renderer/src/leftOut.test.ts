import { ResourceLimitError } from '@leathercad/core';
import { InvalidProjectFileError, NewerFormatError } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { leftOutWords, putBy, type LeftOut } from './leftOut.js';

const { t } = createI18n('en');
const busy = new Error('EBUSY: resource busy or locked, read');
const damaged = new InvalidProjectFileError('no', { kind: 'not-an-archive' });
const at = '/config/unsaved/a.lcp.corrupt';
const belt: LeftOut = {
  of: 'kept',
  project: { path: '/p/Belt.lcp', open: true },
  fate: 'next-start',
  error: busy,
};

describe('what to do with a copy that did not open', () => {
  const asked: string[] = [];
  const copy = {
    aside: () => Promise.resolve(at),
    leave: () => Promise.resolve(void asked.push('left')),
  };

  it('sets aside one that is damaged', async () => {
    expect(await putBy(damaged, copy)).toEqual({ at });
    expect(asked).toEqual([]);
  });

  it.each([
    ['a newer version’s', new NewerFormatError(99, '9.0.0')],
    ['one there is no room for', new ResourceLimitError('archiveBytes', 1e9)],
    ['one the disk would not give up', busy],
    ['one that failed in a way nothing expected', new TypeError('x is undefined')],
  ])('leaves %s for the next start', async (_which, error) => {
    asked.length = 0;
    expect(await putBy(error, copy)).toBe('next-start');
    expect(asked).toEqual(['left']);
  });
});

describe('what was not opened, in words', () => {
  it('says whose work it was, why, and that the next start tries again', () => {
    const { said, at } = leftOutWords(belt, t);
    expect(said).toHaveLength(3);
    expect(said[0]).toContain('“Belt”');
    expect(said[0]).toContain('open as it was last saved');
    expect(said[1]).toContain('EBUSY');
    expect(said[2]).toBe(t('leftOut.nextStart'));
    expect(at).toBeNull();
  });

  it('does not say that a project is open whose own file was refused too', () => {
    const shut: LeftOut = { ...belt, project: { path: '/p/Belt.lcp', open: false } };
    const [what] = leftOutWords(shut, t).said;
    expect(what).toContain('“Belt”');
    expect(what).toContain('wasn’t opened');
    expect(what).not.toContain('last saved');
  });

  it('says where a damaged copy is, and what to do with it', () => {
    const words = leftOutWords({ of: 'crash', project: null, fate: { at }, error: damaged }, t);
    expect(words.said).toEqual([t('leftOut.crash'), t('file.notArchive'), t('leftOut.setAside')]);
    expect(words.at).toBe(at);
  });

  it('does not say that a copy set aside before is gone', () => {
    const missing = new Error('ENOENT');
    expect(leftOutWords({ ...belt, fate: { at }, error: missing }, t).said).toHaveLength(2);
    // One that is gone has nothing to try again, and nowhere to look.
    const gone = leftOutWords({ ...belt, fate: 'gone', error: missing }, t);
    expect(gone.said).toEqual([expect.stringContaining('“Belt”'), t('file.system.notFound')]);
    expect(gone.at).toBeNull();
  });

  it('says which could not be looked for', () => {
    const [kept, crash] = (['kept', 'crash'] as const).map((of) =>
      leftOutWords({ of, project: null, fate: null, error: busy }, t),
    );
    expect(kept?.said[0]).toBe(t('leftOut.keptUnlisted'));
    expect(crash?.said[0]).toBe(t('leftOut.crashUnlisted'));
    expect(kept?.said.at(-1)).toBe(t('leftOut.nextStart'));
  });

  it('speaks of the folder too when copies may not be looked for, where no file is meant', () => {
    const denied = new Error('EACCES: permission denied, scandir');
    const { said } = leftOutWords({ of: 'kept', project: null, fate: null, error: denied }, t);
    expect(said[1]).toContain('or its folder');
  });
});

import { describe, expect, it } from 'vitest';

import { askWhereToSave } from './savePath.js';

/**
 * A name typed without its extension gets one, and the file that name then is
 * was never asked about: the system asked about "keep", not "keep.lcp".
 */
describe('asking where to save', () => {
  const project = { filters: [{ name: 'LeatherCAD project', extensions: ['lcp'] }] };

  /** A dialog that answers in turn, and what it was opened on each time. */
  function dialog(...answers: (string | null)[]) {
    const openedOn: (string | undefined)[] = [];
    return {
      openedOn,
      ask: (options: { defaultPath?: string; filters: object[] }) => {
        openedOn.push(options.defaultPath);
        return Promise.resolve(answers.shift() ?? null);
      },
    };
  }
  const onDisk =
    (...paths: string[]) =>
    (path: string) =>
      paths.includes(path);

  it('adds the extension a typed name lacks', async () => {
    const { ask } = dialog('/p/Wallet v1.2');
    expect(await askWhereToSave(ask, project, onDisk())).toBe('/p/Wallet v1.2.lcp');
  });

  it('keeps one typed in capitals', async () => {
    const { ask } = dialog('/p/Wallet.LCP');
    expect(await askWhereToSave(ask, project, onDisk())).toBe('/p/Wallet.LCP');
  });

  it('asks again on the whole name before replacing a file nobody was asked about', async () => {
    const { ask, openedOn } = dialog('/p/keep', '/p/keep.lcp');
    const options = { ...project, defaultPath: 'Wallet.lcp' };
    expect(await askWhereToSave(ask, options, onDisk('/p/keep.lcp'))).toBe('/p/keep.lcp');
    expect(openedOn).toEqual(['Wallet.lcp', '/p/keep.lcp']);
  });

  it('saves nowhere when the second question is cancelled', async () => {
    const { ask } = dialog('/p/keep', null);
    expect(await askWhereToSave(ask, project, onDisk('/p/keep.lcp'))).toBeNull();
  });

  it('does not ask twice about a file the system has asked about', async () => {
    const { ask, openedOn } = dialog('/p/keep.lcp');
    expect(await askWhereToSave(ask, project, onDisk('/p/keep.lcp'))).toBe('/p/keep.lcp');
    expect(openedOn).toHaveLength(1);
  });

  // The filters come from the renderer: an extension never names another file.
  it('never lets an extension name another file', async () => {
    for (const extension of ['/../../.bashrc', 'lcp/../x', '..', '', '*']) {
      const { ask } = dialog('/p/wallet');
      const options = { filters: [{ name: '', extensions: [extension] }] };
      expect(await askWhereToSave(ask, options, onDisk()), extension).toBe('/p/wallet');
    }
  });

  it('is null when cancelled', async () => {
    expect(await askWhereToSave(dialog(null).ask, project, onDisk())).toBeNull();
    expect(await askWhereToSave(dialog('').ask, project, onDisk())).toBeNull();
  });
});

import { RESOURCE_LIMITS, ResourceLimitError } from '@leathercad/core';
import { DEFAULT_SETTINGS, type Project } from '@leathercad/domain';
import { loadProject, readFeatures, saveProject } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import en from '../../locales/en.json';
import { CATALOGUES, createI18n, pseudoCatalogue, type Translate } from '../../shared/i18n.js';
import { REFUSAL } from '../../shared/refusals.js';
import { fileErrorText, unwrittenText } from './fileErrorText.js';
import { NotRecoverableError } from './projectTabs.js';

const english = createI18n('en').t;
/** A language every word of which differs from English: a word not from `t()` shows. */
const expanded = createI18n('en-XA', {
  en: CATALOGUES['en'] ?? {},
  'en-XA': pseudoCatalogue(en),
}).t;
const polish = createI18n('pl').t;

/** What loading these bytes was refused with. */
function refused(bytes: Uint8Array): unknown {
  try {
    loadProject(bytes);
  } catch (error) {
    return error;
  }
  throw new Error('the file loaded');
}

/** As Electron hands the renderer a main-process error: its message, wrapped. */
function overIpc(message: string): Error {
  return new Error(`Error invoking remote method 'platform:readFile': Error: ${message}`);
}

const NOT_A_ZIP = new Uint8Array([1, 2, 3, 4]);

/** X30: a file the loader refuses is said in the interface's words, never the loader's (ADR 0018). */
describe('an unreadable file', () => {
  it('is said from the catalogue, in English', () => {
    expect(fileErrorText(refused(NOT_A_ZIP), english)).toBe(english('file.notArchive'));
  });

  it('is said from the catalogue in another language, with no English of the loader’s', () => {
    const said = fileErrorText(refused(NOT_A_ZIP), expanded);
    expect(said).toBe(expanded('file.notArchive'));
    expect(said).toMatch(/^\[.*\]$/);
    expect(fileErrorText(refused(NOT_A_ZIP), polish)).not.toMatch(/readable|archive|zip/i);
  });

  it('names the entry a project archive is missing', () => {
    const t = ((key: string, params?: Record<string, unknown>) =>
      `${key} ${JSON.stringify(params ?? {})}`) as Translate;
    const missing = refused(
      new Uint8Array(
        // An empty ZIP: its end-of-central-directory record alone.
        [0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)],
      ),
    );
    expect(fileErrorText(missing, t)).toBe('file.entryMissing {"entry":"manifest.json"}');
  });
});

describe('every refusal is worded in the app', () => {
  const cases: readonly [string, unknown][] = [
    ['not an archive', refused(NOT_A_ZIP)],
    ['a resource limit', new ResourceLimitError('entries', 9, 10)],
    ['a copy that is not one', catching(() => readFeatures('{'))],
    ['a missing file', overIpc("ENOENT: no such file or directory, open '/p/a.lcp'")],
    ['no permission', overIpc("EACCES: permission denied, open '/p/a.lcp'")],
    ['not permitted', overIpc("EPERM: operation not permitted, open '/p/a.lcp'")],
    ['a full disk', overIpc('ENOSPC: no space left on device, write')],
    ['a used-up quota', overIpc('EDQUOT: disk quota exceeded, write')],
    ['a read-only disk', overIpc("EROFS: read-only file system, open '/p/a.lcp'")],
    ['a folder', overIpc(REFUSAL.folder)],
    ['a file larger than a project may be', overIpc(REFUSAL.tooLarge)],
    ['a path nobody chose', overIpc(REFUSAL.notGranted)],
    ['a viewer for something not a PDF', overIpc(REFUSAL.notViewable)],
    ['the Trash for something not a project', overIpc(REFUSAL.notAProject)],
    ['a template that has gone', overIpc(REFUSAL.noSuchTemplate)],
    ['anything else', new TypeError('x is undefined')],
  ];

  it.each(cases)('%s, in another language, is that language’s', (_name, error) => {
    expect(fileErrorText(error, expanded)).toMatch(/^\[.*\]$/);
  });

  it('says of a used-up quota what it says of a full disk', () => {
    expect(fileErrorText(overIpc('EDQUOT: disk quota exceeded, write'), english)).toBe(
      english('file.system.full'),
    );
  });

  it('keeps an unexpected error’s own detail, inside the app’s words', () => {
    expect(fileErrorText(new TypeError('x is undefined'), english)).toBe(
      english('file.unexpected', { reason: 'x is undefined' }),
    );
  });

  it('keeps an operating system’s refusal it has no words for, without Electron’s wrapping', () => {
    expect(fileErrorText(overIpc('EIO: i/o error, read'), english)).toBe(
      english('file.unexpected', { reason: 'EIO: i/o error, read' }),
    );
  });
});

/** QA2: a save its own loader would refuse is said as a save, never as a damaged file. */
describe('a project that cannot be saved', () => {
  const offTheBoard: Project = {
    id: 'p',
    name: 'Far away',
    settings: DEFAULT_SETTINGS,
    parts: [],
    guides: [{ id: 'g', origin: { x: 0, y: 1e9 }, angleRad: 0 }],
  };
  const refusal = catching(() =>
    saveProject(offTheBoard, { applicationVersion: '0.0.0', now: () => new Date(0) }),
  );

  it('names where, and says the file on disk is as it was', () => {
    expect(fileErrorText(refusal, english)).toBe(
      english('file.unsavableAt', { where: 'guides[0].origin.y' }),
    );
  });

  it('is said in another language too', () => {
    expect(fileErrorText(refusal, expanded)).toMatch(/^\[.*\]$/);
  });

  it('names what it has too many of, as a save and not as a file that will not open', () => {
    const cause = Array.from({ length: RESOURCE_LIMITS.nodes }, () => 0);
    const tooMuch = catching(() =>
      saveProject(
        { ...offTheBoard, guides: [], acceptedWarnings: [{ problemKey: 'ANY:thing', cause }] },
        { applicationVersion: '0.0.0', now: () => new Date(0) },
      ),
    );
    expect(fileErrorText(tooMuch, english)).toBe(
      english('file.unsavableTooMuch', {
        resource: english('file.resources.nodes'),
        limit: RESOURCE_LIMITS.nodes,
      }),
    );
    expect(fileErrorText(new NotRecoverableError(refusal as Error), english)).toBe(
      english('file.notRecoverable'),
    );
  });

  it('says of one warning too many what to do, not how many characters a file has', () => {
    expect(fileErrorText(new ResourceLimitError('acceptedSize', 1), english)).toBe(
      english('problems.acceptedFull'),
    );
  });
});

function catching(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('it did not throw');
}

/** Recovery copies go to the app's own folder, so *choose another place* is no advice. */
describe('recovery copies that cannot be written', () => {
  it('are said by what stops them, and what is left to do', () => {
    const said = (message: string) => unwrittenText(overIpc(message), english);
    expect(said('ENOSPC: no space left on device, write')).toContain('The disk is full');
    expect(said('EDQUOT: disk quota exceeded, write')).toContain('The disk is full');
    for (const refusal of ['EACCES: permission denied, open', 'EROFS: read-only file system']) {
      expect(said(refusal)).toContain('can’t write to its own folder');
    }
    const other = said('EIO: i/o error, write');
    expect(other).toContain('(EIO: i/o error, write)');
    expect(other).toContain('Save your work');
  });
});

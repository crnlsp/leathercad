import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { DROP_LIMIT, REFUSAL } from '../../shared/refusals.js';
import {
  NAMES_SHOWN,
  droppedPaths,
  unopenedWords,
  withUnopened,
  type Unopened,
} from './unopened.js';

const { t } = createI18n('en');
const GONE = 'ENOENT: no such file or directory, open';
const refused = (path: string, refusal: string): Unopened => ({ path, error: new Error(refusal) });
const several = (count: number, refusal: string): Unopened[] =>
  Array.from({ length: count }, (_, i) => refused(`/p/${String(i + 1)}.lcp`, refusal));

describe('the files a maker asked for that were not opened, in words', () => {
  it('names one, and says why', () => {
    expect(unopenedWords([refused('/p/Belt.lcp', GONE)], t)).toEqual([
      {
        names: ['Belt.lcp'],
        more: 0,
        said: 'The file isn’t there: it was moved, renamed or deleted, or its disk isn’t connected.',
      },
    ]);
  });

  it('says a reason once for all it is true of, and every reason', () => {
    const said = unopenedWords(
      [
        refused('/p/A.svg', REFUSAL.otherKind),
        refused('/p/Gone.lcp', GONE),
        refused('/p/B.jpg', REFUSAL.otherKind),
        refused('/p/Gone too.lcp', GONE),
        refused('/p/C.lcp', REFUSAL.tooManyDropped),
      ],
      t,
    );
    expect(said.map(({ names }) => names)).toEqual([
      ['A.svg', 'B.jpg'],
      ['Gone.lcp', 'Gone too.lcp'],
      ['C.lcp'],
    ]);
    expect(said[0]!.said).toContain('They aren’t LeatherCAD projects');
    expect(said[1]!.said).toMatch(/^The same for each: The file isn’t there/);
    expect(said[2]!.said).toContain(`up to ${String(DROP_LIMIT)} projects`);
    expect(said[2]!.said).toContain('Drop it again');
  });

  it.each([GONE, REFUSAL.tooManyDropped, REFUSAL.noPlace, REFUSAL.tooLarge])(
    'names every project there is, however many are refused with %s',
    (refusal) => {
      const [words] = unopenedWords(several(140, refusal), t);
      expect(words!.names).toHaveLength(140);
      expect(words!.more).toBe(0);
    },
  );

  it('names the first of many files that are no projects, and counts the rest', () => {
    const [few] = unopenedWords(several(NAMES_SHOWN + 1, REFUSAL.otherKind), t);
    // Never “and 1 more” where its name would take no more room.
    expect(few!.names).toHaveLength(NAMES_SHOWN + 1);
    expect(few!.more).toBe(0);
    const [many] = unopenedWords(several(40, REFUSAL.otherKind), t);
    expect(many!.names).toHaveLength(NAMES_SHOWN);
    expect(many!.names[0]).toBe('1.lcp');
    expect(many!.more).toBe(40 - NAMES_SHOWN);
  });

  it('tells two files of one name apart by their folders', () => {
    const [said] = unopenedWords(
      [
        refused('/home/anna/Belts/Pattern.lcp', GONE),
        refused('/home/anna/Bags/Pattern.lcp', GONE),
        refused('/home/anna/Bags/Other.lcp', GONE),
      ],
      t,
    );
    expect(said!.names).toEqual(['Belts/Pattern.lcp', 'Bags/Pattern.lcp', 'Other.lcp']);
  });

  it.each([
    [
      ['/m/2025/Belts/P.lcp', '/m/2026/Belts/P.lcp', '/m/2026/Bags/P.lcp'],
      ['2025/Belts/P.lcp', '2026/Belts/P.lcp', 'Bags/P.lcp'],
    ],
    [
      ['C:\\2025\\Belts\\P.lcp', 'D:\\2025\\Belts\\P.lcp'],
      ['C:/2025/Belts/P.lcp', 'D:/2025/Belts/P.lcp'],
    ],
    [
      ['/P.lcp', '/a/P.lcp', 'P.lcp'],
      ['/P.lcp', 'a/P.lcp', 'P.lcp'],
    ],
  ])('goes as far up as it takes to tell %j apart', (paths, names) => {
    const files = paths.map((path) => refused(path, GONE));
    expect(unopenedWords(files, t)[0]!.names).toEqual(names);
  });

  it('says of one that may not be read what to do, not to save it elsewhere', () => {
    const [denied] = unopenedWords([refused('/p/A.lcp', 'EACCES: permission denied, open')], t);
    expect(denied!.said).toContain('isn’t allowed to read this file');
    expect(denied!.said).not.toContain('choose another place');
  });

  it.each([
    ['/p/50% “off” & <b>.lcp', '50% “off” & <b>.lcp'],
    ['/p/皮革 حقيبة {{name}}.lcp', '皮革 حقيبة {{name}}.lcp'],
    // Linux lets a name hold what Windows parts folders with.
    ['/p/front\\back.lcp', 'front\\back.lcp'],
    ['C:\\Patterns\\Belt.lcp', 'Belt.lcp'],
    ['\\\\server\\share\\Belt.lcp', 'Belt.lcp'],
    ['From a browser.lcp', 'From a browser.lcp'],
  ])('names %s as it is', (path, name) => {
    expect(unopenedWords([refused(path, GONE)], t)[0]!.names).toEqual([name]);
  });
});

describe('the files of a drop', () => {
  it('are named by their paths, and a project on no disk by its name', () => {
    const files = [
      { name: 'Belt.lcp', path: '/p/Belt.lcp' },
      { name: 'Photo.jpg', path: '/p/Photo.jpg' },
      { name: 'From a message.LCP', path: '' },
      // A picture dragged out of a web page, or of this window.
      { name: 'image.png', path: '' },
    ];
    expect(droppedPaths(files, ({ path }) => path)).toEqual([
      '/p/Belt.lcp',
      '/p/Photo.jpg',
      'From a message.LCP',
    ]);
  });
});

describe('files refused one after another', () => {
  it('are told together, in the order they were asked for', () => {
    const first = [refused('/p/A.lcp', GONE)];
    const second = [refused('/p/B.lcp', GONE)];
    expect(withUnopened(first, second)).toEqual([...first, ...second]);
  });

  it('are told once each, with what was said last', () => {
    const before = [refused('/p/A.lcp', GONE), refused('/p/B.lcp', GONE)];
    const again = refused('/p/A.lcp', REFUSAL.tooManyDropped);
    expect(withUnopened(before, [again])).toEqual([before[1], again]);
  });
});

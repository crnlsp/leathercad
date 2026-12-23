import type { ProblemReport } from '@leathercad/platform';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { mayOpenExternally } from './externalLinks.js';
import { ISSUE_URL_LIMIT, guideUrl, issueUrl, reportFacts, reportText } from './help.js';

const BLOB = 'https://github.com/crnlsp/leathercad/blob';

describe('the getting started guide’s address (9.33)', () => {
  it('is the one at the running release’s tag', () => {
    expect(guideUrl({ version: '1.8.0', packaged: true })).toBe(
      `${BLOB}/leathercad-v1.8.0/docs/getting-started.md`,
    );
  });

  it('is develop’s in a development build, whose version may have no tag', () => {
    expect(guideUrl({ version: '1.8.0', packaged: false })).toBe(
      `${BLOB}/develop/docs/getting-started.md`,
    );
  });

  it('is main’s for a packaged version no release is tagged with', () => {
    for (const version of ['1.8.0-rc.1', '', '../../x', '1.8']) {
      expect(guideUrl({ version, packaged: true })).toBe(`${BLOB}/main/docs/getting-started.md`);
    }
  });
});

const NEW_ISSUE = 'https://github.com/crnlsp/leathercad/issues/new';
const running = { version: '1.8.0', platform: 'linux', arch: 'x64', language: 'pl' };
const facts = reportFacts(running);

function report(changes: Partial<ProblemReport> = {}): ProblemReport {
  return {
    kind: 'problem',
    what: '',
    steps: '',
    picture: null,
    project: null,
    log: false,
    ...changes,
  };
}

const parameters = (url: string) => [...new URL(url).searchParams];

describe('what goes with a report (9.33, U.36)', () => {
  it('is the version, system and language', () => {
    expect(facts).toEqual({ version: 'v1.8.0', system: 'Linux x64', language: 'pl' });
  });

  it('names Windows and macOS as their makers do', () => {
    expect(reportFacts({ ...running, platform: 'win32' }).system).toBe('Windows x64');
    expect(reportFacts({ ...running, platform: 'darwin', arch: 'arm64' }).system).toBe(
      'macOS arm64',
    );
  });

  it('leaves out any value that is not what it should be, so no path can reach it', () => {
    for (const path of ['/home/maker/bags', 'C:\\Users\\maker', '/Users/maker/a.lcp', 'maker']) {
      expect(reportFacts({ version: path, platform: path, arch: path, language: path })).toEqual({
        version: null,
        system: null,
        language: null,
      });
    }
  });
});

describe('the new issue’s address (9.33, U.36)', () => {
  it('opens the bug template with the facts, and nothing the maker did not type', () => {
    const { url, shortened } = issueUrl(report(), facts);
    expect(url.startsWith(`${NEW_ISSUE}?`)).toBe(true);
    expect(parameters(url)).toEqual([
      ['template', 'bug_report.yml'],
      ['version', 'v1.8.0'],
      ['os', 'Linux x64'],
      ['language', 'pl'],
    ]);
    expect(shortened).toBe(false);
  });

  it('fills the form’s own fields with the maker’s words', () => {
    const { url } = issueUrl(
      report({ what: 'Holes bunch up', steps: '1. Draw\n2. Stitch' }),
      facts,
    );
    expect(parameters(url).slice(1, 3)).toEqual([
      ['what', 'Holes bunch up'],
      ['steps', '1. Draw\n2. Stitch'],
    ]);
  });

  it('sends an idea to the idea form, with the words and no facts', () => {
    const { url } = issueUrl(report({ kind: 'idea', what: 'A belt', steps: 'Slots' }), facts);
    expect(parameters(url)).toEqual([
      ['template', 'feature_request.yml'],
      ['problem', 'A belt'],
      ['idea', 'Slots'],
    ]);
  });

  it('is allowed out of the app, and so is the guide', () => {
    expect(mayOpenExternally(issueUrl(report(), facts).url)).toBe(true);
    expect(mayOpenExternally(guideUrl({ version: '1.8.0', packaged: true }))).toBe(true);
  });

  // Cyrillic is six characters of address a letter, an emoji with its skin tone 24.
  for (const [name, letter] of [
    ['Latin', 'a'],
    ['Cyrillic', 'ж'],
    ['a joined emoji', '👩🏽‍🔧'],
  ] as const) {
    it(`holds every letter of ${name} that fits, and cuts between characters`, () => {
      const one = issueUrl(report({ what: letter }), facts).url.length;
      const perLetter = issueUrl(report({ what: letter.repeat(2) }), facts).url.length - one;
      const fits = Math.floor((ISSUE_URL_LIMIT - one) / perLetter) + 1;

      const whole = issueUrl(report({ what: letter.repeat(fits) }), facts);
      expect(whole.shortened).toBe(false);
      expect(whole.url.length).toBeLessThanOrEqual(ISSUE_URL_LIMIT);
      expect(new URL(whole.url).searchParams.get('what')).toBe(letter.repeat(fits));

      const cut = issueUrl(report({ what: letter.repeat(fits + 1) }), facts);
      expect(cut.shortened).toBe(true);
      expect(cut.url.length).toBeLessThanOrEqual(ISSUE_URL_LIMIT);
      const shown = new URL(cut.url).searchParams.get('what')!;
      expect(shown.endsWith('…')).toBe(true);
      expect(letter.repeat(fits).startsWith(shown.slice(0, -1))).toBe(true);
      expect((shown.length - 1) % letter.length).toBe(0);
    });
  }

  it('shortens the steps before what happened', () => {
    const { url } = issueUrl(report({ what: 'Short', steps: 'ж'.repeat(5000) }), facts);
    const sent = new URL(url).searchParams;
    expect(sent.get('what')).toBe('Short');
    expect(sent.get('steps')!.endsWith('…')).toBe(true);
    expect(url.length).toBeGreaterThan(ISSUE_URL_LIMIT - 10);
  });

  it('is never too long and never anywhere but the new-issue page, whatever is typed', () => {
    const words = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 200 }),
      fc.string({ unit: 'grapheme', minLength: 1000, maxLength: 4000 }),
      fc.constantFrom('#fragment', '&template=evil', '?a=b', '\uD800', 'ж'.repeat(20_000)),
    );
    fc.assert(
      fc.property(fc.constantFrom('problem', 'idea'), words, words, (kind, what, steps) => {
        const { url } = issueUrl(report({ kind, what, steps }), facts);
        expect(url.length).toBeLessThanOrEqual(ISSUE_URL_LIMIT);
        const parsed = new URL(url);
        expect(parsed.origin + parsed.pathname).toBe(NEW_ISSUE);
        expect(parsed.hash).toBe('');
        expect(parsed.searchParams.getAll('template')).toHaveLength(1);
      }),
      { numRuns: 60 },
    );
  });
});

describe('the report as text (U.36)', () => {
  it('holds every word whole, and the facts', () => {
    const what = 'ж'.repeat(5000);
    expect(reportText(report({ what, steps: 'Draw' }), facts)).toBe(
      `Something is wrong\n\nWhat happened:\n${what}\n\nHow to make it happen:\nDraw\n\n` +
        'LeatherCAD: v1.8.0\nSystem: Linux x64\nLanguage: pl\n',
    );
  });

  it('leaves out what was not typed, and gives an idea no facts', () => {
    expect(reportText(report({ kind: 'idea', what: 'A belt' }), facts)).toBe(
      'An idea\n\nWhat you are trying to make:\nA belt\n',
    );
  });
});

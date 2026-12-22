import { describe, expect, it } from 'vitest';

import { mayOpenExternally } from './externalLinks.js';
import { guideUrl, problemReportUrl } from './help.js';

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

describe('the new issue’s address (9.33)', () => {
  const report = { version: '1.8.0', platform: 'linux', arch: 'x64', language: 'pl' };

  it('opens the bug template with the version, system and language, and nothing else', () => {
    const url = new URL(problemReportUrl(report));
    expect(url.origin + url.pathname).toBe('https://github.com/crnlsp/leathercad/issues/new');
    expect([...url.searchParams]).toEqual([
      ['template', 'bug_report.yml'],
      ['version', 'v1.8.0'],
      ['os', 'Linux x64'],
      ['language', 'pl'],
    ]);
  });

  it('names Windows and macOS as their makers do', () => {
    const os = (platform: string, arch: string) =>
      new URL(problemReportUrl({ ...report, platform, arch })).searchParams.get('os');
    expect(os('win32', 'x64')).toBe('Windows x64');
    expect(os('darwin', 'arm64')).toBe('macOS arm64');
  });

  it('leaves out any value that is not what it should be, so no path can reach it', () => {
    for (const path of ['/home/maker/bags', 'C:\\Users\\maker', '/Users/maker/a.lcp', 'maker']) {
      const url = problemReportUrl({ version: path, platform: path, arch: path, language: path });
      expect(url).not.toContain('maker');
      expect([...new URL(url).searchParams.keys()]).toEqual(['template']);
    }
  });

  it('is short enough for a browser, and allowed out of the app', () => {
    const url = problemReportUrl({ ...report, language: 'zh-Hant-TW' });
    expect(url.length).toBeLessThan(8000);
    expect(mayOpenExternally(url)).toBe(true);
    expect(mayOpenExternally(guideUrl({ version: '1.8.0', packaged: true }))).toBe(true);
  });
});

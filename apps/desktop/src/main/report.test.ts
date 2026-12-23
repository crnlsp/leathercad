import type { ProblemReport } from '@leathercad/platform';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { reportFacts } from './help.js';
import { sendReport, type ReportDeps } from './report.js';

const facts = reportFacts({ version: '1.8.0', platform: 'linux', arch: 'x64', language: 'en' });

function report(changes: Partial<ProblemReport> = {}): ProblemReport {
  return {
    kind: 'problem',
    what: 'It broke',
    steps: '',
    picture: null,
    project: null,
    log: false,
    ...changes,
  };
}

/** A machine that does what is asked, and says what that was, in order. */
function machine(changes: Partial<ReportDeps> = {}) {
  const done: string[] = [];
  const zips: Uint8Array[] = [];
  const copied: string[] = [];
  const deps: ReportDeps = {
    facts,
    urlLimit: 8000,
    who: { home: '/home/marta', userName: 'marta' },
    chooseZip: async () => '/home/marta/report.zip',
    writeZip: async (path, bytes) => {
      done.push(`write ${path}`);
      zips.push(bytes);
    },
    showInFolder: (path) => void done.push(`show ${path}`),
    readLogs: async () => [{ name: 'leathercad.log', text: 'opened /home/marta/a.lcp' }],
    openPage: async () => void done.push('open'),
    copy: (text) => void copied.push(text),
    ...changes,
  };
  return { deps, done, zips, copied };
}

const entries = (zip: Uint8Array) =>
  Object.fromEntries(Object.entries(unzipSync(zip)).map(([name, b]) => [name, strFromU8(b)]));

describe('sending a report (U.36)', () => {
  it('with nothing ticked, only opens the page', async () => {
    const { deps, done, copied } = machine();
    expect(await sendReport(report(), deps)).toEqual({
      kind: 'opened',
      saved: false,
      shortened: false,
    });
    expect(done).toEqual(['open']);
    expect(copied).toEqual([]);
  });

  it('saves what is ticked as one zip, shows it, then opens the page', async () => {
    const { deps, done, zips } = machine();
    const outcome = await sendReport(
      report({ picture: new Uint8Array([7]), project: new Uint8Array([8]), log: true }),
      deps,
    );
    expect(outcome).toEqual({ kind: 'opened', saved: true, shortened: false });
    expect(done).toEqual(['write /home/marta/report.zip', 'show /home/marta/report.zip', 'open']);
    const files = entries(zips[0]!);
    expect(Object.keys(files).sort()).toEqual([
      'leathercad.log',
      'project.lcp',
      'report.txt',
      'window.png',
    ]);
    expect(files['leathercad.log']).toBe('opened ~/a.lcp');
    expect(files['report.txt']).toContain('It broke');
  });

  it('puts in only what was ticked', async () => {
    const { deps, zips } = machine();
    await sendReport(report({ project: new Uint8Array([8]) }), deps);
    expect(Object.keys(entries(zips[0]!)).sort()).toEqual(['project.lcp', 'report.txt']);
  });

  it('does nothing when the save is cancelled', async () => {
    const { deps, done } = machine({ chooseZip: async () => null });
    expect(await sendReport(report({ log: true }), deps)).toEqual({ kind: 'cancelled' });
    expect(done).toEqual([]);
  });

  it('says why a zip could not be written, and opens no page', async () => {
    const { deps, done } = machine({
      writeZip: () => Promise.reject(new Error('ENOSPC: no space left')),
    });
    expect(await sendReport(report({ log: true }), deps)).toEqual({
      kind: 'zip-failed',
      reason: 'ENOSPC: no space left',
    });
    expect(done).toEqual([]);
  });

  it('says so when no browser opens, the zip kept', async () => {
    const { deps } = machine({ openPage: () => Promise.reject(new Error('no browser')) });
    expect(await sendReport(report({ log: true }), deps)).toEqual({
      kind: 'browser-failed',
      saved: true,
      shortened: false,
    });
  });

  it('cuts to the address the system can open', async () => {
    const urls: string[] = [];
    const { deps } = machine({ urlLimit: 2000, openPage: async (url) => void urls.push(url) });
    expect(await sendReport(report({ what: 'a'.repeat(3000) }), deps)).toMatchObject({
      shortened: true,
    });
    expect(urls[0]!.length).toBeLessThanOrEqual(2000);
  });

  it('copies the whole text when the address cannot hold it', async () => {
    const what = 'ж'.repeat(5000);
    const { deps, copied, zips } = machine();
    const outcome = await sendReport(report({ what, log: true }), deps);
    expect(outcome).toEqual({ kind: 'opened', saved: true, shortened: true });
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain(what);
    expect(entries(zips[0]!)['report.txt']).toBe(copied[0]);
  });
});

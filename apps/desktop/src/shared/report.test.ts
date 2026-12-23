import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { REPORT_TEXT_LIMIT, readReport } from './report.js';

const request = {
  kind: 'problem',
  what: 'It broke',
  steps: '',
  picture: null,
  project: new Uint8Array([1]),
  log: true,
};

describe('what the renderer may ask of a report (U.36)', () => {
  it('reads a whole request', () => {
    expect(readReport(request)).toEqual(request);
  });

  it('takes no file with an idea', () => {
    const idea = readReport({ ...request, kind: 'idea', picture: new Uint8Array([1]) });
    expect(idea).toMatchObject({ kind: 'idea', picture: null, project: null, log: false });
  });

  it('refuses anything of another shape', () => {
    const long = 'a'.repeat(REPORT_TEXT_LIMIT + 1);
    for (const wrong of [
      null,
      'problem',
      { ...request, kind: 'crash' },
      { ...request, what: 1 },
      { ...request, what: long },
      { ...request, steps: long },
      { ...request, picture: '/etc/passwd' },
      { ...request, project: [1, 2] },
      { ...request, log: 'yes' },
    ]) {
      expect(readReport(wrong)).toBeNull();
    }
  });

  it('never throws, whatever arrives', () => {
    fc.assert(fc.property(fc.anything(), (value) => void readReport(value)));
  });
});

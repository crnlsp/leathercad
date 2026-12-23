import { describe, expect, it } from 'vitest';

import { outcomeWords } from './problemReport.js';

describe('what the dialog says after Continue on GitHub (U.36)', () => {
  it('says nothing when the page is open and there is nothing left to do', () => {
    expect(outcomeWords({ kind: 'opened', saved: false, shortened: false })).toBeNull();
  });

  it('says to drag the saved file, and to paste what the address could not hold', () => {
    expect(outcomeWords({ kind: 'opened', saved: true, shortened: false })).toEqual({
      tone: 'done',
      keys: ['report.saved'],
    });
    expect(outcomeWords({ kind: 'opened', saved: true, shortened: true })?.keys).toEqual([
      'report.saved',
      'report.shortened',
    ]);
    expect(outcomeWords({ kind: 'opened', saved: false, shortened: true })?.keys).toEqual([
      'report.shortened',
    ]);
  });

  it('says why nothing happened', () => {
    expect(outcomeWords({ kind: 'cancelled' })).toEqual({
      tone: 'failed',
      keys: ['report.cancelled'],
    });
    expect(outcomeWords({ kind: 'zip-failed', reason: 'disk full' })).toEqual({
      tone: 'failed',
      keys: ['report.zipFailed'],
      reason: 'disk full',
    });
    expect(outcomeWords({ kind: 'browser-failed', saved: true, shortened: false })).toEqual({
      tone: 'failed',
      keys: ['report.browserFailed', 'report.saved'],
    });
  });
});

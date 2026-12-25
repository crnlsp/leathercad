import type { ReportOutcome } from '@leathercad/platform';

import type { MessageKey } from '../../shared/i18n.js';

export interface OutcomeWords {
  readonly tone: 'done' | 'failed';
  readonly keys: readonly MessageKey[];
  /** The system's own words for why a zip could not be saved. */
  readonly reason?: string;
}

/** What the report dialog says after *Continue on GitHub*; null closes it (U.36). */
export function outcomeWords(outcome: ReportOutcome): OutcomeWords | null {
  switch (outcome.kind) {
    case 'cancelled':
      return { tone: 'failed', keys: ['report.cancelled'] };
    case 'zip-failed':
      return { tone: 'failed', keys: ['report.zipFailed'], reason: outcome.reason };
    case 'opened':
    case 'browser-failed': {
      const keys: MessageKey[] = [
        ...(outcome.kind === 'browser-failed' ? (['report.browserFailed'] as const) : []),
        ...(outcome.saved ? (['report.saved'] as const) : []),
        ...(outcome.shortened ? (['report.shortened'] as const) : []),
      ];
      if (keys.length === 0) return null;
      return { tone: outcome.kind === 'opened' ? 'done' : 'failed', keys };
    }
  }
}

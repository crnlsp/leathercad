import type { ProblemReport, ReportFacts, ReportOutcome } from '@leathercad/platform';
import { strToU8, zipSync, type Zippable } from 'fflate';

import { issueUrl, reportText } from './help.js';
import { redactLog } from './redact.js';

/** What *Continue on GitHub* does to the machine, so a test can stand in for it. */
export interface ReportDeps {
  readonly facts: ReportFacts;
  /** The longest address this system opens. */
  readonly urlLimit: number;
  readonly who: { readonly home: string; readonly userName: string };
  /** Where the maker wants the zip; null when they cancel. */
  readonly chooseZip: () => Promise<string | null>;
  readonly writeZip: (path: string, bytes: Uint8Array) => Promise<void>;
  readonly showInFolder: (path: string) => void;
  readonly readLogs: () => Promise<readonly { name: string; text: string }[]>;
  readonly openPage: (url: string) => Promise<void>;
  readonly copy: (text: string) => void;
}

/**
 * Saves the ticked files as one zip, shows it, and opens the filled-in issue
 * (U.36). The app sends nothing (ADR 0015). The zip's names are the app's own,
 * never a file of the maker's.
 */
export async function sendReport(report: ProblemReport, deps: ReportDeps): Promise<ReportOutcome> {
  const { url, shortened } = issueUrl(report, deps.facts, deps.urlLimit);
  const whole = reportText(report, deps.facts);
  const saved = report.picture !== null || report.project !== null || report.log;
  if (saved) {
    let zip: string;
    try {
      const files: Zippable = { 'report.txt': strToU8(whole) };
      if (report.picture !== null) files['window.png'] = report.picture;
      if (report.project !== null) files['project.lcp'] = report.project;
      if (report.log) {
        for (const log of await deps.readLogs()) {
          files[log.name] = strToU8(redactLog(log.text, deps.who));
        }
      }
      const path = await deps.chooseZip();
      if (path === null) return { kind: 'cancelled' };
      zip = path;
      await deps.writeZip(zip, zipSync(files));
    } catch (error) {
      return { kind: 'zip-failed', reason: error instanceof Error ? error.message : String(error) };
    }
    deps.showInFolder(zip);
  }
  // Before the page opens, so it is there to paste.
  if (shortened) deps.copy(whole);
  try {
    await deps.openPage(url);
  } catch {
    return { kind: 'browser-failed', saved, shortened };
  }
  return { kind: 'opened', saved, shortened };
}

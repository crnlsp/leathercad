import type { ProblemReport } from '@leathercad/platform';

/**
 * What the renderer may ask of a report (U.36), checked here before the main
 * process acts on it: the maker's words and choices, never a URL or a path.
 */

/** The most either text field holds, in UTF-16 units, as `maxLength` counts. */
export const REPORT_TEXT_LIMIT = 20_000;

/** Far past any picture of a window, and any project a `.lcp` may be. */
const FILE_LIMIT = 64 * 1024 * 1024;

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= REPORT_TEXT_LIMIT;

const isFile = (value: unknown): value is Uint8Array | null =>
  value === null || (value instanceof Uint8Array && value.length <= FILE_LIMIT);

/** The report, or null for anything of another shape. An idea carries no file. */
export function readReport(value: unknown): ProblemReport | null {
  if (typeof value !== 'object' || value === null) return null;
  const { kind, what, steps, picture, project, log } = value as Record<string, unknown>;
  if (kind !== 'problem' && kind !== 'idea') return null;
  if (!isText(what) || !isText(steps) || !isFile(picture) || !isFile(project)) return null;
  if (typeof log !== 'boolean') return null;
  return kind === 'idea'
    ? { kind, what, steps, picture: null, project: null, log: false }
    : { kind, what, steps, picture, project, log };
}

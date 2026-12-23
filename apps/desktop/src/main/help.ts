/**
 * Where Help's links lead (9.33, U.36). Built here, so the renderer names a
 * verb and never a URL. Into an address go facts the main process checks and
 * the words the maker typed into the report for it, and nothing else. Nothing
 * is sent: the system browser opens the page, and the maker decides whether to
 * submit it.
 */

import type { ProblemReport, ReportFacts } from '@leathercad/platform';

const REPOSITORY = 'https://github.com/crnlsp/leathercad';

/**
 * The getting started guide as it was for the running release: a package ships
 * no docs, so it is GitHub's page at the release's tag. A development build's
 * version names the last release rather than its own code, so it reads
 * `develop`; a packaged version no release is tagged with reads `main`.
 */
export function guideUrl(build: { readonly version: string; readonly packaged: boolean }): string {
  const ref = !build.packaged
    ? 'develop'
    : isRelease(build.version)
      ? `leathercad-v${build.version}`
      : 'main';
  return `${REPOSITORY}/blob/${ref}/docs/getting-started.md`;
}

const SYSTEMS: Readonly<Record<string, string>> = {
  linux: 'Linux',
  win32: 'Windows',
  darwin: 'macOS',
};
const ARCHITECTURES: ReadonlySet<string> = new Set(['x64', 'arm64', 'ia32', 'arm']);

/**
 * What goes with a report: each value must look like what it is, or it is left
 * out, so no path or project name can ride along.
 */
export function reportFacts(running: {
  readonly version: string;
  readonly platform: string;
  readonly arch: string;
  readonly language: string;
}): ReportFacts {
  const { version, platform, arch, language } = running;
  const system = Object.hasOwn(SYSTEMS, platform) ? SYSTEMS[platform] : undefined;
  return {
    version: /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version) ? `v${version}` : null,
    system: system !== undefined && ARCHITECTURES.has(arch) ? `${system} ${arch}` : null,
    // A language tag: `pl`, `pt-BR`, `zh-Hant-TW`.
    language: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language) ? language : null,
  };
}

/**
 * The longest address a report may be: GitHub refuses one of about 8 KB (414),
 * and on Windows `shell.openExternal` opens none past 2,081 characters.
 */
export function issueUrlLimit(platform: string): number {
  return platform === 'win32' ? 2000 : 8000;
}

/**
 * A new issue with the maker's words in the form's own fields: the bug
 * template's (.github/ISSUE_TEMPLATE/bug_report.yml) with the facts, or the
 * idea template's (feature_request.yml). A field the form on `main` does not
 * have yet is ignored there. Words the address cannot hold are cut, the
 * second field's first, between characters as a reader counts them, and
 * `shortened` says so.
 */
export function issueUrl(
  report: ProblemReport,
  facts: ReportFacts,
  limit: number,
): { readonly url: string; readonly shortened: boolean } {
  const bug = report.kind === 'problem';
  const build = (what: string, steps: string): string => {
    const url = new URL(`${REPOSITORY}/issues/new`);
    const query = url.searchParams;
    query.set('template', bug ? 'bug_report.yml' : 'feature_request.yml');
    if (what !== '') query.set(bug ? 'what' : 'problem', what);
    if (steps !== '') query.set(bug ? 'steps' : 'idea', steps);
    if (bug && facts.version !== null) query.set('version', facts.version);
    if (bug && facts.system !== null) query.set('os', facts.system);
    if (bug && facts.language !== null) query.set('language', facts.language);
    return url.href;
  };

  const whole = build(report.what, report.steps);
  if (whole.length <= limit) return { url: whole, shortened: false };

  const segmenter = new Intl.Segmenter();
  const letters = (text: string): string[] =>
    Array.from(segmenter.segment(text), (part) => part.segment);
  const what = letters(report.what);
  const steps = letters(report.steps);
  const first = (all: readonly string[], count: number): string =>
    count >= all.length ? all.join('') : count <= 0 ? '' : `${all.slice(0, count).join('')}…`;
  const keeping = (kept: number): string =>
    build(first(what, kept), first(steps, kept - what.length));

  // The most letters that fit, the first field's before the second's.
  let fits = 0;
  let over = what.length + steps.length;
  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);
    if (keeping(middle).length <= limit) fits = middle;
    else over = middle;
  }
  return { url: keeping(fits), shortened: true };
}

/**
 * The report as text: for the clipboard, and for the zip. Its headings are the
 * issue forms', in English as they are there, since it is read on GitHub.
 */
export function reportText(report: ProblemReport, facts: ReportFacts): string {
  const bug = report.kind === 'problem';
  const section = (heading: string, text: string): string[] =>
    text === '' ? [] : [`${heading}:\n${text}`];
  const about = [
    ['LeatherCAD', facts.version],
    ['System', facts.system],
    ['Language', facts.language],
  ].flatMap(([name, value]) => (value === null ? [] : [`${name}: ${value}`]));
  return `${[
    bug ? 'Something is wrong' : 'An idea',
    ...section(bug ? 'What happened' : 'What you are trying to make', report.what),
    ...section(bug ? 'How to make it happen' : 'What would help', report.steps),
    ...(bug && about.length > 0 ? [about.join('\n')] : []),
  ].join('\n\n')}\n`;
}

function isRelease(version: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(version);
}

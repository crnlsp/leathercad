/**
 * Where Help's two links lead (9.33). Built here from facts the main process
 * holds, so the renderer names a verb and never a URL. Nothing is sent: the
 * system browser opens the page, and the maker decides whether to submit it.
 */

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
 * A new issue on the bug template, its `version`, `os` and `language` fields
 * filled in (.github/ISSUE_TEMPLATE/bug_report.yml) and nothing else. Each
 * value must look like what it is, or it is left out: no path, project name or
 * log can reach the address.
 */
export function problemReportUrl(facts: {
  readonly version: string;
  readonly platform: string;
  readonly arch: string;
  readonly language: string;
}): string {
  const url = new URL(`${REPOSITORY}/issues/new`);
  url.searchParams.set('template', 'bug_report.yml');
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(facts.version)) {
    url.searchParams.set('version', `v${facts.version}`);
  }
  const system = Object.hasOwn(SYSTEMS, facts.platform) ? SYSTEMS[facts.platform] : undefined;
  if (system !== undefined && ARCHITECTURES.has(facts.arch)) {
    url.searchParams.set('os', `${system} ${facts.arch}`);
  }
  // A language tag: `pl`, `pt-BR`, `zh-Hant-TW`.
  if (/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(facts.language)) {
    url.searchParams.set('language', facts.language);
  }
  return url.href;
}

function isRelease(version: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(version);
}

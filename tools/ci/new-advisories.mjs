#!/usr/bin/env node
/**
 * The advisories a pull request brings into the lockfile, beside those the
 * branch it targets already has.
 *
 *   node tools/ci/new-advisories.mjs <before.json> <after.json>
 *
 * reads two osv-scanner reports (`--format=json`) and fails on an advisory only
 * the second has. One published against what develop already holds is not the
 * pull request's to fix: it held every dependency update back until somebody
 * fixed it by hand, the updates that fixed part of it included. nightly.yml
 * reports those.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Every advisory a report names, with the package it is against. */
export function advisories(report) {
  if (report.results === undefined) throw new TypeError('Not an osv-scanner report: no results');
  return (report.results ?? []).flatMap(({ packages }) =>
    packages.flatMap(({ package: { name, version }, vulnerabilities = [] }) =>
      vulnerabilities.map(({ id, summary = '' }) => ({ name, version, id, summary })),
    ),
  );
}

/**
 * Those in `after` that `before` does not have for the same package, at
 * whatever version: an update that fixes one advisory of two leaves the other
 * as it was.
 */
export function newAdvisories(before, after) {
  const key = ({ name, id }) => `${name} ${id}`;
  const had = new Set(before.map(key));
  return after.filter((each) => !had.has(key(each)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // A scan that failed wrote no file, and this throws: never read as clean.
  const [before, after] = process.argv
    .slice(2, 4)
    .map((path) => advisories(JSON.parse(readFileSync(path, 'utf8'))));
  const added = newAdvisories(before, after);
  const line = ({ name, version, id, summary }) =>
    `${name} ${version}: https://osv.dev/${id} ${summary}`;
  for (const each of after) if (!added.includes(each)) console.log(`Already there: ${line(each)}`);
  for (const each of added) console.log(`::error title=New advisory::${line(each)}`);
  console.log(`${added.length} new, ${after.length - added.length} already there.`);
  if (added.length > 0) process.exitCode = 1;
}

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { advisories, newAdvisories } from './new-advisories.mjs';

/** What osv-scanner writes with --format=json, for `name@version: [ids]`. */
const scan = (packages) => ({
  results: [
    {
      source: { path: 'pnpm-lock.yaml', type: 'lockfile' },
      packages: Object.entries(packages).map(([at, ids]) => {
        const [, name, version] = /^(.+)@([^@]+)$/.exec(at);
        return {
          package: { name, version, ecosystem: 'npm' },
          vulnerabilities: ids.map((id) => ({ id, summary: `About ${id}` })),
        };
      }),
    },
  ],
});
const added = (before, after) =>
  newAdvisories(advisories(scan(before), 'success'), advisories(scan(after), 'success')).map(
    ({ name, version, id }) => `${name}@${version} ${id}`,
  );

describe('the advisories a pull request brings', () => {
  test('one develop already has is not its own', () => {
    assert.deepEqual(added({ 'tar@8.1.3': ['GHSA-1'] }, { 'tar@8.1.3': ['GHSA-1'] }), []);
  });

  test('a package it adds, with an advisory, is', () => {
    assert.deepEqual(added({}, { 'left-pad@1.0.0': ['GHSA-2'] }), ['left-pad@1.0.0 GHSA-2']);
  });

  test('an update that brings a new advisory is', () => {
    assert.deepEqual(added({ 'tar@8.1.3': ['GHSA-1'] }, { 'tar@8.2.1': ['GHSA-3'] }), [
      'tar@8.2.1 GHSA-3',
    ]);
  });

  test('an update that fixes one of two passes: the other was there before it', () => {
    assert.deepEqual(added({ 'tar@8.1.3': ['GHSA-1', 'GHSA-3'] }, { 'tar@8.1.4': ['GHSA-3'] }), []);
  });

  test('the same advisory in another package is new', () => {
    assert.deepEqual(
      added(
        { 'minimatch@11.0.10': ['GHSA-4'] },
        { 'minimatch@11.0.10': ['GHSA-4'], 'glob@1.1.0': ['GHSA-4'] },
      ),
      ['glob@1.1.0 GHSA-4'],
    );
  });

  test('a scan that found nothing has no advisories', () => {
    assert.deepEqual(advisories({ results: [] }, 'success'), []);
    assert.deepEqual(advisories({ results: null }, 'success'), []);
  });
});

describe('run as CI runs it', () => {
  const script = join(import.meta.dirname, 'new-advisories.mjs');
  const file = (content) => {
    const path = join(mkdtempSync(join(tmpdir(), 'advisories-')), 'scan.json');
    writeFileSync(path, content);
    return path;
  };
  // With how osv-scanner's step ended: it fails whenever it finds anything.
  const clean = [file(JSON.stringify(scan({}))), 'success'];
  const found = [file(JSON.stringify(scan({ 'tar@8.1.3': ['GHSA-1'] }))), 'failure'];
  const run = (before, after) =>
    spawnSync(process.execPath, [script, ...before, ...after], { encoding: 'utf8' });

  test('passes when nothing is new, and still names what develop has', () => {
    const out = execFileSync(process.execPath, [script, ...found, ...found], { encoding: 'utf8' });
    assert.match(out, /GHSA-1/);
  });

  test('fails on a new one, naming it', () => {
    const { status, stdout } = run(clean, found);
    assert.equal(status, 1);
    assert.match(stdout, /^::error .*tar 8\.1\.3.*GHSA-1/m);
  });

  // Reading a scan that failed as "nothing found" would pass whatever the pull
  // request brings. One that could not reach OSV still writes a report, empty.
  for (const [what, broken] of [
    ['is missing', [join(tmpdir(), 'no-such-scan.json'), 'failure']],
    ['is not JSON', [file(''), 'failure']],
    ['is not a scan', [file('{}'), 'failure']],
    ['failed and names nothing', [file('{"results":[]}'), 'failure']],
    ['does not say how it ended', [clean[0]]],
  ]) {
    test(`fails when a scan ${what}`, () => {
      assert.notEqual(run(clean, broken).status, 0);
      assert.notEqual(run(broken, clean).status, 0);
    });
  }
});

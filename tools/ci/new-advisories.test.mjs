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
  newAdvisories(advisories(scan(before)), advisories(scan(after))).map(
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
    assert.deepEqual(advisories({ results: [] }), []);
    assert.deepEqual(advisories({ results: null }), []);
  });
});

describe('run as CI runs it', () => {
  const script = join(import.meta.dirname, 'new-advisories.mjs');
  const file = (content) => {
    const path = join(mkdtempSync(join(tmpdir(), 'advisories-')), 'scan.json');
    writeFileSync(path, content);
    return path;
  };
  const clean = file(JSON.stringify(scan({})));
  const found = file(JSON.stringify(scan({ 'tar@8.1.3': ['GHSA-1'] })));

  test('passes when nothing is new, and still names what develop has', () => {
    const out = execFileSync(process.execPath, [script, found, found], { encoding: 'utf8' });
    assert.match(out, /GHSA-1/);
  });

  test('fails on a new one, naming it', () => {
    const run = spawnSync(process.execPath, [script, clean, found], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^::error .*tar 8\.1\.3.*GHSA-1/m);
  });

  // A scan that fails writes no file, or not JSON; reading that as "nothing
  // found" would pass whatever the pull request brings.
  for (const [what, broken] of [
    ['is missing', join(tmpdir(), 'no-such-scan.json')],
    ['is not JSON', file('')],
    ['is not a scan', file('{}')],
  ]) {
    test(`fails when a scan ${what}`, () => {
      assert.notEqual(spawnSync(process.execPath, [script, clean, broken]).status, 0);
      assert.notEqual(spawnSync(process.execPath, [script, broken, clean]).status, 0);
    });
  }
});

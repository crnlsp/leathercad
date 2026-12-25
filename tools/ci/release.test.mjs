import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

/**
 * What a release does about a platform that is missing (release.yml, *What built*). A published
 * release takes no file, and nothing before a real release runs this step, so its script is run here
 * as the workflow holds it, with a `gh` that answers from a file.
 */
const workflow = readFileSync(
  join(import.meta.dirname, '../../.github/workflows/release.yml'),
  'utf8',
);

/** The steps of the job that publishes, in order: each one's name and its text. */
const steps = workflow
  .slice(workflow.indexOf('\n  publish:\n'))
  .split(/\n(?= {6}- )/)
  .slice(1)
  .map((text) => ({ name: /^ {6}- name: (.+)$/m.exec(text)?.[1], text }));

/** A step's `run: |` script, as bash gets it. */
function script(name) {
  const { text } = steps.find((step) => step.name === name);
  const lines = text.slice(text.indexOf('run: |\n') + 'run: |\n'.length).split('\n');
  const end = lines.findIndex((line) => line !== '' && !line.startsWith(' '.repeat(10)));
  return lines
    .slice(0, end === -1 ? undefined : end)
    .map((line) => line.slice(10))
    .join('\n');
}

const EVERY_FILE = ['a.AppImage', 'a.flatpak', 'a.deb', 'a.exe', 'a.dmg'];
const without = (...extensions) => EVERY_FILE.filter((f) => !extensions.some((e) => f.endsWith(e)));

const job = (os, conclusion, runner_id) => ({
  name: `Build / Build (${os})`,
  conclusion,
  runner_id,
  html_url: `https://example.test/${os}`,
});

/** Runs *What built* over these files and jobs (`null`: the list cannot be read). */
function whatBuilt(files, jobs) {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  try {
    mkdirSync(join(dir, 'release'));
    for (const file of files) writeFileSync(join(dir, 'release', file), '');
    writeFileSync(join(dir, 'jobs.json'), JSON.stringify({ jobs }));
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash
[ "$1" = api ] || exit 0
${jobs === null ? 'exit 1' : `while [ "$1" != --jq ]; do shift; done; jq -c "$2" '${join(dir, 'jobs.json')}'`}
`,
    );
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'step.sh'), script('What built'));
    writeFileSync(join(dir, 'output'), '');
    // As a runner starts `shell: bash`.
    execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', 'step.sh'], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: join(dir, 'output'),
        GITHUB_SERVER_URL: 'https://example.test',
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_RUN_ID: '1',
      },
    });
    const said = Object.fromEntries(
      readFileSync(join(dir, 'output'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.split('=')),
    );
    return { ...said, notes: readFileSync(join(dir, 'notes.md'), 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('a release with a platform missing', () => {
  test('nothing missing waits for nothing and notes nothing', () => {
    assert.deepEqual(whatBuilt(EVERY_FILE, []), { missing: '', waiting: '', notes: '' });
  });

  test('a job no machine took is waited for, as 1.8.0’s dmg was not', () => {
    const { missing, waiting, notes } = whatBuilt(without('.dmg'), [
      job('ubuntu-latest', 'success', 7),
      job('windows-latest', 'success', 8),
      job('macos-latest', 'cancelled', 0),
    ]);
    assert.equal(missing, 'macOS');
    assert.equal(waiting, 'macOS');
    assert.match(
      notes,
      /The macOS dmg did not build: GitHub had no machine for it \(\[the failed job\]\(https:\/\/example\.test\/macos-latest\)\)\./,
    );
  });

  test('a job that ran and failed is not waited for', () => {
    for (const conclusion of ['failure', 'timed_out', 'cancelled']) {
      const { missing, waiting, notes } = whatBuilt(without('.dmg'), [
        job('macos-latest', conclusion, 9),
      ]);
      assert.equal(missing, 'macOS');
      assert.equal(waiting, '');
      assert.match(notes, /The macOS dmg did not build \(\[the failed job\]/);
    }
  });

  test('of two missing, only the one no machine took is waited for', () => {
    const { missing, waiting } = whatBuilt(without('.dmg', '.exe'), [
      job('windows-latest', 'failure', 8),
      job('macos-latest', 'cancelled', 0),
    ]);
    assert.equal(missing, 'Windows macOS');
    assert.equal(waiting, 'macOS');
  });

  test('when the jobs cannot be read, or name no such job, the release waits', () => {
    for (const jobs of [null, []]) {
      const { waiting, notes } = whatBuilt(without('.exe'), jobs);
      assert.equal(waiting, 'Windows');
      assert.match(notes, /did not build \(\[the failed job\]\(https:\/\/example\.test\/o\/r\//);
    }
  });
});

test('what built is attached before the release stops to wait, and publishing comes after', () => {
  const names = steps.map((step) => step.name);
  const wait = names.indexOf('Wait for a machine');
  assert.ok(names.indexOf('Attach to the release') < wait);
  assert.equal(names[wait + 1], 'Publish');
  assert.match(steps[wait].text, /if: \$\{\{ steps\.built\.outputs\.waiting != '' \}\}/);
  assert.match(steps[wait].text, /exit 1/);
  assert.doesNotMatch(steps[wait + 1].text, /^ {8}(if|continue-on-error):/m);
});

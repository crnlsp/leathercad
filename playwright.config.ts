import { defineConfig } from '@playwright/test';

import { lanes, useOwnScreen } from './e2e/virtualScreen';

// The update check (8.9) never asks GitHub from a test: the app is pointed at
// a port nothing listens on, so a check a test asks for fails at once and says so
// quietly. e2e/updates.spec.ts answers it from a server of its own.
process.env['LEATHERCAD_RELEASES_URL'] ??= 'http://127.0.0.1:9/';

// Each worker loads this file, and takes its own screen as it does.
useOwnScreen();

export default defineConfig({
  testDir: './e2e',
  // Each has its own config and command: pixel diffs run in a pinned
  // container (`pnpm test:visual`), the packaged smoke test and the release
  // checks need a packaged build (`pnpm test:packaged`, `pnpm test:release`),
  // and the README's pictures are taken on demand (`pnpm docs:media`).
  testIgnore: ['**/visual/**', '**/packaged/**', '**/release-checks/**', '**/media/**'],
  // The run's temp directory, removed when it ends (e2e/tempRoot.ts), and off
  // the developer's screen on Linux (e2e/virtualScreen.ts).
  globalSetup: ['./e2e/tempRoot.ts', './e2e/virtualScreen.ts'],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Every test launches an app of its own, on its worker's own screen
  // (e2e/virtualScreen.ts), so any can run beside any other, and CI's shards
  // split tests rather than whole files. The few that share one app say so
  // with `test.describe.configure({ mode: 'default' })`.
  fullyParallel: true,
  workers: lanes(),
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] === undefined ? 0 : 1,
  // On CI each shard also writes a blob, which ci.yml's `e2e-report` merges
  // into one HTML report, and names what passed only on its retry.
  reporter:
    process.env['CI'] === undefined
      ? 'list'
      : [['list'], ['github'], ['blob'], ['./e2e/flakyReporter.ts']],
});

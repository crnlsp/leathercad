import { defineConfig } from '@playwright/test';

import base from './playwright.config';
import { packagedExecutable } from './e2e/packagedApp';

/**
 * The release checks (R17): the whole E2E suite, the packaged smoke test and
 * the release checklist's scripted checks (`e2e/release-checks/`), against the
 * packaged app rather than the development build. `launchApp` starts the
 * binary `LEATHERCAD_E2E_EXECUTABLE` names — `pnpm package:e2e`'s unpacked
 * app unless the environment names another, such as an installed one.
 *
 * `pnpm test:release` packages and runs it; `release-checks.yml` runs it on
 * Linux, Windows and macOS. What it cannot prove — paper, a printer, a person
 * reading the screen — stays the release checklist's, by hand.
 */
process.env['LEATHERCAD_E2E_EXECUTABLE'] ??= packagedExecutable();

export default defineConfig({
  ...base,
  // The pixel diffs belong to their pinned container, and the README's
  // pictures are taken on demand; everything else runs.
  testIgnore: ['**/visual/**', '**/media/**'],
  // Off Linux the packaged app's one folder is linked to each test's profile;
  // the last link goes when the run ends (e2e/packagedApp.ts).
  globalSetup: [...[base.globalSetup ?? []].flat(), './e2e/packagedApp.ts'],
  // Packaged launches are slower to start than the development build's.
  timeout: 90_000,
  // One at a time: off Linux the packaged app has one folder whoever starts it,
  // and this is a release's record, where minutes matter less than one reading.
  fullyParallel: false,
  workers: 1,
});

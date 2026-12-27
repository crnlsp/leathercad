import { defineConfig, mergeConfig } from 'vitest/config';

import base from './vitest.config.js';

// The three packages whose thresholds below are enforced, and only they, run
// instrumented (`pnpm test:coverage`). Every other package's tests run plain
// (`pnpm test:unit`): instrumented, they took twice as long to measure nothing
// a threshold reads. So each of the three is covered by its own tests, not by
// a feature elsewhere that happened to pass through it.
//
// A config of its own, not `--project` on the shared one: with a project
// filter Vitest matches `include` against each package's folder instead of the
// root's, finds no file, and 0 of 0 lines passes every threshold.
export default mergeConfig(
  { ...base, test: { ...base.test, projects: [] } },
  defineConfig({
    test: {
      projects: ['packages/core', 'packages/geometry', 'packages/domain'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html'],
        // Thresholds are enforced only where correctness is invisible to the eye.
        // docs/testing.md §7 explains why UI packages are deliberately excluded.
        include: ['packages/core/src/**', 'packages/geometry/src/**', 'packages/domain/src/**'],
        // Test support that lives in src/ beside what it serves, and is run only
        // by the performance step the coverage run leaves out (Q6). Counting it
        // reported a file of fixtures as 0 % covered production code.
        // Benchmarks likewise: `pnpm bench` runs them, and the coverage run does not.
        exclude: ['packages/domain/src/workloads.ts', '**/*.bench.ts'],
        thresholds: {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
      },
    },
  }),
);

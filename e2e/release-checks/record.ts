import { test } from '@playwright/test';

/**
 * A fact the run found, for the R17 record: on the test in the HTML report,
 * and in the log, where a CI run's reader finds it without the artifact.
 */
export function record(type: string, description: string): void {
  test.info().annotations.push({ type, description });
  process.stdout.write(`[${type}] ${description}\n`);
}

import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

import type { Reporter, Suite } from '@playwright/test/reporter';

/**
 * Names every test that failed and then passed on its retry. CI retries once,
 * so without this a flaky test sits in a green run and nobody hears of it. It
 * does not fail the run: it warns on the pull request and in the job summary.
 */
export default class FlakyReporter implements Reporter {
  private suite: Suite | undefined;

  onBegin(_config: unknown, suite: Suite): void {
    this.suite = suite;
  }

  onEnd(): void {
    const flaky = (this.suite?.allTests() ?? []).filter((test) => test.outcome() === 'flaky');
    if (flaky.length === 0) return;
    const lines = flaky.map(({ location, title }) => {
      const file = relative(process.cwd(), location.file);
      // A line end would end the command, and `%` is its escape.
      const said = title.replaceAll('%', '%25').replaceAll('\n', '%0A');
      process.stdout.write(
        `::warning file=${file},line=${location.line},title=Flaky test::Passed only on its retry: ${said}\n`,
      );
      return `- \`${file}:${location.line}\` ${title}`;
    });
    const summary = process.env['GITHUB_STEP_SUMMARY'];
    if (summary !== undefined) {
      appendFileSync(summary, `### Passed only on a retry\n\n${lines.join('\n')}\n`);
    }
  }

  printsToStdio(): boolean {
    return false;
  }
}

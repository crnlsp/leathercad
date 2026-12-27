# The test suite: faster, without the overlap

**Status:** Approved, in progress
**Date:** 2026-12-27

## Why

A pull request waited 9–11 minutes, nearly all of it for tests. The maintainer asked for a purge: no
duplication, and an architecture that scales and catches issues.

What was measured on 2026-12-27, before anything changed:

| | |
|---|---|
| E2E | 715 tests, 26 minutes of them, one app at a time on four four-core runners; the slowest shard 8.3 min |
| Unit | 6,261 tests, 230 s of them; 5.3 min on CI, instrumenting every package though three have a threshold |
| Flaky | 1 test in 343 green E2E jobs, already fixed (#488) |
| Nightly | 30 of 60 runs failed: mostly Windows and macOS behaviour, and new counterexamples from random seeds |
| Copied text | 1.9 % of test lines; the repetition is in helpers (`project` in 22 files, `harness` in 18) |

So the suite was slow and repetitive, not unreliable. The work removes waiting and overlap and
leaves what catches invisible mistakes alone.

## Approaches

1. **Speed, then a purge that proves each deletion** — chosen. Fewer tests go than "purge" suggests,
   and no bug that is caught today gets through.
2. **Cut E2E to a few dozen journeys.** Fastest, but the unit tests do not cover what the E2E tests
   say about focus, layout, files and windows.
3. **Speed alone.** Leaves the overlap to grow back.

## Four pull requests

1. **Speed.** Three apps at once, each on a virtual screen of its own; shards of tests, not files;
   coverage only where a threshold reads it; a test that passed only on its retry is named.
2. **Languages.** Behaviour is tested once. Every language keeps its words, its layout and its
   accessible names.
3. **Purge.** `shell.spec.ts` split by feature. **A test is deleted only when the code it covers was
   broken on purpose and another test failed for it.** The pull request lists each deletion beside
   the test that replaces it.
4. **Shared setup.** One set of builders a package, `e2e/` typechecked, and the rules in
   `docs/testing.md` and `.claude/rules/tests.md`.

## Not touched

The geometry properties, the 1:1 print tests, the format fixtures and migrations, the lost-work and
recovery tests, and any threshold, budget or tolerance.

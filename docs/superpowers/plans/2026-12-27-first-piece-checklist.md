# First-piece checklist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A five-step checklist that takes a new maker to a printed first piece, and asks about it the next day.

**Architecture:** Progress is one preference, `firstPiece`, seeded on a true first run by the main process. A pure module, `firstPiece.ts`, decides every transition and what each step can offer; the start screen, a status-bar chip and a line over the board render it.

**Tech Stack:** TypeScript, React, Vitest, Playwright on Electron.

**Spec:** [`2026-12-27-first-piece-checklist-design.md`](../specs/2026-12-27-first-piece-checklist-design.md)

## Global Constraints

- Every word is in `apps/desktop/src/locales/en.json`, through `t()`; only English is updated.
- Nothing reaches a `.lcp`. The preferences file's version stays 2.
- Styling uses the theme's tokens only.
- A clock is passed in: the pure module never reads the date.
- Work lands on `develop`. No new dependency.

## Review Focus

- A preferences file from an earlier version: no checklist appears.
- A damaged `firstPiece` value: hidden, and the rest of the file kept.
- *Save as* or a rename moves the piece's file: the checklist follows it.
- The piece's file is gone from the recent list: the list is not stuck.
- The clock is set back after step 3: the question is not asked early, and nothing breaks.

---

### Task 1: The preference

**Files:** modify `packages/platform/src/host.ts`, `packages/platform/src/index.ts`,
`apps/desktop/src/main/preferences.ts`, `docs/file-format.md` §6; test `apps/desktop/src/main/preferences.test.ts`

**Produces:** `interface FirstPiece { shown: boolean; done: number; path: string | null; askAfter: string | null }`
(all `readonly`), `FIRST_PIECE_STEPS = 5`, `Preferences.firstPiece: FirstPiece`. The default is hidden, with nothing done.

- [ ] Failing tests: absent or malformed reads as the default; a whole value round-trips; `done` outside 0–5 or not an integer, a path that is not an absolute `.lcp`, and a day that is not `YYYY-MM-DD` are refused; `seedFirstRun` leaves `shown: true` for any language; a file already there is not seeded.
- [ ] Run `pnpm vitest run apps/desktop/src/main/preferences.test.ts`: they fail.
- [ ] Implement `readFirstPiece(value: unknown): FirstPiece | undefined`, used by `fromRecord` and `validChanges`; seed in `PreferencesStore.seedFirstRun`.
- [ ] Run again: pass. Commit.

### Task 2: The rules

**Files:** create `apps/desktop/src/renderer/src/firstPiece.ts` and `firstPiece.test.ts`

**Produces:**
- `localDay(date: Date): string`
- `picked(at)`, `changed(at, path)`, `measured(at, today, path)`, `postponed(at, today)`, `sampled(at)`, `kept(at)`: `FirstPiece → FirstPiece`, each returning `at` itself when the step does not apply
- `moved(at, from, to)`: follows the file
- `broughtBack(at)`: shown; from the start when finished
- `isFinished(at)`, `pieceAt(at, { active, known }): 'here' | 'elsewhere' | 'none'`
- `lineFor(at, active, today): 'ask' | 'finished' | null`

- [ ] Failing tests for each rule, and a property test: over any sequence of events, `done` never falls and never passes 5, and `ask` is only ever given on a later day than `askAfter`.
- [ ] Implement, run, commit.

### Task 3: The window

**Files:** create `FirstPieceCard.tsx` (the list, the chip, the line) and `useFirstPiece.ts`; modify `App.tsx`,
`StartScreen.tsx`, `HelpButton.tsx`, `menus.ts`, `styles.css`, `en.json`; test `menus.test.ts`

- [ ] Failing test: Help lists *First piece checklist* after *Getting started*.
- [ ] Build the three views over Task 2's functions and wire the events: a template used, a changed project saved, a file moved, a template kept.
- [ ] Typecheck, lint and unit tests pass. Commit.

### Task 4: The journey

**Files:** create `e2e/first-piece.spec.ts`; modify `docs/getting-started.md`, `docs/roadmap.md`

- [ ] E2E: a first run shows the list; template, change and save tick 1 and 2; *Yes* ticks 3; restarted with `askAfter` a day back, the line asks; *It fits* and a saved template finish it. A used profile shows nothing. ✕ survives a restart, and Help brings it back. Axe finds nothing.
- [ ] Look at screenshots of each state.
- [ ] `pnpm check` and `pnpm test:e2e`. Commit, push, draft pull request into `develop`.

# LeatherCAD

Desktop application for designing leathercraft patterns that print at exact 1:1 scale.
Electron + TypeScript, for Linux, Windows and macOS, Apache-2.0.

**The product promise: a line drawn as 100 mm measures 100 mm on paper.** Every rule below exists to
protect that.

## Invariants

Violating any of these is a bug, even if tests pass.

1. **Millimetres are the source of truth.** Pixels exist only inside `packages/render` and
   `packages/editor/src/viewport.ts`. Nothing else converts between them.
2. **Y is up.** The screen flip is defined in exactly one place — `worldToScreen` in
   `render/src/view.ts` — and applied by the two screen backends, `render/src/canvas2d/*` and
   `render/src/svg/*`, which never derive a flip of their own. `export/src/svg/*` has its own,
   because a file has no viewport, and so does `packages/import`, reading one (ADR 0023). PDF and
   DXF are Y-up already and need no flip.
3. **`packages/geometry` is pure.** No DOM, no canvas, no colour, no file formats, no state, no
   randomness, no clock. It may import only `packages/core`.
4. **Derived geometry is never persisted.** Files store parameters; evaluation recomputes paths and
   stitch holes on load. See `docs/file-format.md` §3.3.
5. **Only commands mutate the document.** Tools dispatch; React components read. No component and no
   tool writes to the document store directly.
6. **Never print through the webview.** No `window.print()`, no CSS `@page`. PDFs are generated as
   vector content by `packages/export/src/pdf`. See `docs/printing.md` §2.
7. **No float equality.** Use `approxEq` and the epsilons from `packages/core/src/epsilon.ts`. Never
   define a local epsilon.
8. **Quantise user input** to 1e-4 mm via `quantise()` before storing it.
9. **A shipped format migration is immutable.** Never edit one, never delete one.
10. **Geometry and domain functions need property tests**, not only examples. See `docs/testing.md`
    §3.

## Commands

```bash
pnpm dev              # run the app (electron-vite, with HMR)
pnpm check            # typecheck + lint + format:check + depcruise + knip + test:tools + test:coverage + test:unit + test:perf — before a slice is done
pnpm test             # unit + property + export + SVG snapshot + format fixtures
pnpm test locales     # structural integrity: keys, placeholders, plural forms (ADR 0018)
pnpm test:unit        # every package but core, geometry and domain, which test:coverage runs with their thresholds
pnpm test:smart       # the Smart Features scenarios alone: whole diagnostic lists for real designs (docs/smart-features.md)
pnpm locales:report   # informational logical-message coverage; missing translations never fail CI
pnpm test:e2e         # builds, then Playwright drives the real Electron app (incl. the axe scan); up to three at once on Linux, each on a hidden Xvfb; LEATHERCAD_E2E_HEADED=1 to watch
pnpm hidden-screen <cmd>  # Linux: runs a command that launches the app on a hidden Xvfb screen, at low priority (needs Xvfb)
pnpm test:visual      # pixel diffs in the pinned Playwright container; needs `pnpm build` and Docker
pnpm test:packaged    # packages the app, then smoke-tests the packaged binary
pnpm test:release     # packages the app, then the whole E2E suite and the release checklist's scripted checks against it (R17)
pnpm docs:media       # retakes the README's screenshots and demo from the real app, in the pinned Playwright container (needs Docker)
pnpm package          # this platform's installer, in apps/desktop/release/: AppImage, NSIS .exe, or dmg (ADR 0014)
pnpm build
pnpm typecheck        # tsc --build
pnpm lint
pnpm format           # prettier; markdown is deliberately excluded
pnpm depcruise        # layering violations — must pass
pnpm knip             # unused files, exports and dependencies; exceptions live in knip.jsonc
pnpm bench            # benchmarks; bench:compare against the committed baseline, bench:baseline to rewrite it
pnpm test:mutation:geometry   # Stryker, slow — also test:mutation:domain (ADR 0016)
pnpm fonts:generate   # re-extract glyph outlines from assets/fonts/ (ADR 0011); output is committed
pnpm icons:generate   # render apps/desktop/build/icon.svg to .png/.ico/.icns (needs rsvg-convert, magick); output is committed
```

`pnpm test:visual --update-snapshots` rewrites the pixel references. Look at every changed image
before committing it. A baseline from `pnpm bench:baseline` only compares on the machine that
recorded it.

**Never open the app on the maintainer's screen from a script.** On Linux `pnpm test:e2e`,
`pnpm test:packaged` and `pnpm test:release` hide their own windows. Anything else that launches Electron — a scratch
screenshot script, a `tools/perf-*.mjs` run outside its container — runs as
`pnpm hidden-screen node <script>`: plain `xvfb-run` is not enough on a Wayland session, where
Electron ignores `DISPLAY`. Under it `page.screenshot()` works. Never press *Print* in
such a script: the preview lists real printers. Only `pnpm dev` is for watching.

Two long-lived branches: **`main` is production** — what is released — and **`develop` is
development**. Work lands on `develop`; `develop` reaches `main` through a pull request only when
every item under the roadmap's next release is ✅ — a release is its whole section, and the
*Release gate* check refuses anything else but a `hotfix/` branch of `fix` commits cut from
`main`, for a patch that cannot wait (`CONTRIBUTING.md` § Changelog and releases). Never push to `main` directly: `pnpm install` installs a `pre-push` hook that
refuses it and runs `pnpm check` on every push. Pull requests into `develop` are squash-merged, and
their title is a Conventional Commit: it becomes the changelog line. See `CONTRIBUTING.md`.

**pnpm and Node are pinned**: `packageManager` in `package.json`, and `.node-version`. CI reads
both. Any installed pnpm switches itself to the pinned version; how to get one is in
`CONTRIBUTING.md` § Set up. On the maintainer's machine pnpm may not be on PATH: a bootstrap copy
lives at `~/.local/share/pnpm-bootstrap/node_modules/.bin`, and commands need
`export PATH="$HOME/.local/share/pnpm-bootstrap/node_modules/.bin:$PATH"` first. pnpm
re-invokes itself from PATH before running scripts, so a bare path to the binary is not enough.

A dependency version forced for a vulnerability goes in `pnpm-workspace.yaml` `overrides`, and a
fix to third-party code in `patches/`. Each gets the advisory or upstream issue, and is removed when
upstream catches up.

## Layout

Dependencies point downward only; `pnpm depcruise` enforces it.

```
core       ids, Result, epsilons, quantise
platform   PlatformHost — the OS boundary (files, dialogs, printing)          → core
geometry   PURE mm maths: Vec2, Segment, Path, offset, intersect, distribute   → core
typography PURE text: vendored glyph outlines, layout in mm                    → core, geometry
domain     Part, Feature, derivation graph, stitching, validation              → geometry, typography
document   Document, Command, undo/redo, selection                            → domain
persist    .lcp container, zod schemas, migrations                            → domain
render     DisplayList, canvas2d + svg backends                               → domain, typography
editor     Viewport, tools, snapping, hit-testing, guides                     → render, document
export     ExportScene, the sheet plan, pdf, svg and dxf writers              → domain, render, typography
apps/desktop  Electron main/preload/renderer, React panels — the ONLY package importing Electron,
              and the only one with words: src/locales/*.json, one catalogue per language;
              the languages offered are SUPPORTED_LANGUAGES in src/shared/i18n.ts, not the files
```

`print`, `ui` and `cli` are reserved in `.dependency-cruiser.cjs` but not created: pagination and
tiling live in `export`, and the React UI in `apps/desktop/src/renderer`.
`import` (→ core, geometry, domain) converts a plain SVG tree to millimetre paths, headlessly,
with no XML dependency, and sorts them into pieces by role (9.20a–b, ADR 0023); the renderer parses
and previews; the bytes are bounded, decoded and their entities checked before parsing (9.20c).

No package below them imports `ui`, `editor` or `apps/desktop`. `export` and `print` run headless.

`tests/smart-features` is a workspace of tests, not a layer: projects built with `document`'s
commands, saved through `persist`, and checked against `domain`'s whole diagnostic list
(`docs/smart-features.md` §6). Nothing imports it but R16's E2E journeys, which hold the app's
saved projects to its diagnostic-list matcher (`e2e/journeys.ts`).

## Conventions

- Tests are co-located: `src/foo.ts` beside `src/foo.test.ts`.
- Cross-package imports go through a package's `index.ts`, never into its internals.
- No Clipper binding, anywhere. Both were tried and rejected; robust offsetting is ours to write
  when something needs it. See ADR 0008.
- Ids are ULIDs from `core/id.ts` with an injectable entropy source. Never `Math.random()` directly.
- Nothing in a serialisation path calls `Date.now()` — take a clock as a parameter.
- Fonts are vendored in `assets/fonts/`. Never use a system font: it breaks PDF output and snapshot
  determinism. Nothing parses a font at run time — `packages/typography` ships glyph outlines
  extracted at development time, and exports fill those outlines rather than embedding a font.
- Stroke widths are **screen-constant** on canvas — in **CSS pixels**, which the screen backends
  multiply by the display's ratio once; zoom is `cssPxPerMm` — and **true millimetres** in export.
  **Dash rhythms are true millimetres in both**, from one role table in `packages/render/src/theme/`,
  drawn on screen at their real size or solid, never stretched. Colours, type and metric tokens
  live there too; `styles.css` defines none of its own, and an audit test holds it to that.
- **A length on screen goes through the translator**, which knows the maker's unit (9.32):
  `t(key, { width: reading(mm) })` or `i18n.length(…)`, from `apps/desktop/src/shared/lengths.ts`.
  Never write "mm" after a number there, or in a message, unless it quotes paper. Below the app the
  unit is a parameter. `formatMm` is for what prints.
- Every new dependency needs an ADR in `docs/adr/`.
- **Every word on screen is in `apps/desktop/src/locales/en.json`**, reached through `t()` from
  `useI18n()` (renderer) or the main process's translator. Keys are typed. A plural is one key per
  CLDR form (`_one`, `_other`, …) with `{{count}}`; a number, list or date goes through `Intl`.
  Stable ids — problem codes, tool ids, feature kinds, undo actions — are never translated; they
  pick the words. `untranslated.test.ts` fails on words written into JSX. A key is never written
  into a sentence: it is a `{{placeholder}}` or a tooltip's `keys`, read from the keymap
  (`renderer/src/keymap.ts`), so it follows the layout and the platform. A translation file is
  not a supported language: only an entry in `SUPPORTED_LANGUAGES`, added after review, makes it
  one, and until then only `pnpm dev` shows it, as a preview. English is the single source of
  truth: feature PRs need only update English. Registered languages may omit whole messages and
  fall back to English; coverage never blocks development or releases. Partial plural families and
  other structural errors still fail. See ADR 0018 and `docs/localization.md`.

## Terminology

Use `docs/glossary.md`. Two that are routinely confused:

- **Pitch** — the nominal centre-to-centre spacing of a pricking iron (3.85 mm).
- **Spacing** — the *achieved* distance after distributing holes along a path, usually slightly
  different from pitch.

## Working here

Work proceeds in **vertical slices** from `docs/roadmap.md`. Each slice ends with the app running,
tests green, and something demonstrable. Do not build across layers without a working result.

For geometry and domain work, **write the tests first** — the test is the specification, and
plausible-but-wrong geometry is this project's characteristic failure mode.

**Where a plugin's skill asks for a different process, this one holds**, superpowers included:

- State the plan and build. The pull request is where the maintainer approves; stop for approval
  first only when a decision is still open, or the work is structural and has no design yet.
- Tests come first in `core`, `geometry` and `domain`, for a command, and for a bug anywhere.
  Elsewhere, code written before its test gets the test; it is not deleted and written again.
- A `pnpm check` result stands until the next edit. Quote it; do not run it again to repeat a claim.

Before starting a slice, read `docs/roadmap.md` and whichever of these applies:

| Working on | Read |
|---|---|
| `packages/geometry` | `docs/geometry.md`, especially §12 (definition of done) |
| `packages/domain` | `docs/domain-model.md`, `docs/glossary.md` |
| `packages/persist` | `docs/file-format.md` |
| `packages/export` | `docs/printing.md` |
| Anything structural | `docs/architecture.md` |
| Phase 4's model (derivations, deletion, validation) | `docs/superpowers/specs/2026-09-15-phase-4-reconciliation-design.md`, ADRs 0009–0013, `docs/domain-model.md` §8 |
| Changing what UI Foundations built, F.0–F.7 | `docs/history/roadmap-to-1.0.md` § *Checkpoint — the UI/UX audit*, and the four specs it links |
| The paper workflow and the window's bars (F.8, 7.4a–7.4d) | `docs/superpowers/specs/2026-09-24-sheets-workflow-design.md`; Design and Sheets stay separate views |
| Changing what the main screen built, MS.1–MS.7 (1.7): its three rows, Print's ready state, Draw as groups | `docs/superpowers/plans/2026-11-23-main-screen.md` and the spec it links |
| Changing what the UI refinement built, U.1–U.20 (1.5) | `docs/superpowers/plans/2026-10-08-ui-refinement.md` — the slice's section says why it is as it is — and the requirements and mockups it links |
| Changing what 1.7 built — 3.13–3.20, 8.8b, 9.6, 9.7, 9.12–9.20, 9.26, Q34, Q41–Q49, U.21–U.26, R11–R18, PERF-018 | `docs/superpowers/plans/2026-11-03-release-1.7.md` and the four specs it links |
| How Properties or *Draw as* looks, or a field, reading or action added to them | `docs/superpowers/specs/2026-12-27-properties-panel-design.md` |
| Changing what 1.8 built — U.27–U.35, Q51–Q53, 9.1a–c, 9.21, 9.22, 9.31–9.33, R19 | `docs/superpowers/plans/2026-12-09-release-1.8.md` and the audits it links |
| Tests | `docs/testing.md` |
| A design rule, a seam or pocket check, a requirement, or how they are shown | `docs/smart-features.md` — a new rule needs its row in the applicability matrix (§4; how, in §6) |
| Interface text, languages, Settings → Language | `docs/adr/0018-interface-language.md` |
| Commits, pull requests, releases | `CONTRIBUTING.md` |

Run `/geo-check` and `/arch-check` before considering a slice done. If a change invalidates
something in this file or in `docs/`, update it in the same commit.

## Do not

- Do not add a coordinate in pixels to any model type.
- Do not put a sentence for the interface in any package below `apps/desktop`. Report facts — a
  problem code, a `HistoryLabel`, a status — and word them in the app (ADR 0018).
- Do not let the interface's language reach a `.lcp`, or anything `persist` writes.
- Do not store computed paths, hole positions, lengths, or bounding boxes in the file.
- Do not scale content to fit a page. Add a page instead.
- Do not use `window.print()` or any browser print path.
- Do not put the document into Zustand, Redux, or React state. It has its own store.
- Do not put viewport, selection, or tool state into the persisted document.
- Do not write geometry code without a property test.
- Do not edit a shipped migration.
- Do not add a Clipper binding. `pnpm depcruise` refuses one.
- Do not claim print accuracy is verified without a physical measurement recorded in
  `docs/print-verification-log.md`.
- Do not put private data in anything that leaves the machine — commits, pull requests, comments,
  docs, fixtures, screenshots. That means no `claude.ai/code/session_…` links, email addresses,
  home-directory paths, hostnames, or tokens.
- Do not credit an AI tool as a co-author. A commit or pull request it helped with ends with an
  `Assisted-by: <tool>` trailer — `Assisted-by: Claude Code`, `Assisted-by: Codex` — never a
  `Co-Authored-By`, whatever the tool adds by default. Claude Code writes its trailer from
  `attribution` in `.claude/settings.json`. See `CONTRIBUTING.md` § Commits and pull requests.

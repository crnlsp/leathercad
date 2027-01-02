# Contributing to LeatherCAD

Thank you for helping. This page is how work gets done here: setting up, the shape of a change,
how commits become the changelog, and how a release happens. The rules that protect the product —
a line drawn as 100 mm measures 100 mm on paper — are in [`CLAUDE.md`](CLAUDE.md), and they apply
to every change, whoever or whatever writes it.

- **A bug or an idea?** [Open an issue](https://github.com/crnlsp/leathercad/issues/new/choose).
- **A security problem?** Never in a public issue: see [`SECURITY.md`](SECURITY.md).
- **What is planned?** [`docs/roadmap.md`](docs/roadmap.md).

## Set up

You need **Node 24** and **pnpm 12**. The exact versions are pinned in `.node-version` and in
`package.json`'s `packageManager`; any installed pnpm switches itself to the pinned one, and CI reads
the same pins. pnpm is not bundled with Node: run `corepack enable pnpm` where your Node ships
corepack, as the installers from nodejs.org do, or install it with your package manager
(`sudo pacman -S pnpm` on Arch, whose Node has no corepack).

```bash
pnpm install        # also installs the pre-push hook
pnpm dev            # runs the app, with hot reload
```

LeatherCAD runs once per configuration directory (8.11): with an installed LeatherCAD open, `pnpm
dev` hands its command line to that one and ends. Quit it first, or give the development build a
directory of its own — on Linux, `XDG_CONFIG_HOME=/tmp/lc-dev pnpm dev`.

| Command | What it does |
|---|---|
| `pnpm check` | Typecheck, lint, format, layering, dead code, the CI scripts' tests, tests with coverage, performance ceilings, in a minute or two. **Run it before every push** — the pre-push hook does |
| `pnpm test` | Unit, property, golden, export and snapshot tests. The print checks among them need poppler (`poppler-utils` in most Linux distributions, `poppler` in Homebrew, pacman and Chocolatey); without it they skip, which CI does not allow |
| `pnpm test:smart` | The Smart Features scenarios alone, in a few seconds: realistic designs, each checked against its whole diagnostic list ([`docs/smart-features.md`](docs/smart-features.md)) |
| `pnpm test:e2e` | Builds, then Playwright drives the real Electron app (with an accessibility scan). On Linux its windows open on a hidden Xvfb screen, at low CPU priority — see [Running E2E on Linux](#running-e2e-on-linux) |
| `pnpm test:visual` | Pixel diffs in the pinned Playwright container. Needs Docker and `pnpm build` |
| `pnpm test:packaged` | Packages the app, then smoke-tests the packaged binary |
| `pnpm test:release` | Packages the app, then runs the whole E2E suite and the release checklist's scripted checks (`e2e/release-checks/`) against the packaged binary. For a release candidate; `release-checks.yml` runs it on Linux, Windows and macOS |
| `pnpm package` | This platform's installer, in `apps/desktop/release/` |
| `pnpm docs:media` | Retakes the README's screenshots and demo from the real app, in the pinned Playwright container, which it gives poppler, ffmpeg, gifsicle and pngquant for the run (needs Docker and the network) |
| `pnpm bench` | Benchmarks; `bench:compare` against the committed baseline |

The layering in [`docs/architecture.md`](docs/architecture.md) §2 is enforced by `pnpm depcruise`: a
violation fails the build, deliberately.

Nothing reads a `.env` file, and no part of development needs a secret: the app's one request is
its update check, which no test sends to GitHub, and CI's only credential is the token GitHub gives each run. A few variables change how the tests
run:

| Variable | What it does |
|---|---|
| `CI` | Property tests run 300 cases from a fixed seed, not 100 from a random one, and Playwright retries a failed test once. Set `CI=1` to reproduce a CI failure |
| `LEATHERCAD_REQUIRE_POPPLER=1` | A missing poppler fails the print checks instead of skipping them. CI sets it |
| `LEATHERCAD_FC_RUNS`, `LEATHERCAD_FC_SEED` | The run count and seed of every property test that does not set its own. A nightly failure's issue gives both |
| `UPDATE_FIXTURES=1` | Rewrites a committed fixture from the code that builds it: the current format version's, the sample project, the print test. Read the diff before committing it |
| `LEATHERCAD_TEST_TIMEOUT` | Every test's timeout, in milliseconds. Mutation testing sets it ([`docs/testing.md`](docs/testing.md) §3.4) |
| `LEATHERCAD_RECOVERY_INTERVAL_MS` | How often the app writes a crash-recovery copy. The E2E tests shorten it |
| `LEATHERCAD_E2E_HEADED=1` | On Linux, the E2E windows open on your own screen instead of a hidden Xvfb one, at normal priority. Playwright's `PWDEBUG` does the same |
| `LEATHERCAD_RELEASES_URL` | Where the update check asks for the latest release, in place of GitHub ([ADR 0020](docs/adr/0020-update-discovery.md)). The Playwright configs point it at a port nothing listens on |

The scripts set the rest themselves: `LEATHERCAD_BENCH`, `LEATHERCAD_PACKAGE_FOR_E2E` and
`LEATHERCAD_IN_CONTAINER`.

### Running E2E on Linux

`pnpm test:e2e` and `pnpm test:packaged` never show a window on Linux, so the suite can run
while you work: `e2e/virtualScreen.ts`, the configs' global setup, starts an Xvfb screen of its
own (2560 x 1600, 24-bit, larger than any window a test asks for), points the run at it in
place of your X11 or Wayland session, and lowers the run's priority to niceness 10. It needs Xvfb: `xorg-server-xvfb` on Arch, `xvfb` on Debian and
Ubuntu, `xorg-x11-server-Xvfb` on Fedora. Windows and macOS have no such screen and show their
windows as before, one at a time. Off screen, up to three apps run at once, each on a virtual screen
of its own.

To watch a test, or step through it:

```bash
LEATHERCAD_E2E_HEADED=1 pnpm exec playwright test e2e/keys.spec.ts
```

```bash
PWDEBUG=1 pnpm exec playwright test e2e/keys.spec.ts
```

- *Xvfb could not start (spawn Xvfb ENOENT)*: it is not installed. Install it, or run headed.
- *Xvfb exited before it was ready*: its own message follows. A stale lock in `/tmp/.X*-lock` from
  a killed server is harmless; Xvfb picks the next free display.
- *A window still appears*: the run is headed — check `LEATHERCAD_E2E_HEADED` and `PWDEBUG` — or
  it is a script that launches the app itself, such as a `tools/perf-*.mjs` run outside its
  container. Run it as `pnpm hidden-screen node <script>`, which drops the Wayland session so
  Electron cannot open there; plain `xvfb-run` is not enough under Wayland.
- *A test passes headed and fails hidden*: it should not; Linux CI runs it under Xvfb too. Look at
  its trace (`--trace on`) rather than running it headed to get green.

**Translating?** You need none of the rest of this page beyond setting up: the
[translation guide](docs/localization.md) is the whole path, and
`pnpm test locales` checks your file’s structural integrity; `pnpm locales:report` reports coverage.
A translation is offered in the app only once a maintainer
has reviewed it and added it to `SUPPORTED_LANGUAGES`; until then `pnpm dev` shows it as a
preview. **Adding words to the interface?** They go in
`apps/desktop/src/locales/en.json` and reach the screen through `t()` — never in the component, and
never in a package below the app ([ADR 0018](docs/adr/0018-interface-language.md)).
English is the single source of truth: feature PRs only need to update English. Other catalogues
may be incomplete and fall back to English; updating them in the same PR is optional. Translation
PRs can arrive separately. Missing messages and coverage never block development or releases;
invalid JSON, unknown keys, placeholder mismatches and partial plural families still fail checks.
Native-speaker corrections are welcome. The [translation guide](docs/localization.md) gives the
terminology and the side-by-side review command.

## Branches

- **`main` is production.** What is on it is what is released. Nothing is pushed to it directly;
  it changes only through a pull request, and only for a release: from `develop`, or from a
  `hotfix/` branch for a fix that cannot wait (*Changelog and releases*). The *Release gate* check
  refuses a pull request into `main` from any other branch.
- **`develop` is development.** Work lands here, through pull requests from short-lived branches.

Both are protected by a ruleset each: no deletion, no force push, pull requests only, and two
required checks — CI's *Ready to merge*, which waits for every CI job the change runs
([`docs/testing.md`](docs/testing.md) §9), and *Conventional title* on
`develop` or *Release gate* on `main`. Without a ruleset, GitHub's *Automatically delete head
branches* deletes `develop` the moment a release merges — which is how it was lost twice
(roadmap R2).

```bash
git switch develop && git pull
git switch -c fix/stitch-spacing-rounding
# … commit …
git push -u origin HEAD                 # the pre-push hook runs pnpm check
gh pr create --base develop             # fill in the template it offers; --fill skips it
```

The `pre-push` hook refuses a push to `main` and runs `pnpm check` on every other push.
`--no-verify` gets past it; please don't.

**Dependabot** opens a pull request a week into `develop` for npm and another for GitHub Actions,
each holding the minor and patch updates that are at least seven days old. Once every required
check is green it merges itself
([`dependabot-auto-merge.yml`](.github/workflows/dependabot-auto-merge.yml)); if the ruleset asks
for an approval first, it waits for one. A major update arrives as a pull request of its own and
waits for you to decide, as do the release-please pull request and every pull request from a
person. So does an update whose size Dependabot's commit does not tell.

**A security update** merges itself the same way, minor or patch, when it comes into `develop`. GitHub
opens those against the repository's default branch, whatever `dependabot.yml` says
([options reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference)).
While that is `main`, the *Release gate* refuses them: bring the fix into `develop` in a pull request
of its own, and close Dependabot's.

To hold a Dependabot pull request back — before pushing to its branch, say — add the
`no-auto-merge` label and click *Disable auto-merge*: the workflow asks again after every push, and
the label is what makes it leave the pull request alone.

A pull request that touches what CI judges against — screenshots and snapshots, benchmark
baselines, the linter, test and layering configuration, workflows, hooks, rules and `tools/ci/` —
gets the label `judge-changed` and a *Verifier guard* summary listing the files, so editing the
check instead of fixing what it found never goes unseen. Expect both on Dependabot's weekly
`.github/` updates; a read-only token (Dependabot's, or a fork's) cannot add the label, and the
summary says so. Read the files; the label is not a verdict.

## A change is a vertical slice

Planned work is numbered in [`docs/roadmap.md`](docs/roadmap.md). A slice touches whatever layers it
needs and ends with the app running, tests green, and something a person can see. No slice leaves
the app broken, and none is "just the model now, the UI next week". Roughly 200–600 lines of
production code; bigger is two slices.

**Where does it go?** The packages and what each may import are in
[`CLAUDE.md` § Layout](CLAUDE.md#layout), and why, in [`docs/architecture.md`](docs/architecture.md)
§2: millimetre maths in `geometry`, leathercraft rules in `domain`, edits as commands in
`document`, drawing in `render`, tools in `editor`, files in `persist` and `export`, and the
window, panels and every word on screen in `apps/desktop`.

1. **Write the acceptance criteria first**, as things a person could check by using the app.
2. **Tests first** in `packages/geometry` and `packages/domain`, including property tests
   ([`docs/testing.md`](docs/testing.md)). Plausible-but-wrong geometry is this project's
   characteristic failure, and the test is the specification.
3. **Build it, then run the app** and look. Several bugs in the 1.0 record were caught only by a
   screenshot.
4. **Update the docs in the same change** when an invariant, a format or a decision moves. A new
   dependency needs an ADR in [`docs/adr/`](docs/adr/).
5. **Mark the roadmap**: tick the item, or record what the work found.

## Commits and pull requests

Commit messages and pull request titles follow
[Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<optional scope>): <what changes, for the person using it>
```

Pull requests into `develop` are **squash-merged**, so the pull request's **title becomes the one
line in the changelog**. Write it for a leatherworker reading release notes, not for a reviewer:
*"fix(export): a taped strap's halves line up again"*, not *"fix off-by-one in tile offset"*. A CI
check refuses a title that does not follow the format.

| Type | Use it for | In the changelog |
|---|---|---|
| `feat` | Something a maker can now do | **Features**, and a minor release |
| `fix` | Something that was wrong and is now right | **Bug Fixes**, and a patch release |
| `perf` | The same result, faster | **Performance** |
| `revert` | Undoing an earlier change | **Reverts** |
| `docs` | Documentation only | not shown |
| `test`, `refactor`, `build`, `ci`, `chore`, `style` | Everything a maker never sees | not shown |

Add `!` after the type (`feat!:`), or a `BREAKING CHANGE:` footer, for a change that breaks
something people rely on — for example, a `.lcp` file a newer version writes that an older one
refuses. Scopes are the package or area: `geometry`, `domain`, `export`, `desktop`, `persist`, …

A pull request fills in the template: what changes and why, how it was checked, and whether the
docs moved with it.

A commit or pull request made with an AI tool says so in a trailer at the end of its message:
`Assisted-by: Claude Code`, `Assisted-by: Codex`. It is never a `Co-Authored-By`, which names a
person who shares authorship. The person who commits is the author and answers for the change.
Claude Code adds its trailer itself, from `attribution` in `.claude/settings.json`; for any other
tool, write the trailer by hand and remove any co-author line it adds. Older commits carry
`Co-Authored-By` trailers from before this convention; history is not rewritten.

## When a check fails

`pnpm check` runs what CI's *Static checks* and *Tests* run, so most failures reproduce
on your own machine. The rest, and what each one wants:

| What failed | What to do |
|---|---|
| *Format check* | `pnpm format`. Markdown is left alone: it is formatted by hand |
| *Layering* | `pnpm depcruise` names the rule; its comment in `.dependency-cruiser.cjs` says why it exists. A new edge between packages is an architecture decision and needs an ADR. Sometimes the rule is what is wrong, and `/arch-check` helps tell which |
| *Dead code* | Delete what `pnpm knip` names, or list it in `knip.jsonc` with the reason it stays |
| A golden fixture (`packages/geometry/__golden__/`) | The stitch lines or holes the engine makes have moved. If that is meant, `pnpm test golden -u`, read every changed file, and say in the commit message what moved and why ([`docs/testing.md`](docs/testing.md) §11). If it is not, the diff shows the bug |
| A property test | `CI=1` reproduces CI's cases exactly. Commit the shrunk counterexample as a named regression test ([`docs/testing.md`](docs/testing.md) §3.3) |
| *Tests*, green locally | Usually poppler: CI runs the print checks that skip without it |
| *Unit tests on windows-latest* or *macos-latest* | A pull request into `develop` runs on Linux only: these run for one into `main`, and every night on `develop`, where a failure is an issue labelled `nightly-…`. To have them before a merge, start *Nightly* by hand on the branch. Usually a path or a line ending. Make the test pass on every platform; never skip it on one. A job `cancelled` as *not acquired by Runner* tested nothing: GitHub had no machine, so run it again |
| *Pixel diffs* | Look at the run's `visual-diffs` artifact. If the change is meant, `pnpm build`, then `pnpm test:visual --update-snapshots`, and look at every image before committing it |
| *Known vulnerabilities* | It runs on a pull request that changes the lockfile, what shapes it or a workflow, and fails only on an advisory `develop` does not have yet, so the pull request brought it. Every night it scans all of `develop`, where a failure is an issue labelled `nightly-vulnerabilities`; a pull request into `main` is held to the whole lockfile too. Both name the advisory. Raise the version in `pnpm-workspace.yaml`'s `overrides`, with the advisory and why, and remove the entry when the dependency catches up. Only when no fixed release exists inside the range the dependent asks for, ignore the advisory in `osv-scanner.toml` for at most 14 days, with its reason and an issue that removes it |
| *Ready to merge* | It is red because a job it waits for failed or was cancelled, and its log lists each one's result. Fix that job; a cancelled run needs only *Re-run all jobs* |
| *Verifier guard* | It fails for one reason: the pull request modifies, deletes or renames a shipped migration (`packages/persist/src/migrations/v*_to_v*.ts`). A shipped migration is immutable, so a file an earlier version saved loads as it always did. Put the change in a new migration; adding one is fine |
| *Workflow security* | zizmor or actionlint names the line: an action not pinned to a commit, an expression written into a script instead of passed through `env`, a permission wider than the job needs |
| `pnpm install` holds a version back | pnpm waits before installing very new releases (`minimumReleaseAge`). Wait, or record an exclusion in `pnpm-workspace.yaml` with why ([ADR 0004](docs/adr/0004-pnpm-workspaces.md)) |
| `pnpm install` asks about a build script | Answer in `pnpm-workspace.yaml`'s `allowBuilds`, with the reason. Allowing one is a security decision |

## Changelog and releases

[`CHANGELOG.md`](CHANGELOG.md) is written by
[release-please](https://github.com/googleapis/release-please) from the commits on `main`; nobody
edits it by hand except to correct a mistake in an entry. See
[ADR 0014](docs/adr/0014-electron-builder-and-release-please.md).

**A release is a whole section of the roadmap.** Everything under *the next release* in
[`docs/roadmap.md`](docs/roadmap.md) ships together, and nothing ships until all of it is ✅.
When an item will not make it, move it to the release after, or to *Later*, in a pull request of
its own — the release waits for the roadmap, and the roadmap changes on purpose, never because a
release happened. A fix that cannot wait is a hotfix, below. The *Release gate* check holds this on every pull request into `main`; run
`tools/release-gate.sh` to see what the next release still waits for. It also refuses a section
whose version has already shipped, since every item in it is done by then: the roadmap moves on
(step 5) before anything else is released.

1. When every item under *the next release* is ✅, open a pull request from `develop` into `main`,
   and merge it with a **merge commit** (not a squash, which would flatten every change into one
   entry).
2. release-please opens or updates a *release* pull request on `main`. Its description is the
   changelog of the next version. Check it names the version the roadmap does — a section with a
   `feat` in it is the next minor — and that no entry appears twice. release-please also reads
   each `feat:` or `fix:` line inside a squash commit's body as an entry of its own, linked to
   the same commit as that pull request's entry: take those out in a commit on the release
   branch, keeping the entry that ends in the pull request's number (1.6.0's `21360c9`).
3. Merging it tags the release, as a draft. The release workflow then smoke-tests and builds the
   AppImage, the Flatpak, the `.deb`, the Windows installer and the macOS dmg — through
   `installers.yml`, as the nightly run does — attests the provenance of each that built,
   attaches them with an SBOM, and publishes the release. Releases are immutable: once published,
   one takes no file, so publishing comes last. A platform that fails does not hold the others
   back, except Linux; one GitHub had no machine for leaves the release a draft until it is built
   (*If a release goes wrong*).
4. Bring the release commit back: a pull request from `main` into `develop`, squash-merged like
   every other, titled for the changelog it will never reach — *chore(release): bring 1.3.0 back
   into develop*.
5. Start the next section: move the released items from the roadmap into its record in
   [`docs/history/`](docs/history/), name the next release, and update the roadmap's *Released* and
   *Next* line.

Before a release that changes what prints, run the manual checks in
[`docs/release-checklist.md`](docs/release-checklist.md), and record the physical measurements in
[`docs/print-verification-log.md`](docs/print-verification-log.md). Print accuracy is never claimed
without one.

**If a release goes wrong:**

- **A build fails.** The platform decides what the release does
  ([`getting-started.md`](docs/getting-started.md#supported-systems) has the levels). The run is red
  either way, and the release's notes say what happened, with a link to the failed job.
  - *Windows or macOS:* the release goes out with the files that built, and its notes get a
    **Missing in this release** line for the platform.
  - *Linux:* nothing is attached, before anything is attested, the release stays an unpublished
    draft, and the notes say so.
  - *Windows or macOS, when GitHub had no machine to build it* (the job is cancelled before its
    first step): what built is attached, and the release stays an unpublished draft. Nothing is
    known to be wrong, so it waits, which 1.8.0 did not: it went out without its dmg.

  For a draft, if the runner was at fault (none to be had, a download, a timeout), use *Re-run
  failed jobs* on the release run, within the seven days the other platforms' files are kept: it
  builds again, attaches, and publishes the draft. To release
  without the missing platform instead, publish the draft on GitHub. A published release takes no
  file, so Windows or macOS missing from one stays missing there. Whatever was at fault, release the
  fix as a patch; the failed release keeps its line.
- **A released installer is broken.** Edit the previous release on GitHub and tick *Set as the
  latest release*: the README's *Download* link follows it at once. Then release the fix, which
  becomes the latest in its turn.

**A hotfix** is a patch release from `main`, past the roadmap, for a fix that cannot wait for the
next section. That means it reaches makers — an advisory in code the installer ships (Electron,
or a dependency of a package the app bundles, like zod in `persist`), the release workflow
itself, or a bug that loses work. An advisory in a tool only development or packaging runs (`pnpm
why -r <package>` says which) waits for the next release.

1. Branch from `main`, not `develop`: `git switch -c hotfix/<name> origin/main`. Make the fix,
   with its test, as `fix` commits — a dependency bump is `fix(deps)`, not Dependabot's
   `chore(deps)`.
2. Open a pull request into `main` and merge it with a **merge commit**. The *Release gate* passes
   a `hotfix/` branch only when every commit on it is a `fix`, with no `!`, `BREAKING CHANGE` or
   `Release-As`, so release-please proposes the patch (1.5.1 after 1.5.0) and nothing from
   `develop` rides along. `HEAD_REF=hotfix/<name> tools/release-gate.sh` checks it before you push.
3. Release it, and bring it back into `develop`, as steps 2–4 above. Where `develop` already has a
   newer fix of the same lines, keep `develop`'s. Update the roadmap's *Released* line in the same
   pull request; the next section stays as it is.

## Working with Claude Code

The repository is set up for it: [`CLAUDE.md`](CLAUDE.md) holds the invariants, and
[`docs/claude-code-setup.md`](docs/claude-code-setup.md) lists the project's skills, commands and
hooks, and the engineering rules in `.claude/rules/`. Other agents reach the same instructions
through [`AGENTS.md`](AGENTS.md). One slice per session works best. Start with `/slice <number>`, and let `/geo-check` and
`/arch-check` run before calling it done.

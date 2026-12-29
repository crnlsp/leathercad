# Architecture

**Status:** Implemented in 1.0. Where the code and this document disagree, one of them is a bug:
fix it in the same change.
**Last updated:** 2026-10-17

---

## 1. Stack decision

**Electron + TypeScript + React (chrome only) + Canvas2D (drawing) + pnpm workspaces.**

### 1.1 Desktop shell: Electron over Tauri

Given the constraints (Linux first, TypeScript geometry core, print accuracy is the product):

| | Electron | Tauri v2 |
|---|---|---|
| Rendering engine | Chromium, bundled and pinned | System webview — WebKitGTK on Linux, WebView2 on Windows, WKWebView on macOS |
| Canvas performance | Consistently good; Skia | WebKitGTK is measurably slower for heavy Canvas2D and has had DMA-BUF renderer bugs on Linux that need `WEBKIT_DISABLE_DMABUF_RENDERER=1` workarounds |
| Node at runtime | Yes, in the main process | No — Rust, or a bundled sidecar |
| Bundle size | ~120–180 MB | ~10 MB |
| Memory | Higher | Lower |
| Extra toolchain | None | Rust |
| E2E testing | Playwright has first-class Electron support | Weaker, WebDriver-based |

Tauri's advantages — bundle size and memory — matter little for a CAD tool users install once and
run for hours. Electron's advantages map directly onto this project's risks:

- **One pinned rendering engine.** When the app goes cross-platform, the canvas renders identically
  everywhere because Chromium ships in the bundle. With Tauri, three webview engines is three sets
  of canvas and font-metric differences to validate against a 0.1 mm accuracy bar.
- **JavaScript on both sides** means PDF generation, ZIP handling, file I/O, and printer submission
  are ordinary npm packages, not Rust bindings. Where each runs: the PDF is written in a renderer
  Web Worker (§3); a save, a recovery copy, a kept copy and a template are made into their `.lcp`
  in another, kept for the window's life and answering in the order asked (PERF-009); opening
  still unzips, checks and migrates on the renderer's own thread; the main process does the file
  I/O and the printing.
- **Playwright drives Electron directly**, which is what makes the visual-regression and E2E layers
  in [testing.md](testing.md) cheap.

**This is a reversible decision, deliberately.** All application logic lives in platform-agnostic
packages that import nothing from Electron. The shell is reached only through a narrow
`PlatformHost` interface (§5). Swapping to Tauri later means reimplementing that interface — a few
hundred lines — not a rewrite. Record the decision as `docs/adr/0002-electron-over-tauri.md` so the
reasoning survives.

> Note on printing: the choice of shell matters *less* than it looks, because **the app never prints
> through the webview**. PDFs are generated as vector content by our own code. See
> [printing.md](printing.md) §2.

### 1.2 Geometry core: TypeScript, not Rust

Pattern-scale geometry is small: a complex bag is perhaps 40 parts, a few hundred curves, and a few
thousand stitch holes. That is three or four orders of magnitude below where JavaScript's numeric
performance becomes the limiting factor. `Float64` in V8 is IEEE-754 double, identical to Rust's
`f64`, so precision is not a reason to reach for Rust either.

What a Rust core would cost: every geometry call crosses an async IPC or WASM boundary with
serialisation. Live tool preview — recomputing an offset on every mouse move — is exactly the
workload that boundary punishes.

**If a hot spot appears later** (realistically: boolean operations on very complex nested contours,
or auto-nesting), the escape hatch is already in place: `packages/geometry` exposes pure functions
with plain-data arguments and no internal state. Any single function can be swapped for a WASM
implementation behind the identical signature, and the existing property tests become the
conformance suite for the replacement.

### 1.3 UI layer

- **React 19** for the application chrome only: toolbars, property panels, dialogs, the problems
  list, the export wizard. React is a good fit for forms and panels and a bad fit for a canvas.
- **The canvas is plain imperative TypeScript.** No React reconciliation in the draw path. React
  owns a single host `<div>`; the editor owns the `<canvas>` elements inside it.
- **Zustand for UI state only** — active tool, panel visibility, dialog state, viewport. Small,
  unopinionated, no boilerplate.
- **The document is *not* in Zustand, Redux, or any generic state library.** It has its own store
  with commands, transactions, and an undo stack (§4). This is the single most important
  state-management decision in the project; see [risks](#9-risks-this-architecture-is-designed-to-avoid).
- **Every word goes through the interface's language** ([ADR 0018](adr/0018-interface-language.md)).
  The catalogues are JSON in `apps/desktop/src/locales/`, one file per language; the runtime is
  `apps/desktop/src/shared/i18n.ts`, on `Intl`, shared by the renderer (`useI18n()`) and the main
  process (macOS's menu, its dialogs). Keys are typed from `en.json`. The languages offered are
  `SUPPORTED_LANGUAGES`, a registry the project owns, not the files: a file with no entry is a
  translation in progress, shown only by `pnpm dev`. English is authoritative: other catalogues
  may omit messages, falling back to English with English plural rules for the whole family.
  Structural validation blocks errors; informational coverage never requires feature PRs to update
  translations. Nothing below `apps/desktop`
  has words for the interface: a problem is a code and facts, an undo step a `HistoryLabel`, a
  part's print status a `PartPrintStatus`, and the app words each one. The paper's words — the PDF
  footer, part captions — are the export's, and stay English (ADR 0018).
  The Design board's captions are the app's: `buildDisplayList` takes a `caption` function and
  places what it returns (R-01). Pieces laid on one another share one stack of captions above
  the highest of them (`captionStacks`, U17), so no caption is written over another or over the
  holes beneath; paper lays pieces apart and needs none.

### 1.4 Supporting tools

| Concern | Choice | Licence | Why |
|---|---|---|---|
| Package manager | pnpm workspaces | — | Strict dependency isolation between packages, which is what enforces the layering |
| Build | Vite + electron-vite | MIT | Fast, TS-native |
| Unit tests | Vitest | MIT | Same transform pipeline as the build; fast |
| Property tests | fast-check | MIT | The core of the geometry test strategy |
| E2E / visual | Playwright | Apache-2.0 | First-class Electron support; pixel diffs with `toHaveScreenshot` in its own container image |
| Accessibility | @axe-core/playwright | MPL-2.0 | Scans the running window inside E2E ([ADR 0016](adr/0016-quality-tooling.md)) |
| Mutation testing | StrykerJS | Apache-2.0 | Checks that the geometry tests would catch a wrong answer ([ADR 0016](adr/0016-quality-tooling.md)) |
| Dead code | knip | ISC | Unused files, exports and dependencies ([ADR 0016](adr/0016-quality-tooling.md)) |
| Offsetting / booleans | Written here (analytic, 1.9) | — | No Clipper binding: both were tried and rejected ([ADR 0008](adr/0008-no-clipper-binding.md)) |
| PDF writing | pdf-lib | MIT | Direct vector PDF, full control of coordinates |
| ZIP container | fflate | MIT | Small, sync API, no native deps |
| Schema validation | zod | MIT | Runtime validation at the file-load boundary |
| Immutable updates | immer | MIT | Structural sharing for the undo stack |
| Layering enforcement | dependency-cruiser | MIT | Fails CI on an illegal import |
| Packaging | electron-builder | MIT | AppImage, NSIS and dmg, with fuses set; a Flatpak since 8.5, and `.lcp` associated on all three ([ADR 0014](adr/0014-electron-builder-and-release-please.md)) |
| Releases | release-please (Action) | Apache-2.0 | Version, changelog and tag from conventional commits ([ADR 0014](adr/0014-electron-builder-and-release-please.md)) |
| Logging | electron-log | MIT | A local log and local crash dumps, nothing uploaded ([ADR 0015](adr/0015-local-logs-and-crash-dumps.md)) |

Deliberately **not** used: Redux (wrong model for a CAD document), a CSS framework beyond a small
hand-written token set, three.js (no 3D), Storybook (high upkeep for a canvas-centric app).

**Fonts must be vendored**, not taken from the system. Text metrics affect both PDF output and
visual-regression snapshots; a system font makes both non-reproducible. How: one typeface, laid out
once in millimetres, drawn with the font on screen and as glyph outlines on paper
([ADR 0011](adr/0011-one-vendored-typeface-outlined-on-paper.md)).

## 2. Layering

Strict, one-directional dependency graph. An arrow means "may import".

```
                     ┌──────────────┐
                     │ apps/desktop │  Electron main + preload + renderer entry
                     └──────┬───────┘
                            ▼
                     ┌──────────────┐
                     │      ui      │  Reserved: the React panels, dialogs and canvas host
                     │              │  live in apps/desktop/src/renderer
                     └──────┬───────┘
                            ▼
                     ┌──────────────┐
                     │    editor    │  viewport, tools, snapping, hit-testing, guides
                     └──┬────────┬──┘
                        ▼        ▼
              ┌──────────────┐  ┌──────────────┐
              │    render    │  │   document   │  doc state, commands, undo, selection
              └──────┬───────┘  └──────┬───────┘
                     │                 ▼
                     │          ┌──────────────┐      ┌──────────┐
                     └─────────▶│    domain    │◀─────│ persist  │  .lcp, schemas, migrations
                                └──────┬───────┘      └──────────┘
                                       ▼
                                ┌──────────────┐
                                │   geometry   │  PURE. mm only. no pixels, no DOM.
                                └──────┬───────┘
                                       ▼
                                ┌──────────────┐
                                │     core     │  ids, result types, epsilons, assertions
                                └──────▲───────┘
                                       │
                                ┌──────┴───────┐
                                │   platform   │  PlatformHost — the OS boundary (§5).
                                └──────────────┘  Implemented by apps/desktop.

     typography ─depends on─▶ core, geometry   (pure: glyph outlines and layout in mm — built 4.11a)
     domain   ──depends on──▶ typography, to ask whether a string can be printed (DR5)
     render   ──depends on──▶ typography, for document text and part captions
     export   ──depends on──▶ domain, geometry, render (captions, display-list types), typography
     import   ──depends on──▶ core, geometry   (headless: a plain tree in, pieces out — ADR 0023;
                                                 domain allowed by rule 9, not used yet)
     print    ──depends on──▶ export
     ui, cli  ──depend on───▶ platform, for file and dialog access
     cli      ──depends on──▶ everything except ui/editor/desktop
```

**As built in 1.0,** `ui`, `print` and `cli` are reserved in `.dependency-cruiser.cjs` but not created.
The React panels and dialogs live in `apps/desktop/src/renderer`; pagination, tiling and the sheet
plan live in `export`; and there is no CLI yet. The rules below hold for them the day they exist.

**Import exists from 9.20a** as the mirror of `export`:
headless, above `domain` and `geometry`, reading untrusted input at a boundary as the loader does,
and with its own Y flip, as `export/svg` has. It parses nothing itself: the renderer's `DOMParser`
reads the XML and hands it a plain tree of elements and attributes, and no XML dependency is added
([ADR 0023](adr/0023-svg-parsed-by-the-platform.md), which also sets the order the file crosses
the boundary in). 9.20a converts the plain tree; 9.20b sorts it into pieces by role (`assignRoles`), and the renderer
parses (`svgTree.ts`) and previews it before one command imports it. 9.20c bounds the bytes, decodes
them strictly and checks the entities before the parser sees them (`svgText`), and tests a
hostile-file corpus against Electron's own parser (`e2e/svg-untrusted.spec.ts`).

### The rules, enforced by dependency-cruiser in CI

1. `geometry` may import only `core`. It must not reference the DOM, canvas, pixels, DPI, colour,
   or any file format.
2. `domain` may import `core`, `geometry` and `typography`. It must not know about rendering or
   interaction.
3. `document` may import `core`, `geometry`, `domain`. It must not know about tools or the viewport.
4. No package below them may import `ui`, `editor` or `apps/desktop`; only those three import one
   another.
5. `export` and `print` must not import `editor` or `ui` — so both are runnable headless, from
   tests and from the CLI.
6. No package may import Electron except `apps/desktop`.
7. `platform` may import only `core`. It declares the OS boundary; it never implements it.
8. `typography` may import only `core` and `geometry`, and parses no font at run time: its glyph data
   is generated and committed ([ADR 0011](adr/0011-one-vendored-typeface-outlined-on-paper.md)).
9. `import` may import only `core`, `geometry` and `domain`, and no Node built-in; its TypeScript
   configuration has no DOM library. It converts a plain tree and never parses XML itself
   ([ADR 0023](adr/0023-svg-parsed-by-the-platform.md)).

Not a dependency-cruiser rule, but held the same way: **no package speaks the interface's
language.** A package reports facts; `apps/desktop` words them (ADR 0018). The locale files sit in
`apps/desktop`, so no package could import them if it tried (rule 4).

Rule 6 is what keeps the Tauri escape hatch open. Rule 1 is what keeps the geometry engine testable
and correct.

## 3. One-way data flow

```
   Document (stored, parameters only)
        │  evaluate()  — resolves the reference graph, memoised
        ▼
   ResolvedDocument (concrete Paths and point sets, typed per-feature failures)
        │                          │  diagnose() = outcomes + validate() — one memoised list
        │                          ▼
        │                     Diagnostic[] ──▶ problems panel, status count, property panel,
        │                                      canvas markers — every surface reads this one
        │  buildDisplayList()  — layer-role styles; labels laid out by typography, in mm;
        │                        captions and dimension values at 12 px, placed for the camera
        ▼
   DisplayList
        │
        ├──▶ Canvas2D backend  ──▶ screen
        └──▶ SVG backend       ──▶ snapshot tests, quick export

   ResolvedDocument
        │  buildExportScene()  — document text as glyph outlines
        ▼
   ExportScene ──▶ planSheets() ──▶ SheetPlan ──┬──▶ PDF writer (with sheetInk)
                                                 ├──▶ sheet count, Parts' "Sheet 2", tape joins
                                                 └──▶ sheetsPages() ──▶ sheetsLayers(camera) ──▶ Canvas2D
                                                      (the Sheets view; a page the camera cannot see is not drawn)
```

Two properties matter here:

- **The Sheets view and the PDF share one sheet plan** (7.4a–7.4c). `planSheets` paginates once,
  the PDF writes that plan, and everything the app says about paper reads it — so the preview is
  the print. What a sheet prints besides its pieces is one description, `sheetInk`, drawn by both.
  The plan is derived and never stored, and it depends on neither the window nor where pieces sit
  on the board. The renderer keeps it, with the Sheets view's pages, for the project on screen
  alone (`renderer/src/sheets.ts`; PERF-001, PERF-010): not for every revision history holds, and
  not for a project replaced or closed.
- **The PDF is written off the window's thread** (PERF-002): a renderer Web Worker runs the same
  `exportPdf` on a clone of the plan and transfers the bytes back, and ending it cancels the write
  ([printing.md](printing.md) §6.2a). The file reaches the disk only through the main process.
- **The SVG backend renders the same `DisplayList` as the screen.** This makes SVG-string snapshots
  a valid proxy for "what does the canvas draw", which is the backbone of the rendering test
  strategy in [testing.md](testing.md) §5.

Mutation happens in exactly one direction and one place:

```
   user gesture ──▶ Tool (state machine) ──▶ Command ──▶ DocumentStore ──▶ new Document
                                                              │
                                                              └──▶ invalidate evaluation cache
```

Tools never mutate the document. React components never mutate the document. Only commands do.

## 4. The document store, commands, and undo

```ts
type Command = {
  readonly label: string;                     // shown in the undo menu
  labelFor?(doc: Document): string;           // optional: names what it acts on, read before apply
  apply(doc: Document): Document;             // pure
};
```

Commands are **pure functions producing a new document**, not do/undo pairs. Undo is implemented by
keeping previous document snapshots, with structural sharing via immer so that an edit to one part
does not copy the other thirty-nine.

Why snapshots rather than inverse commands: every hand-written `undo()` is an opportunity to
corrupt state, and the bugs surface hours later as a mangled document. With snapshots, undo is
correct by construction, and one property test covers every command that will ever be written:

```ts
// for all documents d and commands c:  undo(apply(c, d)) deepEquals d
```

A pattern document is a few hundred kilobytes; 200 levels of history with structural sharing is
not a memory concern. If it ever becomes one, immer's `produceWithPatches` converts the history to
patches without changing any calling code.

The desktop gives `DocumentStore` an admission check using its existing sheet-plan derivation
(PERF-012). Construction, reloads, commands and previews are checked before a new document is
published. A resource refusal keeps the previous document and history and is exposed as transient
store state for the interface. Evaluation, distribution and pagination also enforce their budgets
headlessly; see [Resource limits](resource-limits.md). No export import enters `document`.

**Transactions** handle dragging. A drag produces hundreds of intermediate states; only the final
one belongs in history:

```ts
store.begin('Move part');
// ... many store.preview(cmd) calls during pointermove — these do not touch history
store.commit();      // pushes one entry
store.rollback();    // on Escape
```

**A held gesture** (U.37) is one with no button down: Edit Points, Rotate or Scale between two presses of
Enter. It can stay open while the maker saves, closes or changes tab, so `store.hold()` makes what it shows
`committedDocument`, and undo, redo, a command or another gesture commits it, as a step, before its own work.
Only `rollback` — Escape — gives it up. The next paragraph is every other transaction.

Undo, redo or any command during a transaction rolls it back first, and a `preview` with no
transaction open does nothing — so a drag that undo cancelled stays cancelled while the pointer
keeps moving, and nothing half-finished ever enters history.

**What is *not* in the undoable document:** active tool, viewport, panel layout, hover state,
window size. Selection is a borderline case — it is stored *alongside* each history entry so undo
restores it, but it lives outside the document proper so that selecting something does not mark the
file dirty.

**One store per open project** (8.12). The window holds a project per tab, and each tab owns its
`DocumentStore` — document, history and selection — with its file's path and the document it was
last saved as. `ProjectTabs` (`apps/desktop/src/renderer/src/projectTabs.ts`) is the list and which
tab is active; the chrome shows the active tab's store, and the canvas is made again for each tab,
taking that tab's cameras, as Parts is, taking the pieces folded in it (PERF-016). Undo never
crosses from one project to another.

## 5. Platform boundary

The only way application code touches the operating system:

```ts
interface PlatformHost {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  showOpenDialog(opts: OpenDialogOptions): Promise<string | null>;
  showSaveDialog(opts: SaveDialogOptions): Promise<string | null>;
  openInExternalViewer(path: string): Promise<void>;
  listPrinters(): Promise<PrinterList>;            // CUPS's printers, or why there are none (7.6)
  printPdf(data: Uint8Array, job: PrintJob): Promise<string>; // to `lp`, scaling off
  getUserConfigDir(): string;
}
```

Implemented once, in `apps/desktop` over Electron IPC.
Everything above `editor` depends on the interface, never on Electron.

`printPdf` takes the bytes the Print Preview drew, not a path, so nothing is written to disk to
print. The main process checks the job as untrusted: the printer must be one CUPS lists, and the
numbers must be ones a person could have chosen. It then runs `lp` through `execFile`, never a
shell ([ADR 0019](adr/0019-print-from-the-app.md), [printing.md](printing.md) §13).

The main process reads, writes and opens only paths the user chose in one of the app's own dialogs
during the session — a save dialog's with its extension added where the name typed has none, and
asked about again if that names a file (`savePath.ts`) — and opens only a PDF in the external viewer (`apps/desktop/src/main/pathGrants.ts`). A
project the operating system hands over (a launch, a second launch, macOS's `open-file`), one on
the recent list or the last session's tabs — each chosen in a dialog once — is granted the same
way. A renderer that runs something it should not still cannot reach any other file, with one
exception by design: a project dropped on the window (8.12) is granted on the renderer's word for
its path, since the main process cannot see a drop, so only a `.lcp` that exists is, judged by the
file a link leads to, up to 20 at a time that are not open yet, and each is logged. Every other file of the drop comes back with why, for
the window to name (`droppedFiles.ts`).

**A file the maker asked for is opened or named** (Q55). However files arrive — *Open*, a drop, the
launch, a second launch, `open-file`, the last session's tabs — they open one after another, and each
refused goes into one dialog, by name and with why. It is never said in the tab in front, which the
next file of several would open over. A launch may name a file of another kind (*Open with* on a
drawing): it is never granted, only named, and only what is certainly a file of the maker's is, not a
switch, a word that names nothing on disk, or an argument of Electron's own (`launchFile.ts`). What
the system hands over while the window is still loading waits for it (`filesToOpen.ts`), and on macOS
opens a window where there is none.

A path is granted, and handed to the renderer, as the file's real path: links followed, and the
case the disk keeps. The renderer finds a project open already by its path, so one file must have
one: through a linked folder — or on macOS anywhere under `/var`, which Finder names by
`/private/var` — the same project otherwise opened twice, two tabs to save over one file (R17).

The start screen draws the recent projects (U.34), so a listed one is also read without being
granted: `readRecent` gives the bytes of a path on the list and nothing else, and the window draws
them in a worker, keeping the picture in memory only. A drive that is slow or gone must not hold the
list or the maker's own saves, so these reads and the list's dates run three at a time, leaving one
of the shared file threads free (`apps/desktop/src/main/bounded.ts`).

Electron security posture, non-negotiable: `contextIsolation: true`, `nodeIntegration: false`,
`sandbox: true`, a preload exposing only the typed `PlatformHost` channel, and a strict CSP with no
remote content loaded anywhere. The renderer makes no network request: the app's one, the update
check, is the main process's ([ADR 0020](adr/0020-update-discovery.md)), and the renderer hears its
answer over IPC. The shipped page's `connect-src` is `'self'` alone; only the page the
dev server serves also allows its HMR socket (`apps/desktop/src/csp/devServerCsp.ts`). No window
opens a second window or navigates; a request to open a link goes to the system browser only if it
is `https:` (`apps/desktop/src/main/externalLinks.ts`).

The built renderer loads from `app://leathercad/index.html` (R6), a standard, secure origin with
Fetch support and CORS enforcement, without CSP bypass or service workers. Its protocol serves
only GET/HEAD requests for bundled files under `out/renderer`: decoded paths and real targets
must stay inside that directory, including when it is in `app.asar`. It never serves user files
or forwards a network request. Its two workers, pdf.js's and the PDF writer's, load from it under
`script-src 'self'` (`worker-src` falls back to it); the CSP names no `blob:`. The `GrantFileProtocolExtraPrivileges` fuse is disabled. The Vite
URL is accepted only in an unpackaged development run; a packaged app always uses the bundled
origin. See [ADR 0014](adr/0014-electron-builder-and-release-please.md#r6-amendment--a-bundled-app-origin-2026-10-23).

## 6. Canvas and interaction system

This is the part most likely to rot as the app grows, so it gets explicit structure.

### 6.1 Viewport

One object owns the mm ↔ px relationship, and nothing else computes it:

```ts
class Viewport {
  centreMm: Vec2;
  scale: number;              // device px per mm
  widthPx: number;            // the backing store, in device px
  heightPx: number;
  dpr: number;                // device px per CSS px

  toScreen(p: Vec2): Vec2;
  toWorld(p: Vec2): Vec2;
  pxToMm(len: number): number;                    // a distance on screen, in CSS px
  zoomAt(anchorPx: Vec2, factor: number): void;   // zoom about the cursor, not the centre
  zoomToPercent(percent: number): void;           // 100 % is true size, about the centre
}
```

Rules: nothing outside `editor/viewport.ts` and the renderer may convert between mm and px. Hit
testing converts its *tolerance* from px to mm and then does all comparisons in mm — never the
other way around.

**Zoom is CSS pixels per millimetre** (U.1): `cssPxPerMm(view)` in `render/view.ts`, and
`zoomPercent(view)`, 100 % at 96 ÷ 25.4 CSS px per mm, and its inverse `scaleAtZoomPercent`. Grid
tiers, zoom bands and the zoom control (U.4) read it, so they switch at the same zoom on a 1× and a
2× display. There is no screen calibration yet: 100 % is the CSS reference pixel, one constant,
`TRUE_SIZE_CSS_PX_PER_MM`, which a calibration would replace. The control shows the showing view's
camera, Design's or the Sheets', read as each frame is painted. A distance on screen — a pick
radius, a drag threshold, a handle — is CSS pixels too.

### 6.2 One canvas, drawn when dirty

The board is one `<canvas>` (`CanvasHost.tsx`). A frame draws everything on it, in order: the
ground and grid, the guides, the resolved document's display list, the dimension lines, the tape
joins, the tool's overlay and the rulers. There are no stacked layers: a pointer move that changes
only the overlay repaints the document too. It does not build it again: the board keeps the frame's
display list of the pattern while the project, the selection, the hover, the camera and the words
are the same (`renderer/src/designContent.ts`), and draws only the items that can put ink on the
canvas — `itemsReachingView`, from the extent every kind of display item has, which
`render/src/extent.test.ts` holds to what the canvas backend draws
([PERF-008](performance-backlog.md#perf-008)). A pan or a zoom builds the list again: a caption
pins to the canvas's top-left, and the detail follows the zoom.

A single pending `requestAnimationFrame` callback is the board's dirty state
(`renderer/src/canvasFrames.ts`). Invalidations coalesce until it runs; once painted, a clean
board schedules nothing ([PERF-014](performance-backlog.md#perf-014)). The callback releases its
slot before painting so an invalidation raised during painting survives for the next frame.
The renderer effect owns the painter and cancels its pending callback on cleanup; a late font
load cannot restart an unmounted board.

Pointer handlers only invalidate. First sizing and resize (including DPR changes), a change of
view (Design or Sheets), and opening the chips for a typed size paint synchronously. An unshown
or occluded window can run no animation frames: waiting left a blank board or the other view's
zoom, and typing needs the chip placed and focused before the key continues. A synchronous paint
consumes a pending callback so the same work is not painted again on the next frame.

A pointer move renders nothing of React's but what shows the pointer (PERF-007). The hover halo
and the rulers' tick are painted from refs. The point under the pointer, and where the pointer is
over the canvas, are `PointerValue`s (`renderer/src/pointerValue.ts`): the board sets them, and
only the status bar's readout and a notice beside the pointer subscribe. What the window's status
carries — the zoom, a tool's notice, the sheet under the pointer, the Parts row of what a click
would take (U.22), a shape's sizes while it is drawn — changes far less often, and is set only when it changes.

DPR handling: back the canvas at `cssSize * dpr`. Every screen-constant size — a stroke, a halo, a
dash in pixels, a glyph, a label, the grid and the rulers — is in **CSS pixels**, and each screen
backend applies `dpr` once: the geometry pass divides widths by the CSS zoom under the world
transform, and every screen-space pass draws under `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` (the
SVG backend's viewBox is in CSS pixels). Nothing hands a backend a size it has already multiplied
by `dpr`. Construction lines, handles, and grid lines use **screen-constant widths** (they should
look the same at any zoom); only print and export use mm-true stroke widths. **Dash rhythms are the exception, and are true millimetres in both**: one role
table in `packages/render/src/theme/` gives the screen and the exporter the same array, and the
canvas draws it at its real size or solid when it is too fine to read — never stretched (UI
Foundations §2). The same module holds the palette and the metric tokens, which the desktop app
projects onto `:root` for the stylesheet.

### 6.3 Tools as explicit state machines

```ts
interface Tool {
  readonly id: string;
  readonly cursor: string;
  onPointerDown(ctx: ToolContext, e: PointerInput): void;
  onPointerMove(ctx: ToolContext, e: PointerInput): void;
  onPointerUp(ctx: ToolContext, e: PointerInput): void;
  onKey(ctx: ToolContext, e: KeyInput): boolean | void; // true claims the key
  buildOverlay(ctx: ToolContext): DisplayList;
  onDeactivate(ctx: ToolContext): void;
}
```

A tool hears a key before the application's shortcuts do: the canvas listens on `document`, the
shortcuts on `window`. A tool that returns `true` has **claimed** the key, and no shortcut fires —
not a tool's, nor any other (U.12). That is how the polyline takes A and L mid-run for its next
segment (3.9a) without switching to the Arc or Line tool and losing the run. A tool reads what a key
**means** — `KeyInput.means`, the commands the app's keymap makes of the press (`arc`, `takeBack`,
`delete` …) — never which key it was, so a key the maker moves in Settings moves for the tool too;
only Escape and Enter, whose roles no one can change, are read by name.

The window's keys are one keymap, `apps/desktop/src/renderer/src/keymap.ts` (U.3): each command's
binding by `KeyboardEvent.code` and its modifiers — `mod` is Ctrl, ⌘ on macOS — except a letter,
which is the key that typed it, and `?`, which is a character. The window's handler dispatches
through `commandFor`, the shortcut list is drawn from it, and every key shown — a tooltip's cap, a
menu's, the rail's, a sentence's `{{placeholder}}` — is read from it, shown as this keyboard prints
it. A tool is handed `keyForTools(event)`, the letter the keymap reads, so its claim and the
window's match agree on every layout.

`ToolContext` gives read access to the viewport, the resolved document, and the snap engine, plus
`dispatch(command)` and the transaction API. It gives **no** write access to the document.

Every tool carries an explicit `state` discriminant — `'idle' | 'awaiting-second-corner' | …` —
rather than a scatter of booleans. This one convention prevents most of the mess that canvas tools
accumulate. Every tool must handle Escape by rolling back its transaction and returning to `idle`.
An Escape the tool does not claim — it had nothing to give up — is the `ToolManager`'s: on any
tool but Select it goes back to Select (QA U11), so cancelling a shape and then leaving the tool is
two presses, and shapes drawn one after another need none.

**The keyboard's pointer** (U.37). With any tool but Select the arrow keys move a crosshair
(`packages/editor/src/crosshair.ts`), and Enter clicks at it. The `ToolManager` hands the tool the
same `PointerInput`s, through the same snapping, as it does for the pointer, so a tool has no
keyboard path of its own; it declares `crosshair: 'clicks'`, or `'drags'` when Enter is the press and
the next Enter the release. A new tool must declare one: a test holds that only Select has none.

Ephemeral drawing state (points placed so far) lives in the tool, not in the document. A half-drawn
polyline is not part of the file.

### 6.4 Snapping

One model, in `packages/editor/src/snap.ts` (3.20; the smart-guides spec §5 is its design). A
candidate is a point (`SnapCandidate`) or an axis value, `x = c` or `y = c` (`AxisCandidate`), and
names its source — the features or guides it lies on — so a drag can exclude what it moves and an
overlay can say what was caught. `decideSnap`, a pure function, picks from them by **one priority
table**, `PRIORITY`: point kinds first, endpoint to grid, then the alignment kinds. A point within
tolerance wins both axes; otherwise each axis is decided on its own. Within a kind the nearest
wins, and a tie in distance goes to the candidate earlier in document order, so the answer never
depends on the order candidates were found in. Explicit priority is what makes snapping feel
deliberate rather than random.

**Hysteresis.** What the previous pointer event caught holds while the cursor stays within 1.5 ×
tolerance and nothing of a higher kind comes within tolerance, so a cursor between two targets no
longer flips between them. It depends only on the previous result, never on time. The router
(`ToolManager`) hands each event's result to the next; Ctrl, leaving the board, a tool change and
a reload let go of it.

Tolerance is defined in *pixels* (default 10 px) and converted to mm through the viewport, so
snapping feels the same at every zoom level. Candidates come from a spatial index (a uniform grid
is sufficient at this scale) rebuilt when the resolved document changes. The crossings in it, the
costly part, are kept by the path and guide objects they come from, so a drag recomputes those of
what it moved and reads the rest (PERF-004).

The result reports *which* kind of snap fired, so the overlay can draw the matching glyph. That
feedback is most of what makes CAD snapping feel trustworthy.

Separately: **angle constraint** (Shift → 15° increments) and **numeric entry during drawing**
(type a length, Tab, type an angle). Numeric entry is cheap to build and is the difference between
"a drawing program" and "a CAD program".

### 6.5 Selection

Two levels:

```ts
type Selection = {
  parts: ReadonlySet<PartId>;        // from the parts panel (built 4.3b)
  features: ReadonlySet<FeatureId>;  // from the canvas and the parts panel
};
```

A point of a drawn path is **not** a third level. The Edit Points tool (3.9c) keeps the point last
pressed in its own state, by index, for as long as the path is unchanged — it is tool state, like a
half-drawn polyline, and never reaches the document or the shared selection. What must survive a
point being inserted is what is *attached* to a corner, and the edit command renumbers that (ADR
0010, amended).

A canvas click selects a feature; clicking a part's heading in the parts panel selects the part. The
panel sets one and clears the other: a selection that is quietly both is one nobody can reason
about, and the target-part rule would have two answers. The
**target part** for anything that joins a part is the selected part, or the one part the selected
features belong to — unless what is drawn lies wholly on one other piece's leather and nowhere on
the target's, and then it joins the piece it is on (`pieceUnder`): what was drawn last is still
selected, and a rivet once joined the back while it was clicked on the front. Selection only ever chooses *where* something goes, never *what* is created
([Phase 4 reconciliation](superpowers/specs/2026-09-15-phase-4-reconciliation-design.md) §3.8).

**A picked part is a real selection everywhere** (Q29). It stands for every feature in it
(`selectedFeatureIds`): the board highlights them, Parts counts it,
Properties shows the part — its outline's size, its problems, its name and Cut, where it is, *Flip* and
*Delete part* — and the Delete key deletes the part whole. Rotate, Scale, Flip and the right-click
menu take it as the piece, Scale keeping what in it is made to a size its size (Q31); Shift-click and
Shift-box add to what it stands for rather than dropping it; Edit Points edits its outline.

The drill-down sketched here originally — click for a part, double-click for its features, again for
vertices — waits until real documents show that flat feature picking on the canvas is not enough.

### 6.6 Guides and alignment

Guides are **document objects** (persisted): an origin point plus an angle, so diagonal guides work,
not just horizontal and vertical. They are dragged out from the rulers and snapped to like any
other candidate. The Guides tool places one with a click, or through two snapped points with a
drag; Properties adds one by orientation or parallel to the selected guide at a typed distance. Select moves a guide as one
transaction; Properties edits its position and angle or deletes it. Guides live on the project,
outside the leather parts, and draw only on the Design board: they do not print or frame exports.

Alignment and distribution operate on selection bounding boxes and are ordinary commands — no
special machinery. An outline carries its whole piece. Distribution holds the outer items fixed
and equalises the edge gaps; locks and independent items linked to one another refuse the action
whole. The detailed contract is in [3.10's design](superpowers/specs/2026-10-23-guides-alignment.md).

### 6.7 Grid and rulers

Both use a shared "nice number" tick generator producing 1 / 2 / 5 × 10ⁿ mm intervals chosen so
that ticks stay at least ~8 px apart. The 1 mm grid hides itself below a px-per-mm threshold to
avoid moiré. Major gridlines every 10 mm.

## 7. Cross-platform for 1.0

Windows and macOS are 1.0 targets (roadmap 8.6 and 7.7). The shell is already cross-platform:
`PlatformHost` goes through Electron's dialogs and `shell.openPath`, and `stateDirectory()` picks
the platform's state directory. Printing (7.6, [ADR 0019](adr/0019-print-from-the-app.md)) is
`listPrinters` and `printPdf` on `PlatformHost`: the main process drives the system's CUPS client
(`lpstat`, `lp`) on Linux and macOS, and reports *no transport* on Windows, where the Print Preview
saves the PDF instead. The work that remains is confined to:

1. A Windows print transport, chosen and measured on paper in its own ADR.
2. Packaging targets in electron-builder.
3. Re-running the visual-regression suite per platform, with vendored fonts making that mostly a
   formality.
4. Re-running the **physical** print verification on each platform. This is the real work and the
   reason to defer it until 1:1 is proven on one platform.

No geometry, domain, document, export, or print-pagination code changes.

## 8. Performance plan

Measure before optimising, but the known shapes of the problem:

- **Evaluation is memoised per feature**, keyed on object identity: the document is updated
  immutably with structural sharing, so an unchanged feature is the same object, and a derived one
  is reused only while its source is too (`domain/src/evaluate.ts`). Editing one part does not
  re-evaluate the other thirty-nine. Within one evaluation each feature is resolved once, however
  many follow it (PERF-015).
- **What is derived for paper is shared, not kept per revision.** The export scene reuses a part's
  ink — a circle per hole, an outline per glyph — while its features and the geometry they resolve
  to are the same objects, so a rename redraws one caption (`export/src/scene.ts`). The renderer
  keeps the sheet plan only for the project on screen (`renderer/src/sheets.ts`): keyed by every
  project in history, it held 1.3 GiB after two hundred renames (PERF-001).
- **Diagnostics are memoised per project object** (`domain/src/diagnose.ts`), and each feature's
  findings from its geometry while it, its geometry, its part and the part's outline and
  cut-outs are the same objects (`domain/src/validate.ts`). A rename is a new project, and
  validates nothing but the rules that read a name ([PERF-005](performance-backlog.md#perf-005)).
- **Stitch holes are drawn as one batched stroke**: every slit of a set in one path, stroked once
  (F.7), rather than 3 000 separate draws; zoomed out, the set is drawn as its stitch line. A row of
  punched holes is a circle per hole.
- **Culling**: the Sheets view draws only the pages the camera can see (PERF-003), and the Design
  board only the display items ([PERF-008](performance-backlog.md#perf-008)). An item is kept whole
  if any of its ink can reach the canvas, a stroke's width, a halo and a word's reach included.
- **A preview is exact.** A drag re-evaluates what it changed at full precision; nothing is drawn
  coarser and refined on commit, which [the performance rules](../.claude/rules/performance.md)
  forbid. The self-intersection check that offsetting and validation make of every outline tests
  only the segment pairs whose boxes, grown by the intersection tolerances, can meet
  ([PERF-006](performance-backlog.md#perf-006)), so a traced outline costs about its segment count
  rather than its square.
- **Benchmarks and ceilings** guard against accidental O(n²): `pnpm bench` times the audit's
  workloads — a 5.8 m strap of 3,028 holes, the same with 20 slots, traced outlines of 250 to 1,000
  points — against baselines committed per package, and `perf.test.ts` holds loose ceilings in
  `pnpm check`. `tools/perf-compute.mjs` times the same computations bundled, as the app runs them,
  and `tools/perf-*.mjs` the built app ([testing.md](testing.md) §9).

## 9. Risks this architecture is designed to avoid

Numbered so ADRs and code comments can reference them.

**R1 — Pixels leaking into the model.** Any coordinate stored in px, or any geometry scaled by
zoom, and 1:1 printing is dead. *Mitigation:* `geometry` cannot import anything that knows about
pixels; the viewport is the only converter; a lint rule bans `px`-suffixed identifiers in
`geometry` and `domain`.

**R2 — Persisting derived geometry.** Bloats files, locks in algorithm bugs forever, and creates
stale-data bugs. *Mitigation:* the serializer writes parameters only; a round-trip test asserts that
loading and re-evaluating reproduces the geometry.

**R3 — Building a generic vector editor and bolting semantics on later.** The retrofit never
finishes. *Mitigation:* the domain layer with features and derivations exists before the drawing
tools get rich — Phase 4 is not deferrable past Phase 5.

**R4 — Underestimating offsetting.** Naive per-segment offsetting works on a rectangle and fails on
the first real wallet, because it does not remove the self-intersections that appear at concave
corners. *Mitigation:* write the property tests before trusting the output. The original plan, to
use Clipper2 behind our own interface, was abandoned; see
[ADR 0008](adr/0008-no-clipper-binding.md).

**R5 — Floating-point sloppiness.** `===` on floats, ad-hoc epsilons, unquantised input. Produces
snapping and boolean failures that are not reproducible. *Mitigation:* one epsilon module, an
`approxEq` helper, quantisation of all user-entered and snapped coordinates. See
[geometry.md](geometry.md) §3.

**R6 — Y-axis ambiguity.** Mixing Y-up and Y-down produces mirrored exports that nobody notices
until something is cut. *Mitigation:* the model is **Y-up**. The screen flip is defined once, in
`worldToScreen` (`render/src/view.ts`), and applied by the two screen backends, Canvas2D and SVG;
`export/svg` has its own, because a file has no viewport; PDF and DXF are Y-up already. The view,
the SVG export and the DXF have tests asserting that a point at y = +10 appears *above* one at
y = 0 (CLAUDE.md invariant 2).

**R7 — Printing through the browser.** `window.print()`, CSS `@page`, and "fit to page" silently
destroy scale. *Mitigation:* generate PDFs from our own vector writer; never call the webview's
print path. See [printing.md](printing.md) §2.

**R8 — Undo built on hand-written inverses.** *Mitigation:* snapshot-based undo plus a universal
round-trip property test.

**R9 — The document in a generic state library, mutated from components.** *Mitigation:* the
document store owns it; tools dispatch commands; components read.

**R10 — No file-format versioning on day one.** Retrofitting migrations once real user files exist
is miserable. *Mitigation:* `formatVersion: 1` and a working migration runner ship with the very
first save implementation, before the first release.

**R11 — Redrawing everything every frame.** *Mitigation:* a frame is drawn only when something
changed (§6.2). A drawn frame repaints the whole canvas, from the pattern's display list kept
while nothing it shows changed, cut to what can reach the canvas
([PERF-008](performance-backlog.md#perf-008)).

**R12 — Non-deterministic tests.** System fonts, `Date.now()` in serialisation, unseeded randomness,
locale-dependent number formatting. *Mitigation:* vendored fonts, injected clock, seeded generators,
fixed locale in test config, SVG-string snapshots preferred over pixel diffs.

**R13 — Scope creep into constraints and 3D.** Both are multi-month diversions. *Mitigation:* the
product spec puts both outside the product (§2) — 3D as a boundary, a constraint solver unless real
use proves the derivation graph insufficient (roadmap 9.10, *Exploring*) — and the derivation DAG is
documented as the deliberate alternative.

**R14 — Never physically verifying.** Software that says 100 mm and prints 97 mm. *Mitigation:*
every printing slice ends with a printed page measured against a steel rule, recorded in
[printing.md](printing.md) §9.

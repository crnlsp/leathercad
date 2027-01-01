# Release checklist

The manual gate before a release, done by a person on the **packaged** build, on Linux, Windows and
macOS. Everything automated is green before this starts (`pnpm check`, E2E, the packaged smoke
test, the pixel references). What they cannot prove is the printer, its driver, the viewer's print
dialog and the paper — and whether the workflow makes sense to a leatherworker holding the result.

**When:** before every release that changes what is drawn, exported or printed, or how a maker
gets there. A release of only fixes elsewhere needs checks 1 and 3 on one platform. How a release
is cut is in [`CONTRIBUTING.md`](../CONTRIBUTING.md#changelog-and-releases).

**Last updated:** 2026-12-24, for check 11's short run on Linux and check 17, Orca by ear. Neither
holds 1.8. Before that 2026-11-30, for *The scripted half*, below (R17). Before that 2026-11-02, for
check 16.7, a display-density change on a real monitor (PERF-011). Before that 2026-10-31, for the support levels, the hotfix case, the `known-issue`
label and *The build*: what CI's packaged smoke test does not run; before that 2026-10-18, for
check 14, recovery after a renderer dies on macOS; before that for check 13, ⌘A on macOS (U.20),
the Flatpak among the release's files, and R10 left unverified for 1.5. First written for 1.0
(sheet plan, Sheets view, project and work bars), and passed for it on 2026-09-24.

---

## Before you start

- **The scope.** Every item under *the next release* in [`roadmap.md`](roadmap.md) is ✅:
  `tools/release-gate.sh` says so, and so does the *Release gate* check on the `develop` → `main`
  pull request. A release never ships part of its section. A hotfix ships none of it: its scope is
  its own `fix` commits (`CONTRIBUTING.md`, *Changelog and releases*).
- **The build.** The installer or AppImage from `pnpm package` (or the release workflow) at the
  commit under test. Note the version shown in Help › *About LeatherCAD*. On Arch, once `leathercad-bin` is
  on the AUR, test that package instead of the AppImage: the print check then measures the file
  makers install. On Ubuntu, install the `.deb` with `sudo apt install ./LeatherCAD-*.deb`.
  CI's packaged smoke test (`installers.yml`) never ran these bytes: it drives a sibling build of
  the same commit, `pnpm package:e2e`, whose configuration differs from the shipped one only in
  the inspector fuse that Playwright attaches through (ADR 0014), and which stays the unpacked app
  rather than an installer — on macOS, built for Apple silicon only, where the dmg is universal.
  The `.deb` is tested one step further: a sibling `.deb` is installed with apt on the runner,
  started with Chromium's sandbox on, and removed again. Installing the file itself, and the dmg
  on an Intel Mac, are checked here and nowhere else.
- **The scripted half.** `release-checks.yml` runs on the release pull request: every step below
  that needs no paper and no person's eye, scripted in `e2e/release-checks/` (each test is named
  for its check), with the whole E2E suite, on the packaged app on Linux and on GitHub's Windows
  and macOS runners. Read its report first: a step it fails is a bug to look at before the paper.
  It replaces no step here — a runner is not a maker's computer, and has no printer.
- **Tools:**
  - a steel rule graduated in 0.5 mm — not a tape;
  - a pen, tape, scissors or a knife;
  - scrap card or leather;
  - the pricking iron you normally use.
- **The printer:** its usual paper. On Linux and macOS, print with LeatherCAD's own **Print**. On
  Windows, which the app does not print from yet, *Save PDF…* in its preview and print from the
  operating system's **default** PDF viewer.
- **Recording:**
  - Record every step as *expected / actual / pass or fail / note*.
  - Measurements go into [`print-verification-log.md`](print-verification-log.md), one row per
    platform.

## What blocks the release

Any one of these is a blocker:

- A printed measurement more than **0.5 mm** from expected, printed with LeatherCAD's *Print* (on
  Windows: from the viewer at 100 % / Actual size).
- The Print Preview offering any scale choice, or showing sheets that differ from the Sheets view.
- The sheet count, the numbering or what is on a sheet differs between:
  - the paper field and the Sheets tab;
  - the Sheets view;
  - the PDF.
- Anything magenta on paper. Magenta is screen-only furniture.
- A part printed that Parts says is *Not printed*, or a part missing that Parts says prints.
- A taped join misaligned by more than 0.5 mm, or a step in an edge across a join.
- A sheet without its 100 × 5 mm verification gauge, or anything printed in its margins.
- Lost work, a crash, or a file that does not reopen as it was saved.

**Not blockers:**
- cosmetic layout;
- packing that uses more paper than a person would;
- a label cut short in a narrow window.

Record them anyway.

## What a failure holds, by level

Where a blocker above, or any other confirmed bug, was found decides what it holds back. The
systems and their versions are in [`getting-started.md`](getting-started.md#supported-systems).

| Level | Systems | A confirmed bug there |
|---|---|---|
| **1 · measured** | Arch; Ubuntu LTS | holds the whole release |
| **2 · tested** | Windows 10 22H2 and 11, x64 | holds the Windows files only: the release goes out without them, and its notes say so and why |
| **3 · shipped** | other Linux; macOS 12 or newer | goes into the release notes as a known issue. Only a bug in 1:1 scale, or lost work, holds that platform's file |

- **A level-3 item is a check on a system the maintainer cannot run**: a Mac, or a Windows PC with
  a printer. It is collected from makers, through a print report — an issue with the readings
  A–H — and recorded in the log and in its roadmap row when one arrives. Not having it never
  holds a release, and its roadmap row is never a planned item, which would make the release gate
  wait for it. R8 and R10 are such items.
- **A hotfix** (a `hotfix/` branch of `fix` commits cut from `main`, see
  [`CONTRIBUTING.md`](../CONTRIBUTING.md#changelog-and-releases)) skips the next release's scope:
  none of that section's items hold it. It does not skip the levels. Run checks 1 and 3, and the
  steps that showed the bug, on the packaged build with the fix, on the system the bug was found on.
  The rest of the list waits for the release that follows.

### The `known-issue` label

An open issue is labelled `known-issue` when it is **confirmed and reproducible**, names the system
it happens on, and its level (above) does not hold the release. The label stays until the issue
closes. It is not for a report nobody has reproduced, a feature request, or a blocker on a
system whose level holds the release: that one is fixed first. The release notes list the open
ones (`gh issue list --label known-issue`).

## The checks

### 1. Start-up

1. The window title reads **Untitled — LeatherCAD**.
2. The window has three rows. The first is the tab strip: **☰** (with *Settings…* last),
   *Undo*, *Redo* and the project's tab. The second holds the *Design | Sheets* tabs, then the paper
   field, *Export PDF* and *Print* — green only while nothing needs fixing, its second half a
   check. The third is the tool row, over the board from where Parts ends: the active tool's
   options, *Draw as* first with a drawing tool. Help is the **?** at the
   status bar's right, and the panel chips *Parts*, *Focus*, *Properties* lead its left.
3. The paper field reads **Paper 1 × A4 portrait**, and the Sheets tab **1**.
4. **F1** opens the getting started guide in the system browser, and *Report a problem…* in Help
   opens the issue form with the version, system and language filled in (close it unsent). CI
   stubs the browser on every system, so only this check opens a real one.

### 2. An empty project

1. *Print*: the preview shows one sheet, carrying only the verification strip: the gauge and its
   words. It reads *100 % · locked* and *No scaling*.
2. *Print 1 sheet*. The gauge measures **100.0 × 5.0**.

### 3. The print test

Follow the procedure in [`print-verification-log.md`](print-verification-log.md) on
`fixtures/projects/print-test.lcp`, and record its row.

1. **In the Sheets view:**
   - sheet 1 holds the panel and the pocket;
   - the strap spans sheets 2–3 with one dashed join.
2. **The measurements, A to H:**
   - gauge **100.0** across;
   - gauge **5.0** up;
   - panel edge **100.0**;
   - the dimension **100.0**, tip to tip;
   - the 25-hole row **93.0**;
   - 10 gaps **38.75**;
   - the taped strap **275.0** end to end;
   - strap width **25.0**, with no step at the join.
3. **The sheets:**
   - the sheets read *Sheet 1 of 3*, *Sheet 2 of 3*, *Sheet 3 of 3* at their foot;
   - each sheet carries what the Sheets view showed on it.

4. **1.6's printing, I to M:** with `fixtures/projects/paper-check-assembly.lcp` and the log's
   section *1.6's printing — checks I to M (R11)*, record its row:
   - the hole row: each hole **4.0**, first to last **100.0**;
   - the panel taped 2 × 2, assembled on its crosses and arrows: **300.0 × 300.0**;
   - the assembly map says *not to scale* and is not cut from;
   - calibrate, print the print test corrected, and A to F still read as expected;
   - *Remove correction*, print again: uncorrected.

### 4. Every paper, on the print test

For each paper, check three things agree: the paper field's count, the Sheets view's summary, and
the PDF's page count.

| Paper | Portrait | Landscape |
|---|---|---|
| A5 | 4 | 3 (the pocket turned) |
| A4 | 3 | 1 |
| A3 | 1 | 1 |
| Letter | 3 | 3 |
| Legal | 1 (the strap turned) | 1 |

Print one portrait sheet and one landscape sheet, and measure both gauges. The landscape sheet
comes out on upright paper, the sheet turned a quarter on it, whole: turn the paper to read it
([ADR 0019](adr/0019-print-from-the-app.md), amended for 7.6b). The preview shows it landscape,
like the Sheets view.

### 5. A realistic wallet

Build a bifold, as in [`getting-started.md`](getting-started.md):

- **the outer:** 200 × 95 mm, a stitch line 3 mm in, holes at 3.85 mm, and a fold line at 100 mm;
- **the lining:** 196 × 91 mm;
- **a card pocket:** 95 × 60 mm, with a thumb scoop, stitched on three sides, *Cut* 2.

1. **On A4 portrait**, Parts says the outer and the lining are *turned*: 200 mm is more than the
   190 mm A4 prints across, so they print a quarter turned, whole, on two sheets. On A4 landscape
   they are as drawn.
2. **On the paper you really print on:**
   - the number in the paper field and on the Sheets tab;
   - the number of sheets in the Sheets view;
   - the PDF's page count.

   All three are the same.
3. **The pocket's printed caption** reads *— cut 2* and its size, and a rule laid across the pocket reads the same.
4. **Print and cut out** the pieces, then:
   - the outer measures **200.0 × 95.0**;
   - the lining measures **196.0 × 91.0**;
   - the fold line sits at **100.0**.
5. **Lay the pricking iron on the printed holes:** every tooth lands on a hole mark along a straight
   run.
6. **Lay the pocket on the outer:** its stitch line lines up with the outer's where they are sewn
   together.
7. **Trace one piece onto leather,** and check it against the rule.

### 6. Taped both ways

1. Draw a 300 × 300 mm panel on A4 portrait: too large for it either way.
   - The Sheets view shows it as a 2 × 2 group.
   - The board shows its joins both ways, labelled *Tape join*.
2. Print it, and assemble the four sheets on the crosses. The centre cross meets on all four.
3. Measure **300.0 × 300.0**. Check **J** of the print-verification log does this on
   `fixtures/projects/paper-check-assembly.lcp`: record it there.

### 7. Printing one sheet again

1. In the Print Preview, untick sheets 1 and 3, and print sheet 2 alone.
2. It is identical to sheet 2 of the first print.
3. Its gauge still measures **100.0 × 5.0**.

### 8. What does not print

1. **Hide the panel's stitch holes.**
   - Parts says *1 hidden feature isn't printed*.
   - The PDF has no holes on the panel.
2. **Hide a whole part.**
   - Parts says *Not printed — It is hidden*.
   - The sheet count drops, and the part is not in the PDF.
3. **Nothing magenta on any printed page:** no join label, no outline, no sheet number above a
   sheet. The footer number *is* printed, in black.

### 9. Edge cases

1. **The wrong paper.** In the Print Preview, choose a paper the printer does not list: the
   preview says so, and *Print* is unavailable. On Windows, print a PDF saved for Letter on A4
   paper, and the other way round.
   - The viewer may scale it; the gauge must show that it did.
   - Record the viewer's behaviour. This is a procedure finding, not a software blocker.
2. **Long names.** Long part and project names never hide **☰**, *Undo*, *Redo*, *Design |
   Sheets*, the paper field, *Export PDF* or *Print* at any window size: a long name gives way,
   and its tooltip says it whole.
3. **Undo.** Undo after a paper change brings back the previous paper, in one step.
4. **Unsaved work.** Closing with unsaved changes asks first. Save, reopen, and everything —
   including the paper — is as it was.

### 10. Every platform

Repeat checks 1–4 and 7 on macOS, with *Print*: the same CUPS path as Linux, against Apple's
filters, and unverified until its row is in the log. Repeat them on Windows through *Save PDF…* and
the default PDF viewer, noting the exact name of the viewer's actual-size setting. Record one row
per platform in the log.

### 11. Opening a project from the file manager

Since 8.5. On each platform — the Windows installer, the macOS dmg, and on Linux the `.flatpak`
installed with `flatpak install --user`, and the `.deb` installed with apt — double-click a saved
`.lcp`. The app starts with it open, and **Save** writes back to it without asking where. With the app already open and unsaved work, a
second double-click — of another `.lcp` — opens it in a tab of its own beside the unsaved work, in
the same window, on every platform: since 8.11 a second launch on Linux and Windows starts no second
process, and since 8.12 each project has a tab. Double-click the first project again: its tab comes
forward, and no second tab opens. Minimise the window and double-click again: it comes back to the front. Start LeatherCAD
from the Start menu or the launcher while it runs: the window comes forward, and nothing else
happens. On Linux, the file manager calls the file a *LeatherCAD project*.

Since R14, each of those file managers — Explorer, Finder, Files — shows a `.lcp` with LeatherCAD's
document icon (a sheet carrying the card pocket), not the app's icon or a generic document's. On
Windows, also pin LeatherCAD to the taskbar from its Start menu entry, close it, start it from the
pin and open a saved project: the window belongs to the pin — one taskbar button, not a second one
beside it — and right-clicking the pin lists the project under *Recent*. The installer's
*Properties → Details* and the Start menu entry's tooltip say *Leathercraft patterns that print at
exact 1:1 scale*, not *Electron shell for LeatherCAD* (a shortcut kept from an earlier version
keeps the earlier tooltip).

**On Linux, by hand, in about five minutes,** when someone can: it does not hold
1.8 (maintainer, 2026-12-24). Install the `.deb` or the Flatpak. Save three projects
into a folder with a space in its name, one of them named with an accent, and quit LeatherCAD.

1. Open the folder in Files. All three files wear the card-pocket sheet, and *Properties* calls each
   a *LeatherCAD project*.
2. Double-click the first. LeatherCAD starts with it open. Move a piece and press Ctrl+S: it saves
   without asking where.
3. Double-click the second: a second tab, in the same window. Double-click the first again: its tab
   comes forward, and there are still two.
4. Minimise the window and double-click the second. The window comes back with it in front. If the
   desktop only says that LeatherCAD is ready, write that down: some decide this for themselves.
5. Drag the third file from Files onto the window: it opens in a tab (15.12).
6. Quit. Select the first two files in Files and press Enter: LeatherCAD starts with both open.

| Date | Desktop, and X11 or Wayland | File installed | Result, by step |
|---|---|---|---|
| | | | |

### 12. The window's edited flag, on macOS

Since 1.5 (U.7). On a **real Mac**, with the packaged dmg. Not Linux, where Electron ignores the
flag; not the test host or the end-to-end mock, which replace it.

1. Open a project, saved and unchanged: the window's close button shows no edited dot.
2. Make an edit: the dot appears in the close button.
3. *Save*: the dot clears.

**R10** left 1.5 unverified on 2026-10-18, by the maintainer's decision: no Mac was at hand. It is
a level-3 item (see above) in [`roadmap.md`](roadmap.md)'s *Collected from makers, and decided*,
not a planned one, so the release gate does not wait for it. Tick it in the pull request that
records a pass on a Mac, with the macOS version and the date.

### 13. ⌘A outside a text field, on macOS

Since 1.5 (U.20), in the same Mac session as check 12. Outside a text field, the renderer cancels
the select-all Chromium starts at the page's body, however it was asked: `Ctrl+A`, ⌘A, or the
Edit menu's *Select All* (`role: 'selectAll'` in `apps/desktop/src/main/menu.ts`), which the page
never hears as a key ([#97](https://github.com/crnlsp/leathercad/issues/97)). The end-to-end test
checks the key and the role on Linux; the release check on GitHub's macOS runner presses the
keyboard's ⌘A and picks the menu item.

1. Open the *Bifold wallet* template, and click the board so that no text field has focus. ⌘A: nothing is
   highlighted anywhere in the window, the Problems drawer included.
2. In the project's name field, and in a size in Properties, ⌘A selects that field's text and
   nothing else.
3. Choose *Edit › Select All* from the menu bar: in a field it selects that field's text; with the
   board focused, nothing is highlighted.

A failure is not on the list of blockers above, but say so in the release pull request, so the
maintainer decides whether it waits.

### 14. Unsaved work after a window's renderer dies, on macOS

Since the post-1.5 stabilization, in the same Mac session as check 12. On macOS a closed window does
not quit the app, so a new window opens in the same process; it must offer the dead window's work,
not delete it. `recovery.test.ts` checks the files; nobody has watched it on a Mac.

1. Open the *Bifold wallet* template and make an edit. Wait half a minute, for the recovery copy to be written.
2. In Activity Monitor, force-quit *LeatherCAD Helper (Renderer)*. The window goes blank.
3. Close the window, then click LeatherCAD in the Dock: the new window offers the unsaved work.
   *Recover* brings back the edit.

A failure is lost work, which is a blocker above.

### 15. Project tabs

Since 8.11–8.14, on each platform, with the packaged app.

1. Start the app: the start screen shows, headed *New project*, with *All templates…* and
   *Open existing project* beside it; the *New project* card first, its Ctrl+N in the key cap
   Open's Ctrl+O wears, then the templates drawn as cards; and the recent projects, each with its
   date. Enter on a card, or Ctrl+N from an open project, opens one with the focus on the board.
2. Open two saved projects and start a new one: three tabs, the new one *Untitled*. Edit two of
   them. Ctrl+Page Down and Ctrl+Page Up go round them (⌘ on macOS); each keeps its own drawing,
   undo, Design or Sheets view and zoom.
3. Choose *Open…* on a project that is already open: its tab comes forward and bounces, and no
   second tab opens.
4. Rename a saved project to the name of another project in its folder: *Not renamed*, and both
   files are as they were. Rename it to a free name: the tab and the file in the folder both change.
5. Right-click a saved tab: *Reload from disk* asks about unsaved work first; *Show in folder* opens
   the file manager on the file; *Move file to Trash…* asks, and the file is in the system's Trash
   afterwards, from which it can be restored.
6. With two tabs holding unsaved work, force-quit LeatherCAD (Task Manager, Activity Monitor,
   `kill -9`). Start it again: both projects are offered, one after the other, each into a tab.
7. Close the window with unsaved tabs: one question names them all; *Cancel* keeps the window.
   Save them, close, and start again: the tabs come back, the one in front in front. Then quit with
   the key (Ctrl+Q, ⌘Q) a few seconds after a start, with nothing unsaved: LeatherCAD starts again.
8. On macOS, ⌘W closes the tab, not the window, and the Window menu has no *Close* on ⌘W.
9. Rename a saved project, then Undo: the project and its file both have the old name again.
10. Open a saved project, and change its file in another program (copy another `.lcp` over it):
    a bar over the board says so; *Reload* reads it. Delete the file: the bar says it went;
    *Save it again* writes it back.
11. With two projects unsaved, close the window: one question names both; *Cancel* keeps them.
12. Drag a tab along the strip; drop a `.lcp` from the file manager on the window: it opens in a
    tab. Quit, select two projects and a text file renamed to `.lcp`, and open the three together
    from the file manager: both projects open, and a dialog names the third. On macOS, close the
    window and leave LeatherCAD running, then open a project from Finder: a window opens with it.
    Close a saved project, then Ctrl+Shift+T: it opens again.
13. Turn on Settings › General › *Keep unsaved projects when closing*, make an untitled project
    with a drawing, and close the window: nothing is asked. Start again: it is back, unsaved, and
    each tab is on its view and zoom.
14. *New project from template…*: each template that ships opens, untitled, with nothing to fix in
    Problems, and *Save* asks where. *Save as template…* on a project of yours: it is listed under *Mine*, and a
    second save under the same name asks before replacing it. In the picker, search, *Show*
    and *Sort* narrow and order the list, and open the same way next time; describe and tag one of
    yours through *Edit description and tags…*, beside its drawing; rename, pin, duplicate, export
    and remove (then *Undo*) it from the icons above its details; import one, listed under its
    project's name and chosen, and a file that is not a project, refused with the reason;
    *Edit pattern* opens it, and Save writes the template.

### 16. Performance, on every platform

The performance work (1.6, [`.claude/rules/performance.md`](../.claude/rules/performance.md)) is
measured on Linux; what can behave differently elsewhere is checked here, with the packaged app on
Linux, Windows and macOS. Open `fixtures/perf/strap-5800.lcp`, the 5.8 m strap on 33 sheets:

1. **Sheets** pans and zooms without stutter, and pointing at the strap lights it at once.
2. **Export PDF** keeps the window answering while it writes — a click lands, the spinner turns —
   and the file has 33 pages, its gauge 100 mm.
3. **Print Preview** closes at once mid-write, and opening it again on another paper shows only that
   paper's sheets.
4. **Rename the strap** twenty times and undo it all: the app's memory, in the system's task
   manager, settles back near where it started.
5. **Quit with unsaved work**, then start again: the recovery copy is offered, and the strap comes
   back whole.
6. **Idle board ([PERF-014](performance-backlog.md#perf-014))**: leave Design, then Sheets, at rest.
   Hover, select, zoom and change views: each first input paints without needing another movement.
   Back on Design, type a rectangle's sizes and cancel or finish it; resize the window, hide and
   show it, and switch tabs. The board, chips, rulers and showing view's zoom stay current.
7. **Another display density ([PERF-011](performance-backlog.md#perf-011))**, where two monitors of
   different scaling are at hand, or the system's scaling can be changed while the app runs: move
   the window from one to the other and back, with the Print Preview open on the way. The board,
   its rulers and the preview's pages stay sharp, neither blurred nor oversized; the drawing and
   the zoom do not move; a click lands where the pointer is. CI tests this in emulation only.

Note each platform's result beside its row in the log, or say which check could not be run there.

### 17. Orca by ear, on Linux

For a release that changes what a screen reader is told, when someone can run it: it does not
hold 1.8 (maintainer, 2026-12-24). `e2e/screen-reader.spec.ts` and
`e2e/dialogs.spec.ts` hold the names, descriptions and live regions; only a person hears whether
they make sense. About ten minutes, with the packaged app and Orca installed. The words below are
what LeatherCAD gives Orca; Orca adds its own, such as *push button* and *opens menu*. Listen for
anything said twice, and for a stop that says only *push button*.

1. Turn Orca on (Super+Alt+S on GNOME), then start LeatherCAD. Press Tab round the start screen:
   *Project menu*, *New tab*, *All templates (10)…*, *Open existing project*, a card for each template,
   *Report a problem*, *Help*.
2. Press Ctrl+N and draw a rectangle with the mouse: *Panel selected* and *Unsaved changes*.
3. Press V, then the right arrow: *Moved 1.0 mm right.* Press Ctrl+S and save it as *Belt*: *Saved
   Belt.lcp*, once. Press the right arrow: *Unsaved changes*, and the move again. Press Ctrl+Z:
   *Saved*.
4. Press Shift+F10, go down to *Lock* and press Enter. Press the right arrow: *Outline is locked, so
   it can’t be changed or deleted. Unlock it in Parts first.* Press Ctrl+Z.
5. Press Tab from the board all the way round. Each stop says its name, then what it does, once. In
   Tools, *Select* is *pressed* and the others are *not pressed*.
6. Press the right arrow on the board, so that there is unsaved work. Open each of these and close it
   with Escape: *Export PDF* (Ctrl+E), *Print* (Ctrl+P; do not print) and the closing question
   (Ctrl+W). Each says its title and where the focus is; the last also says *If you close without
   saving, your changes are lost.* Orca may say nothing as one closes: press Tab, and it goes on from
   where you were.
7. Press Ctrl+comma, then Tab to *Show lengths in*: its name, *combo box* and *Millimetres (mm)*.
   Press Enter, then the down arrow: *Inches (in)*. Press Escape: nothing has changed.
8. Press Tab to the board, then C: *The arrow keys move a crosshair, and Enter clicks at it.* Hold the
   right arrow and let go: one place, such as *x 72.0 mm, y 40.0 mm*. Press Enter: *Placed at* that place.
   Press Shift and the right arrow, then Enter: *Panel 2 selected*, or the name the new piece has.

| Date | Desktop, and Orca's version | Result, by step |
|---|---|---|
| | | |

## After it passes

- Record one row per platform in [`print-verification-log.md`](print-verification-log.md), with
  the readings. A release never claims print accuracy without them.
- Merge the release pull request (see
  [`CONTRIBUTING.md`](../CONTRIBUTING.md#changelog-and-releases)), and check that the release has
  the AppImage, the Flatpak, the `.deb`, the Windows installer, the macOS dmg and the SBOM
  attached — six files, as `release.yml` attaches them — or, where a platform failed to build, a *Missing in this
  release* line in the notes that says which. The notes also list the open `known-issue` issues:
  the release workflow adds both, between two comment markers, and takes them out and writes them
  again when a build is re-run.
- The installers are not code-signed, by decision ([`roadmap.md`](roadmap.md), *Collected
  from makers, and decided*); [`getting-started.md`](getting-started.md) tells makers how to open them.

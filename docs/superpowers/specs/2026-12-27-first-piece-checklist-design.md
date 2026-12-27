# The first piece: a getting-started checklist

Approved by the maintainer on 2026-12-27, in conversation.

## Why

A maker who installs LeatherCAD, looks round once and never makes anything has no reason to open it
again. The app cannot call them back: it is offline and collects nothing, so it has no messages to
send. What does bring a maker back is a sample they cut that needs a correction. The checklist takes
them to that sample on the first day, and is waiting for its result on the next.

## What the maker sees

```
Make your first piece                         2 of 5   ✕
FIRST DAY
 ✓ Pick something small     card holder, key fob or coaster
 ✓ Make it yours            change a size, watch the rest follow, save
 ○ Print it and measure     the box at the foot should be 100 mm
NEXT DAY
 ○ Cut a sample and try it  leather or paper: note what you'd change
 ○ Fix the pattern          then save it as your own template
```

| Step | Done when |
|---|---|
| 1 Pick | a project is started from any template |
| 2 Make it yours | a project has been changed and saved. This does step 1 too, for a maker who draws their own |
| 3 Print and measure | the maker answers *Yes* to "did it measure 100 mm?". *No* says what scales a print, and opens the guide |
| 4 Sample | the maker says how it turned out: *It fits* or *Something's off* |
| 5 Fix and keep | a whole project is saved as a template |

- **The next day's question.** From the day after step 3, one line over that project's board asks how
  it turned out. *It fits* goes straight to saving the template. *Something's off* opens the
  checklist at step 5. *Not yet* asks again the day after. The app reopens yesterday's projects, so the start screen alone would miss it.
- **Where it is.** On the start screen; and with a project open, a chip in the status bar that opens
  it. A step about the piece acts on that piece: with another project in front, it offers to open it.
- **When it is there.** From a true first run. ✕ removes it for good; Help brings it back, from the
  start if it was finished.
- **When it is finished,** the line over the board says where the template is, and closing it ends
  the checklist.

## Goals, non-goals, and what would make it a failure

- Goal: a new maker leaves the first day with a printed pattern that measured true and something to
  cut, and is asked about it the next.
- Not in it: streaks, badges, notifications, sample content of its own, any reporting of use. So
  whether it works is learnt by asking makers, not from the app.
- A failure: if it blocks work, opens by itself over a maker's design, or appears for someone who
  already uses the app.

## Constraints

- *An onboarding wizard* stays under the roadmap's *Not planned*. This blocks nothing and leads
  nobody by the hand, and that entry says so.
- Progress is a preference, on this computer, never in a `.lcp` (`CLAUDE.md`).
- The 100 mm is the box printed on paper, so it is millimetres in every unit setting.

## Approaches

- **A list on the start screen only.** Smallest, but the next day opens on yesterday's project, so
  the step that matters is never seen.
- **A list on the start screen, a chip while working, and one line the next day** (chosen).
- **A guided tour over the board.** The wizard the roadmap rules out, and it teaches the window rather
  than getting a piece made.

## Calls made while writing this down

- *First run* rather than *no recent projects*: clearing the recent list would otherwise bring the
  checklist up for a maker of years.
- Any template counts for step 1; the checklist only suggests the three small ones.
- A piece whose file is gone from the recent projects is replaced by the saved project in front, so a
  moved file never strands the list.
- *The next day* is the computer's own calendar day.
- *First day* and *Next day* rather than *Today* and *Tomorrow*, which would be wrong on the second.
- "Cut a sample and try it" rather than "cut and sew": the key fob is closed with a rivet.
- The template that finishes the checklist is pinned, since the start screen shows eight and lists
  the maker's own after the ones that ship.

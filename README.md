<div align="center">

<img src="apps/desktop/build/icon.svg" width="112" alt="">

# LeatherCAD

**Leathercraft patterns that print at exactly 1:1.**<br>
Draw in real millimetres, stitch along the edge, and print a template you can cut out.

[![Download LeatherCAD, free for Linux, Windows and macOS](https://img.shields.io/badge/Download-free%20for%20Linux%20·%20Windows%20·%20macOS-c9a227?style=for-the-badge&labelColor=1b1d21)](#download)

[![Latest release](https://img.shields.io/github/v/release/crnlsp/leathercad?label=latest&color=c8963e)](https://github.com/crnlsp/leathercad/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/crnlsp/leathercad/ci.yml?branch=main&label=tests)](https://github.com/crnlsp/leathercad/actions/workflows/ci.yml)
[![Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-2b2d31)](LICENSE)

**[Getting started](docs/getting-started.md)** ·
**[What's new](CHANGELOG.md)** ·
**[Translations](#translations)** ·
**[Contributing](#contributing)**

<br>

<img src="docs/images/hero.png" width="900" alt="LeatherCAD with a knife sheath open: the sheath, its belt loop and its welt on a millimetre grid, each with its size, its stitch holes and its folds. The parts are listed on the left; on the right, a summary of what to cut, the holes, the thread and the leather.">

</div>

## Why I made this

Hi, I'm [crnlsp](https://github.com/crnlsp). I couldn't find a leather pattern tool that was easy to
run on Linux, so I started making one. I wanted it to be:

- **Free for everyone,** on Linux, Windows and macOS, and open source.
- **Private.** There's no account, and your patterns stay on your computer. It works offline: the
  only thing it ever asks the internet is whether there's a newer version, and only when you tell it
  to ([the details](SECURITY.md#whats-in-scope)).
- **Simple from day one.** Canva, the JetBrains IDEs and VS Code were my inspiration: easy to start
  with, and there's more when you need it.

I build it with the help of AI, because I couldn't make something this useful alone.
[Here's how that works](#ai-assisted-development).

## See it work

A bifold wallet, drafted from an empty page. This is the real app, sped up.

<p align="center">
<img src="docs/images/demo.gif" width="900" alt="Drafting a bifold wallet in LeatherCAD: a rectangle typed to 200 × 95 mm with rounded corners, a stitch line and holes added, a fold drawn, a lining, a card pocket with a thumb scoop stitched on three sides, then the Sheets view showing it on A4.">
</p>

1. **Draw.** Drag out a rectangle, then type the exact size: 200 × 95 mm, with 5 mm corners.
2. **Stitch.** Add a stitch line, then holes at your pricking iron's pitch.
3. **Check.** Problems, such as holes too close to the edge, are listed before you cut.
4. **Print.** See every piece on the paper first, then print it at its real size.

## Start from a template

Pick one, type your own sizes, and the stitching follows.

<p align="center">
<img src="docs/images/templates.png" width="800" alt="Eight templates, each drawn on a card: bifold wallet, long wallet, passport cover, card holder, watch strap, belt, knife sheath and bag with a gusset.">
</p>

There's also a key fob and a coaster, or you can start from an empty page. If this is your first
pattern, choose *Make your first piece* on the start screen: it takes you from a small template to a
print you've measured yourself, in five steps.

## What it does for you

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/images/stitching.png" alt="A close-up of the sheath's toe: slanted stitch holes follow both curved edges at an even distance, with a fold line down the middle.">
<br><b>Stitching that follows the edge</b><br>
Holes go round every curve at your iron's pitch. Change the outline, and they move with it.
</td>
<td width="50%" valign="top">
<img src="docs/images/problems.png" alt="The Problems list. Too near the edge: the stitch holes come within 1 mm of an edge, so the leather may tear out. Sewn hole counts differ: one piece has 12 holes on this stretch and the other 11.">
<br><b>Mistakes caught before you cut</b><br>
Each problem says where it is, why it matters and what to do about it.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/images/seams.png" alt="A card pocket selected, sewn to the outer on three sides. Each side reads the same number of holes on both pieces, 12 = 12, 27 = 27 and 12 = 12, with no drift.">
<br><b>Seams that line up</b><br>
Sew two pieces together on screen, and LeatherCAD counts the holes on both sides for you.
</td>
<td width="50%" valign="top">
<img src="docs/images/paper.png" alt="A long wallet laid out on two sheets of A4, each piece where it will print, with a box to measure at the foot of each sheet.">
<br><b>The paper, before you print</b><br>
See each piece where it will print. One too big for a sheet goes across several, to tape together.
</td>
</tr>
</table>

<details>
<summary><b>Everything else it does</b></summary>
<br>

- **Parts that know what they are.** Outlines from rectangles, circles, arcs and polylines.
  Cut-outs, folds, marking lines, hardware holes, text and dimensions belong to the part they're
  drawn on.
- **Alignment marks** to glue two sewn pieces by.
- **Pockets that hold their card.** Say what a pocket is for, and it is checked against the
  stitching (geometrically: see the [known limitations](docs/getting-started.md#known-limitations)).
- **Placed like a drawing program, exact like CAD.** Smart guides line pieces up as you drag them,
  arrow keys nudge, and a typed position or distance puts a piece exactly. Copy and paste between
  projects, duplicate and repeat.
- **Millimetres or inches** on screen, fractions included.
- **Bring patterns in, and reuse them.** Import an SVG from Inkscape or Illustrator at its true
  size, and save a piece as a template to insert into any project.
- **Know the paper first.** It says what each paper choice prints, such as *3 sheets of A4*, and
  marks taped sheets with registration crosses.
- **Print without a print dialog.** On Linux and macOS, LeatherCAD sends the PDF to the printer with
  scaling turned off. On Windows and in the Flatpak, save the PDF and print it at 100 %.
- **Export for cutters and editors.** A vector PDF on A5, A4, A3, Letter or Legal. SVG and DXF in
  millimetres, with one layer for each role; a hole set given its iron's tooth is cut as that tooth.
- **Your work is kept.** Closing with unsaved changes asks first. After a crash, LeatherCAD offers
  your unsaved work back.

</details>

## Does it really print at 1:1?

That's the whole point of it: a line drawn as 100 mm should measure 100 mm on paper. You don't have
to take my word for it. **Every sheet has a 100 × 5 mm box at its foot**, so put a steel rule on it.

<p align="center">
<img src="docs/images/print.png" width="640" alt="The foot of a printed sheet: the wallet's card pocket, with its thumb scoop, stitch holes and a dimension of 95.0, and under it a box marked Print at 100 %, this box is 100 × 5 mm.">
</p>

- **Never scaled to fit.** A big piece gets more sheets, not a smaller drawing.
- **Millimetres throughout.** Pixels exist only on screen, never in your pattern.
- **Measured by machine.** Tests export a print and measure the file: on Linux with every change, and
  on Windows and macOS in the nightly runs.
- **Measured by hand.** I print test sheets from Linux and check them with a steel rule. My
  [log](docs/print-verification-log.md) says what I've measured, and what I still have to.

I haven't measured a print from Windows or macOS yet. **If you make one, I'd love to hear what your
rule says**: [open an issue](https://github.com/crnlsp/leathercad/issues/new/choose).

## Download

Get the file for your system from the
**[latest release](https://github.com/crnlsp/leathercad/releases/latest)**.

| System | File |
|---|---|
| Windows 10 and 11 | `.exe` (the Microsoft Store listing is not live yet) |
| macOS 12 or newer, Apple silicon and Intel | `.dmg` |
| Ubuntu | `.deb` |
| Any Linux | `.AppImage` (needs FUSE 2) or `.flatpak` |

> [!NOTE]
> The installers aren't code-signed, so Windows and macOS warn you the first time you open
> LeatherCAD. [Getting started](docs/getting-started.md#1-install) shows how to open it past the
> warning, and how to check that your download is the one this repository built.

The same guide says [how well each system is supported](docs/getting-started.md#supported-systems),
and walks you through your first pattern.

## Translations

I'd love LeatherCAD to feel at home in your language. **If you speak one of these, you can help, and
you don't need to write any code.**

| | Language | Translated | Read by a native speaker? |
|---|---|---:|---|
| 🇬🇧 | English | 100 % | It's the original, in British spelling |
| 🇵🇱 | Polski | 92.2 % | Not yet: it's on my list. *Mówisz po polsku?* |
| 🇩🇪 | Deutsch | 91.9 % | Not yet. *Sprechen Sie Deutsch?* |
| 🇷🇺 | Русский | 92.4 % | Not yet. *Говорите по-русски?* |
| 🇫🇷 | Français | 91.3 % | Not yet. *Vous parlez français ?* |
| 🇪🇸 | Español | 92.5 % | Not yet. *¿Hablas español?* |
| 🇧🇷 | Português (Brasil) | 92.2 % | Not yet. *Você fala português?* |
| 🌍 | Yours? | | [Let's add it](docs/localization.md) |

I made these with AI's help and checked the spelling and grammar with Hunspell and LanguageTool. The
Russian one is built on [F1ystar's work](https://github.com/crnlsp/leathercad/pull/87): thank you!
But leathercraft has its own words, and only someone who uses them at the bench knows which ones
sound right.

- **Spotted something odd?** [Tell me](https://github.com/crnlsp/leathercad/issues/new/choose) the
  word, where you saw it and what you'd say instead. Even *"this reads wrong"* helps.
- **Want to fix it yourself?** Each language is
  [one text file](https://github.com/crnlsp/leathercad/tree/develop/apps/desktop/src/locales), and
  you can edit it right on GitHub. One word is a welcome pull request.
- **Is your language missing?** [Translating LeatherCAD](docs/localization.md) shows how to start it.

To switch, choose *Settings › Language*, or let LeatherCAD follow your system. New features arrive in
English first, so these numbers move, and anything not translated yet shows in English. Printed
patterns stay in English.

## Contributing

**You don't have to be a programmer to help.** LeatherCAD gets better every time someone uses it and
tells me what happened, so any kind of testing is more than welcome. Rough notes are fine, and so is
imperfect English.

- **Try it and tell me.** Install it, draw something, try to break it. If a button confused you, I
  want to know that as much as I want to know about a crash. Choose *Report a problem* in the app, or
  [open an issue](https://github.com/crnlsp/leathercad/issues/new/choose).
- **Make something with it.** Print a pattern, cut it in leather, and tell me how it went. I'd love to
  see it in [Discussions](https://github.com/crnlsp/leathercad/discussions).
- **Measure a print.** Put a steel rule on the 100 mm box and
  [send me the number](https://github.com/crnlsp/leathercad/issues/new/choose), with your system and
  your printer. Windows and macOS are the ones I need most.
- **Translate it.** Even [one word](#translations) counts.
- **Share an idea.** [Tell me](https://github.com/crnlsp/leathercad/issues/new?template=feature_request.yml)
  what you're trying to make, and what would make it easier.
- **Write code.** [CONTRIBUTING.md](CONTRIBUTING.md) gets you set up, and says why pull requests go
  into `develop`. The [roadmap](docs/roadmap.md) says what's next, the
  [architecture](docs/architecture.md) and the [decision records](docs/adr/) say how it works and
  why, and the [glossary](docs/glossary.md) explains the leathercraft words.

Whatever you bring, thank you. It really does help.

Found a security problem? Please report it privately; see [SECURITY.md](SECURITY.md).

## AI-assisted development

LeatherCAD is my independent open-source project. I set its direction, make its design decisions,
decide which changes go in, and I'm responsible for every release.

Claude Code (Anthropic) and Codex (OpenAI) help me with implementation, refactoring, testing,
documentation and review. Their work goes through the same review and checks as any other change, and
commits made with their help say so. Using these tools does not mean Anthropic or OpenAI own,
maintain or endorse LeatherCAD.

## Licence

[Apache-2.0](LICENSE). The interface and every printed word use IBM Plex Sans, under the
[SIL Open Font Licence](assets/fonts/OFL.txt). *Help → About LeatherCAD → Third-party notices* lists
everything else the app ships.

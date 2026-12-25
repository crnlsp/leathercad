# 18. The interface's words: a catalogue per language, and no words below the app

**Status:** Accepted
**Date:** 2026-09-30
**Amended:** 2026-11-04 — U.26: production languages and non-blocking coverage
**Amended:** 2026-12-23 — Q51, E9: an unfinished language is offered as a preview
**Amended:** 2026-12-24 — Q51: Portuguese (Brazil), and a system in another region of a language offered

## Context

Every word LeatherCAD showed was English, written where it was shown — in React components, in the
main process's menu and dialogs — and some of it below the app entirely: the domain's problem
catalogue (`problems/messages.ts`), the export's wording of the sheet plan for Parts, the document's
undo labels, and an editor refusal that passed "An outline" to the domain as a fact. A translation
could not reach any of it without editing application code, and the layers the architecture keeps
pure were quietly one language.

The interface is to be translatable by the people who use it — Polish, German, Spanish and Russian
are the first asked for — without another rewrite, and without a contributor having to understand the
code. U.26 registers English, Polish, German, Russian, French and Spanish for production; Q51 adds
Portuguese (Brazil).

## Decision

**One catalogue per language, as JSON, in `apps/desktop/src/locales/`**, named by its BCP 47 tag:
`en.json`, `pl.json`, `pt-BR.json`. `en.json` is the source: every key exists in it.

**A translation is not a supported language.** The languages LeatherCAD offers are a registry the
project owns, `SUPPORTED_LANGUAGES` in `shared/i18n.ts`: each entry a tag, the language's name in
itself as Settings lists it, and its file, imported by name. Only those are offered in Settings,
followed by *Follow system*, accepted in `preferences.json`, and carried by a release. A file with
no entry is a translation in progress: it can be contributed, merged and kept up with English on its
own, and becomes a language only when a maintainer has reviewed it and adds it — so terminology
and language registration are the project's call, not a file's. Registration does
not depend on completeness: missing translations never remove a registered language. A development build
(`pnpm dev`) also lists every file not in the registry, marked *not yet supported*, so a
translator can try theirs in the app; a production build leaves them out entirely — it neither lists
nor bundles them.

**A supported language below 95 % of messages is offered as a *preview*** (E9). Settings ›
Language labels it so, in its own words, says what that means beside the link to help translate, and
says so when *Follow system* lands on one. Nothing else changes: it can still be chosen, is still
followed from the system and still falls back to English. The label is computed from the catalogue
by `isPreview` (`shared/i18n.ts`), with the count `pnpm locales:report` prints, so a language gains
or loses it with no list to keep. It is computed when the Language page opens, not at start. A
*preview* is a registered language that is unfinished; a file not in the registry is
*unregistered*.

**The format is i18next's JSON v4**, the one translation tools already read: nested keys,
`{{name}}` placeholders, and a plural as one key per CLDR form (`_one`, `_few`, `_many`, `_other`).
The app does not use i18next. The runtime is `apps/desktop/src/shared/i18n.ts`, using the
platform's `Intl`:

- **Plurals** by `Intl.PluralRules` for the language, so Polish gets `few` and `many` and English
  does not have to write them.
- **Counts** — whole numbers in placeholders — grouped by `Intl.NumberFormat`; a fraction, a length
  and an area keep the house format, below, without grouping: "1.620 mm" for 1620 reads as 1.62. **Lists** by `Intl.ListFormat`, **dates** by
  `toLocaleString`, and **language names** by `Intl.DisplayNames` — each language listed in Settings
  by its own name, so a maker can find theirs whatever the window is in.
- **Fallback, key by key, to English.** A key a language lacks shows in English, never as a key.
  English is always there: it is the first entry of the registry, and cannot be left out of it.
  A plural family falls back as a whole, using **English plural rules**. An incomplete translated
  family also falls back as a whole at runtime; validation rejects it. Never mix a translated
  `_other` with an English `_one`, or select English singular using Russian rules for 21.
  Placeholder numbers continue to use the selected interface locale even in fallback text.
- **Language names from the registry.** A supported language is listed by the name its entry
  gives; `Intl.DisplayNames` supplies only its name in the interface's language (`Polski —
  Polish`), and a preview's name, which has no entry to come from.
- **Typed keys.** `MessageKey` is derived from `en.json`: a key that does not exist does not compile,
  and a table typed over ids — problem codes, tool ids, undo actions — fails to compile when an id
  has no words.

**Only the app speaks a language.** Everything below `apps/desktop` reports facts, and the app words
them:

| What | Was | Now |
|---|---|---|
| Problems | `domain/problems/messages.ts` | `renderer/src/problemText.ts`, words under `problems.<CODE>` |
| The loader's refusal | a sentence from the catalogue | `InvalidProjectFileError.refusal` (and `.problems` for a broken design), worded by `renderer/src/fileErrorText.ts` (U.24h) |
| A refusal from the main process or the operating system | its English message, shown as it was | a code — Node's (`ENOENT`, `EACCES`, …) or the main process's own (`shared/refusals.ts`), since only an error's message crosses IPC — worded by the same function (U.24h) |
| Parts' and the Sheets view's paper wording | `describePrintStatus`, `describeSheets`, … in export | `renderer/src/sheetWords.ts` |
| Undo labels | English in `document` | `HistoryLabel` — an action and the name or count it needs |
| A drawing refusal's subject | "An outline" as a fact | `drawing: 'outline' \| 'seam' \| 'cut-out'` |
| A piece's caption on the board (U.2) | `describePart`, `describeStitching` in render | `renderer/src/captionWords.ts` from `stitchingOf`, words under `caption.*` |

**The language is a preference**, in `preferences.json` like the others (`language`: `system` or a
supported tag), applied at once from Settings → Language. *Follow system* follows Electron's
`app.getPreferredSystemLanguages()`, read in the main process and handed to the renderer, so the two
resolve the same language. The resolved locale keeps the system's region when the system speaks
that language — English on a British system writes dates as `en-GB` does. A system that speaks another
region's form of an offered language gets that language, not English: `pt` and `pt-PT` read
`pt-BR`, with Portugal's dates. The main process has its
own translator for macOS's menu and its dialogs, and rebuilds the menu when the language changes.

**English is the single source of truth.** Feature pull requests need only update `en.json`;
updates to other languages are optional and may arrive separately. Every locale, including a
registered production locale, may omit a whole message or plural family. Missing translations use
English and never block ordinary pull requests or releases.

**Structural integrity stays blocking.** `pnpm test locales` checks every file, registered or not,
using `shared/catalogue.ts`: valid JSON, known keys and groups, nonempty strings, valid tags,
matching placeholders and complete CLDR families where a plural is translated. Polish and Russian
families require `_one`, `_few`, `_many`, `_other`; German and English require `_one`, `_other`.
French requires `_one`, `_many`, `_other`: zero and fractions below two use `one`, while exact
integer multiples of one million use `many` with the runtime's standard notation.
Spanish also requires `_one`, `_many`, `_other`, with `one` only for 1 and `many` for exact
integer multiples of one million; zero and other fractions use `other`. Portuguese requires the
same three, with `one` as French has it.
`count` may be implicit in a plural form, as in “one hole”; other placeholders must be retained.
Missing entire messages are tested as valid. The registry must still name real, valid catalogues.

**Coverage is informational.** `pnpm locales:report` uses the same structural validator, counts a
plural family once and lists required plural forms, missing message keys and structural errors. English copies are
reported as untranslated, even for shared words, keycaps, acronyms and placeholder-only labels;
whitespace-only changes, including nonbreaking spaces, do not count as translations.
These conservative figures are not a release gate; they decide only the *preview* label, above. `pnpm locales:report --review pl` produces a
side-by-side Markdown table for review. See [the translation guide](../localization.md).

**Development overflow preview.** In addition to unregistered files, `pnpm dev` offers
*English (expanded)* (`en-XA`), with words lengthened by about 40 % and placeholders preserved.
It is generated from English, is not a supported preference in production and is removed from
production bundles. Production explicitly imports all registered catalogues.

## Consequences

- A contributor adds a translation by adding one file, running one command and trying it in
  `pnpm dev`; the README says how. Making it a supported language is one registry entry, by a
  maintainer, after review — the only code a language ever needs.
- `.lcp` files are unaffected: nothing in a document, in `persist` or below depends on the
  interface's language, and a project opens the same in all of them.
- **Paper keeps its own language, English.** The PDF's footer, part captions and tape-join labels,
  and the Sheets view's picture of them, are drawn by `export` and `render` from glyph outlines
  extracted for Latin (ADR 0011), and since 2026-12-24 for Cyrillic, so that a name a maker types in Russian
  prints. Whether paper should follow the interface at all is left for when a language needs it. *Since
  U.2 (1.5):* the Design board's own captions — "Card pocket ×2" over "52 holes · 3.85 mm" — are
  screen text and the interface's words; only paper still says "Card pocket — cut 2" in English.
- **Data names and filename defaults stay English**: *Untitled.lcp*, *Part 1*, *Stitch line*.
  They can become the maker's saved data, so the save dialog's unnamed-file suggestion explicitly
  uses English. Since 8.12, an unnamed project starts with an empty name: its tab displays a
  translated *Untitled* placeholder, and the first save takes its name from the chosen filename.
  That interface placeholder is not written into the document by changing language.
- **Numbers keep the house format**: a decimal point, a true minus (`−3.85 mm`), in a message's
  placeholders too, so `1.8 %` matches the `3.85 mm` beside it. Fields already accept
  a decimal comma. Writing a comma where the language does needs the fields, the readouts and the
  canvas to change together, and is not done here.
- **A length in a message is given in millimetres and written in the maker's unit** (9.32):
  `t(key, { width: reading(mm) })`, from `shared/lengths.ts`, where the translator writes the number
  *and* names the unit. So no message says "mm" after a placeholder, in any language, unless it
  quotes something printed; `lengths.test.ts` holds both.
- A string with markup inside it is split around a `{{placeholder}}` the component fills — the
  sample link in Parts, the invitation in Settings — rather than carrying HTML in a translation.
- English-only feature work stays independent of translation work. Missing translations show
  English; structural mistakes still fail. Native-speaker corrections and terminology improvements
  are welcome in separate pull requests.
- An audit test (`renderer/src/untranslated.test.ts`) parses the renderer's JSX and fails on words
  written into it, so the catalogue stays the only place the interface's words are.

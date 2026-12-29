# Translating LeatherCAD

English (`apps/desktop/src/locales/en.json`) is the single source of truth. Feature PRs need only
update English. Updating a translation in the same PR is optional;
translations can follow separately. Missing translations use English. Coverage is informational and never a
development or release blocker. Structural integrity is mandatory.

The implementation and boundaries are in [ADR 0018](adr/0018-interface-language.md). No translation
service or new dependency is needed to contribute.

## Workflow

1. Edit `pl.json`, `de.json`, `ru.json`, `fr.json`, `es.json` or `pt-BR.json`, preserving nesting and keys. New languages
   use a BCP 47 filename. Do not add metadata to a catalogue: every leaf is a UI message.
   When an English key is removed or renamed, remove obsolete translation keys too; adding a
   replacement translation remains optional.
2. Keep `{{placeholders}}`, including their spelling. Translate surrounding words, never IDs,
   diagnostic codes, file extensions, units, keyboard bindings or saved project data. A plural's
   count can be implicit in a phrase such as “one hole”; preserve every other placeholder.
3. Translate a whole logical message. A plural needs every category from `Intl.PluralRules`:
   English/German: `_one`, `_other`; Polish/Russian: `_one`, `_few`, `_many`, `_other`.
   French: `_one`, `_many`, `_other`. French `one` includes 0 and fractions below 2;
   `many` includes exact integer multiples of one million, with wording such as “de trous”.
   Spanish: `_one`, `_many`, `_other`. Spanish `one` is 1; `many` includes exact integer
   multiples of one million. Zero and fractions use `other`.
   Portuguese: `_one`, `_many`, `_other`. Portuguese `one` includes 0 and fractions below 2, as
   French does, so keep `{{count}}` in it wherever zero can be shown. Russian `one` includes 21, 31
   and so on: keep `{{count}}` there too. In all of these, `many` takes *de*: *1 000 000 de piezas*.
   Never assume a language has English's categories. The report prints the runtime's required
   forms; check the actual locale with `new Intl.PluralRules(tag).resolvedOptions().pluralCategories`.
   Missing a whole family is allowed; an incomplete family fails validation. `_other` includes
   fractions, not a substitute for Polish/Russian integer forms.
4. Run `pnpm test locales i18n untranslated`. Unknown keys/groups, invalid JSON, empty/non-string
   values, placeholder mistakes and malformed plurals fail. Missing messages pass for all locales.
5. Run `pnpm locales:report` to see total, translated, missing, percentage, missing logical keys
   and structural errors for every catalogue. English copies are conservatively uncounted,
   including shared words such as German *Name*, keycaps, symbols and placeholder-only labels.
   Changing only whitespace, including French nonbreaking spaces, does not count as translation.
   The report exits successfully even for structural findings; the tests remain the blocking check.
6. Review strings side by side, for example:

   ```bash
   pnpm locales:report --review pl > /tmp/leathercad-polish-review.md
   ```

   This lists all forms, using English `_other` as context for `_few` and `_many`. Each catalogue
   can be reviewed in any language this way, for example `pnpm locales:report --review fr`.
   English singular is context only: it does not imply that the target's `one` means exactly 1.
   Polish is awaiting the maintainer's personal review; no human review is claimed.
7. Try `pnpm dev` and Settings → Language. Registered languages ship even if coverage later drops;
   unregistered files are listed in development only, as not yet supported. *English (expanded)* lengthens words about 40 %
   for overflow testing and is absent in production. Check 860 × 600 and a normal desktop window.
8. Open a separate translation PR into `develop`. Native-speaker corrections and better domain
   terminology are welcome. Describe any context-sensitive decisions.

To register another production language, import its catalogue and add its own-language name to
`SUPPORTED_LANGUAGES` in `shared/i18n.ts`. Add it to the Windows installer and the Store package
(`installerLanguages` and `appx.languages` in `apps/desktop/electron-builder.config.mjs`, and the
folder rule in `build/installer.nsh`, by its LCID); `packaging.test.ts` holds both to the registry. Extend the production-registration assertion in
`shared/i18n.test.ts`, and the catalogue/locale list in `e2e/localization.spec.ts`; its existing
scenarios then cover switching, persistence, system detection, data round trips and both window
sizes. Check all required plural categories, zero, fractions and large counts. Update the language
list, terminology and provenance below. Registration has no coverage-percentage threshold, but a
registered language below 95 % of messages is labelled *Preview* in Settings (ADR 0018); the label
is its own `settings.language.preview` message, and goes by itself once the report reaches 95 %.

## Voice and UI wording

Use sentence case, short action labels and natural technical language. English uses British
spelling (*centre*, *millimetres*). German uses standard German for Germany; explanatory sentences
use polite *Sie*, and action labels use infinitives. Polish and Russian instructions use a
consistent singular imperative. Match the source's warning severity and negation. Destructive
actions say what is lost; preserve distinctions between removing a list entry, deleting work and
moving a file to the system trash.

French uses standard French for France, infinitives for actions and polite *vous* in instructions.
Use nonbreaking spaces inside « guillemets » and before `: ; ! ? %`. Keep nominal *pas* (the griffe's
*entraxe*) distinct from achieved *espacement réel*, and *patron* distinct from reusable *modèle*.
Displayed special keys use conventional French names such as *Maj*, *Entrée*, *Échap* and *Suppr*;
their binding identifiers and actual key events stay unchanged.

Spanish uses consistent informal singular instructions and infinitives for actions. Use *patrón*
for a design and *plantilla* for a reusable project, *línea de puntadas* for a stitch line and
*costura* for mating runs sewn together. Keep *paso nominal* distinct from *separación real*,
*Voltear* distinct from linked *Reflejar*, and *hoja* distinct from a PDF *página*. The catalogue
uses *tenedor de costura* for a pricking iron, shortened to *tenedor* in controls, and *rebajado*
for skiving. Displayed keys use *Intro*, *Mayús*, *Supr*, *Inicio*, *Fin* and *Retroceso*;
the binding IDs stay unchanged. Further native-speaker craft terminology review is welcome.

German key names are those printed on a German keyboard: *Strg*, *Umschalt*, *Eingabe*, *Entf*,
*Pos1*. Polish, Russian and Brazilian keyboards print the English ones, which stay.

Brazilian Portuguese uses *você* in sentences and infinitives for actions. *Molde* is the pattern
and *modelo* the reusable project. *Linha de costura* is the stitch line, as pattern makers say
it; because it also means sewing thread in everyday use, thread is always *fio*. *Costura* is the
seam. The iron is a *garfo de costura*, shortened to *garfo*; a round punch is a *vazador*.
*Virar* flips and *Espelhar* makes the linked mirror. The Design view is *Desenho*, because
*Projeto* is the project. Quotation marks are “ ”.

Quote a control's name when it stands inside a sentence, wherever leaving it bare could read as
part of the sentence. *Not now deletes the saved copy* became “now it does not delete the copy” in
Portuguese and Spanish: exactly the reverse. Names that come from a project (`{{featureName}}`,
`{{fold}}`) cannot be inflected, so in Polish and Russian put the noun they name before them:
*У сгиба {{fold}}*. A built-in template's own names, such as “Hole line”, stay in English in every
translation, because that is what the project shows.

Use `…` on menu commands opening another choice or dialog. Do not add ellipses to tool names or
navigation labels simply because they change a view. Preserve technical acronyms and units such
as PDF, SVG, DXF and mm. Keyboard keycaps generally keep the physical key label; translate actions
such as dragging and scrolling. Do not force distinct English concepts into a single translated
term just to shorten a control. Fix the layout if reasonable wording does not fit.

## Canonical terminology

The [glossary](glossary.md) defines the concepts; this table supplies the translation vocabulary.
Inflections and context may change the form, not the concept.

| English | Polish | German | Russian | French | Spanish | Portuguese (Brazil) |
|---|---|---|---|---|---|---|
| Project | Projekt | Projekt | Проект | Projet | Proyecto | Projeto |
| Part / physical piece | Część | Teil | Деталь | Pièce | Pieza | Peça |
| Pattern | Wykrój | Schnittmuster | Выкройка | Patron | Patrón | Molde |
| Template, reusable starting project | Szablon | Vorlage | Шаблон | Modèle | Plantilla | Modelo |
| Feature | Element | Element | Элемент | Élément | Elemento | Elemento |
| Outline, outer cut contour | Obrys | Umriss | Внешний контур | Contour extérieur | Contorno | Contorno |
| Cut-out, inner contour | Wycięcie | Ausschnitt | Вырез | Découpe intérieure | Vaciado | Recorte |
| Stitch line | Linia szycia | Nahtlinie | Линия строчки | Ligne de couture | Línea de puntadas | Linha de costura |
| Seam, mating runs sewn together | Szew | Naht | Шов | Couture | Costura | Costura |
| Seam allowance | Zapas na szew | Nahtzugabe | Припуск на шов | Marge de couture | Margen de costura | Margem de costura |
| Stitch margin | Margines szycia | Nahtabstand zum Rand | Отступ строчки от края | Retrait de couture | Retiro de puntadas | Recuo da costura |
| Pricking iron | Wybijak | Prickeisen | Строчный пробойник | Griffe à frapper | Tenedor de costura | Garfo de costura |
| Pitch, nominal tooth distance | Rozstaw nominalny | Nennabstand | Номинальный шаг | Pas nominal (entraxe) | Paso nominal | Passo nominal |
| Spacing, achieved hole distance | Rozstaw rzeczywisty | Istabstand | Фактический шаг | Espacement réel | Separación real | Espaçamento real |
| Stitch hole | Otwór do szycia | Nahtloch | Отверстие под строчку | Trou de couture | Agujero de puntadas | Furo de costura |
| Hardware hole | Otwór pod okucie | Beschlagloch | Отверстие под фурнитуру | Trou de quincaillerie | Agujero para herraje | Furo para ferragem |
| Row of holes, along marking line | Rząd otworów | Lochreihe | Ряд отверстий | Rangée de trous | Fila de agujeros | Fileira de furos |
| Fold line | Linia zgięcia | Falzlinie | Линия сгиба | Ligne de pli | Línea de pliegue | Linha de dobra |
| Marking line | Linia oznaczenia | Markierungslinie | Линия разметки | Ligne de marquage | Línea de marcado | Linha de marcação |
| Skive, thin the leather | Ścienianie skóry | Schärfen | Спуск кожи | Parage | Rebajado | Chanfro |
| Construction guide | Prowadnica | Hilfslinie | Направляющая | Guide | Guía | Guia |
| Alignment mark, on leather | Znak dopasowania | Ausrichtungsmarkierung | Метка совмещения | Repère d’alignement | Marca de alineación | Marca de alinhamento |
| Registration mark, paper joining | Znak pasowania | Passermarke | Метка совмещения листов | Repère d’assemblage | Marca de registro | Marca de registro |
| Sheet, physical paper | Arkusz | Bogen | Лист | Feuille | Hoja | Folha |
| Flip, reflect in place, no link | Odwróć | Spiegeln | Отразить | Retourner | Voltear | Virar |
| Mirror, linked counterpart | Odbicie powiązane | Verknüpft spiegeln | Связанное отражение | Symétrie liée | Reflejar | Espelhar |
| Duplicate, independent copy | Powiel | Duplizieren | Дублировать | Dupliquer | Duplicar | Duplicar |
| Copy, clipboard | Kopiuj | Kopieren | Копировать | Copier | Copiar | Copiar |
| Save, editable project | Zapisz | Speichern | Сохранить | Enregistrer | Guardar | Salvar |
| Export, another output format | Eksportuj | Exportieren | Экспортировать | Exporter | Exportar | Exportar |
| Problems, diagnostic list | Problemy | Probleme | Проблемы | Problèmes | Problemas | Problemas |
| Skive band | Pas ścieniania | Schärfstreifen | Полоса спуска | Bande de parage | Franja de rebajado | Faixa de chanfro |
| Grain direction | Kierunek włókien | Faserrichtung | Направление волокон | Sens de la fibre | Dirección de la fibra | Sentido da fibra |
| Fold allowance | Zapas na zgięcie | Falzzugabe | Припуск на сгиб | Marge de pli | Margen de pliegue | Margem de dobra |
| Ease, room in a pocket | Luz | Spielraum | Запас | Aisance | Holgura | Folga |
| Drift, of paired holes | Rozbieżność | Abweichung | Расхождение | Écart | Desfase | Desencontro |
| Tooth of an iron / its slit | Ząb / szczelina | Zahn / Schlitz | Зуб / прорезь | Dent / fente | Diente / ranura | Dente / rasgo |
| Round punch | Wybijak okrągły | Locheisen | Пробойник | Emporte-pièce | Sacabocados | Vazador |
| Thread | Nić | Garn | Нить | Fil | Hilo | Fio |
| Lining | Podszewka | Futter | Подкладка | Doublure | Forro | Forro |
| Sheath | Pochwa na nóż | Messerscheide | Ножны | Étui de couteau | Funda de cuchillo | Bainha de faca |
| Welt, between a sheath’s layers | Przekładka | Keder | Прокладка | Trépointe | Vira | Vira |
| Gusset, of a bag | Klin | Seitenstreifen | Ботан | Soufflet | Fuelle | Fole |
| Panel, the piece a gusset is sewn round | Druga część | Das andere Teil | Другая деталь | L’autre pièce | La otra pieza | A outra peça |
| Edge turned out / in, at a right angle | Brzeg odgięty na zewnątrz / do wewnątrz | Rand rechtwinklig nach außen / innen abgewinkelt | Край отогнут наружу / внутрь | Bord plié à angle droit vers l’extérieur / l’intérieur | Borde doblado en ángulo recto hacia fuera / dentro | Borda dobrada em ângulo reto para fora / dentro |
| Tape join, where two sheets meet on the board | Sklejenie arkuszy | Bögen zusammenkleben | Склейка листов | Raccord des feuilles | Unión de hojas | Emenda das folhas |
| Turned end, folded back on itself | Zawinięty koniec | Umgeschlagenes Ende | Подогнутый конец | Extrémité rembordée | Extremo vuelto | Ponta virada |
| Fit a gusset / its fit | Dopasować / dopasowanie | Anpassen / Anpassung | Подогнать / подгонка | Ajuster / ajustement | Ajustar / ajuste | Ajustar / ajuste |
| Stud, a flap’s screw stud | Guzik Sam Browne | Knopfniete | Кобурная кнопка | Bouton de col | Botón Sam Browne | Botão Sam Browne |
| Keeper, of a strap | Szlufka | Schlaufe | Шлёвка | Passant | Trabilla | Passador |
| Between the lugs, of a watch | Rozstaw uszu | Bandanstoß | Между ушками | Entre-cornes | Entre asas | Entre as garras |
| Smart guides | Inteligentne prowadnice | Intelligente Hilfslinien | Умные направляющие | Guides intelligents | Guías inteligentes | Guias inteligentes |
| Preview, an unfinished language | Wersja wstępna | Vorschau | Предварительная версия | Aperçu | Versión preliminar | Versão preliminar |
| Error / warning / information | Błąd / ostrzeżenie / informacja | Fehler / Warnung / Hinweis | Ошибка / предупреждение / примечание | Erreur / avertissement / information | Error / advertencia / información | Erro / aviso / informação |
| Hardware: a snap, rivet or screw | Okucie | Beschlag | Фурнитура | Quincaillerie | Herraje | Ferragem |
| Cap, the head of a snap or rivet | Główka | Kappe | Шляпка | Calotte | Cabeza | Cabeça |
| Post, what goes through the hole | Trzpień | Stift | Ножка | Tige | Vástago | Haste |
| Ring or buckle a fold goes round | Kółko / klamra | Ring / Schnalle | Кольцо / пряжка | Anneau / boucle | Anilla / hebilla | Argola / fivela |
| Board, the drawing area | Obszar roboczy | Zeichenfläche | Поле | Plan | Tablero | Prancheta |

A gusset's **panel** is always “the other piece”, never the word for a panel of the window: a seam
has two pieces, so it is exact. A gusset's **turned edge** is a flange at a right angle, and never
takes the word for an edge folded back on itself (*rembordé*, *umgeschlagen*), which is another
construction. A **tape join** always names the sheets: drawn over a piece, “join line” or “glue line”
reads as an instruction for the leather. A stud is not a snap.

*Part* and *piece* both refer to a physical leather component; English retains *Parts* as the
panel/domain name and *piece* in craft instructions. *Pattern* is the design; *template* is a
reusable starting project. *Cut contour* is the geometric category; *outline* and *cut-out* are
its outer and inner roles. *Holes* is adequate when the surrounding control already establishes
stitching; hardware holes and rows of holes remain distinct. *Move* is the action and *position*
is a coordinate; the mathematical term *translate* does not replace either in UI copy.

## Provenance and review

The messages 1.9 added or changed were written in all six languages with AI assistance and read a
second time beside the English. They were not run through Hunspell or LanguageTool, or translated
back, and no native speaker has reviewed them. The rest of this section is about the messages
before them.

Every translation was prepared with AI assistance, and checked with Hunspell dictionaries,
LanguageTool and a second AI-assisted reading that translated it back. No native speaker has
reviewed any of them: corrections are welcome. Russian incorporates F1ystar's work from [PR #87](https://github.com/crnlsp/leathercad/pull/87),
head `27b72f5df653ee9056618b68cac52514f7a80b71`. Compatible translations were reused; newer
messages, changed behavior and plural families were reconciled against current English. The
review's missing `_few`/`_many` and production-registration findings are addressed here. This is
not an entirely new Russian translation, nor a claim of native-language approval.

Polish is prepared for the maintainer's personal review. Use the review command above to inspect
every string. Actual checks and limitations are recorded in
[localization-verification.md](localization-verification.md).

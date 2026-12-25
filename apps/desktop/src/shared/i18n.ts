import de from '../locales/de.json';
import en from '../locales/en.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import pl from '../locales/pl.json';
import ptBR from '../locales/pt-BR.json';
import ru from '../locales/ru.json';

import { formatEditable } from '@leathercad/core';

import { belowPreviewLine, catalogueCoverage, flatten, type Catalogue } from './catalogue.js';
import { METRIC, writeLength, type Length, type Units } from './lengths.js';
export { flatten, type Catalogue } from './catalogue.js';

/**
 * The interface's words, in the maker's language (ADR 0018).
 *
 * One catalogue per language, as JSON in `src/locales/`, named by its BCP 47
 * tag: `en.json`, `pl.json`, `pt-BR.json`. English is the source — every key
 * exists in it — and any other language falls back to it key by key.
 *
 * **A file is a translation, not a language LeatherCAD supports.** The
 * languages the app offers are the project's: `SUPPORTED_LANGUAGES`, below,
 * reviewed and added one by one. A file waiting for that is shown only by a
 * development build, marked unregistered, so it can be tried in the app. A
 * supported language that is not finished is a *preview* (`isPreview`).
 *
 * The files are i18next's JSON v4, so translation tools read them as they are:
 * nested keys, `{{name}}` placeholders, and a plural as one key per CLDR form —
 * `_one`, `_few`, `_many`, `_other` — chosen by `Intl.PluralRules`. Keys are
 * typed from the English file, so a key that does not exist does not compile;
 * `src/locales/locales.test.ts` holds every other file to the English one.
 *
 * Only the application speaks a language. The document, its file and every
 * package below the app report what happened as facts — a problem code, an
 * undo step's action — and the words are chosen here. A project opens the same
 * in every language.
 */

/** The language every key exists in, and the one any other falls back to. */
export const SOURCE_LOCALE = 'en';

/** The language preference that follows the operating system. */
export const SYSTEM_LANGUAGE = 'system';

type Leaf<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaf<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

type WithoutPlural<K extends string> = K extends `${infer Base}_${Intl.LDMLPluralRule}` ? Base : K;

/** Every message, by its dotted path; a plural by its key without the form. */
export type MessageKey = WithoutPlural<Leaf<typeof en>>;

/**
 * What a message fills its `{{placeholders}}` with. A number is written as the
 * language writes it, and a length in the unit the maker reads, which it names.
 */
export type Params = Readonly<Record<string, string | number | Length>>;

export type Translate = (key: MessageKey, params?: Params) => string;

/** The interface in one language. */
export interface I18n {
  /**
   * A BCP 47 tag: the catalogue's language, in the system's regional form when
   * the system speaks it — `en-GB` on a British system. For `Intl` and for
   * the document's `lang`.
   */
  readonly locale: string;
  readonly t: Translate;
  /** Items joined as this language joins them: `a, b and c`, or `a, b, c` for a unit list. */
  readonly list: (items: readonly string[], type?: Intl.ListFormatType) => string;
  /** The units the maker reads (9.32). */
  readonly units: Units;
  /** A length outside a message, in the maker's unit. */
  readonly length: (length: Length) => string;
}

/** A language the maker can choose. */
export interface Language {
  /** Its BCP 47 tag, which names its file: `pl` for `pl.json`. */
  readonly tag: string;
  /** Its name in itself, as Settings lists it: `Polski`, `Deutsch`. */
  readonly name: string;
  /** The file's contents. */
  readonly messages: unknown;
  /** Not supported yet: a translation file a development build shows to try. */
  readonly unregistered?: true;
}

/**
 * The languages LeatherCAD supports (ADR 0018): the only ones a release offers
 * in Settings, follows the system into, or carries. Owned by the project —
 * a translation file alone is not one of them. A language joins when its file
 * is structurally valid and registered explicitly, even when incomplete: one
 * entry here, and its file imported above.
 */
export const SUPPORTED_LANGUAGES: readonly Language[] = [
  { tag: 'en', name: 'English', messages: en },
  { tag: 'pl', name: 'Polski', messages: pl },
  { tag: 'de', name: 'Deutsch', messages: de },
  { tag: 'ru', name: 'Русский', messages: ru },
  { tag: 'fr', name: 'Français', messages: fr },
  { tag: 'es', name: 'Español', messages: es },
  { tag: 'pt-BR', name: 'Português (Brasil)', messages: ptBR },
];

/**
 * Every translation file, in a development build (`pnpm dev`) only, so a
 * translator can try theirs in the app before it is supported. A production
 * build replaces this with nothing, so it neither lists nor carries them.
 */
const TRANSLATIONS: Readonly<Record<string, unknown>> = import.meta.env.DEV
  ? import.meta.glob<unknown>('../locales/*.json', { eager: true, import: 'default' })
  : {};

/** The translation files not supported yet, marked so, named by `Intl`. */
export function unregisteredOf(
  files: Readonly<Record<string, unknown>>,
  supported: readonly Language[],
): Language[] {
  return Object.entries(files)
    .map(([path, messages]) => ({
      tag: path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
      messages,
    }))
    .filter(({ tag }) => !supported.some((language) => language.tag === tag))
    .map(({ tag, messages }) => ({
      tag,
      name: languageName(tag, tag, true),
      messages,
      unregistered: true,
    }));
}

/**
 * Whether a supported language is offered as a *preview* (E9): short of
 * `belowPreviewLine`, counted as `pnpm locales:report` counts. It reads the
 * whole catalogue, so it is asked where the choice is shown, not at start.
 * A file not in the registry is marked as that instead.
 */
export function isPreview(
  language: Pick<Language, 'tag' | 'messages' | 'unregistered'>,
  source: unknown = en,
): boolean {
  if (language.unregistered === true || language.tag === SOURCE_LOCALE) return false;
  return belowPreviewLine(
    catalogueCoverage(language.tag, JSON.stringify(language.messages), JSON.stringify(source)),
  );
}

/** Development-only overflow probe; placeholders and plural keys stay intact. */
export function pseudoCatalogue(messages: unknown): Catalogue {
  return Object.fromEntries(
    Object.entries(flatten(messages)).map(([key, value]) => [
      key,
      '[' +
        value
          .split(/(\{\{.*?\}\})/)
          .map((part) =>
            part.startsWith('{{')
              ? part
              : part.replace(
                  /[A-Za-z]{3,}/g,
                  (word) => word + '~'.repeat(Math.ceil(word.length * 0.4)),
                ),
          )
          .join('') +
        ']',
    ]),
  );
}

/** The languages the maker can choose here: the supported ones, then any unregistered files. */
export const LANGUAGES: readonly Language[] = [
  ...SUPPORTED_LANGUAGES,
  ...unregisteredOf(TRANSLATIONS, SUPPORTED_LANGUAGES),
  ...(import.meta.env.DEV
    ? [
        {
          tag: 'en-XA',
          name: 'English (expanded)',
          messages: pseudoCatalogue(en),
          unregistered: true as const,
        },
      ]
    : []),
];

/** The languages' messages, by tag. */
export const CATALOGUES: Readonly<Record<string, Catalogue>> = Object.fromEntries(
  LANGUAGES.map((language) => [language.tag, flatten(language.messages)]),
);

/** Whether this is something `preferences.json` may hold as the language. */
export function isLanguagePreference(value: unknown): value is string {
  return (
    value === SYSTEM_LANGUAGE ||
    (typeof value === 'string' && LANGUAGES.some((language) => language.tag === value))
  );
}

/**
 * The catalogue for a tag: the tag itself, or its language — `en` for `en-GB` —
 * or the same language of another region: `pt-BR` for `pt` and `pt-PT`, which
 * their readers follow better than English.
 */
export function catalogueFor(
  tag: string,
  catalogues: Readonly<Record<string, Catalogue>> = CATALOGUES,
): string | undefined {
  if (Object.hasOwn(catalogues, tag)) return tag;
  const language = tag.split('-')[0] ?? '';
  if (Object.hasOwn(catalogues, language)) return language;
  return Object.keys(catalogues).find((known) => known.startsWith(`${language}-`));
}

/**
 * The interface's locale (ADR 0018): the chosen language if it is offered,
 * or — following the system — the first of the system's languages that is, or
 * English. Written in the system's regional form when the system speaks that
 * language, so a British system gets English with its own dates.
 *
 * `systemLanguages` is what Electron's `app.getPreferredSystemLanguages()`
 * returns, most preferred first. A tag it cannot read — a POSIX `C`, an
 * `en_GB.UTF-8` — is read as far as it can be, and skipped otherwise.
 */
export function resolveLocale(
  preference: string,
  systemLanguages: readonly string[],
  catalogues: Readonly<Record<string, Catalogue>> = CATALOGUES,
): string {
  const system = systemLanguages.flatMap(canonical);
  const wanted = preference === SYSTEM_LANGUAGE ? system : [preference];
  const language =
    wanted.map((tag) => catalogueFor(tag, catalogues)).find((found) => found !== undefined) ??
    SOURCE_LOCALE;
  return system.find((tag) => catalogueFor(tag, catalogues) === language) ?? language;
}

function canonical(tag: string): string[] {
  try {
    return Intl.getCanonicalLocales(tag.replace(/\..*$/, '').replaceAll('_', '-'));
  } catch {
    return [];
  }
}

/**
 * The interface in `locale`'s language.
 *
 * A message missing from that language's file is the English one — a new
 * string the translators have not reached yet reads in English, never as a
 * key. Plurals use a complete translated family or the whole English family,
 * with that family’s plural rules. Incomplete families never mix languages.
 * A placeholder with nothing to fill it is left as written, so the mistake shows.
 */
/** Callers round a fraction to what they show; this only clears binary noise, as 0.1 + 0.2's. */
const FRACTION_DIGITS = 4;

export function createI18n(
  locale: string,
  catalogues: Readonly<Record<string, Catalogue>> = CATALOGUES,
  units: Units = METRIC,
): I18n {
  const own = catalogues[catalogueFor(locale, catalogues) ?? SOURCE_LOCALE] ?? {};
  const source = catalogues[SOURCE_LOCALE] ?? {};
  const plurals = new Intl.PluralRules(locale);
  const englishPlurals = new Intl.PluralRules(SOURCE_LOCALE);
  const categories = plurals.resolvedOptions().pluralCategories;
  const complete = new Map<string, boolean>();
  const numbers = new Intl.NumberFormat(locale);
  const length = (value: Length): string => writeLength(value, units.length);

  const t: Translate = (key, params = {}) => {
    const count = params['count'];
    let text: string | undefined;
    if (typeof count === 'number' && source[`${key}_other`] !== undefined) {
      let translated = complete.get(key);
      if (translated === undefined) {
        translated = categories.every((category) => own[`${key}_${category}`] !== undefined);
        complete.set(key, translated);
      }
      const family = translated ? own : source;
      const rule = translated ? plurals : englishPlurals;
      text = family[`${key}_${rule.select(count)}`];
    }
    text ??= own[key] ?? source[key] ?? key;
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => {
      const value = params[name];
      if (value === undefined) return whole;
      if (typeof value === 'string') return value;
      if (typeof value === 'object') return length(value);
      // A count is grouped as the language groups it. A fraction keeps the
      // house point and minus, like the readouts beside it (ADR 0018).
      return Number.isInteger(value)
        ? numbers.format(value)
        : formatEditable(value, FRACTION_DIGITS);
    });
  };

  return {
    locale,
    t,
    units,
    length,
    // A row of things, not a sentence. `Intl` parts them with a space alone in
    // Russian, where five pieces read as one (QA-8). Every offered language
    // writes the comma; one that does not will need its own here.
    list: (items, type = 'conjunction') =>
      type === 'unit' ? items.join(', ') : new Intl.ListFormat(locale, { type }).format(items),
  };
}

/**
 * A language by name, as `inLocale` writes it in a sentence — by default in
 * itself: `Deutsch`, `polski` (`Intl.DisplayNames`). `asEntry` capitalises it
 * as a list entry, `Polski`, the way a maker finds their own language in a
 * list whatever the interface is in. A tag that names no language — a C
 * locale's `C` — is its own name: `Intl` throws on it.
 */
export function languageName(tag: string, inLocale: string = tag, asEntry = false): string {
  let name: string;
  try {
    name = new Intl.DisplayNames([inLocale], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
  return asEntry ? name.charAt(0).toLocaleUpperCase(inLocale) + name.slice(1) : name;
}

import { describe, expect, it } from 'vitest';

import {
  CATALOGUES,
  LANGUAGES,
  SOURCE_LOCALE,
  SUPPORTED_LANGUAGES,
  SYSTEM_LANGUAGE,
  catalogueFor,
  createI18n,
  flatten,
  isLanguagePreference,
  languageName,
  unregisteredOf,
  isPreview,
  pseudoCatalogue,
  resolveLocale,
  type MessageKey,
} from './i18n.js';

/** Two languages, one with plural forms English does not have and a key it lacks. */
const CATALOGUES_UNDER_TEST = {
  en: flatten({
    greeting: 'Hello, {{name}}',
    holes_one: '{{count}} hole',
    holes_other: '{{count}} holes',
    only: 'English only',
  }),
  pl: flatten({
    greeting: 'Cześć, {{name}}',
    holes_one: '{{count}} otwór',
    holes_few: '{{count}} otwory',
    holes_many: '{{count}} otworów',
    holes_other: '{{count}} otworu',
  }),
};

// The test catalogues' keys are not the app's: typed through a cast, once.
const key = (name: string): MessageKey => name as MessageKey;

/** A count as a message shows it: whole numbers grouped as `tag` does, fractions with the house point. */
const shown = (tag: string, count: number): string =>
  Number.isInteger(count) ? new Intl.NumberFormat(tag).format(count) : String(count);

describe('a translation', () => {
  const pl = createI18n('pl-PL', CATALOGUES_UNDER_TEST);

  it('fills its placeholders', () => {
    expect(pl.t(key('greeting'), { name: 'Ola' })).toBe('Cześć, Ola');
  });

  it('picks the plural form the language uses for the count', () => {
    expect(pl.t(key('holes'), { count: 1 })).toBe('1 otwór');
    expect(pl.t(key('holes'), { count: 3 })).toBe('3 otwory');
    expect(pl.t(key('holes'), { count: 5 })).toBe('5 otworów');
    expect(pl.t(key('holes'), { count: 22 })).toBe('22 otwory');
    expect(pl.t(key('holes'), { count: 1.5 })).toBe('1.5 otworu');
  });

  it('groups a whole number as the language does', () => {
    expect(createI18n('en', CATALOGUES_UNDER_TEST).t(key('holes'), { count: 1234 })).toBe(
      '1,234 holes',
    );
    expect(pl.t(key('holes'), { count: 1234 })).toBe('1234 otwory');
  });

  it('writes a fraction in the house format, as the millimetre readouts beside it are (ADR 0018)', () => {
    const de = createI18n('de', { en: flatten({ by: 'by {{percent}} %' }) });
    expect(de.t(key('by'), { percent: 1.8 })).toBe('by 1.8 %');
    expect(de.t(key('by'), { percent: -0.25 })).toBe('by −0.25 %');
    expect(de.t(key('by'), { percent: 0.1 + 0.2 })).toBe('by 0.3 %');
  });

  it('falls back to English, key by key, for what the language lacks', () => {
    expect(pl.t(key('only'))).toBe('English only');
  });

  it.each(['pl', 'ru'])('falls back to the whole English plural family in %s', (locale) => {
    const partial = {
      ...CATALOGUES_UNDER_TEST,
      [locale]: flatten({ holes_other: '{{count}} otworu' }),
    };
    for (const count of [0, 1, 2, 5, 11, 21, 22, 1.5]) {
      const expected = count === 1 ? 'hole' : 'holes';
      expect(createI18n(locale, partial).t(key('holes'), { count })).toBe(
        `${shown(locale, count)} ${expected}`,
      );
    }
  });

  it.each(['pl', 'ru'])('uses English plural rules for a missing family in %s', (locale) => {
    const missing = { ...CATALOGUES_UNDER_TEST, [locale]: {} };
    expect(createI18n(locale, missing).t(key('holes'), { count: 21 })).toBe('21 holes');
    expect(createI18n(locale, missing).t(key('holes'), { count: 1 })).toBe('1 hole');
  });

  it('leaves a placeholder with nothing to fill it, so the mistake shows', () => {
    expect(pl.t(key('greeting'))).toBe('Cześć, {{name}}');
  });

  it('says the key itself for one that exists nowhere', () => {
    expect(pl.t(key('nowhere'))).toBe('nowhere');
  });

  it('is English for a language with no catalogue', () => {
    expect(createI18n('fr', CATALOGUES_UNDER_TEST).t(key('greeting'), { name: 'Anne' })).toBe(
      'Hello, Anne',
    );
  });

  it('joins a list as the language does', () => {
    const en = createI18n('en', CATALOGUES_UNDER_TEST);
    expect(en.list(['a', 'b'])).toBe('a and b');
    expect(en.list(['a', 'b', 'c'], 'unit')).toBe('a, b, c');
    for (const { tag } of SUPPORTED_LANGUAGES) {
      expect(createI18n(tag).list(['a', 'b', 'c'], 'unit'), tag).toBe('a, b, c');
    }
    expect(pl.list(['a', 'b'])).toBe('a i b');
  });
});

describe('the interface language', () => {
  const resolve = (preference: string, system: readonly string[]): string =>
    resolveLocale(preference, system, CATALOGUES_UNDER_TEST);

  it('follows the system to the first of its languages that ships', () => {
    expect(resolve(SYSTEM_LANGUAGE, ['fr-FR', 'pl-PL', 'en-US'])).toBe('pl-PL');
  });

  it('is English when none of the system’s languages ships', () => {
    expect(resolve(SYSTEM_LANGUAGE, ['fr-FR', 'de-DE'])).toBe('en');
    expect(resolve(SYSTEM_LANGUAGE, [])).toBe('en');
  });

  it('is the one chosen, whatever the system speaks', () => {
    expect(resolve('en', ['pl-PL'])).toBe('en');
    expect(resolve('pl', ['en-GB'])).toBe('pl');
  });

  it('keeps the system’s region when the system speaks the language', () => {
    expect(resolve('en', ['en-GB'])).toBe('en-GB');
    expect(resolve(SYSTEM_LANGUAGE, ['en-GB'])).toBe('en-GB');
  });

  it('reads a POSIX locale, and skips what it cannot read', () => {
    expect(resolve(SYSTEM_LANGUAGE, ['pl_PL.UTF-8'])).toBe('pl-PL');
    expect(resolve(SYSTEM_LANGUAGE, ['C', '', 'not a tag', 'pl'])).toBe('pl');
  });

  it('gives Portuguese of any region the Brazilian catalogue, and keeps the region', () => {
    for (const tag of ['pt', 'pt-PT', 'pt-BR', 'pt-AO']) {
      expect(catalogueFor(tag)).toBe('pt-BR');
      expect(resolveLocale(SYSTEM_LANGUAGE, [tag, 'en-GB'])).toBe(tag);
      expect(createI18n(tag).t('file.saveTitle')).toBe('Salvar projeto');
    }
    // Chosen in Settings, it is itself whatever the system speaks.
    expect(resolveLocale('pt-BR', ['de-DE'])).toBe('pt-BR');
    expect(resolveLocale(SYSTEM_LANGUAGE, ['de-DE', 'pt-PT'])).toBe('de-DE');
  });

  it('takes no other language for one whose tag only begins alike', () => {
    expect(catalogueFor('p')).toBeUndefined();
    expect(catalogueFor('ptx')).toBeUndefined();
    expect(catalogueFor('')).toBeUndefined();
  });

  it('never takes an object’s own property names for a language', () => {
    expect(resolve('constructor', [])).toBe('en');
  });
});

describe('the languages LeatherCAD supports', () => {
  it('are the project’s registry, English first, each named in itself', () => {
    expect(SUPPORTED_LANGUAGES[0]).toMatchObject({ tag: SOURCE_LOCALE, name: 'English' });
    for (const language of SUPPORTED_LANGUAGES) {
      expect(language.unregistered).toBeUndefined();
      expect(CATALOGUES[language.tag]).toBeDefined();
    }
    expect(new Set(SUPPORTED_LANGUAGES.map((language) => language.tag)).size).toBe(
      SUPPORTED_LANGUAGES.length,
    );
  });

  it('come first among those offered, then only unregistered files', () => {
    expect(LANGUAGES.slice(0, SUPPORTED_LANGUAGES.length)).toEqual(SUPPORTED_LANGUAGES);
    for (const language of LANGUAGES.slice(SUPPORTED_LANGUAGES.length)) {
      expect(language.unregistered).toBe(true);
    }
  });

  it('are what a preference may name, besides following the system', () => {
    expect(isLanguagePreference(SYSTEM_LANGUAGE)).toBe(true);
    for (const { tag } of LANGUAGES) expect(isLanguagePreference(tag)).toBe(true);
    expect(isLanguagePreference('xx')).toBe(false);
    expect(isLanguagePreference(1)).toBe(false);
  });

  it('do not grow by a file: a translation not in the registry is only unregistered', () => {
    const files = {
      '../locales/en.json': { greeting: 'Hello' },
      '../locales/pl.json': { greeting: 'Cześć' },
      '../locales/pt-BR.json': { greeting: 'Olá' },
    };
    expect(unregisteredOf(files, SUPPORTED_LANGUAGES.slice(0, 1))).toEqual([
      { tag: 'pl', name: 'Polski', messages: { greeting: 'Cześć' }, unregistered: true },
      {
        tag: 'pt-BR',
        name: 'Português (Brasil)',
        messages: { greeting: 'Olá' },
        unregistered: true,
      },
    ]);
    // Supported, it is the registry's: its name and its place are the project's.
    const withPolish = [
      ...SUPPORTED_LANGUAGES.slice(0, 1),
      { tag: 'pl', name: 'Polski', messages: {} },
    ];
    expect(unregisteredOf(files, withPolish).map((language) => language.tag)).toEqual(['pt-BR']);
  });

  it('are named in themselves, and as a list entry', () => {
    expect(languageName('en')).toBe('English');
    expect(languageName('pl')).toBe('polski');
    expect(languageName('pl', 'pl', true)).toBe('Polski');
    expect(languageName('de', 'en')).toBe('German');
    expect(languageName('en', 'pl')).toBe('angielski');
  });

  it('are named by their tag when it names no language, as a C locale’s does (U.20)', () => {
    // `Intl.DisplayNames` throws on `C`, which took Settings › Language down on
    // a system whose language is C — Linux's C.UTF-8, and CI's.
    expect(languageName('C', 'en')).toBe('C');
    expect(languageName('en', 'C')).toBe('en');
  });
});

describe('production languages', () => {
  it('registers all seven catalogues independently of their coverage', () => {
    expect(SUPPORTED_LANGUAGES.map(({ tag }) => tag)).toEqual([
      'en',
      'pl',
      'de',
      'ru',
      'fr',
      'es',
      'pt-BR',
    ]);
    for (const tag of ['pl', 'de', 'ru', 'fr', 'es']) {
      expect(isLanguagePreference(tag)).toBe(true);
      expect(resolveLocale('system', [`${tag}-${tag.toUpperCase()}`])).toBe(
        `${tag}-${tag.toUpperCase()}`,
      );
    }
  });

  it.each([
    [0, 'furo'],
    [1, 'furo'],
    [0.5, 'furo'],
    [1.5, 'furo'],
    [2, 'furos'],
    [21, 'furos'],
    [1_000_000, 'de furos'],
    [2_000_000, 'de furos'],
    [1_000_001, 'furos'],
  ])('uses the Brazilian singular, plural or million form for %s', (count, noun) => {
    expect(createI18n('pt-BR').t('parts.rowHoles', { count })).toBe(
      `${shown('pt-BR', count)} ${noun}`,
    );
  });

  it.each([
    [0, 'agujeros'],
    [1, 'agujero'],
    [0.5, 'agujeros'],
    [1.5, 'agujeros'],
    [2, 'agujeros'],
    [21, 'agujeros'],
    [1_000_000, 'de agujeros'],
    [2_000_000, 'de agujeros'],
    [1_000_001, 'agujeros'],
    [1_000_000.5, 'agujeros'],
  ])('uses the Spanish singular, plural or million form for %s', (count, noun) => {
    expect(createI18n('es').t('parts.rowHoles', { count })).toBe(`${shown('es', count)} ${noun}`);
  });

  it.each([{}, { holes_one: '{{count}} agujero', holes_other: '{{count}} agujeros' }])(
    'uses whole English families for missing Spanish plurals, including the million form',
    (es) => {
      for (const count of [0, 1, 0.5, 1.5, 2, 21, 1_000_000]) {
        const catalogues = { ...CATALOGUES_UNDER_TEST, es };
        expect(createI18n('es', catalogues).t(key('holes'), { count })).toBe(
          `${shown('es', count)} ${count === 1 ? 'hole' : 'holes'}`,
        );
      }
    },
  );

  it.each([
    [0, 'otworów', 'отверстий'],
    [1, 'otwór', 'отверстие'],
    [2, 'otwory', 'отверстия'],
    [5, 'otworów', 'отверстий'],
    [11, 'otworów', 'отверстий'],
    [21, 'otworów', 'отверстие'],
    [22, 'otwory', 'отверстия'],
    [1.5, 'otworu', 'отверстия'],
    [0.5, 'otworu', 'отверстия'],
    [2.1, 'otworu', 'отверстия'],
  ])('uses the correct Polish and Russian hole forms for %s', (count, polish, russian) => {
    for (const [tag, noun] of [
      ['pl', polish],
      ['ru', russian],
    ] as const) {
      const number = shown(tag, count);
      expect(createI18n(tag).t('parts.rowHoles', { count })).toBe(`${number} ${noun}`);
    }
  });

  it('lengthens preview words without damaging placeholders or plural keys', () => {
    const preview = pseudoCatalogue({ greeting: 'Hello {{name}}', holes_one: '{{count}} hole' });
    expect(preview['greeting']).toBe('[Hello~~ {{name}}]');
    expect(preview['holes_one']).toBe('[{{count}} hole~~]');
  });

  it.each([
    [0, 'trou'],
    [1, 'trou'],
    [0.5, 'trou'],
    [1.5, 'trou'],
    [2, 'trous'],
    [21, 'trous'],
    [1_000_000, 'de trous'],
    [2_000_000, 'de trous'],
    [1_000_001, 'trous'],
    [1_000_000.5, 'trous'],
  ])('uses the French singular, plural or million form for %s', (count, noun) => {
    expect(createI18n('fr').t('parts.rowHoles', { count })).toBe(`${shown('fr', count)} ${noun}`);
  });

  it.each([{}, { holes_one: '{{count}} trou', holes_other: '{{count}} trous' }])(
    'uses English rules for a missing French family or one missing its million form',
    (fr) => {
      const catalogues = { ...CATALOGUES_UNDER_TEST, fr };
      for (const count of [0, 1, 0.5, 1.5, 2, 21, 1_000_000]) {
        expect(createI18n('fr', catalogues).t(key('holes'), { count })).toBe(
          `${shown('fr', count)} ${count === 1 ? 'hole' : 'holes'}`,
        );
      }
    },
  );
});

describe('a language offered as a preview (E9)', () => {
  const numbered = (from: number, to: number, word: string): Record<string, string> =>
    Object.fromEntries(
      Array.from({ length: to - from }, (_, at) => [`m${from + at}`, `${word} ${from + at}`]),
    );
  const english = numbered(0, 100, 'English');
  const translated = (count: number) => ({ tag: 'de', messages: numbered(0, count, 'Deutsch') });

  it.each([
    [0, true],
    [94, true],
    [95, false],
    [96, false],
    [100, false],
  ])('at %s of 100 messages is a preview: %s', (count, preview) => {
    expect(isPreview(translated(count), english)).toBe(preview);
  });

  it('counts a plural family once, and an English copy as untranslated', () => {
    const source = { ...numbered(0, 19, 'English'), holes_one: 'hole', holes_other: 'holes' };
    const own = numbered(0, 19, 'Deutsch');
    // 19 of 20 logical messages: the family is one of them, not two of 21.
    expect(isPreview({ tag: 'de', messages: own }, source)).toBe(false);
    expect(isPreview({ tag: 'de', messages: { ...own, m0: 'English 0' } }, source)).toBe(true);
  });

  it('is never the source language, nor a file not in the registry', () => {
    expect(isPreview(SUPPORTED_LANGUAGES[0]!)).toBe(false);
    expect(isPreview({ ...translated(0), unregistered: true }, english)).toBe(false);
  });
});

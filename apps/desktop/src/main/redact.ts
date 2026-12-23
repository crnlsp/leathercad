/**
 * The log as it may leave in a report (U.36): the home folder written as `~`,
 * and account names as `<user>`, in the shapes Linux, Windows and macOS write
 * paths, plain, escaped as in JSON, or percent-encoded as in a `file:` address.
 */

/** Between two names of a path. */
const SEPARATOR = String.raw`(?:\\+|/|%5C|%2F)`;

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as it may stand: as it is, or percent-encoded, which macOS does decomposed. */
const written = (name: string): string =>
  `(?:${[name, encodeURIComponent(name), encodeURIComponent(name.normalize('NFD'))]
    .map(literal)
    .join('|')})`;

/**
 * Whoever's folder stands under `Users`, `home` or `media`: another account's,
 * a Windows short name, or a longer name this one only begins. An apostrophe
 * before a letter is the name's; any other is the quote round the path.
 */
const ANY_ACCOUNT = new RegExp(
  `(${SEPARATOR}(?:Users|home|media)${SEPARATOR})(?!<user>)(?:(?!%5C|%2F)[^\\\\/"'\\r\\n:*?<>|]|'(?=\\p{L}))+`,
  'giu',
);

export function redactLog(
  log: string,
  who: { readonly home: string; readonly userName: string },
): string {
  // macOS writes names decomposed; both are compared composed.
  let text = log.normalize('NFC');
  const names = who.home
    .normalize('NFC')
    .split(/[\\/]+/)
    .filter((name) => name !== '');
  // A home at a root says nothing, and would take every path with it.
  if (names.length > 0) {
    const home = new RegExp(
      `${/^[\\/]/.test(who.home) ? SEPARATOR : ''}${names.map(written).join(SEPARATOR)}` +
        // Not the start of a longer name: `/home/martanne` is someone else's.
        `(?![\\p{L}\\p{N}_-])`,
      'giu',
    );
    text = text.replace(home, '~');
  }
  text = text.replace(ANY_ACCOUNT, '$1<user>');
  // The folder's name is not always the account's, and either may stand
  // outside the home folder. Only as a word of its own: a short name is not
  // taken out of the middle of others. What stands as `<user>` already stays.
  const people = [...new Set([names.at(-1) ?? '', who.userName.normalize('NFC')])]
    .filter((name) => name !== '')
    .sort((a, b) => b.length - a.length);
  if (people.length > 0) {
    text = text.replace(
      new RegExp(
        // The digits of a percent-encoded separator are no part of a word.
        `<user>|(?:(?<![\\p{L}\\p{N}])|(?<=%[0-9A-F]{2}))(?:${people.map(written).join('|')})(?![\\p{L}\\p{N}])`,
        'giu',
      ),
      '<user>',
    );
  }
  return text;
}

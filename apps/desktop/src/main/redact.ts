/**
 * The log as it may leave in a report (U.36): the home folder written as `~`,
 * and account names as `<user>`, in the shapes Linux, Windows and macOS write
 * paths, plain, escaped as in JSON, or percent-encoded as in a `file:` address.
 */

/** Between two names of a path. */
const SEPARATOR = String.raw`(?:\\+|/|%5C|%2F)`;

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as it may stand: as it is, or percent-encoded. */
const written = (name: string): string =>
  `(?:${literal(name)}|${literal(encodeURIComponent(name))})`;

/**
 * Whoever's folder stands under `Users`, `home` or `media`: another account's,
 * a Windows short name, or a longer name this one only begins.
 */
const ANY_ACCOUNT = new RegExp(
  `(${SEPARATOR}(?:Users|home|media)${SEPARATOR})(?!<user>)(?:(?!%5C|%2F)[^\\\\/"'\\r\\n:*?<>|])+`,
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
  const userName = who.userName.normalize('NFC');
  if (userName !== '') {
    text = text.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${written(userName)}(?![\\p{L}\\p{N}])`, 'giu'),
      '<user>',
    );
  }
  return text;
}

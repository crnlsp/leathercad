import type { MessageKey } from '../../shared/i18n.js';
import { isUnnamed, projectNameOf } from './projectTabs.js';

/**
 * The templates that ship with the app (8.12), in the order the picker lists
 * them: the sample wallet first, then the smaller pieces. Each is a `.lcp` the
 * main process reads by its id; its words are the catalogue's.
 */
export const BUILT_IN_TEMPLATES: readonly {
  readonly id: string;
  readonly name: MessageKey;
  readonly description: MessageKey;
}[] = [
  {
    id: 'bifold-wallet',
    name: 'templates.bifoldWallet.name',
    description: 'templates.bifoldWallet.description',
  },
  {
    id: 'long-wallet',
    name: 'templates.longWallet.name',
    description: 'templates.longWallet.description',
  },
  {
    id: 'passport-cover',
    name: 'templates.passportCover.name',
    description: 'templates.passportCover.description',
  },
  {
    id: 'card-holder',
    name: 'templates.cardHolder.name',
    description: 'templates.cardHolder.description',
  },
  {
    id: 'watch-strap',
    name: 'templates.watchStrap.name',
    description: 'templates.watchStrap.description',
  },
  {
    id: 'belt',
    name: 'templates.belt.name',
    description: 'templates.belt.description',
  },
  {
    id: 'sheath',
    name: 'templates.sheath.name',
    description: 'templates.sheath.description',
  },
  {
    id: 'bag',
    name: 'templates.bag.name',
    description: 'templates.bag.description',
  },
  {
    id: 'key-fob',
    name: 'templates.keyFob.name',
    description: 'templates.keyFob.description',
  },
  {
    id: 'coaster',
    name: 'templates.coaster.name',
    description: 'templates.coaster.description',
  },
];

/** Whether a template's id names one that ships with the app, rather than the maker's. */
export const isBuiltIn = (id: string): boolean =>
  BUILT_IN_TEMPLATES.some((template) => `builtin:${template.id}` === id);

/**
 * What an imported project is listed as (X29): its own name, as its tab would
 * say it — "Card holder", not the file's "card-holder" — or its file's when it
 * has none.
 */
export function importedName(projectName: string, path: string): string {
  return isUnnamed(projectName) ? projectNameOf(path) : projectName.trim();
}

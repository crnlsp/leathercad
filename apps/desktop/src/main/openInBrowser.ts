import { shell } from 'electron';
import log from 'electron-log/main';

import { mayOpenExternally } from './externalLinks.js';

/** Opens a page the main process built, if it may leave the app at all. */
export async function openInBrowser(url: string): Promise<void> {
  if (!mayOpenExternally(url)) return;
  try {
    await shell.openExternal(url);
  } catch (error) {
    // Without the query: a report's holds the maker's words.
    log.warn(`could not open ${url.split('?')[0] ?? ''} in a browser: ${String(error)}`);
    throw error;
  }
}

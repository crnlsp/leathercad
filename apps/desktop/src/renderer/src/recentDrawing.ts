import { loadProject } from '@leathercad/persist';

import { templatePreview } from './templatePreview.js';

/** A card's picture, in CSS pixels: the picker's thumbnail, larger. */
export const CARD_W = 152;
export const CARD_H = 96;

/**
 * A recent project's pieces, drawn as a template's are (U.34), from the file's
 * bytes. It reads them and nothing more: a migration happens in memory, and
 * what it had to choose is for opening to tell. Null for anything that cannot
 * be drawn — damaged, from a newer version, too large, or empty.
 */
export function drawRecent(bytes: Uint8Array): string | null {
  try {
    return templatePreview(loadProject(bytes).project, CARD_W, CARD_H, 'shape');
  } catch {
    return null;
  }
}

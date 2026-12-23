import { existsSync } from 'node:fs';

import { dialog, type BrowserWindow, type SaveDialogOptions } from 'electron';

type Asked = Pick<SaveDialogOptions, 'defaultPath' | 'filters'>;

/**
 * Where the maker wants a file: the path chosen, with the filter's extension
 * where the name typed has none. Null when they cancel.
 *
 * The system asks before replacing a file, but about the name as it was typed:
 * on Linux "keep" is no file, and "keep.lcp", which is, was replaced without a
 * word. So where adding the extension names a file, the dialog is shown again
 * on that whole name, and the question is the system's own.
 *
 * The filters come from the renderer: an extension is letters and digits,
 * never a separator or a `..` that would name another file.
 */
export async function askWhereToSave<O extends Asked>(
  ask: (options: O) => Promise<string | null>,
  options: O,
  exists: (path: string) => boolean = existsSync,
): Promise<string | null> {
  const extension = options.filters?.[0]?.extensions[0] ?? '';
  const known = /^[a-z0-9]+$/i.test(extension);
  let asked = options;
  for (;;) {
    const chosen = await ask(asked);
    if (chosen === null || chosen === '') return null;
    if (!known || chosen.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) return chosen;
    const named = `${chosen}.${extension}`;
    if (!exists(named)) return named;
    asked = { ...options, defaultPath: named };
  }
}

/** `askWhereToSave` in the system's own save dialog, over the window when there is one. */
export function showSaveDialog(
  window: BrowserWindow | null,
  options: SaveDialogOptions,
): Promise<string | null> {
  return askWhereToSave(async (asked) => {
    const result = window
      ? await dialog.showSaveDialog(window, asked)
      : await dialog.showSaveDialog(asked);
    return result.canceled ? null : result.filePath;
  }, options);
}

import { rmSync } from 'node:fs';

import type { Page } from '@playwright/test';

/**
 * Drops files on the window (8.12), all at once. Real ones, supplied by the OS
 * boundary: `File` objects made from bytes alone have no path for Electron's
 * `webUtils.getPathForFile`. `gone` are deleted once chosen, just before they
 * are dropped; `unsaved` are such files with no path, by their names, after
 * the rest.
 */
export async function dropFiles(
  window: Page,
  files: readonly string[],
  {
    gone = [],
    unsaved = [],
  }: { readonly gone?: readonly string[]; readonly unsaved?: readonly string[] } = {},
): Promise<void> {
  await window.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.id = 'dropped-files';
    document.body.append(input);
  });
  const input = window.locator('#dropped-files');
  await input.setInputFiles([...files]);
  for (const file of gone) rmSync(file);
  await input.evaluate((element: HTMLInputElement, names) => {
    const transfer = new DataTransfer();
    for (const file of element.files ?? []) transfer.items.add(file);
    for (const name of names) transfer.items.add(new File(['bytes'], name));
    globalThis.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true }));
    element.remove();
  }, unsaved);
}

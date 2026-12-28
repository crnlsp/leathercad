import { execFileSync } from 'node:child_process';

import { chromium } from '@playwright/test';

/** Pixels per CSS pixel in the README's pictures: sharp on a high-density screen. */
export const DENSITY = 2;

/**
 * Writes shots of the app, taken at `DENSITY`, as one picture: rounded corners
 * and a hairline round each, on a transparent ground, so it reads on GitHub's
 * light page and its dark one alike. Several are laid out in rows of `columns`.
 */
export async function writePicture(
  path: string,
  shots: readonly Buffer[],
  columns = 1,
): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      deviceScaleFactor: DENSITY,
      viewport: { width: 1600, height: 1000 },
    });
    const images = shots.map(
      (shot) => `<img srcset="data:image/png;base64,${shot.toString('base64')} ${DENSITY}x">`,
    );
    await page.setContent(
      `<style>
        body { margin: 0 }
        main { display: inline-grid; grid-template-columns: repeat(${columns}, auto); gap: 12px }
        img { display: block; border-radius: 8px; box-shadow: 0 0 0 1px #8886; margin: 1px }
      </style><main>${images.join('')}</main>`,
      { waitUntil: 'load' },
    );
    await page.locator('main').screenshot({ path, omitBackground: true });
  } finally {
    await browser.close();
  }
  shrink(path);
}

/** Makes a PNG smaller in place, where that costs nothing to look at. */
export function shrink(path: string): void {
  try {
    execFileSync('pngquant', [
      '--force',
      '--skip-if-larger',
      '--ext',
      '.png',
      '--quality',
      '70-95',
      path,
    ]);
  } catch (error) {
    // 98 and 99: the quantised image would be larger or worse; the original stays.
    const status = (error as { status?: number }).status;
    if (status !== 98 && status !== 99) throw error;
  }
}

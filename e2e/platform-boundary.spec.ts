import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

// What the preload script gives the page: it declares `window.platform`.
import type {} from '../apps/desktop/src/renderer/src/platformBridge.js';
import { closeApp } from './closeApp.js';
import { launchApp } from './launchApp.js';

/**
 * The platform boundary (architecture §5): the renderer reads, writes and
 * opens only what the user chose in the app's own dialogs this session. Unit
 * tests hold `PathGrants` to its rules; this holds the real IPC handlers to
 * `PathGrants`, from inside the real renderer.
 */

test('the renderer cannot read, write or open a file nobody chose', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leathercad-boundary-'));
  const secret = join(dir, 'secret.txt');
  const chosen = join(dir, 'chosen.pdf');
  writeFileSync(secret, 'not yours');

  const app = await launchApp();
  try {
    const window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await app.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      shell.openPath = async () => '';
    }, chosen);

    type Outcome = 'done' | 'refused';
    const attempt = (call: string, path: string): Promise<Outcome> =>
      window.evaluate(
        async ([call, path]) => {
          const bridge = globalThis.window.platform!;
          try {
            if (call === 'read') await bridge.readFile(path);
            else if (call === 'write') await bridge.writeFile(path, new Uint8Array([1, 2, 3]));
            else await bridge.openInExternalViewer(path);
            return 'done';
          } catch {
            return 'refused';
          }
        },
        [call, path] as const,
      );

    // Nothing has been chosen yet.
    expect(await attempt('read', secret)).toBe('refused');
    expect(await attempt('write', secret)).toBe('refused');
    expect(await attempt('view', secret)).toBe('refused');
    expect(readFileSync(secret, 'utf8')).toBe('not yours');

    // The user chooses a file; that file, and only that file, is usable — by
    // the path the dialog hands back, its real one (R17), as the app uses it.
    const granted = join(realpathSync.native(dir), 'chosen.pdf');
    expect(
      await window.evaluate(() =>
        globalThis.window.platform!.showSaveDialog({ title: 'Export PDF' }),
      ),
    ).toBe(granted);
    expect(await attempt('write', granted)).toBe('done');
    expect(existsSync(chosen)).toBe(true);
    expect(await attempt('view', granted)).toBe('done');
    expect(await attempt('read', secret)).toBe('refused');

    // Open Recent opens only what is on the recent list (8.7): naming a file
    // grants nothing.
    const named = join(dir, 'named.lcp');
    writeFileSync(named, 'not a project');
    await window.evaluate((path) => globalThis.window.platform!.openRecent(path), named);
    expect(await attempt('read', named)).toBe('refused');
    // Nor is one that is not on the list read to be drawn (U.34), readable or not.
    expect(
      await window.evaluate((path) => globalThis.window.platform!.readRecent(path), named),
    ).toBeNull();
  } finally {
    await closeApp(app);
    rmSync(dir, { recursive: true, force: true });
  }
});

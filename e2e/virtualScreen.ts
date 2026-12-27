import { spawn, type ChildProcess } from 'node:child_process';
import { availableParallelism, getPriority, setPriority } from 'node:os';

import type { FullConfig } from '@playwright/test';

/** The displays the run started, one a worker, for `useOwnScreen` to pick from. */
const DISPLAYS = 'LEATHERCAD_E2E_DISPLAYS';

/**
 * Whether the run opens its windows on virtual screens of its own: on Linux,
 * unless `LEATHERCAD_E2E_HEADED=1` or Playwright's inspector (`PWDEBUG`) shows
 * them, or a workflow brought one screen for all of them through `xvfb-run`.
 */
function ownScreens(): boolean {
  const headed =
    process.env['LEATHERCAD_E2E_HEADED'] === '1' || process.env['PWDEBUG'] !== undefined;
  const brought = process.env['GITHUB_ACTIONS'] === 'true' && process.env['DISPLAY'] !== undefined;
  return process.platform === 'linux' && !headed && !brought;
}

/**
 * How many apps the suite runs at once. Two on one screen take the keyboard
 * focus from each other, so more than one only where each has a screen of its
 * own; and a core is left for Xvfb and Playwright. No more than three: that is
 * what CI's four cores hold, so a laptop with more meets the same suite.
 */
export function lanes(): number {
  return ownScreens() ? Math.max(1, Math.min(3, availableParallelism() - 1)) : 1;
}

/**
 * Points a Playwright worker at the screen that is its own, which every app it
 * launches inherits. Called where every worker passes: as it loads the config.
 */
export function useOwnScreen(): void {
  const lane = process.env['TEST_PARALLEL_INDEX'];
  const display = process.env[DISPLAYS]?.split(',')[Number(lane)];
  if (lane !== undefined && display !== undefined) process.env['DISPLAY'] = display;
}

/**
 * Starts one Xvfb and resolves with it and its display.
 *
 * 2560 x 1600 at 24 bits: larger than any window a test asks for (1920 x 1280),
 * because Chromium on X11 takes a pixel off a window exactly the screen's size,
 * and a 1920 x 1080 one measured 1919 in `resizeWindow`. 24 bits because
 * Xvfb's default depth of 8 bands every colour.
 */
async function startScreen(): Promise<{ xvfb: ChildProcess; display: string }> {
  // -displayfd: Xvfb picks a free display and writes its number once it accepts clients.
  const xvfb = spawn(
    'Xvfb',
    ['-displayfd', '1', '-screen', '0', '2560x1600x24', '-nolisten', 'tcp'],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  let errors = '';
  xvfb.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  const display = await new Promise<string>((resolve, reject) => {
    xvfb.once('error', (error) =>
      reject(
        new Error(
          `E2E on Linux runs on a virtual screen, and Xvfb could not start (${error.message}). ` +
            'Install it — xorg-server-xvfb (Arch), xvfb (Debian, Ubuntu), xorg-x11-server-Xvfb (Fedora) — ' +
            'or set LEATHERCAD_E2E_HEADED=1 to open the windows on your own screen.',
        ),
      ),
    );
    xvfb.once('exit', (code) =>
      reject(new Error(`Xvfb exited (${code}) before it was ready:\n${errors}`)),
    );
    xvfb.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('\n')) resolve(`:${output.trim()}`);
    });
  });
  xvfb.removeAllListeners('exit');
  return { xvfb, display };
}

/**
 * Global setup for the E2E configs: on Linux every Electron window a test opens
 * goes to a virtual screen, never the developer's desktop, where ~700 windows
 * would each take focus. One screen a worker, so that no app takes another's
 * focus, and each starts with the clipboard of a machine no one else uses.
 *
 * The run also yields the CPU to the desktop: niceness 10, which every worker,
 * Electron and Xvfb inherit. It changes nothing on an idle machine; on a busy
 * one the suite slows rather than the desktop.
 */
export default async function virtualScreen(config: FullConfig): Promise<(() => void) | undefined> {
  if (!ownScreens()) return undefined;
  // Never raises it: a run started under `nice -n 15` stays there.
  setPriority(Math.max(getPriority(), 10));

  // One after another: started together, two can both find the same display free.
  const screens: Awaited<ReturnType<typeof startScreen>>[] = [];
  for (let lane = 0; lane < config.workers; lane++) screens.push(await startScreen());

  // Electron picks Wayland on a Wayland session whatever DISPLAY says.
  process.env['DISPLAY'] = screens[0]!.display;
  process.env[DISPLAYS] = screens.map((screen) => screen.display).join(',');
  process.env['XDG_SESSION_TYPE'] = 'x11';
  delete process.env['WAYLAND_DISPLAY'];
  return () => {
    for (const { xvfb } of screens) xvfb.kill();
  };
}

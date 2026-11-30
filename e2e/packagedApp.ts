import { existsSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const RELEASE = resolve(import.meta.dirname, '../apps/desktop/release');

/**
 * A packaged binary for the E2E helpers to drive instead of the development
 * build (R17): `launchApp` starts it when this names one, so the release
 * checks (`playwright.release.config.ts`) run the suite's own steps against
 * the app a maker installs.
 */
export function e2eExecutable(): string | undefined {
  return process.env['LEATHERCAD_E2E_EXECUTABLE'];
}

/**
 * Where a packaged app keeps its settings and state off Linux: `appData`,
 * which ignores XDG there (`apps/desktop/src/main/xdg.ts`). Undefined on
 * Linux, and for the development build, which both read XDG.
 */
export function packagedDataDir(): string | undefined {
  if (e2eExecutable() === undefined) return undefined;
  if (process.platform === 'win32') return join(process.env['APPDATA'] ?? '', 'leathercad');
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'leathercad');
  }
  return undefined;
}

const seen = new Set<string>();

/**
 * Gives a packaged launch the profile its test asked for. On Linux the XDG
 * variables do it. Off Linux the packaged app has one folder whatever the
 * test passes, so a launch naming a configuration and a state no launch
 * before it named starts that folder empty, as a new directory would; one
 * naming either again — a restart — keeps it. Only on CI: anywhere else the
 * folder is a person's own settings, templates and recovery copies.
 */
export function adoptProfile(config: string, state: string): void {
  const folder = packagedDataDir();
  const fresh = !seen.has(config) && !seen.has(state);
  seen.add(config).add(state);
  if (folder === undefined || !fresh) return;
  if (process.env['CI'] !== 'true') {
    throw new Error(
      `A packaged app off Linux keeps its settings in ${folder}, which a fresh profile empties: ` +
        'run the release checks on CI only, or on Linux.',
    );
  }
  // The last test's app may still be letting go of it on Windows.
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/**
 * Where `pnpm package:dir` leaves the app on this platform (8.6a): a loose
 * executable on Linux and Windows, one inside the .app bundle on macOS — whose
 * directory is named for the architecture it was built on. The packaged smoke
 * test drives it, and so do `tools/perf-startup.mjs` and `tools/perf-soak.mjs`.
 */
export function packagedExecutable(): string {
  switch (process.platform) {
    case 'win32':
      return join(RELEASE, 'win-unpacked', 'leathercad.exe');
    case 'darwin': {
      const built = ['mac-universal', 'mac-arm64', 'mac']
        .map((dir) => join(RELEASE, dir, 'LeatherCAD.app', 'Contents', 'MacOS'))
        .find((dir) => existsSync(dir));
      const binary = built === undefined ? undefined : readdirSync(built)[0];
      return built === undefined || binary === undefined
        ? join(RELEASE, 'mac-*', 'LeatherCAD.app')
        : join(built, binary);
    }
    default:
      return join(RELEASE, 'linux-unpacked', 'leathercad');
  }
}

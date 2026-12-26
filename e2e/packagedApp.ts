import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const RELEASE = resolve(import.meta.dirname, '../apps/desktop/release');

/**
 * A packaged binary for the E2E helpers to drive instead of the development
 * build (R17): `launchApp` starts it when this names one, so the release
 * checks (`playwright.release.config.ts`) run the suite's own steps against
 * the app a maker installs.
 */
export function e2eExecutable(): string | undefined {
  const named = process.env['LEATHERCAD_E2E_EXECUTABLE'];
  return named === undefined || named === '' ? undefined : named;
}

/**
 * Where a packaged app keeps its settings and state off Linux: `appData`,
 * which ignores XDG there (`apps/desktop/src/main/xdg.ts`). Undefined on
 * Linux, and for the development build, which both read XDG.
 */
function packagedDataDir(): string | undefined {
  if (e2eExecutable() === undefined) return undefined;
  if (process.platform === 'win32') return join(process.env['APPDATA'] ?? '', 'leathercad');
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'leathercad');
  }
  return undefined;
}

/**
 * A file of the app's in a configuration or state home, as the app itself
 * names it to the maker: there, or off Linux in a packaged app's one folder,
 * which is a link to it.
 */
export function namedByApp(home: string, ...path: string[]): string {
  return join(packagedDataDir() ?? join(home, 'leathercad'), ...path);
}

/** What the app keeps in its state home on Linux, and in its one folder elsewhere. */
const STATE = ['recovery', 'logs', 'crashes'];

/** Removes a link, never what it points at; a junction is a directory to Windows. */
function unlinkDir(path: string): void {
  if (process.platform === 'win32') rmdirSync(path);
  else unlinkSync(path);
}

/** Makes `path` a link to `target`, whatever was there: a junction on Windows. */
function linkDir(target: string, path: string): void {
  const there = lstatSync(path, { throwIfNoEntry: false });
  if (there?.isSymbolicLink() === true) unlinkDir(path);
  else if (there !== undefined) rmSync(path, { recursive: true, force: true, maxRetries: 10 });
  symlinkSync(target, path, 'junction');
}

/**
 * Gives a packaged launch the profile its test asked for. On Linux the XDG
 * variables do it. Off Linux the packaged app has one folder whatever the
 * environment says, so the folder is pointed at the test's configuration,
 * and its recovery copies, log and crash dumps at the test's state, as XDG
 * divides them: the suite's helpers read and write both where they always
 * have. Only on CI: anywhere else the folder is a person's own settings,
 * templates and recovery copies.
 */
export function adoptProfile(config: string, state: string): void {
  const folder = packagedDataDir();
  if (folder === undefined) return;
  if (process.env['CI'] !== 'true') {
    throw new Error(
      `A packaged app off Linux keeps its settings in ${folder}, which the release checks replace: ` +
        'run them on CI only, or on Linux.',
    );
  }
  const own = join(config, 'leathercad');
  mkdirSync(own, { recursive: true });
  for (const kept of STATE) {
    const there = join(state, 'leathercad', kept);
    if (lstatSync(there, { throwIfNoEntry: false })?.isFile() === true) {
      // A test's own, in the folder's way, so in the way here too. Only a
      // directory can be a junction's target.
      rmSync(join(own, kept), { recursive: true, force: true });
      linkSync(there, join(own, kept));
      continue;
    }
    mkdirSync(there, { recursive: true });
    linkDir(there, join(own, kept));
  }
  mkdirSync(dirname(folder), { recursive: true });
  linkDir(own, folder);
}

/**
 * Global setup for `playwright.release.config.ts`: when the run ends, the
 * packaged app's folder is no longer a link into the run's temp directory,
 * which is gone by then. What runs next — an installer, the app itself —
 * finds no folder, as on a fresh machine.
 */
export default function unlinkProfile(): () => void {
  return () => {
    const folder = packagedDataDir();
    if (folder !== undefined && lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink()) {
      unlinkDir(folder);
    }
  };
}

/**
 * Whether a second packaged app beside a running one would be the same app:
 * off Linux both have one folder, and LeatherCAD runs once per folder (8.11).
 */
export const oneAtATime = (): boolean => packagedDataDir() !== undefined;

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

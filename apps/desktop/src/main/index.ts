import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { OpenSession, OpenSessionTab, RecentOutcome, UnreadCopy } from '@leathercad/platform';
import { BrowserWindow, Menu, app, net, protocol, session, shell } from 'electron';
import log from 'electron-log/main';

import sampleProject from '../../../../fixtures/projects/bifold-wallet.lcp?asset';
import bagTemplate from '../../../../fixtures/projects/bag.lcp?asset';
import beltTemplate from '../../../../fixtures/projects/belt.lcp?asset';
import cardHolderTemplate from '../../../../fixtures/projects/card-holder.lcp?asset';
import coasterTemplate from '../../../../fixtures/projects/coaster.lcp?asset';
import keyFobTemplate from '../../../../fixtures/projects/key-fob.lcp?asset';
import longWalletTemplate from '../../../../fixtures/projects/long-wallet.lcp?asset';
import passportCoverTemplate from '../../../../fixtures/projects/passport-cover.lcp?asset';
import sheathTemplate from '../../../../fixtures/projects/sheath.lcp?asset';
import watchStrapTemplate from '../../../../fixtures/projects/watch-strap.lcp?asset';
import windowIcon from '../../build/icon.png?asset';
import { NOTICES_FILE } from '../notices/thirdPartyNotices.js';
import { SOURCE_LOCALE, createI18n, resolveLocale, type I18n } from '../shared/i18n.js';
import { IPC } from '../shared/ipc.js';
import { APP_URL, createAppProtocolHandler } from './appProtocol.js';
import { APP_USER_MODEL_ID } from './appUserModelId.js';
import { startDiagnostics, stateDirectory, watchWindow } from './diagnostics.js';
import { mayOpenExternally } from './externalLinks.js';
import { FilesToOpen } from './filesToOpen.js';
import { otherFilesFromArgs, projectPathsFromArgs } from './launchFile.js';
import { applyBindings } from '../renderer/src/keymap.js';
import { macMenuTemplate, windowKeyFor } from './menu.js';
import { PathGrants, realPath } from './pathGrants.js';
import { registerPlatformHandlers } from './platformHandlers.js';
import { registerReportHandlers } from './reportHandlers.js';
import { KeptCopies } from './keptCopies.js';
import { Templates } from './templates.js';
import { PreferencesStore, isProjectPath, tabOfCopy } from './preferences.js';
import { ProjectWatch } from './projectWatch.js';
import { RecoveryStore } from './recovery.js';
import { isGone } from './setAside.js';
import { UpdateChecker, managedBy } from './updates.js';
import { xdgHome } from './xdg.js';

// Electron derives userData from the npm package name, which would give
// ~/.config/@leathercad/desktop. docs/file-format.md §6 specifies
// ~/.config/leathercad. Both calls must happen before the app is ready.
// appData is XDG_CONFIG_HOME on Linux already; xdgHome says why the
// development build reads it on Windows and macOS too.
app.setName('LeatherCAD');
app.setPath(
  'userData',
  join(
    xdgHome('XDG_CONFIG_HOME', {
      platform: process.platform,
      packaged: app.isPackaged,
      env: process.env,
    }) ?? app.getPath('appData'),
    'leathercad',
  ),
);
// The installer's shortcuts carry this id; the windows must too (R14). The
// Store's package has its own, which Windows gives it and its tiles (B5).
if (process.platform === 'win32' && process.windowsStore !== true) {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}

// One LeatherCAD at a time (8.11). A second launch — a `.lcp` double-clicked
// on Linux or Windows while the app runs, or the Start menu — hands its
// command line to the running app (`second-instance`, below) and ends here,
// before it writes a log, a recovery copy or preferences.json. Two processes
// shared one preferences.json, last writer wins, and could hold the same
// project open and save over each other. The lock is the userData
// directory's, so a test that starts the app with a configuration of its own
// is a LeatherCAD of its own. macOS never starts a second copy: it sends
// `open-file` to this one. `process.exit`, not `app.exit`: the latter returns,
// and everything below this line would still run — the log's first line
// among it. The running app has the command line by now: asking for the lock
// waits until it has been delivered.
if (!app.requestSingleInstanceLock()) process.exit(0);

// Before ready: a real origin for modules, fonts and the PDF preview worker.
// CSP and CORS still apply; service workers and CSP bypass stay disabled.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

// Whether LeatherCAD has run here before (9.32): every start leaves a log, a
// maker who never saved or changed a setting has no preferences.json. Asked
// before this start writes its own.
const ranBefore = existsSync(join(stateDirectory(), 'logs', 'main.log'));

// The log and the crash handler, before anything else can fail.
startDiagnostics();

// Crash recovery (5.3b): this session's copy lives beside the log, in the
// platform's state directory, named for this process and this start.
const recovery = new RecoveryStore(join(stateDirectory(), 'recovery'), {
  pid: process.pid,
  startedAt: Date.now(),
});

// The project templates (8.12): the ones that ship, in the picker's order —
// the sample wallet first — and the maker's own, beside the preferences.
const templates = new Templates(
  {
    'bifold-wallet': sampleProject,
    'long-wallet': longWalletTemplate,
    'passport-cover': passportCoverTemplate,
    'card-holder': cardHolderTemplate,
    'watch-strap': watchStrapTemplate,
    belt: beltTemplate,
    sheath: sheathTemplate,
    bag: bagTemplate,
    'key-fob': keyFobTemplate,
    coaster: coasterTemplate,
  },
  join(app.getPath('userData'), 'templates'),
);
if (templates.trouble !== null) {
  log.warn(`templates.json could not be used: ${templates.trouble}`);
}

// The unsaved work kept as the window closes (8.12), with Keep unsaved
// projects on: beside the preferences, in a folder of its own.
const kept = new KeptCopies(join(app.getPath('userData'), 'unsaved'));

// The files the renderer may touch: those chosen in the app's dialogs, or
// from the recent projects (8.2). Shared by the handlers and the launch.
const grants = new PathGrants();

// preferences.json, beside nothing but the app's other settings
// (docs/file-format.md §6). Read once, at start, so it is there for any quit.
const preferences = new PreferencesStore(join(app.getPath('userData'), 'preferences.json'));
if (preferences.trouble !== null) {
  log.warn(`preferences.json could not be used: ${preferences.trouble}`);
}

// The main process's own words — macOS's menu, its dialogs — in the
// interface's language (ADR 0018), the one the renderer resolves the same way.
let i18n: I18n = createI18n(SOURCE_LOCALE);

/** Follows the language preference; true when the words changed. */
function followLanguage(): boolean {
  const locale = resolveLocale(preferences.preferences.language, app.getPreferredSystemLanguages());
  if (locale === i18n.locale) return false;
  i18n = createI18n(locale);
  return true;
}

/**
 * Follows the maker's keys (U.12), as the renderer does: Full screen and Quit
 * are heard here (`windowKeyFor`), and macOS's menu shows Settings', Undo's
 * and Redo's. True when they changed.
 */
let keys = '{}';
/** Settings is listening for a new key (U.12): the window's keys are not acted on. */
let keyCapture = false;
function followKeys(): boolean {
  const next = JSON.stringify(preferences.preferences.keyBindings);
  if (next === keys) return false;
  keys = next;
  applyBindings(preferences.preferences.keyBindings);
  return true;
}

let mainWindow: BrowserWindow | null = null;

// The open projects' files, watched for what another program does to them
// (8.12): the window is told, and offers to read the file again.
const projectWatch = new ProjectWatch((path, change) => {
  mainWindow?.webContents.send(IPC.projectChanged, path, change);
});
app.on('will-quit', () => projectWatch.close());

/**
 * A file the operating system asks the app to open, by its real path — so a
 * project already open, by another path, is found in its tab (R17). A project
 * is granted: the maker chose it in their file manager, which is a dialog of
 * its own. Any other kind of file is not, and the window only names it (Q55).
 */
function handedOver(path: string): string {
  const real = realPath(path);
  if (isProjectPath(real)) grants.grant(real);
  return real;
}

/** The files a launch's command line names (8.5), this one's or a second one's (8.11). */
function handedOverBy(line: readonly string[], cwd: string): string[] {
  const appFolder = app.isPackaged ? null : app.getAppPath();
  return [
    ...projectPathsFromArgs(line, cwd),
    ...otherFilesFromArgs(line, cwd, { appFolder, isFile }),
  ].map(handedOver);
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * What the operating system asked this launch to open: `.lcp`s double-clicked
 * on Linux or Windows arrive on the command line, ones opened before the app
 * was ready on macOS arrive as *open-file*. Held until the renderer asks.
 */
const filesToOpen = new FilesToOpen(handedOverBy(process.argv, process.cwd()), (path) =>
  mainWindow?.webContents.send(IPC.openFile, path),
);

/** The window to the front, out of the Dock or the taskbar if it was minimised. */
function bringForward(): void {
  if (mainWindow === null) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

// macOS hands a project to the running app rather than starting another, and
// activates the app — but a minimised window stays in the Dock, the project
// opening unseen in it (found by R17 on the macOS runner): so forward first.
app.on('open-file', (event, path) => {
  event.preventDefault();
  bringForward();
  filesToOpen.add(handedOver(path));
});

// Linux and Windows start another process, which hands over its command line
// and its directory and quits (8.11). The window comes forward either way —
// a launch from the Start menu names no project, and still means "show me
// LeatherCAD" — and then opens what the line names, as a first launch would.
app.on('second-instance', (_event, argv, workingDirectory) => {
  bringForward();
  for (const path of handedOverBy(argv, workingDirectory)) filesToOpen.add(path);
});

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    // The smallest frame the layout supports (UI Foundations §7.2): below 900
    // px Parts and Properties are overlays, and nothing is removed.
    minWidth: 860,
    minHeight: 600,
    // All four are the room inside the frame, which the layout measures, not
    // the window with its frame and title bar around it. Without this, a
    // Windows window opened 16 px short of the wide layout, at 1264, and
    // macOS let the room shrink to 568 px high, below the floor (A6).
    useContentSize: true,
    show: false,
    title: 'LeatherCAD',
    // Linux takes the window's icon from here; Windows and macOS from the
    // packaged executable (slice 8.5a).
    icon: windowIcon,
    // The shell's own colour, SHELL[800], behind the first frame. Written out:
    // the theme's package is the renderer's. The stylesheet's audit
    // (renderer/src/theme.test.ts) holds it to the theme.
    backgroundColor: '#1b1d21',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // Non-negotiable, per docs/architecture.md §5. The renderer gets the
      // typed PlatformHost bridge and nothing else.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // No spellchecker (U.20): on Linux it fetched an English dictionary
      // from Google on first launch, whatever the interface's language, and
      // underlined the leather words it does not know. SECURITY.md names the
      // one request the app makes, its update check (ADR 0020).
      spellcheck: false,
    },
  });

  watchWindow(mainWindow);

  // The keys the native menu's roles used to give (8.7), now Linux and
  // Windows have no menu: full screen, Quit, and in development the tools.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = windowKeyFor(input, {
      isMac: process.platform === 'darwin',
      packaged: app.isPackaged,
      capturing: keyCapture,
    });
    if (key === null) return;
    event.preventDefault();
    if (key === 'full-screen') mainWindow?.setFullScreen(!mainWindow.isFullScreen());
    // Through the window's close, so unsaved work is asked about (5.3a).
    else if (key === 'quit') app.quit();
    else mainWindow?.webContents.toggleDevTools();
  });

  // A renderer that dies takes the unsaved work with it, but the main process
  // lives on — to a normal quit, or on macOS to a new window — and neither
  // may delete the copy that is the only way back to that work.
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') recovery.rendererGone();
    filesToOpen.pageGone();
  });

  // Avoid the white flash while the renderer boots.
  mainWindow.on('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
    // On macOS the app lives on: the next window opens what this one kept,
    // and with none handed over it would keep an empty session over it (QA3).
    sessionTaken = false;
    filesToOpen.pageGone();
  });

  // Nothing in this app should ever open a new window or navigate away. A
  // link to the web goes to the browser; anything else goes nowhere.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (mayOpenExternally(url)) void shell.openExternal(url);
    else log.warn(`refused to open ${JSON.stringify(url)}: only https: links leave the app`);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devServerUrl !== undefined && devServerUrl !== '') {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadURL(APP_URL);
  }
}

/**
 * The third-party notices (8.6b), for About to show in the app's own dialog
 * (U.20): the file the build wrote beside the renderer, which a package
 * carries beside app.asar rather than in it (`extraResources`). Read from
 * inside the archive, every release showed About's development words instead
 * (R17). A development build served from Vite has none: null, and About says so.
 */
async function readNotices(): Promise<string | null> {
  const where = app.isPackaged ? process.resourcesPath : join(__dirname, '../renderer');
  try {
    return await readFile(join(where, NOTICES_FILE), 'utf8');
  } catch {
    return null;
  }
}

/**
 * The application menu (8.7): none on Linux and Windows — the project bar
 * holds its actions, Settings and Help — and the platform's minimal one on
 * macOS, whose About and Settings open the renderer's dialogs. Not Electron's
 * default, which shipped Reload and the developer tools (8.5a).
 */
function buildMenu(): void {
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate(
          macMenuTemplate({
            send: (action) => mainWindow?.webContents.send(IPC.menuAction, action),
            t: i18n.t,
          }),
        )
      : null,
  );
}

/**
 * A recent project, chosen in the Project menu (8.2, 8.7): grants it, then
 * asks the renderer to open it, which asks about unsaved work first exactly
 * as Open does. Only a path on the list is opened. A project that is gone is
 * taken off the list, and the renderer tells the maker why it vanished, in
 * the app's own dialog (U.20).
 */
/**
 * The tabs open when the app last closed (8.12), handed to the renderer once,
 * as it starts: each project still on disk, granted — the maker chose each in
 * a dialog in an earlier session, as for the recent list — and the unsaved
 * work kept for any, read back. A second ask, from a reloaded page, gets none:
 * what it shows now is the session. Kept copies the last session no longer
 * names are let go. A tab with neither is named, for the renderer to tell, and
 * so is a kept copy that is gone, or that cannot be read, which the next start
 * asks for again.
 *
 * With the list of tabs itself lost — preferences.json damaged — the copies no
 * session names are not work let go: each is handed over, and none removed. Nor
 * with the copies' folder closed to it, and then no session is kept until it
 * has been looked in (`naming`).
 */
let sessionTaken = false;
async function takeSession(): Promise<OpenSession> {
  const none: OpenSession = { tabs: [], active: null, gone: [], unread: [], unlisted: null };
  if (sessionTaken) return none;
  sessionTaken = true;
  if (preferences.sessionLost) {
    let copies: readonly string[];
    try {
      copies = await kept.all();
    } catch (error) {
      log.error('the open tabs were lost, and the kept copies could not be listed:', error);
      return { ...none, unlisted: (error as Error).message };
    }
    if (copies.length > 0) log.warn(`the open tabs were lost; ${copies.length} kept copies found`);
    // Named again at once, so a crash before the window does loses nothing.
    await preferences
      .keepSession({ tabs: copies.map(tabOfCopy), active: null })
      .catch(() => undefined);
  }
  const { tabs, active } = preferences.session;
  const handed: OpenSessionTab[] = [];
  const gone: string[] = [];
  const unread: UnreadCopy[] = [];
  let front: number | null = null;
  for (const [index, tab] of tabs.entries()) {
    const path = tab.path === null || (await isGone(tab.path)) ? null : grants.grant(tab.path);
    let data: Uint8Array | null = null;
    if (tab.kept !== null) {
      try {
        data = await kept.read(tab.kept, tab);
        if (data === null) {
          const at = await kept.setAsideBefore(tab.kept);
          unread.push({ project: path, fate: at === null ? 'gone' : { at }, refusal: 'ENOENT' });
        }
      } catch (error) {
        log.warn(`the kept copy ${tab.kept} could not be read; the next start tries again:`, error);
        unread.push({ project: path, fate: 'next-start', refusal: (error as Error).message });
      }
    }
    if (path === null && data === null) {
      if (tab.path !== null) gone.push(tab.path);
      continue;
    }
    if (index === active) front = handed.length;
    // Work kept of a file is of that file as it was then.
    if (path !== null && data !== null && tab.seen !== undefined) projectWatch.took(path, tab.seen);
    handed.push({
      path,
      data,
      kept: data === null ? null : tab.kept,
      view: tab.view,
      camera: tab.camera,
    });
  }
  await kept.keepOnly(new Set(tabs.flatMap((tab) => (tab.kept === null ? [] : [tab.kept]))));
  return { tabs: handed, active: front, gone, unread, unlisted: null };
}

async function openRecent(path: string): Promise<RecentOutcome> {
  if (!preferences.lists(path)) return 'unlisted';
  if (await isGone(path)) {
    await preferences.forgetRecent(path).catch((error: unknown) => {
      log.warn('the recent projects were not kept:', error);
    });
    return 'gone';
  }
  const granted = grants.grant(path);
  if (granted !== null) mainWindow?.webContents.send(IPC.openFile, granted);
  return 'opening';
}

app.whenReady().then(() => {
  // Before the window asks for them. An existing maker keeps millimetres and A4.
  if (!ranBefore) {
    preferences.seedFirstRun(app.getPreferredSystemLanguages()).catch((error: unknown) => {
      log.error('first preferences not kept:', error);
    });
  }

  protocol.handle(
    'app',
    createAppProtocolHandler(join(__dirname, '../renderer'), (url) => net.fetch(url)),
  );

  // The update check (8.9, ADR 0020): the app's one network request, made
  // only when the maker asks for it, through Chromium's stack so a system
  // proxy applies. The Flatpak never asks — Flathub updates it, and it has no
  // network — nor does the Store's package (B5). The tests point it elsewhere.
  const releasesUrl = process.env['LEATHERCAD_RELEASES_URL'];
  const updates = new UpdateChecker({
    fetch: (url, init) => net.fetch(url, init),
    running: app.getVersion(),
    managedBy: managedBy(process.env, process.windowsStore === true),
    ...(releasesUrl !== undefined && releasesUrl !== '' ? { url: releasesUrl } : {}),
  });

  registerPlatformHandlers(
    () => mainWindow,
    recovery,
    grants,
    preferences,
    (path) => {
      // The operating system's own list too: the dock on macOS, the jump list
      // on Windows.
      app.addRecentDocument(path);
    },
    () => filesToOpen.take(),
    takeSession,
    (path) => openRecent(path),
    readNotices,
    // A new language rebuilds macOS's menu in it, at once, as the window's
    // own words change (8.7's Settings apply immediately); so do new keys.
    () => {
      const words = followLanguage();
      if (followKeys() || words) buildMenu();
    },
    (capturing) => {
      keyCapture = capturing;
    },
    () => {
      quitAsked = false;
    },
    updates,
    projectWatch,
    kept,
    templates,
  );
  registerReportHandlers(
    () => mainWindow,
    () => i18n,
  );

  followLanguage();
  followKeys();
  buildMenu();

  // The session's spellchecker off too (U.20), and with no language: off
  // alone, and the window's `spellcheck: false`, still let Chromium fetch
  // en-US-10-1.bdic once a field was typed in. Chromium still makes an empty
  // Dictionaries/ folder in userData; nothing is put in it.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);

  createWindow();

  // macOS, where the app lives on with no window: one for a click in the Dock,
  // and for a project opened in Finder, which activates nothing and was held
  // for a window that never came (Q55).
  const openWindowIfNone = (): void => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  };
  app.on('activate', openWindowIfNone);
  app.on('open-file', openWindowIfNone);
});

// A clean exit. What the window asked for lands first — a preference or the
// open tabs, kept as it closed; a recovery copy written, cleared or taken
// over — since the process would otherwise end with it mid-write: the change
// lost, or a copy left for the next start to offer as unsaved work. Then this
// session's recovery copy, and any it took over, go. A crash never reaches
// here, which is exactly why the copy survives one.
let settled = false;
app.on('will-quit', (event) => {
  if (settled) {
    recovery.releaseOnQuit();
    return;
  }
  event.preventDefault();
  // The next turn of the loop, never this one. Electron is still inside the
  // first quit until this handler has returned and ignores a second meanwhile;
  // promises with nothing to wait for settle within the handler. The app then
  // stayed with no window, holding the lock, and every later launch handed its
  // file to it and opened nothing.
  setImmediate(() => {
    void Promise.all([
      // The file before it is still whole: the write is atomic.
      preferences.settled().catch((error: unknown) => {
        log.error('preferences not kept as the app quit:', error);
      }),
      recovery.settled(),
    ]).then(() => {
      settled = true;
      app.quit();
    });
  });
});

// Unsaved work holds the window while the maker is asked about it, and Electron
// gives up a quit the window refused. *Don't save* then closes the window alone,
// which on macOS left the app running after Quit. So the quit is remembered
// until the window goes, or the maker answers *Cancel* (`windowStays`).
let quitAsked = false;
app.on('before-quit', () => {
  quitAsked = true;
});

app.on('window-all-closed', () => {
  // Linux and Windows quit with the last window; macOS conventionally does not,
  // unless quitting is what closed it.
  if (quitAsked || process.platform !== 'darwin') app.quit();
});

import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { RESOURCE_LIMITS } from '@leathercad/core';
import type { OpenSession, RecentOutcome } from '@leathercad/platform';
import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import log from 'electron-log/main';

import { IPC } from '../shared/ipc.js';
import { REFUSAL } from '../shared/refusals.js';
import { writeFileAtomic } from './atomicWrite.js';
import { bounded } from './bounded.js';
import { stateDirectory } from './diagnostics.js';
import { takeDropped } from './droppedFiles.js';
import { guideUrl } from './help.js';
import { openInBrowser } from './openInBrowser.js';
import type { PathGrants, PathUse } from './pathGrants.js';
import { OneAtATime } from './oneAtATime.js';
import type { KeptCopies } from './keptCopies.js';
import type { Templates } from './templates.js';
import type { ProjectWatch } from './projectWatch.js';
import { readListed } from './readListed.js';
import { refuseUnreadable } from './refuseUnreadable.js';
import { PrinterCorrections } from './printerCorrections.js';
import { saveProjectFile } from './saveProject.js';
import { listPrinters, printPdf, runCommand } from './printing.js';
import { projectFileName, renameProjectFile } from './renameFile.js';
import { showSaveDialog } from './savePath.js';
import { isProjectPath, readSession, shownPath, type PreferencesStore } from './preferences.js';
import type { RecoveryStore } from './recovery.js';
import type { UpdateChecker } from './updates.js';

/**
 * How often the renderer writes a recovery copy while there is unsaved work.
 * A minute, as `product-spec.md` §7 asks; E2E tests shorten it, since a crash
 * test cannot wait a minute for the copy it is about to recover.
 */
function recoveryIntervalMs(): number {
  const override = Number(process.env['LEATHERCAD_RECOVERY_INTERVAL_MS']);
  return Number.isFinite(override) && override > 0 ? override : 60_000;
}

/**
 * Implements PlatformHost in the main process. The renderer reaches these
 * through the preload bridge; it has no direct filesystem access.
 *
 * Nor does it get one through here: it reads, writes and opens only the paths
 * the user chose in these dialogs this session (`PathGrants`), or chose from
 * the recent projects, whose list only ever holds such paths.
 */
export function registerPlatformHandlers(
  getWindow: () => BrowserWindow | null,
  recovery: RecoveryStore,
  grants: PathGrants,
  preferences: PreferencesStore,
  /** A project joined the recent list: the operating system's list is told too. */
  onRecentChanged: (path: string) => void,
  /** The projects this launch names, already granted (8.5); handed over once. */
  takeLaunchFiles: () => readonly string[],
  /** The tabs open when the app last closed, their files granted (8.12); handed over once. */
  takeSession: () => Promise<OpenSession>,
  /** Opens a project from the recent list, if it is on it (8.7). */
  openRecent: (path: string) => Promise<RecentOutcome>,
  /** The third-party notices the build wrote (8.6b), or null in development (U.20). */
  readNotices: () => Promise<string | null>,
  /** The preferences changed: the main process's own words may be in another language now. */
  onPreferencesChanged: () => void,
  /** Settings is listening for a key (U.12): the window's own keys wait. */
  onKeyCapture: (capturing: boolean) => void,
  /** The maker kept the window open, so a quit that was closing it is over. */
  onWindowStays: () => void,
  /** Whether a newer release exists (8.9): the start's answer, or *Check now*. */
  updates: UpdateChecker,
  /** The open projects' files, watched for changes made outside the app (8.12). */
  projectWatch: ProjectWatch,
  /** Unsaved work kept as the window closes, for the next start (8.12). */
  kept: KeptCopies,
  /** The project templates: the built-in ones and the maker's own (8.12). */
  templates: Templates,
): void {
  ipcMain.handle(IPC.readFile, async (_event, path: unknown) => {
    const from = guard(grants, path, 'read');
    // The time before the bytes: a change that lands between is still news.
    const found = isProjectPath(from) ? await stat(from) : null;
    if (found !== null) refuseUnreadable(found);
    const buffer = await readFile(from);
    if (found !== null) projectWatch.took(from, found.mtimeMs);
    return new Uint8Array(buffer);
  });

  ipcMain.handle(IPC.writeFile, async (_event, path: unknown, data: Uint8Array) => {
    const target = guard(grants, path, 'write');
    await writeFileAtomic(target, data);
  });
  ipcMain.handle(
    IPC.writeProject,
    async (_event, path: unknown, data: Uint8Array, over: unknown) => {
      const target = guard(grants, path, 'write');
      if (!isProjectPath(target)) throw new Error(REFUSAL.notAProject);
      return saveProjectFile(projectWatch, target, data, over === true);
    },
  );

  // Projects dropped on the window (8.12): which are granted, and why not the
  // rest, is `takeDropped`'s to say. Each granted is logged, as SECURITY.md
  // says; of the others only how many, and why.
  ipcMain.handle(IPC.openDropped, async (_event, paths: unknown) => {
    const dropped = await takeDropped(paths, grants, (path) => projectWatch.watches(path));
    for (const path of dropped.granted) {
      log.info(`granted a dropped project: ${JSON.stringify(path)}`);
    }
    if (dropped.left.length > 0) {
      const why = new Set(dropped.left.map(({ refusal }) => /^[A-Z_]+/.exec(refusal)?.[0]));
      log.info(`${dropped.left.length} dropped files were not opened: ${[...why].join(', ')}`);
    }
    return dropped;
  });

  // Templates (8.12). The renderer names one by its id, never by a path, and
  // names one it saves by a name that is checked as a file name.
  ipcMain.handle(IPC.listTemplates, () => templates.list());
  ipcMain.handle(IPC.readTemplate, (_event, id: unknown) =>
    typeof id === 'string' ? templates.read(id) : null,
  );
  ipcMain.handle(IPC.saveTemplate, (_event, name: unknown, data: unknown, replace: unknown) =>
    typeof name === 'string' && data instanceof Uint8Array
      ? templates.save(name, data, replace === true)
      : { kind: 'invalid' },
  );
  ipcMain.handle(IPC.removeTemplate, async (_event, id: unknown) => {
    if (typeof id === 'string') await templates.remove(id);
  });

  // The open projects' files (8.12), watched from now on: only paths the
  // renderer may read, so a watch can never be a way to learn of any other.
  ipcMain.handle(IPC.watchProjects, async (_event, paths: unknown) => {
    const allowed = Array.isArray(paths) ? paths.filter((path) => grants.allows(path, 'read')) : [];
    await projectWatch.watch(allowed as string[]);
  });

  // One file dialog at a time (8.12). A second Ctrl+O, or *Open…* chosen
  // again while the first dialog is up — which a Linux file chooser does not
  // stop, as it is not modal to the window everywhere — is answered as
  // cancelled, rather than opening a second dialog whose answer would race the
  // first's.
  const oneDialog = new OneAtATime();

  ipcMain.handle(IPC.showOpenDialog, (_event, options: Electron.OpenDialogOptions) =>
    oneDialog.run(null, async () => {
      const window = getWindow();
      const result = window
        ? await dialog.showOpenDialog(window, { ...options, properties: ['openFile'] })
        : await dialog.showOpenDialog({ ...options, properties: ['openFile'] });
      const chosen = result.canceled ? null : (result.filePaths[0] ?? null);
      return chosen === null ? null : grants.grant(chosen);
    }),
  );

  // Managing templates (8.14). A template is named by its id; a name is
  // checked as a file name; export asks in the main process's own dialog and
  // copies here, so the renderer never names a template's path. Only *Edit
  // template* hands one over, the maker's own template's, granted as a
  // dialog's choice is, so Save writes the template.
  ipcMain.handle(IPC.renameTemplate, (_event, id: unknown, name: unknown) =>
    typeof id === 'string' && typeof name === 'string'
      ? templates.rename(id, name)
      : { kind: 'invalid' },
  );
  ipcMain.handle(IPC.duplicateTemplate, (_event, id: unknown, name: unknown) =>
    typeof id === 'string' && typeof name === 'string'
      ? templates.duplicate(id, name)
      : { kind: 'invalid' },
  );
  ipcMain.handle(
    IPC.describeTemplate,
    async (_event, id: unknown, description: unknown, tags: unknown) => {
      if (typeof id !== 'string' || typeof description !== 'string' || !Array.isArray(tags)) return;
      await templates.describe(
        id,
        description,
        tags.filter((tag): tag is string => typeof tag === 'string'),
      );
    },
  );
  ipcMain.handle(IPC.pinTemplate, async (_event, id: unknown, pinned: unknown) => {
    if (typeof id === 'string') await templates.pin(id, pinned === true);
  });
  ipcMain.handle(IPC.templateUsed, async (_event, id: unknown) => {
    if (typeof id === 'string') await templates.used(id);
  });
  // Import's file is chosen in the open dialog, read and checked in the app
  // like any project it opens (X29); only bytes that loaded arrive here.
  ipcMain.handle(IPC.importTemplate, (_event, name: unknown, data: unknown) =>
    typeof name === 'string' && data instanceof Uint8Array
      ? templates.importAs(name, data)
      : { kind: 'invalid' },
  );
  ipcMain.handle(IPC.exportTemplate, (_event, id: unknown, options: Electron.SaveDialogOptions) =>
    oneDialog.run(false, async () => {
      if (typeof id !== 'string') return false;
      const target = await showSaveDialog(getWindow(), options);
      if (target === null) return false;
      await templates.exportTo(id, target);
      return true;
    }),
  );
  ipcMain.handle(IPC.editTemplate, (_event, id: unknown) => {
    const path = typeof id === 'string' ? templates.fileOf(id) : null;
    return path === null ? null : grants.grant(path);
  });
  ipcMain.handle(IPC.showTemplate, (_event, id: unknown) => {
    const path = typeof id === 'string' ? templates.fileOf(id) : null;
    if (path !== null) shell.showItemInFolder(path);
  });

  ipcMain.handle(IPC.showSaveDialog, (_event, options: Electron.SaveDialogOptions) =>
    oneDialog.run(null, () => saveDialog(options)),
  );

  async function saveDialog(options: Electron.SaveDialogOptions): Promise<string | null> {
    const chosen = await showSaveDialog(getWindow(), options);
    return chosen === null ? null : grants.grant(chosen);
  }

  ipcMain.handle(IPC.openInExternalViewer, async (_event, path: unknown) => {
    const error = await shell.openPath(guard(grants, path, 'view'));
    if (error !== '') throw new Error(error);
  });

  // Printing (7.6): the system's CUPS client, scaling off. The renderer sends
  // the bytes it previewed and a job; the printer, the pages and the copies
  // are checked here before anything runs.
  ipcMain.handle(IPC.listPrinters, () => listPrinters(runCommand));
  ipcMain.handle(IPC.printPdf, async (_event, data: unknown, job: unknown) => {
    try {
      const id = await printPdf(runCommand, data, job);
      log.info(`printed ${JSON.stringify(job)} as job ${id}`);
      return id;
    } catch (error) {
      log.warn(`print refused: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  });

  // Calibration (7.5): each printer's scale correction, in the configuration
  // directory beside the preferences. The renderer names a printer and a
  // correction; both are checked here.
  const corrections = new PrinterCorrections(join(app.getPath('userData'), 'printers.json'));
  if (corrections.trouble !== null) {
    log.warn(`printers.json could not be used: ${corrections.trouble}`);
  }
  ipcMain.handle(IPC.getPrinterCorrection, (_event, printer: unknown) => corrections.of(printer));
  ipcMain.handle(
    IPC.setPrinterCorrection,
    async (_event, printer: unknown, correction: unknown) => {
      try {
        await corrections.set(printer, correction);
        log.info(`printer correction ${correction === null ? 'removed' : 'stored'}`);
      } catch (error) {
        log.warn(
          `printer correction refused: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    },
  );

  ipcMain.handle(IPC.getUserConfigDir, () => join(app.getPath('userData')));

  ipcMain.handle(IPC.getAppVersion, () => app.getVersion());

  // The edited flag (U.7): macOS's dot in the close button. A no-op elsewhere.
  ipcMain.handle(IPC.setDocumentEdited, (_event, edited: unknown) => {
    getWindow()?.setDocumentEdited(edited === true);
  });

  ipcMain.handle(IPC.windowStays, () => onWindowStays());

  ipcMain.handle(IPC.setKeyCapture, (_event, capturing: unknown) => {
    onKeyCapture(capturing === true);
  });

  // Crash recovery (5.3b). The renderer says what to keep; the files — their
  // names, their directory, their atomic writes — are the main process's alone.
  ipcMain.handle(IPC.writeRecovery, async (_event, tab: unknown, data: Uint8Array) => {
    // The tab's id names the copy; the store refuses anything but a ULID.
    await recovery.write(String(tab), data);
  });
  ipcMain.handle(IPC.clearRecovery, async (_event, tab: unknown) => {
    await recovery.clear(String(tab));
  });
  ipcMain.handle(IPC.findRecovery, () => recovery.findAbandoned());
  ipcMain.handle(IPC.resolveRecovery, (_event, id: string, how: 'adopt' | 'keep') =>
    how === 'adopt' ? recovery.adopt(id) : recovery.keep(id),
  );
  ipcMain.handle(IPC.setRecoveryAside, async (_event, id: string) => {
    const at = await recovery.setAside(id);
    log.warn(`recovery copy ${id} is damaged; it is kept as ${basename(at)}`);
    return at;
  });
  ipcMain.handle(IPC.getRecoveryIntervalMs, () => recoveryIntervalMs());
  // Nothing to narrow: the verb carries no argument. It only ever keeps files.
  ipcMain.handle(IPC.windowFailed, () => {
    log.error('the window failed to draw; its recovery copies are kept for the next start');
    recovery.windowFailed();
  });

  ipcMain.handle(IPC.takeLaunchFiles, () => takeLaunchFiles());

  // The open tabs (8.12), kept for the next start. Only a project the maker
  // chose this session is kept — as for the recent list — so the session can
  // never become a way to reach any other file at the next start.
  ipcMain.handle(IPC.takeSession, () => takeSession());

  // A project renamed renames its file (8.12): only one the renderer may
  // write, in its own folder, never over another file. The new name is the
  // maker's as much as the old, so it is granted, and the recent list follows.
  // What was done to the file is done, whether or not the list could be kept.
  const recentUnkept = (error: unknown) => log.warn('the recent projects were not kept:', error);
  ipcMain.handle(IPC.renameProjectFile, async (_event, path: unknown, name: unknown) => {
    const from = guard(grants, path, 'write');
    if (typeof name !== 'string') return { kind: 'invalid' };
    // Not onto the file of another open project, even one that has gone from
    // the disk: two tabs would each write over the other's work.
    const file = projectFileName(name);
    const to = file === null ? from : join(dirname(from), file);
    if (to !== from && projectWatch.watches(to)) return { kind: 'open', path: to };
    const outcome = await renameProjectFile(from, name);
    if (outcome.kind === 'renamed') {
      grants.grant(outcome.path);
      projectWatch.moved(from, outcome.path);
      if (preferences.lists(from)) {
        const pinned = preferences.pinnedFiles.includes(from);
        await preferences.forgetRecent(from).catch(recentUnkept);
        await preferences.noteRecent(outcome.path).catch(recentUnkept);
        if (pinned) await preferences.pin(outcome.path, true).catch(recentUnkept);
        onRecentChanged(outcome.path);
      }
      log.info(`renamed a project file to ${JSON.stringify(outcome.path)}`);
    }
    return outcome;
  });

  // A tab's menu (8.12): its file shown in the file manager, or moved to the
  // Trash — the system's, from which it can be restored. Only a project the
  // renderer may write, and only a project file.
  ipcMain.handle(IPC.showInFolder, (_event, path: unknown) => {
    shell.showItemInFolder(guard(grants, path, 'read'));
  });
  ipcMain.handle(IPC.trashProjectFile, async (_event, path: unknown) => {
    const target = guard(grants, path, 'write');
    if (!isProjectPath(target)) throw new Error(REFUSAL.notAProject);
    await shell.trashItem(target);
    await preferences.forgetRecent(target).catch(recentUnkept);
    log.info(`moved a project file to the Trash: ${JSON.stringify(target)}`);
  });
  ipcMain.handle(IPC.keepSession, async (_event, session: unknown) => {
    const read = readSession(session);
    // A path only if the maker chose it; a kept copy only if written or handed
    // over this session. With kept work, the file as the app last knew it: the
    // next start tells whether another program has changed it since (QA3).
    const tabs = read.tabs
      .map(({ path, kept: copy, view, camera }, index) => {
        const file = grants.allows(path, 'write') ? path : null;
        const seen = file === null ? null : projectWatch.lastSeen(file);
        return {
          index,
          tab: {
            path: file,
            kept: copy !== null && kept.has(copy) ? copy : null,
            view,
            camera,
            ...(copy === null || seen === null ? {} : { seen }),
          },
        };
      })
      .filter(({ tab }) => tab.path !== null || tab.kept !== null);
    const active = tabs.findIndex(({ index }) => index === read.active);
    // With the copies this start could not open, for the next to try again.
    await preferences.keepSession(
      await kept.naming({
        tabs: tabs.map(({ tab }) => tab),
        active: active === -1 ? null : active,
      }),
    );
  });
  ipcMain.handle(IPC.keepUnsaved, async (_event, tab: unknown, data: Uint8Array) => {
    await kept.write(String(tab), data);
  });
  ipcMain.handle(IPC.setKeptAside, async (_event, copy: unknown) => {
    const at = await kept.setAside(String(copy));
    log.warn(`a kept copy is damaged; it is kept as ${basename(at)}`);
    return at;
  });
  ipcMain.handle(IPC.leaveKept, (_event, copy: unknown) => {
    log.warn(`the kept copy ${String(copy)} is left for the next start`);
    kept.hold(String(copy));
  });

  // Preferences (8.2). The renderer names a change, never the file.
  ipcMain.handle(IPC.getPreferences, () => {
    const shown = preferences.shown();
    // The file may have been read only now: the menu and its keys follow too.
    onPreferencesChanged();
    return shown;
  });
  ipcMain.handle(IPC.setPreferences, async (_event, changes: unknown) => {
    const written = preferences.update(changes);
    onPreferencesChanged();
    await written;
  });
  ipcMain.handle(IPC.getSystemLanguages, () => app.getPreferredSystemLanguages());
  // Only a project the maker chose in a dialog this session joins the list,
  // so the recent projects can never become a way to reach any other file.
  ipcMain.handle(IPC.noteRecentFile, async (_event, path: unknown) => {
    if (!grants.allows(path, 'write')) return;
    await preferences.noteRecent(path as string);
    onRecentChanged(path as string);
  });

  // What looks at the recent projects' files (U.23, U.34), any of which may be
  // on a drive that is slow or gone: three at once, leaving a thread for the
  // maker's own saves. A date is waited for briefly, as the list waits on it.
  const onDisk = bounded(3, 5000);
  const soon = <T>(task: Promise<T>): Promise<T | null> =>
    Promise.race([task, new Promise<null>((resolve) => setTimeout(resolve, 300, null))]);
  // The recent list as the Project menu shows it (8.7). A path is only
  // opened because it is on this list — `openRecent` checks — so the
  // renderer cannot name its way to any other file.
  ipcMain.handle(IPC.getRecentFiles, () =>
    // The pinned first, in the order pinned (8.12), then the recent ones, each
    // with when it was last saved (U.23): a file moved away has no date.
    Promise.all(
      [
        ...preferences.pinnedFiles.map((path) => ({ path, pinned: true })),
        ...preferences.recentFiles.map((path) => ({ path, pinned: false })),
      ].map(async (entry) => ({
        ...entry,
        shown: shownPath(entry.path, app.getPath('home')),
        modified: await soon(onDisk(async () => (await stat(entry.path)).mtimeMs)),
      })),
    ),
  );
  // A listed project's bytes, to draw it on the start screen (U.34). Read and
  // nothing else: no grant, no write, no place in the list. Anything that
  // cannot be had is null — a card without a drawing, never an error.
  ipcMain.handle(IPC.readRecent, (_event, path: unknown) =>
    onDisk(() => readListed(path, (each) => preferences.lists(each), RESOURCE_LIMITS.archiveBytes)),
  );
  ipcMain.handle(IPC.openRecent, (_event, path: unknown) =>
    typeof path === 'string' ? openRecent(path) : 'unlisted',
  );
  // Pinning and removing one at a time (8.12): only a path on the list.
  ipcMain.handle(IPC.pinRecent, async (_event, path: unknown, pinned: unknown) => {
    if (typeof path === 'string') await preferences.pin(path, pinned === true);
  });
  ipcMain.handle(IPC.removeRecent, async (_event, path: unknown) => {
    if (typeof path === 'string') await preferences.forgetRecent(path);
  });
  ipcMain.handle(IPC.clearRecent, async () => {
    await preferences.clearRecent();
    app.clearRecentDocuments();
  });
  ipcMain.handle(IPC.showLogFolder, async () => {
    await shell.openPath(stateDirectory());
  });
  ipcMain.handle(IPC.readNotices, () => readNotices());

  // Help's guide (9.33). It takes nothing from the renderer.
  ipcMain.handle(IPC.openGettingStarted, () =>
    openInBrowser(guideUrl({ version: app.getVersion(), packaged: app.isPackaged })),
  );

  // The update check (8.9): the main process asks, the renderer only hears
  // the answer, so its Content-Security-Policy still connects to nothing.
  ipcMain.handle(IPC.getUpdateStatus, () => updates.status());
  ipcMain.handle(IPC.checkForUpdates, async () => {
    const status = await updates.check();
    log.info(`update check, asked for: ${status.state}`);
    return status;
  });
}

/** The path, if the renderer may use it this way; otherwise logged and refused. */
function guard(grants: PathGrants, path: unknown, use: PathUse): string {
  try {
    return grants.check(path, use);
  } catch (error) {
    const shown = typeof path === 'string' ? JSON.stringify(path) : `a ${typeof path}`;
    log.warn(`refused to ${use} ${shown}: not chosen in a dialog this session`);
    throw error;
  }
}

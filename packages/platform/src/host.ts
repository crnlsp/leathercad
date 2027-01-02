import type { LengthUnit, ScaleCorrection } from '@leathercad/core';

/** A file-type filter shown in a native open/save dialog. */
export interface FileFilter {
  /** Human-readable label, e.g. "LeatherCAD project". */
  name: string;
  /** Extensions without the leading dot, e.g. ["lcp"]. */
  extensions: string[];
}

export interface OpenDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: FileFilter[];
}

export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: FileFilter[];
}

/** What the maker says in a report, and which files go with it (U.36). */
export interface ProblemReport {
  readonly kind: 'problem' | 'idea';
  /** *What happened?*, or what an idea is for. */
  readonly what: string;
  /** *How to make it happen*, or what would help. */
  readonly steps: string;
  /** The window's picture, as `captureWindow` gave it. None with an idea. */
  readonly picture: Uint8Array | null;
  /** The project as a `.lcp`. None with an idea. */
  readonly project: Uint8Array | null;
  /** Whether the app's log goes too. */
  readonly log: boolean;
}

/** Facts that help and name nobody; null where one is not what it should be. */
export interface ReportFacts {
  readonly version: string | null;
  readonly system: string | null;
  readonly language: string | null;
}

/** What came of *Continue on GitHub* (U.36). */
export type ReportOutcome =
  /** `shortened`: the address could not hold every word, so all of them were copied. */
  | { readonly kind: 'opened'; readonly saved: boolean; readonly shortened: boolean }
  | { readonly kind: 'browser-failed'; readonly saved: boolean; readonly shortened: boolean }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'zip-failed'; readonly reason: string };

/**
 * Everything the application is allowed to ask of the operating system.
 *
 * Implemented by `apps/desktop` over Electron IPC. Application code depends on
 * this interface only.
 *
 * Every path it hands over to open or save — a dialog's choice, the launch
 * file, the session's, `onOpenFile`'s, a dropped project, a template's file —
 * is the file's real path: links followed, and the case the disk keeps. One
 * file has one path, so the application finds a project open already by it
 * (R17). The recent list's paths are only names to show and to hand back.
 */
export interface PlatformHost {
  /** Reads a file. Rejects if it does not exist. */
  readFile(path: string): Promise<Uint8Array>;

  /**
   * Writes a file, creating parent directories as needed.
   *
   * Implementations must write to a temporary file and rename over the target,
   * so a crash mid-write cannot truncate a user's project. See
   * docs/file-format.md §7.
   */
  writeFile(path: string, data: Uint8Array): Promise<void>;

  /**
   * Saves a project over its file, as `writeFile` writes — unless another
   * program has written it since the app last read or wrote it, which is
   * `changed`, with nothing written. `over` writes it all the same: the maker
   * was asked.
   */
  writeProject(path: string, data: Uint8Array, over: boolean): Promise<ProjectSave>;

  /** Returns the chosen path, or null if the user cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string | null>;

  /**
   * Returns the chosen path, or null if the user cancelled. It ends in the first
   * filter's extension, added where the name typed has none, and the user has
   * agreed to replace whatever file it names.
   */
  showSaveDialog(options: SaveDialogOptions): Promise<string | null>;

  /** Opens a file in the system's default application. */
  openInExternalViewer(path: string): Promise<void>;

  /**
   * The printers the app can print to itself (7.6): through the system's CUPS
   * client, which is told not to scale. Unavailable where there is none to
   * drive — Windows, the Flatpak, a system without CUPS — and the app saves a
   * PDF instead. See docs/printing.md §13.
   */
  listPrinters(): Promise<PrinterList>;

  /**
   * Sends a PDF to a printer from `listPrinters`, exactly as given, with
   * scaling turned off. Resolves with the print system's name for the job;
   * rejects with what it said when it refused.
   */
  printPdf(data: Uint8Array, job: PrintJob): Promise<string>;

  /**
   * The scale correction a printer was calibrated with (7.5), stored in the
   * app's configuration directory, never in a project. `NO_CORRECTION` for a
   * printer never calibrated; null when that is not known, because the file
   * could not be read or was damaged. See docs/printing.md §8.2.
   */
  getPrinterCorrection(printer: string): Promise<ScaleCorrection | null>;

  /**
   * Stores a printer's correction, or forgets it with `null`. Rejects a
   * correction beyond ±2 % on either axis, or a printer name that is none,
   * and then keeps the correction it had. Resolves once it is on disk.
   */
  setPrinterCorrection(printer: string, correction: ScaleCorrection | null): Promise<void>;

  /**
   * Directory for application preferences — theme, recent files, printer
   * calibration. Never for project data. See docs/file-format.md §6.
   */
  getUserConfigDir(): Promise<string>;

  /** The running application version, for the about box and file manifests. */
  getAppVersion(): Promise<string>;

  /**
   * Whether the window holds unsaved work (U.7): macOS draws the dot in the
   * close button and asks before closing the window from the Dock. Elsewhere
   * the window title's leading dot says it, and this does nothing.
   */
  setDocumentEdited(edited: boolean): Promise<void>;

  /**
   * The maker answered *Cancel* as the window was closing, so it stays. If it
   * was closing for a quit, that quit is over: on macOS, closing the window
   * later leaves the app running, as it does when nobody asked to quit.
   */
  windowStays(): Promise<void>;

  /**
   * Whether Settings is listening for a new key (U.12). While it is, the main
   * process leaves the keys it hears before any field — Full screen, Quit,
   * the developer tools — to the renderer, so they can be given to a command.
   */
  setKeyCapture(capturing: boolean): Promise<void>;

  /**
   * Crash recovery (slice 5.3b). Replaces a tab's recovery copy with `data`,
   * atomically, in the app's state directory — never beside a project, never
   * under a project's name. One copy per tab since 8.12; `tab` is its id.
   */
  writeRecovery(tab: string, data: Uint8Array): Promise<void>;

  /** Removes a tab's recovery copy: its project is saved, closed, or clean again. */
  clearRecovery(tab: string): Promise<void>;

  /** The newest copy a session that did not end cleanly left behind, or null. */
  findRecovery(): Promise<RecoveredCopy | null>;

  /**
   * Answers for a found copy, which is not found again this session. `adopt`
   * keeps it on disk until this session exits cleanly — *Not now*, or
   * recovered and re-copied. `keep` leaves it for the next start.
   */
  resolveRecovery(id: string, how: 'adopt' | 'keep'): Promise<void>;

  /**
   * Sets aside a found copy that was read and is damaged: never found again,
   * and never deleted. Resolves with where it is now, for the maker to be told.
   */
  setRecoveryAside(id: string): Promise<string>;

  /** How often to write a recovery copy while there is unsaved work, in ms. */
  getRecoveryIntervalMs(): Promise<number>;

  /**
   * The window's whole interface failed to draw (QA2): it stays open, blank
   * but for a notice, and its unsaved-changes question is gone with it. The
   * session's recovery copies, and any written after this, are kept through
   * the quit that follows, for the next start to offer.
   */
  windowFailed(): Promise<void>;

  /**
   * Listens for a choice from macOS's native menu (8.5a, 8.7) — Linux and
   * Windows have none. The menu belongs to the operating system; what each
   * item does belongs to the renderer, which runs the same handler its key and
   * its button run. Returns the way to stop listening.
   */
  onMenuAction(listener: (action: MenuAction) => void): () => void;

  /**
   * The maker's preferences (slice 8.2), from `preferences.json` in the config
   * directory. Never project data, and never in the project file: a
   * preference is how this person likes the app, not part of a pattern.
   */
  getPreferences(): Promise<Preferences>;

  /** Changes some preferences and keeps them for the next launch. */
  setPreferences(changes: Partial<Preferences>): Promise<void>;

  /**
   * The operating system's languages, most preferred first, as BCP 47 tags
   * (`pl-PL`, `en-GB`). What *Follow system* follows (ADR 0018).
   */
  getSystemLanguages(): Promise<readonly string[]>;

  /**
   * Adds a project to the recent projects, most recent first. Only a project
   * the maker opened or saved through the app's own dialogs is taken.
   */
  noteRecentFile(path: string): Promise<void>;

  /** The recent projects (8.2), most recent first, as the Project menu lists them (8.7). */
  getRecentFiles(): Promise<readonly RecentFile[]>;

  /**
   * The bytes of a project on the recent list, to draw it (U.34). It only
   * reads: nothing is granted, written or moved up the list. Null, never a
   * rejection, for a path not on the list, a file that is gone or larger than
   * a project may be, and one a slow or absent drive does not give in time.
   */
  readRecent(path: string): Promise<Uint8Array | null>;

  /**
   * Opens a project from the recent list (8.7). The main process opens only a
   * path on its own list: it grants it and hands it back through
   * `onOpenFile`, so unsaved work is asked about as for *Open* — `opening`.
   * One that is `gone` is taken off the list, for the app to tell the maker
   * why in its own dialog (U.20), wherever it was chosen. A path not on the list is `unlisted`, and
   * nothing happens.
   */
  openRecent(path: string): Promise<RecentOutcome>;

  /** Empties the recent list, and the operating system's (8.7). */
  clearRecent(): Promise<void>;

  /** Pins a listed project to the top of the recent list, or unpins it (8.12). */
  pinRecent(path: string, pinned: boolean): Promise<void>;

  /** Takes one project off the recent list, pinned or not (8.12). */
  removeRecent(path: string): Promise<void>;

  /** Opens the folder the log is in, to attach to a report (ADR 0015). */
  showLogFolder(): Promise<void>;

  /**
   * Opens the getting started guide for the running version in the system
   * browser (9.33). Rejects where the system cannot open a page.
   */
  openGettingStarted(): Promise<void>;

  /**
   * A picture of the window as it is drawn now, as PNG, for a report (U.36):
   * null where none can be taken. Kept by no one but the caller.
   */
  captureWindow(): Promise<Uint8Array | null>;

  /** What goes with a report besides the maker's words and files (U.36). */
  getReportFacts(): Promise<ReportFacts>;

  /** The report as text, onto the clipboard (U.36). Rejects where it cannot be written. */
  copyReport(report: ProblemReport): Promise<void>;

  /**
   * *Continue on GitHub* (U.36): saves the ticked files as one `.zip` the maker
   * places, shows it in its folder, and opens the filled-in new issue in the
   * system browser. Nothing is sent: the maker attaches and submits it there.
   * Failures are outcomes, so the dialog can keep the maker's words.
   */
  sendReport(report: ProblemReport): Promise<ReportOutcome>;

  /**
   * The licences of what the app ships (8.6b), as the text the build wrote,
   * for About to show (U.20); null in a development build, which writes none.
   */
  readNotices(): Promise<string | null>;

  /**
   * Listens for a file the operating system side asks the app to open — one of
   * the recent projects (8.2, 8.7), or a file a second launch or macOS hands
   * over. A project is already one the app may read and write, and opens in a
   * tab. A file of any other kind is not, and is for the renderer to name as
   * not opened (Q55). Returns the way to stop listening.
   */
  onOpenFile(listener: (path: string) => void): () => void;

  /**
   * The files this launch was asked to open — `.lcp`s double-clicked in the
   * file manager (slice 8.5) — once, with any the system handed over before
   * this was asked; empty after that, and when there were none. The projects
   * among them, and no other file, are ones the app may read and write, as for
   * `onOpenFile`. Asked for by the renderer when
   * it is ready, so the answer cannot arrive before anything is listening for
   * it; a project the system hands over later (a second launch, macOS's
   * *open-file*) comes through `onOpenFile`.
   */
  takeLaunchFiles(): Promise<readonly string[]>;

  /**
   * What the update check found (8.9): the last one the maker asked for,
   * waited for while it runs. `idle` when nothing has asked this session.
   */
  getUpdateStatus(): Promise<UpdateStatus>;

  /**
   * Asks GitHub for the latest release now (8.9) — only ever because the
   * maker pressed something — and resolves with what it found. Installs nothing.
   */
  checkForUpdates(): Promise<UpdateStatus>;

  /**
   * The tabs open when the app last closed (8.12), in their order, and the one
   * in front: each a project's file — still on disk, already a path the app may
   * read and write — or unsaved work kept as the window closed, or both. Once,
   * as the window starts; empty after.
   */
  takeSession(): Promise<OpenSession>;

  /**
   * Keeps the open tabs, for the next start (8.12). A path is kept only if
   * chosen in the app's dialogs this session, or opened again from the last;
   * a kept copy only if written this session (`keepUnsaved`), or handed over
   * at its start.
   */
  keepSession(session: KeptSession): Promise<void>;

  /**
   * Keeps a tab's unsaved work as the window closes (8.12), with *Keep unsaved
   * projects* on: an ordinary `.lcp` in the app's own folder, named for the
   * tab, which the next start opens again as unsaved work.
   */
  keepUnsaved(tab: string, data: Uint8Array): Promise<void>;

  /**
   * Sets aside a kept copy that was read and is damaged: never handed over
   * again, and never deleted. Resolves with where it is now, for the maker to
   * be told. One that could not be moved is handed over at the next start too.
   */
  setKeptAside(kept: string): Promise<string>;

  /**
   * Leaves a kept copy that this build cannot open — a newer version's, or one
   * it has no room for — to be handed over again at the next start.
   */
  leaveKept(kept: string): Promise<void>;

  /**
   * Renames a project's file to its new name, in the same folder (8.12) —
   * never over another file, which comes back as `exists` with nothing
   * touched. Only a file the app may write; the new path may be too.
   */
  renameProjectFile(path: string, name: string): Promise<FileRename>;

  /** Shows a project's file in the system's file manager, selected (8.12). */
  showInFolder(path: string): Promise<void>;

  /**
   * Moves a project's file to the system's Trash (8.12), where it can be
   * restored — never deleted outright. Only a file the app may write.
   */
  trashProjectFile(path: string): Promise<void>;

  /**
   * Watches the open projects' files for what another program does to them
   * (8.12): exactly these paths from now on. Only paths the app may read.
   */
  watchProjects(paths: readonly string[]): Promise<void>;

  /**
   * A file dropped on the window (8.12): its path, or empty for what is not a
   * file. Takes a DOM `File`; typed loosely so this package needs no DOM.
   */
  pathForFile(file: unknown): string;

  /**
   * Files dropped on the window (8.12), by their paths, or by its name one that
   * has none: projects that exist are granted, as a dialog's choice is, for the
   * caller to open, up to a limit; and every other comes back with why.
   */
  openDropped(paths: readonly string[]): Promise<DroppedFiles>;

  /** The project templates (8.12): the built-in ones, then the maker's own. */
  listTemplates(): Promise<readonly TemplateEntry[]>;

  /** A template's bytes, by its id, or null. Only an id crosses, never a path. */
  readTemplate(id: string): Promise<Uint8Array | null>;

  /**
   * Saves a project as one of the maker's templates (8.12): never over one of
   * the same name, which comes back as `exists`, unless `replace`.
   */
  saveTemplate(name: string, data: Uint8Array, replace: boolean): Promise<TemplateSave>;

  /** Removes one of the maker's templates; a built-in one cannot be. */
  removeTemplate(id: string): Promise<void>;

  /** Renames one of the maker's templates, never over another (8.14). */
  renameTemplate(id: string, name: string): Promise<TemplateSave>;

  /** Copies any template as one of the maker's, under the first free name of `name`. */
  duplicateTemplate(id: string, name: string): Promise<TemplateSave>;

  /** The maker's words about one of theirs: a description and tags. */
  describeTemplate(id: string, description: string, tags: readonly string[]): Promise<void>;

  /** Pins any template to the top of the picker, or lets it go. */
  pinTemplate(id: string, pinned: boolean): Promise<void>;

  /** A project was made from a template: it leads *Recently used*. */
  templateUsed(id: string): Promise<void>;

  /**
   * A project's bytes, chosen with `showOpenDialog` and read and checked by
   * the app (X29), as one of the maker's templates (8.14) under the first free
   * name of `name`.
   */
  importTemplate(name: string, data: Uint8Array): Promise<TemplateSave>;

  /** A template written to a file chosen in a dialog; false when the maker cancels. */
  exportTemplate(id: string, options: SaveDialogOptions): Promise<boolean>;

  /**
   * *Edit template* (8.14): the maker's template's own file, granted, to open
   * as a project whose Save writes the template. Null for a built-in one.
   */
  editTemplate(id: string): Promise<string | null>;

  /** Shows one of the maker's templates in the file manager. */
  showTemplate(id: string): Promise<void>;

  /** A watched project's file changed outside the app, or went (8.12). */
  onProjectChanged(listener: (path: string, change: OutsideChange) => void): () => void;
}

/** What renaming a project's file came to (8.12). */
export type FileRename =
  | { readonly kind: 'renamed' | 'unchanged'; readonly path: string }
  /** Another file in the folder has the name: nothing was touched. */
  | { readonly kind: 'exists'; readonly file: string }
  /** Another open project has the file of that name, there or gone: nothing was touched. */
  | { readonly kind: 'open'; readonly path: string }
  /** No file can have the name. */
  | { readonly kind: 'invalid' };

/** A template the picker lists (8.12, 8.14). */
export interface TemplateEntry {
  /** `builtin:<id>` or `mine:<name>`. */
  readonly id: string;
  readonly kind: 'builtin' | 'mine';
  /** The maker's name for one of theirs; a built-in one's id, which the app words. */
  readonly name: string;
  /** When the maker's was saved, and last changed, in ms; null for a built-in one. */
  readonly created: number | null;
  readonly changed: number | null;
  /** The maker's words about one of theirs; empty for a built-in one, which the app words. */
  readonly description: string;
  readonly tags: readonly string[];
  readonly pinned: boolean;
  /** When a project was last made from it, in ms, or null. */
  readonly usedAt: number | null;
}

/** What saving a template came to (8.12). */
export type TemplateSave =
  { readonly kind: 'saved' | 'exists'; readonly name: string } | { readonly kind: 'invalid' };

/** The template picker's order (8.14): by name, either way, by when last used, or by when last changed. */
export type TemplateSort = 'name' | 'name-desc' | 'recent' | 'newest' | 'oldest';
/** Which templates the picker shows (8.14). */
export type TemplateShow = 'all' | 'builtin' | 'mine';

/** What happened to an open project's file outside the app (8.12). */
export type OutsideChange = 'changed' | 'gone';

/** What a save over a project's file came to: written, or left alone as changed outside the app. */
export type ProjectSave = 'saved' | 'changed';

/** Where a tab's board was looking (8.12): millimetres, and the zoom in percent. */
export interface TabCamera {
  readonly x: number;
  readonly y: number;
  readonly percent: number;
}

/** A tab a start opens again (8.12). */
export interface OpenSessionTab {
  readonly path: string | null;
  /** The unsaved work kept for it, as `.lcp` bytes, or null. */
  readonly data: Uint8Array | null;
  /** That copy's name, to go on keeping it by until newer work is on disk; null with no copy. */
  readonly kept: string | null;
  readonly view: 'design' | 'sheets';
  readonly camera: TabCamera | null;
}

/**
 * What became of a copy of unsaved work that was not opened: left as it is for
 * the next start to try again, not there at all, or damaged and set aside.
 */
export type CopyFate = 'next-start' | 'gone' | { readonly at: string };

/** Unsaved work kept for this start that the disk would not give back. */
export interface UnreadCopy {
  /** The project it was work on, which is open as last saved; null when it was on none. */
  readonly project: string | null;
  readonly fate: CopyFate;
  /** The system's reason, starting with its code (`EIO: …`). */
  readonly refusal: string;
}

/** The tabs a start opens again (8.12), and the index of the one in front. */
export interface OpenSession {
  readonly tabs: readonly OpenSessionTab[];
  readonly active: number | null;
  /** The projects whose files are gone and had no work kept: told, not opened. */
  readonly gone: readonly string[];
  /** The kept copies that could not be read: told. */
  readonly unread: readonly UnreadCopy[];
  /** Why the kept copies could not be looked for, with the list of tabs lost too; null otherwise. */
  readonly unlisted: string | null;
}

/** A file the maker asked for that is not opened, and what refused it (Q55). */
export interface UnopenedFile {
  readonly path: string;
  readonly refusal: string;
}

/** What came of files dropped on the window (8.12): each is in one or the other, once. */
export interface DroppedFiles {
  /** Projects the app may read and write from now on, in the order dropped. */
  readonly granted: readonly string[];
  /** For the maker to be told. */
  readonly left: readonly UnopenedFile[];
}

/** The tabs kept for the next start (8.12), as the renderer names them. */
export interface KeptSession {
  readonly tabs: readonly {
    readonly path: string | null;
    /** A copy written with `keepUnsaved`: the tab's id, or the one it was handed over by. */
    readonly kept: string | null;
    readonly view: 'design' | 'sheets';
    readonly camera: TabCamera | null;
  }[];
  readonly active: number | null;
}

/**
 * Whether a newer LeatherCAD has been released (8.9) — a fact, which the app
 * words. `managed`: something else keeps this copy up to date — Flathub the
 * Flatpak, the Microsoft Store its MSIX package (B5) — so the app never asks. `failed` covers no network, GitHub
 * refusing and an answer that could not be read: none of them is news.
 */
export type UpdateStatus =
  | { readonly state: 'idle' }
  | ({ readonly state: 'current' } & UpdateAnswer)
  | ({
      readonly state: 'available';
      /** As `X.Y.Z`. */
      readonly version: string;
      /** The release's page, where its notes and downloads are. */
      readonly url: string;
    } & UpdateAnswer)
  | { readonly state: 'failed' }
  | { readonly state: 'managed'; readonly by: Updater };

/** What keeps a managed copy up to date (B5). */
export type Updater = 'flathub' | 'store';

/**
 * When an answer came, and when the app will ask again (8.9). Until `againAt`
 * a press reads this answer back rather than asking: GitHub is not asked twice
 * in five minutes. A failed check has neither, so it can be tried again at once.
 * Both are milliseconds since the epoch, by the main process's clock.
 */
export interface UpdateAnswer {
  readonly checkedAt: number;
  readonly againAt: number;
}

/** What `listPrinters` found (7.6). */
export type PrinterList =
  | {
      readonly available: true;
      readonly printers: readonly Printer[];
      /** The system's default, when it has one and it is in `printers`. */
      readonly defaultPrinter: string | null;
    }
  | {
      readonly available: false;
      /** `platform`: not done here yet (Windows). `no-cups`: no CUPS client to drive. */
      readonly reason: 'platform' | 'no-cups';
    };

/** A print queue, as the system names it. */
export interface Printer {
  readonly name: string;
  /**
   * The paper sizes it offers, as the system names them (`A4`, `Letter`), or
   * null when it does not say — a printer found on the network that has not
   * printed yet.
   */
  readonly papers: readonly string[] | null;
}

/** One print job. Scaling is not an option: it is always off. */
export interface PrintJob {
  readonly printer: string;
  /** The paper the PDF was laid out on, by the name the app gives it. */
  readonly paper: string;
  /** Which of the PDF's pages, counted from 1. */
  readonly pages: readonly number[];
  readonly copies: number;
  /** What the job is called in the print queue: the project's name. */
  readonly title: string;
}

/** What became of a recent project asked for (8.7, U.20). */
export type RecentOutcome = 'opening' | 'gone' | 'unlisted';

/** A project on the recent list (8.7). */
export interface RecentFile {
  /** Absolute: what `openRecent` is given back. */
  readonly path: string;
  /** As the maker reads it, with the home directory as `~`. */
  readonly shown: string;
  /** Pinned to the top of the list (8.12): kept there, and by *Clear list*. */
  readonly pinned: boolean;
  /** When the file was last written, in ms (U.23); null when it cannot be read. */
  readonly modified: number | null;
}

/** How the maker likes the app (slice 8.2). None of it is the document's. */
export interface Preferences {
  /**
   * Whether the canvas legend is open, showing names, rather than its chip
   * (U.10, R-09). Open by default; a window too small for it folds it to the
   * chip for the session, and that fold never reaches this file.
   */
  readonly legendOpen: boolean;
  /**
   * Whether the selection bar shows under the selected piece (U.17, R-14):
   * its stitching, and the next step. On by default; off, it is not drawn and
   * its key does nothing.
   */
  readonly selectionBar: boolean;
  /**
   * Whether a move aligns to pieces and guides as well as snapping to points
   * (3.20, smart-guides spec §5). On by default. An application preference,
   * never in a project.
   */
  readonly smartGuides: boolean;
  /**
   * Closing the window keeps unsaved projects for the next start rather than
   * asking about them (8.12), as Notepad does. Off unless the maker turns it on.
   */
  readonly keepUnsaved: boolean;
  /** How the template picker was last sorted and filtered (8.14), to open the same way. */
  readonly templateSort: TemplateSort;
  readonly templateShow: TemplateShow;
  /** Whether the picker's pinned templates are folded away under their heading. */
  readonly templatePinnedFolded: boolean;
  /** Whether the tool rail is collapsed to icons on a wide window. */
  readonly toolRailCollapsed: boolean;
  /**
   * Whether the maker folded Parts, or Properties, to its strip (U.5). Where
   * the window has the room to dock it: a narrow window folds a panel by
   * itself, and never writes this.
   */
  readonly partsFolded: boolean;
  readonly propertiesFolded: boolean;
  /**
   * The interface's language (ADR 0018): `system` to follow the operating
   * system, or the tag of a language the app supports, such as `en`. The app's
   * words only — a project reads the same in every language.
   */
  readonly language: string;
  /**
   * The unit the app shows lengths in, and reads a bare number as (9.32).
   * Display only: a project and every calculation are in millimetres, so one
   * opened by two makers shows each their own. Paper keeps millimetres.
   */
  readonly lengthUnit: LengthUnit;
  /** The unit a job's leather is totalled in (9.32): what the maker buys it by. */
  readonly leatherAreaUnit: LeatherAreaUnit;
  /**
   * The paper a new project starts on (9.32). Copied into the project when it
   * is made, which then keeps its own: a change here changes no project.
   */
  readonly newProjectPaper: PaperChoice;
  readonly newProjectOrientation: 'portrait' | 'landscape';
  /**
   * The pricking irons the maker owns, in their order (U.13): what a hole
   * set's Iron menu offers. A hole set stores the pitch and the iron's name it
   * was made with, never a reference to this list, so a project opens the same
   * on a machine with other irons.
   */
  readonly irons: readonly Iron[];
  /** The iron a new hole set takes: one of `irons`, or `null` when there are none. */
  readonly defaultIronId: string | null;
  /**
   * The snaps, rivets and screws the maker owns, in their order (9.3b): what
   * the Hardware tool and a hole's Properties offer. A hole stores the name and
   * the sizes, never a reference to this list, as a hole set does an iron's.
   */
  readonly hardware: readonly HardwareItem[];
  /** What the Hardware tool places next: one of `hardware`, or `null` for just a hole. */
  readonly lastHardwareId: string | null;
  /**
   * How far in from the edge the app starts a new stitch line, and how far out
   * it grows a new seam allowance — one margin, as the project's own setting
   * is (`settings.defaultStitchInsetMm`), which it is passed in place of.
   */
  readonly stitchMarginMm: number;
  /**
   * Written into each new fold (U.13). `null` until the maker sets one: a
   * thickness is a measurement of their leather, and none is invented.
   */
  readonly leatherThicknessMm: number | null;
  /**
   * The ease a new pocket requirement starts with (9.14b): room beyond what
   * the pocket holds, for the leather's thickness and the stitching's pull.
   * Copied into the requirement, never read by evaluation. `null` until the
   * maker sets one: their allowance, and none is invented.
   */
  readonly pocketEaseMm: number | null;
  /**
   * The keys the maker changed in Settings › Keyboard shortcuts (U.12), by
   * the app's command id: each one's keys in place of its defaults. Only what
   * differs is kept, so a new default reaches a command the maker never moved.
   */
  readonly keyBindings: Readonly<Record<string, readonly KeyBinding[]>>;
  /**
   * The layer roles the maker last kept in an SVG or DXF export (6.4), by the
   * domain's role names; `null` until they choose, which is every role. The
   * dialog names an intent from them (template print, laser cut…), so the
   * choice is stored once, as the roles it comes to.
   */
  readonly exportRoles: readonly string[] | null;
  /**
   * The printer a job was last sent to, by the name the system gives it; `null`
   * until one is. This computer's, so never in a project. Print starts on it
   * while the system still lists it, and on the system's default otherwise.
   */
  readonly lastPrinter: string | null;
  /** How far a new maker's first piece has got (9.42), in no project. */
  readonly firstPiece: FirstPiece;
}

/** How many steps the first piece's checklist has (9.42). */
export const FIRST_PIECE_STEPS = 5;

/**
 * The first piece's checklist (9.42): pick a template, make it yours, print
 * and measure it, cut and sew a sample, fix the pattern and keep it as a
 * template. The steps are done in that order, so how many is all there is to keep.
 */
export interface FirstPiece {
  /** Offered from a first run until the maker closes it; Help brings it back. */
  readonly shown: boolean;
  /** 0 to `FIRST_PIECE_STEPS`. */
  readonly done: number;
  /** The piece's project, once it was changed and saved. */
  readonly path: string | null;
  /**
   * The sample is asked about after this day, `2026-12-27` by this computer:
   * the day the print measured true, or the maker last said *Not yet*.
   */
  readonly askAfter: string | null;
}

/** Square decimetres, or square feet as US suppliers sell by. */
export type LeatherAreaUnit = 'dm2' | 'ft2';

/** The domain's `PaperName`, restated here because the platform sits below the domain. */
export type PaperChoice = 'A5' | 'A4' | 'A3' | 'Letter' | 'Legal';

/**
 * A key, as the app's keymap binds it: by its place on the keyboard
 * (`KeyboardEvent.code`) and the modifiers held — `mod` is Ctrl, or ⌘ on
 * macOS — or by the character it types.
 */
export type KeyBinding =
  | {
      readonly code: string;
      readonly mod?: boolean;
      readonly shift?: boolean;
      readonly alt?: boolean;
    }
  | { readonly char: string; readonly mod?: boolean };

/** A pricking iron, by the name the maker gives it and the pitch stamped on it. */
export interface Iron {
  readonly id: string;
  readonly name: string;
  readonly pitchMm: number;
  /**
   * What its teeth are (9.26): the style that fills a new hole set's tooth at
   * this pitch. Absent is French, as every iron was before styles existed and
   * as the starter irons are. The domain's `IronStyle`, restated here because
   * the platform sits below the domain.
   */
  readonly style?: 'french' | 'japanese' | 'round';
}

/**
 * The irons a first launch lists, so nothing a maker picked before My tools
 * existed disappears; they delete what they do not own. The names are the ones
 * hole sets already carry.
 */
export const STARTER_IRONS: readonly Iron[] = [
  { id: 'ks-3.85', name: 'KS Blade 3.85 mm', pitchMm: 3.85 },
  { id: 'ks-3.38', name: 'KS Blade 3.38 mm', pitchMm: 3.38 },
  { id: 'ks-3.0', name: 'KS Blade 3.0 mm', pitchMm: 3.0 },
  { id: 'crimson-3.85', name: 'Crimson Hides 3.85 mm', pitchMm: 3.85 },
  { id: 'crimson-3.0', name: 'Crimson Hides 3.0 mm', pitchMm: 3.0 },
  { id: 'amy-roke-3.0', name: 'Amy Roke 3.0 mm', pitchMm: 3.0 },
  { id: 'amy-roke-2.7', name: 'Amy Roke 2.7 mm', pitchMm: 2.7 },
];

/**
 * A snap, rivet or screw, by the name the maker gives it: the hole it needs and
 * how wide its widest part is. `null` is not said yet: makes differ, and a size
 * nobody measured is not invented.
 */
export interface HardwareItem {
  readonly id: string;
  readonly name: string;
  /** The domain's `hardwareType`, restated here because the platform sits below the domain. */
  readonly type: 'rivet' | 'snap' | 'screw' | 'eyelet' | 'stud' | 'other';
  /** The punch's diameter. */
  readonly holeMm: number | null;
  readonly widthMm: number | null;
}

/**
 * The hardware a first launch lists, every entry the maker's to change or
 * delete. Where published guides agree on the hole it is filled in; where they
 * do not — a Line 20 snap's is 2 to 4.8 mm, by whom you ask — it is left for
 * the maker to type. The sources are in the 1.9 plan, D4.
 */
export const STARTER_HARDWARE: readonly HardwareItem[] = [
  { id: 'rivet-6', name: 'Rivet 6 mm', type: 'rivet', holeMm: 2.5, widthMm: 6 },
  { id: 'rivet-7', name: 'Rivet 7 mm', type: 'rivet', holeMm: 2.5, widthMm: 7 },
  { id: 'rivet-9', name: 'Rivet 9 mm', type: 'rivet', holeMm: 3, widthMm: 9 },
  { id: 'snap-line-20', name: 'Line 20 snap', type: 'snap', holeMm: null, widthMm: 12.7 },
  { id: 'snap-line-24', name: 'Line 24 snap', type: 'snap', holeMm: null, widthMm: 15 },
  { id: 'press-stud-12.5', name: 'Press stud 12.5 mm', type: 'snap', holeMm: null, widthMm: 12.5 },
  { id: 'chicago-screw', name: 'Chicago screw', type: 'screw', holeMm: 5, widthMm: 11 },
];

/** What a first launch starts with, and what a damaged file falls back to. */
export const DEFAULT_PREFERENCES: Preferences = {
  legendOpen: true,
  selectionBar: true,
  smartGuides: true,
  keepUnsaved: false,
  templateSort: 'name',
  templateShow: 'all',
  templatePinnedFolded: false,
  toolRailCollapsed: false,
  partsFolded: false,
  propertiesFolded: false,
  language: 'system',
  // What every maker had before the choice (9.32), so that updating changes
  // no one's units. A first run on a US or Canadian system starts on others:
  // `firstRunPreferences`, in the main process.
  lengthUnit: 'mm',
  leatherAreaUnit: 'dm2',
  newProjectPaper: 'A4',
  newProjectOrientation: 'portrait',
  irons: STARTER_IRONS,
  defaultIronId: 'ks-3.85',
  hardware: STARTER_HARDWARE,
  lastHardwareId: null,
  stitchMarginMm: 3.5,
  leatherThicknessMm: null,
  pocketEaseMm: null,
  keyBindings: {},
  exportRoles: null,
  lastPrinter: null,
  // Hidden from a maker who was here before it; `seedFirstRun` offers it.
  firstPiece: { shown: false, done: 0, path: null, askAfter: null },
};

/** What macOS's native menu can ask the renderer to do (8.7). */
export type MenuAction = 'undo' | 'redo' | 'about' | 'settings';

/** A recovery copy found at startup. */
export interface RecoveredCopy {
  /** Which session wrote it; the handle for `resolveRecovery`. */
  readonly id: string;
  /** When it was last written, ISO 8601. */
  readonly savedAt: string;
  /** An ordinary `.lcp`, validated by `loadProject` like any other; null when it could not be read. */
  readonly data: Uint8Array | null;
  /** Why not, starting with the system's code (`EIO: …`); null when it was read. */
  readonly refusal: string | null;
}

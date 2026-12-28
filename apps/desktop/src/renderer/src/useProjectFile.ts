import { setProjectName, type Command, type Document } from '@leathercad/document';
import { exportReadiness, type ExportReadiness, type Project } from '@leathercad/domain';
import { exportDxf, exportSvg, type ExportRole, type TiledPart } from '@leathercad/export';
import { LCP_EXTENSION, loadProject, type MigrationNote } from '@leathercad/persist';
import type { FileRename, PlatformHost, TabCamera, TemplateSave } from '@leathercad/platform';
import { useCallback, useRef, useState } from 'react';

import { besideFile, suggestedFileName } from '../../shared/fileNames.js';
import { SOURCE_LOCALE, createI18n, type Translate } from '../../shared/i18n.js';
import { encodeProject } from './lcpEncoder.js';
import { writePdf } from './pdfWriter.js';
import {
  OpenElsewhereError,
  isUnnamed,
  nextUntitled,
  projectNameOf,
  type ProjectTab,
  type ProjectTabs,
} from './projectTabs.js';
import { isBuiltIn } from './templates.js';
import { drawingSceneFor, sheetPlanFor } from './sheets.js';
import type { Unopened } from './unopened.js';

// The unnamed tab’s placeholder is translated. A filename becomes persisted
// project data, so its default stays English (ADR 0018).
const UNNAMED_FILE = createI18n(SOURCE_LOCALE).t('app.untitled');

/** A save or an export that reached the disk. A new one for every write. */
export interface Written {
  readonly kind: 'save' | 'export' | 'template';
  readonly path: string;
  /** A PDF no app on this computer opened: written all the same. */
  readonly unopened?: boolean;
  /** Counts writes, so writing the same file twice is acknowledged twice. */
  readonly serial: number;
}

/**
 * Save and open, over the platform boundary.
 *
 * The renderer never touches the filesystem itself — every read and write goes
 * through `PlatformHost`, which is what keeps the shell replaceable. See
 * docs/architecture.md §5.
 */
/** What the maker is told after an export: what to check, and what spans sheets. */
export interface ExportReport {
  readonly readiness: ExportReadiness;
  readonly tiled: readonly TiledPart[];
  /**
   * What the export made. A PDF is paper, and the notice says what is *on the
   * paper*; an SVG or a DXF (6.2, 6.5) is a file for a machine, and it says
   * what is *in the file*. The facts are the same ones.
   */
  readonly format: ExportFormat;
}

export type ExportFormat = 'pdf' | 'svg' | 'dxf';

/** The formats of a drawing for a machine: a file, never opened afterwards. */
export type DrawingFormat = Exclude<ExportFormat, 'pdf'>;

/**
 * How an export ended, for the dialog that asked for it (U.30): a file written,
 * with what the maker should check (null when nothing); a save the maker
 * cancelled; or one that failed, with why.
 */
export type ExportOutcome =
  | { readonly kind: 'written'; readonly report: ExportReport | null }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly error: unknown };

const CANCELLED: ExportOutcome = { kind: 'cancelled' };

/**
 * What the maker should know about a project's paper before using it, or null
 * when there is nothing to say. Export reports it once the file is written;
 * the Print Preview shows it before printing (7.6). A part too large for the
 * sheet is printed across several (7.2a) — not a problem, but something the
 * maker needs to know to put the sheets together.
 */
export function exportReportFor(
  project: Project,
  format: ExportFormat = 'pdf',
): ExportReport | null {
  const readiness = exportReadiness(project);
  // Sheets are the PDF's: a file for a cutter is the drawing, whole.
  const tiled = format === 'pdf' ? sheetPlanFor(project).pagination.tiled : [];
  const quiet =
    readiness.omitted.length === 0 &&
    readiness.errors === 0 &&
    readiness.warnings === 0 &&
    readiness.infos === 0 &&
    tiled.length === 0;
  return quiet ? null : { readiness, tiled, format };
}

export function useProjectFile(
  tabs: ProjectTabs,
  host: () => PlatformHost,
  appVersion: string,
  /**
   * A tab of its own for a project: its own store and history (8.12); for a
   * new one, which *Untitled* it is.
   */
  tabFor: (document: Document, untitled?: number) => ProjectTab,
  /** A fresh, empty document, for *New*. */
  blank: () => Document,
  /** The interface's words, for the file dialogs. */
  t: Translate,
  /** What went wrong with no tab open to say it in (8.12); null once a project opens. */
  onStartError: (error: unknown) => void,
  /** A file asked for that was not opened, for the maker to be told by its name (Q55). */
  onUnopened: (files: readonly Unopened[]) => void,
  /** Initialise the window's tool for a newly created tab, never for a tab switch (Q41). */
  onNewTab: (tab: ProjectTab) => void,
  /** What opening an older project had to choose, for the maker to be told (9.1a); usually nothing. */
  onNotes: (project: Project, notes: readonly MigrationNote[]) => void,
  /** Asks before a save replaces a version another program wrote (QA3). */
  askOver: (tab: ProjectTab) => Promise<OverAnswer>,
): {
  /** True once the project is written; false when the maker cancelled or the write failed. */
  save: (tab: ProjectTab, forcePrompt?: boolean) => Promise<boolean>;
  /** Resolves once no save of the tab is under way: what a rename of its file waits for. */
  saved: (tab: ProjectTab) => Promise<unknown>;
  /** Whether a save under way will leave the tab on another file than it has. */
  savingElsewhere: (tab: ProjectTab) => boolean;
  /**
   * Renames the tab's file, at `path`, to a project's name, once no save is
   * writing; the tab has its new path when it answers.
   */
  renameFile: (tab: ProjectTab, path: string, name: string) => Promise<FileRename>;
  open: () => Promise<void>;
  /**
   * Opens a project the main process already granted — a launch, a second
   * launch, a recent project (8.2, 8.7, 8.11) — in a tab of its own, or goes
   * to the tab that already has it.
   */
  openPath: (target: string, restore?: TabRestore) => Promise<void>;
  /**
   * Work kept unsaved as the window last closed (8.12), in a tab of its own:
   * unsaved, with the file it belongs to if it had one. Throws when the copy
   * does not load.
   */
  restoreKept: (
    kept: { readonly id: string; readonly data: Uint8Array },
    path: string | null,
    restore: TabRestore,
  ) => ProjectTab;
  /** Says what went wrong, in the tab in front or on the start screen. */
  failed: (error: unknown) => void;
  /** Starts an empty, untitled project in a tab of its own. */
  newProject: () => void;
  /**
   * A new untitled project with `first` as its first undo step — an
   * import's (9.20) — framed whole when shown.
   */
  newWith: (first: Command) => void;
  /**
   * A new project from a template (8.12), in a tab of its own: untitled and
   * unchanged, so Save asks where and closing it untouched asks nothing, and
   * a project of its own, with a new id. The template is never written.
   */
  newFromTemplate: (id: string) => Promise<void>;
  /** Saves a project — a tab's, or pieces of one (9.7) — as one of the maker's templates (8.12). */
  saveAsTemplate: (project: Project, name: string, replace: boolean) => Promise<TemplateSave>;
  /**
   * Opens a recovered project **untitled and unsaved** (5.3b): it has no path,
   * so *Save* asks where, and the file it once came from is never written.
   */
  adoptRecovered: (project: Project, notes: readonly MigrationNote[]) => ProjectTab;
  /**
   * Writes a PDF, and opens it. `onWriting` is told once a place has been
   * chosen; `signal` ends the writing, and no file is made.
   */
  exportPdfFile: (signal: AbortSignal, onWriting: () => void) => Promise<ExportOutcome>;
  /**
   * The Print Preview's *Save PDF…*: the bytes it showed, saved as they are.
   * A failure is said in the tab; what to check is returned, as after an export.
   */
  savePdfShown: (shown: Uint8Array) => Promise<ExportReport | null>;
  /** The same, for a drawing as an SVG or a DXF (6.2, 6.5): written, not opened. */
  exportDrawingFile: (
    format: DrawingFormat,
    roles: readonly ExportRole[],
    onWriting: () => void,
  ) => Promise<ExportOutcome>;
  /**
   * Reads a tab's file again, as it was last saved (8.12), in the same tab:
   * its history starts again there. The caller asks about unsaved work first.
   */
  reload: (tab: ProjectTab) => Promise<void>;
  /** A copy of a tab's project in a new tab: unsaved, with no file, as recovered work is. */
  duplicate: (tab: ProjectTab) => void;
  /** The file last written — saved or exported — in any tab. */
  written: Written | null;
} {
  /** What went wrong, said in the tab it went wrong for — or on the start screen, with none. */
  const fail = useCallback(
    (tab: ProjectTab | null, error: unknown) => {
      if (tab === null) onStartError(error);
      else
        tabs.update(tab.id, (each) => {
          each.file = { ...each.file, error };
        });
    },
    [onStartError, tabs],
  );

  // The file last written, in whichever tab: said once in the status bar.
  const [written, setWritten] = useState<Written | null>(null);
  const writes = useRef(0);
  const wrote = useCallback((kind: Written['kind'], path: string, unopened = false) => {
    writes.current += 1;
    setWritten({ kind, path, unopened, serial: writes.current });
  }, []);

  /**
   * A project read from a file or the sample, in a tab of its own: framed
   * whole when shown, or as the last session left it.
   */
  const show = useCallback(
    (
      document: Document,
      path: string | null,
      createdUtc: string | undefined,
      restore?: TabRestore,
    ) => {
      const tab = tabFor(document);
      tab.file = { path, error: null };
      tab.createdUtc = createdUtc;
      tab.cameras.frameDrawing = true;
      if (restore !== undefined) {
        tab.view = restore.view;
        tab.cameras.restore = restore.camera;
      }
      tabs.open(tab);
      onNewTab(tab);
      onStartError(null);
    },
    [onNewTab, onStartError, tabFor, tabs],
  );

  // The file each save under way is writing, by its tab, and when it is done.
  const writing = useRef(new Map<string, { to: string; done: Promise<void> }>());
  const savingElsewhere = useCallback((tab: ProjectTab): boolean => {
    const save = writing.current.get(tab.id);
    return save !== undefined && save.to !== tab.file.path;
  }, []);

  // Renames and saves never overlap: a file renamed to the name another tab is
  // being saved to would be written over, and in no file at all (R19). A rename
  // waits for the saves already writing, and a save for the renames before it.
  const renaming = useRef<Promise<void> | null>(null);
  const renameFile = useCallback(
    (tab: ProjectTab, path: string, name: string): Promise<FileRename> => {
      const before = renaming.current;
      const run = (async () => {
        await before;
        await Promise.all([...writing.current.values()].map((save) => save.done));
        const outcome = await host().renameProjectFile(tab.file.path ?? path, name);
        if (outcome.kind === 'renamed' || outcome.kind === 'unchanged') {
          tabs.update(tab.id, (each) => {
            each.file = { ...each.file, path: outcome.path };
          });
        }
        return outcome;
      })();
      const settled = run.then(
        () => undefined,
        () => undefined,
      );
      renaming.current = settled;
      void settled.then(() => {
        if (renaming.current === settled) renaming.current = null;
      });
      return run;
    },
    [host, tabs],
  );

  /** One save, from the question to the file. `ask` for a place: it has none, or *Save as…*. */
  const saveNow = useCallback(
    async (tab: ProjectTab, ask: boolean): Promise<boolean | 'elsewhere'> => {
      let done = (): void => undefined;
      try {
        const platform = host();
        let target = tab.file.path;
        // Written over whatever is there: the maker has been asked about it.
        let over = tab.file.mine === true;

        if (target === null || ask) {
          over = true;
          target = await platform.showSaveDialog({
            title: t('file.saveTitle'),
            // Beside the file it has, for *Save as…*; the system's own folder for a new one.
            defaultPath: besideFile(
              tab.file.path,
              suggestedFileName(
                tab.store.getState().document.project.name,
                LCP_EXTENSION,
                UNNAMED_FILE,
              ),
            ),
            filters: [{ name: t('file.project'), extensions: [LCP_EXTENSION] }],
          });
          // A cancelled dialog is not an error; it is the user changing their
          // mind, and must not leave a message on screen.
          if (target === null) return false;
        }

        while (renaming.current !== null) await renaming.current;
        // One file, one tab (R17): two would each write over the other's work,
        // and both say it is saved (QA3).
        const path = target;
        const taken =
          tabs.tabs.some((each) => each !== tab && each.file.path === path) ||
          [...writing.current].some(([id, each]) => id !== tab.id && each.to === path);
        if (taken) throw new OpenElsewhereError(path);
        writing.current.set(tab.id, {
          to: path,
          done: new Promise((resolve) => (done = resolve)),
        });

        // The document these bytes are made from is the one marked saved — not
        // whatever the store holds once the write returns. An edit landing
        // during a slow write is not on disk, so it must stay unsaved (Q16).
        // Nor a drag's preview, which the maker may yet cancel: the document
        // from before the gesture (Q36).
        // Made into bytes off the window's thread (PERF-009), from that
        // document as it is at this moment.
        const { store } = tab;
        const committed = store.committedDocument;
        // A project with no name is named after the file it is first saved as
        // (8.12): its tab, the window's title and the next export say it. The
        // project itself only once that file is written, or a save that failed
        // would leave it named after another file than the one it has (R19).
        const naming = isUnnamed(committed.project.name)
          ? setProjectName(projectNameOf(path))
          : null;
        const written = naming === null ? committed : naming.apply(committed);
        const bytes = await encodeProject({
          project: written.project,
          applicationVersion: appVersion,
          at: new Date().toISOString(),
          ...(tab.createdUtc === undefined ? {} : { createdUtc: tab.createdUtc }),
        });

        if ((await platform.writeProject(path, bytes, over)) === 'changed') {
          const answer = await askOver(tab);
          if (answer === 'cancel') return false;
          if (answer === 'elsewhere') return 'elsewhere';
          await platform.writeProject(path, bytes, true);
        }
        // Not over a drag or an Undo made meanwhile, which naming would throw
        // away: the next save names it.
        const now = store.getState();
        const untouched = store.committedDocument === committed;
        const settled = now.document === store.committedDocument && (untouched || !now.canRedo);
        if (naming !== null && settled && isUnnamed(now.document.project.name)) {
          store.dispatch(naming);
        }
        tabs.update(tab.id, (each) => {
          each.savedDocument =
            naming !== null && untouched && settled ? store.committedDocument : written;
          each.kept = null;
          each.file = { path, error: null };
        });
        wrote('save', path);
        void noteRecent(platform, target);
        return true;
      } catch (error) {
        fail(tab, error);
        return false;
      } finally {
        writing.current.delete(tab.id);
        done();
      }
    },
    [appVersion, askOver, fail, host, t, tabs, wrote],
  );

  // A tab's saves run one after another (QA3): two at once could land in the
  // wrong order, the older version last.
  const saves = useRef(new Map<string, Promise<boolean>>());
  const save = useCallback(
    (tab: ProjectTab, forcePrompt = false): Promise<boolean> => {
      const before = saves.current.get(tab.id);
      const start = async (): Promise<boolean> => {
        const outcome = await saveNow(tab, forcePrompt);
        // *Save as…*, instead of over the other version.
        return outcome === 'elsewhere' ? (await saveNow(tab, true)) === true : outcome;
      };
      const run = before === undefined ? start() : before.then(start);
      saves.current.set(tab.id, run);
      void run.finally(() => {
        if (saves.current.get(tab.id) === run) saves.current.delete(tab.id);
      });
      return run;
    },
    [saveNow],
  );
  const saved = useCallback(
    (tab: ProjectTab): Promise<unknown> => saves.current.get(tab.id) ?? Promise.resolve(),
    [],
  );
  const failed = useCallback((error: unknown) => fail(tabs.active, error), [fail, tabs]);

  const openPath = useCallback(
    async (target: string, restore?: TabRestore) => {
      // Open already: its tab, as it is — never a second copy to save over the
      // first — and the tab bounces, so the maker sees it was open (8.12).
      const open = tabs.byPath(target);
      if (open !== undefined) {
        tabs.nudge(open.id);
        return;
      }
      try {
        const platform = host();
        const loaded = loadProject(await platform.readFile(target));
        show({ project: loaded.project }, target, loaded.manifest.createdUtc, restore);
        onNotes(loaded.project, loaded.notes);
        void noteRecent(platform, target);
      } catch (error) {
        // Not in the tab in front, which is another project's: the next file
        // of several to open would come over it with nothing said.
        onUnopened([{ path: target, error }]);
      }
    },
    [host, onNotes, onUnopened, show, tabs],
  );

  const open = useCallback(async () => {
    let target: string | null;
    try {
      target = await host().showOpenDialog({
        title: t('file.openTitle'),
        filters: [{ name: t('file.project'), extensions: [LCP_EXTENSION] }],
      });
    } catch (error) {
      fail(tabs.active, error);
      return;
    }
    if (target !== null) await openPath(target);
  }, [fail, host, openPath, t, tabs]);

  /**
   * Writes a print-ready PDF and opens it in the system viewer: the export
   * dialog's PDF, and the Print Preview's *Save PDF…* where LeatherCAD cannot
   * print itself (7.6), which hands over the bytes it showed rather than
   * writing new ones.
   */
  const writePdfFile = useCallback(
    async (
      signal: AbortSignal,
      onWriting?: () => void,
      shown?: Uint8Array,
    ): Promise<ExportOutcome> => {
      const tab = tabs.active;
      if (tab === null) return CANCELLED;
      try {
        const platform = host();
        const project = tab.store.getState().document.project;

        const target = await exportTarget(platform, project, tab.file.path, 'pdf', {
          title: t('file.exportTitle'),
          filter: t('file.pdf'),
          untitled: t('app.untitled'),
        });
        if (target === null || signal.aborted) return CANCELLED;
        onWriting?.();

        // The plan the maker has been looking at — the sheet count, Parts and
        // the Sheets view all read this same object — so the file is exactly
        // the print they were shown (7.4a).
        const plan = sheetPlanFor(project);
        // Written in a worker (PERF-002). Closing the dialog ends it, and its
        // file is neither written nor reported.
        const bytes = shown ?? (await writePdf({ plan, applicationVersion: appVersion }, signal));
        if (signal.aborted) return CANCELLED;

        await platform.writeFile(target, bytes);
        exported(tabs, tab);
        wrote('export', target);

        // The file is on disk: a computer with nothing to show it in has not
        // failed to export it, so the maker is told that and no more.
        await platform.openInExternalViewer(target).catch(() => wrote('export', target, true));

        // Reported *after* the file is written: export warns, and never blocks (§5).
        return { kind: 'written', report: exportReportFor(project) };
      } catch (error) {
        return signal.aborted ? CANCELLED : { kind: 'failed', error };
      }
    },
    [appVersion, host, t, tabs, wrote],
  );

  const exportPdfFile = useCallback(
    (signal: AbortSignal, onWriting: () => void) => writePdfFile(signal, onWriting),
    [writePdfFile],
  );

  const savePdfShown = useCallback(
    async (shown: Uint8Array): Promise<ExportReport | null> => {
      const tab = tabs.active;
      const outcome = await writePdfFile(new AbortController().signal, undefined, shown);
      if (outcome.kind === 'failed') fail(tab, outcome.error);
      return outcome.kind === 'written' ? outcome.report : null;
    },
    [fail, tabs, writePdfFile],
  );

  /**
   * Writes the drawing as an SVG or a DXF (6.2, 6.5): the board's arrangement in
   * true millimetres, for a laser cutter, a plotter, a CNC program or a vector
   * editor.
   *
   * It is the scene the PDF is written from, of the layer roles the maker kept
   * in the export dialog (6.4): with every role, exactly what the PDF prints.
   * Nothing opens it afterwards — the main process opens only the PDF
   * it has exported, and a cutter's software is the maker's to start — so what
   * the maker is told is what to check, as after a PDF.
   */
  const exportDrawingFile = useCallback(
    async (
      format: DrawingFormat,
      roles: readonly ExportRole[],
      onWriting: () => void,
    ): Promise<ExportOutcome> => {
      const tab = tabs.active;
      if (tab === null) return CANCELLED;
      try {
        const platform = host();
        const project = tab.store.getState().document.project;
        const target = await exportTarget(platform, project, tab.file.path, format, {
          title: t(format === 'svg' ? 'file.exportSvgTitle' : 'file.exportDxfTitle'),
          filter: t(format === 'svg' ? 'file.svg' : 'file.dxf'),
          untitled: t('app.untitled'),
        });
        if (target === null) return CANCELLED;
        onWriting();

        const scene = drawingSceneFor(project, roles);
        const { text } = format === 'svg' ? exportSvg(scene) : exportDxf(scene);
        await platform.writeFile(target, new TextEncoder().encode(text));
        exported(tabs, tab);
        wrote('export', target);
        return { kind: 'written', report: exportReportFor(project, format) };
      } catch (error) {
        return { kind: 'failed', error };
      }
    },
    [host, t, tabs, wrote],
  );

  const newProject = useCallback(() => {
    const tab = tabFor(blank(), nextUntitled(tabs.tabs));
    tabs.add(tab);
    onNewTab(tab);
    onStartError(null);
  }, [blank, onNewTab, onStartError, tabFor, tabs]);

  const newWith = useCallback(
    (first: Command) => {
      const tab = tabFor(blank(), nextUntitled(tabs.tabs));
      tab.store.dispatch(first);
      tab.cameras.frameDrawing = true;
      tabs.add(tab);
      onNewTab(tab);
      onStartError(null);
    },
    [blank, onNewTab, onStartError, tabFor, tabs],
  );

  const adoptRecovered = useCallback(
    (project: Project, notes: readonly MigrationNote[]) => {
      const tab = tabFor({ project });
      // Never saved in this session, and never to be saved over its original:
      // unsaved by construction.
      tab.savedDocument = null;
      tab.cameras.frameDrawing = true;
      tabs.open(tab);
      onNewTab(tab);
      onStartError(null);
      onNotes(project, notes);
      return tab;
    },
    [onNewTab, onNotes, onStartError, tabFor, tabs],
  );

  const reload = useCallback(
    async (tab: ProjectTab) => {
      const path = tab.file.path;
      if (path === null) return;
      try {
        const loaded = loadProject(await host().readFile(path));
        tab.store.reset({ project: loaded.project });
        tabs.update(tab.id, (each) => {
          each.savedDocument = each.store.getState().document;
          each.kept = null;
          each.createdUtc = loaded.manifest.createdUtc;
          each.file = { path, error: null };
        });
        onNotes(loaded.project, loaded.notes);
      } catch (error) {
        fail(tab, error);
      }
    },
    [fail, host, onNotes, tabs],
  );

  const duplicate = useCallback(
    (tab: ProjectTab) => {
      // A project of its own: a new id, from the same place new projects get theirs.
      const project = { ...tab.store.getState().document.project, id: blank().project.id };
      const copy = tabFor({ project });
      copy.savedDocument = null;
      copy.cameras.frameDrawing = true;
      tabs.add(copy);
      onNewTab(copy);
    },
    [blank, onNewTab, tabFor, tabs],
  );

  const newFromTemplate = useCallback(
    async (id: string) => {
      try {
        const data = await host().readTemplate(id);
        if (data === null) return;
        const loaded = loadProject(data);
        const fresh = blank().project;
        // One that ships has no paper of its own to keep: it starts on the
        // maker's (9.32), before it opens, so it opens unchanged. A template
        // the maker saved keeps the paper they saved it on.
        const { paper, orientation } = isBuiltIn(id) ? fresh.settings : loaded.project.settings;
        const settings = { ...loaded.project.settings, paper, orientation };
        show({ project: { ...loaded.project, id: fresh.id, settings } }, null, undefined);
        onNotes(loaded.project, loaded.notes);
        // It leads *Recently used* the next time the picker opens (8.14).
        void host()
          .templateUsed(id)
          .catch(() => undefined);
      } catch (error) {
        fail(tabs.active, error);
      }
    },
    [blank, fail, host, onNotes, show, tabs],
  );

  const saveAsTemplate = useCallback(
    async (project: Project, name: string, replace: boolean): Promise<TemplateSave> => {
      const bytes = await encodeProject({
        project,
        applicationVersion: appVersion,
        at: new Date().toISOString(),
      });
      const saved = await host().saveTemplate(name, bytes, replace);
      if (saved.kind === 'saved') wrote('template', saved.name);
      return saved;
    },
    [appVersion, host, wrote],
  );

  const restoreKept = useCallback(
    (
      kept: { readonly id: string; readonly data: Uint8Array },
      path: string | null,
      restore: TabRestore,
    ): ProjectTab => {
      const loaded = loadProject(kept.data);
      const tab = tabFor({ project: loaded.project });
      tab.file = { path, error: null };
      tab.createdUtc = loaded.manifest.createdUtc;
      // Unsaved by construction: the work was never written to its file.
      tab.savedDocument = null;
      tab.kept = { id: kept.id, document: tab.store.getState().document };
      tab.view = restore.view;
      tab.cameras.restore = restore.camera;
      tab.cameras.frameDrawing = true;
      tabs.open(tab);
      onNewTab(tab);
      onNotes(loaded.project, loaded.notes);
      return tab;
    },
    [onNewTab, onNotes, tabFor, tabs],
  );

  return {
    written,
    newFromTemplate,
    saveAsTemplate,
    restoreKept,
    reload,
    duplicate,
    save,
    saved,
    savingElsewhere,
    renameFile,
    failed,
    open,
    openPath,
    newProject,
    newWith,
    adoptRecovered,
    exportPdfFile,
    savePdfShown,
    exportDrawingFile,
  };
}

/** What to do about a file another program has written since: write over it, save elsewhere, or nothing. */
export type OverAnswer = 'over' | 'elsewhere' | 'cancel';

/** How the last session left a tab (8.12): its view, and where its board was. */
export interface TabRestore {
  readonly view: 'design' | 'sheets';
  readonly camera: TabCamera | null;
}

/** An export was written: the tab's earlier error is gone. */
function exported(tabs: ProjectTabs, tab: ProjectTab): void {
  tabs.update(tab.id, (each) => {
    each.file = { ...each.file, error: null };
  });
}

/**
 * Asks where an export goes, and gives back the path it will be written to, or
 * null when the maker cancels.
 *
 * The suggestion is the project's name, in the folder its file is in. Only a project extension is taken off
 * it: "Wallet v1.2" is a name, and cutting it at its last dot suggested
 * "Wallet v1.pdf" (Q18).
 */
async function exportTarget(
  platform: PlatformHost,
  project: Project,
  /** The project's own file, or null when it has none yet. */
  projectFile: string | null,
  extension: ExportFormat,
  words: { readonly title: string; readonly filter: string; readonly untitled: string },
): Promise<string | null> {
  const name = project.name.replace(/\.lcp$/i, '');
  return platform.showSaveDialog({
    title: words.title,
    defaultPath: besideFile(projectFile, suggestedFileName(name, extension, words.untitled)),
    filters: [{ name: words.filter, extensions: [extension] }],
  });
}

/**
 * Puts a project on the recent projects (8.2, 8.7). A list that could not be updated
 * costs nothing that matters, so it never becomes an error on screen.
 */
async function noteRecent(platform: PlatformHost, path: string): Promise<void> {
  try {
    await platform.noteRecentFile(path);
  } catch {
    // The project itself is saved or open; only the menu is behind.
  }
}

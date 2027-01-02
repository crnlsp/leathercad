import { createIdFactory, ResourceLimitError } from '@leathercad/core';
import {
  DocumentStore,
  deleteFeatures,
  deletePart,
  deleteRefusal,
  drawnBounds,
  duplicatePart,
  emptyDocument,
  importPieces,
  isEmptySelection,
  selectedFeatureIds,
  planDelete,
  takesNothingElse,
  setProjectName,
  type DeleteResolution,
  type Document,
  type DrawnPiece,
} from '@leathercad/document';
import { SvgImportError, type SvgElement } from '@leathercad/import';
import {
  badgesOf,
  countBySeverity,
  diagnose,
  diagnosticTarget,
  evaluate,
  problemKey,
  type Diagnostic,
  type Project,
} from '@leathercad/domain';
import {
  systemIdSource,
  type FirstPiece,
  type Preferences,
  type RecentFile,
  type KeptSession,
  type TabCamera,
  type UpdateStatus,
} from '@leathercad/platform';
import { rolesNamed } from '@leathercad/export';
import type { Vec2 } from '@leathercad/geometry';
import { InvalidProjectFileError, loadProject, type MigrationNote } from '@leathercad/persist';
import { zoomPercent } from '@leathercad/render';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import {
  DEFAULT_EDIT_POINTS,
  DEFAULT_HARDWARE,
  pointsUnderEdit,
  type DrawMode,
  type EditPointsOptions,
  type MoveReadout,
} from '@leathercad/editor';

import { fileName, namesProject } from '../../shared/fileNames.js';
import { bare, reading } from '../../shared/lengths.js';
import { createI18n, resolveLocale, type Translate } from '../../shared/i18n.js';
import { REFUSAL } from '../../shared/refusals.js';
import { encodeProject } from './lcpEncoder.js';
import { AboutDialog } from './AboutDialog.js';
import { AppContexts } from './AppContexts.js';
import { SeamWorkflow, sewableIds, sewingSides } from './seams.js';
import { SeamPanel } from './SeamPanel.js';
import { CanvasHost, type CanvasHandle, type CanvasStatus, type CanvasView } from './CanvasHost.js';
import { CanvasLegend } from './CanvasLegend.js';
import {
  boardMenu,
  selectionForRightClick,
  selectionMenu,
  type RightClicked,
} from './contextMenu.js';
import {
  copyNotice,
  copySelection,
  copyScope,
  duplicateSelection,
  pasteClipboard,
  selectCopies,
  type PiecesClipboard,
  type Copied,
} from './piecesClipboard.js';
import { insertPieces, PIECE_TAG, pieceTemplate } from './partLibrary.js';
import { listenForContextMenuKeys } from './keyboardContextMenu.js';
import { refusalText, svgName } from './svgImport.js';
import { SvgImportDialog, type ImportTarget } from './SvgImportDialog.js';
import { svgTree } from './svgTree.js';
import { DeleteDialog } from './DeleteDialog.js';
import { ContextMenu } from './Menu.js';
import { TextFieldMenu } from './TextFieldMenu.js';
import { Icon } from './icons/Icon.js';
import { ExportDialog } from './ExportDialog.js';
import { ExportNotice } from './ExportNotice.js';
import { PrintPreview } from './PrintPreview.js';
import { AreaBoundary } from './Failure.js';
import { fileErrorText, unwrittenText } from './fileErrorText.js';
import {
  useProjectFile,
  type ExportFormat,
  type ExportReport,
  type OverAnswer,
} from './useProjectFile.js';
import { ProjectBar, windowTitle } from './ProjectBar.js';
import { OutsideChangeBar } from './OutsideChangeBar.js';
import { UnsavedProjectsDialog } from './UnsavedProjectsDialog.js';
import { GoneDialog, type GoneProjects } from './GoneDialog.js';
import { LeftOutDialog } from './LeftOutDialog.js';
import { UnopenedDialog } from './UnopenedDialog.js';
import { droppedPaths, withUnopened, type Unopened } from './unopened.js';
import { putBy, type LeftOut } from './leftOut.js';
import { MessageDialog } from './MessageDialog.js';
import { openedText } from './openedText.js';
import { NewTabMenu, ProjectMenu } from './ProjectMenu.js';
import {
  SaveTemplateDialog,
  TemplateDialog,
  type TemplateActions,
  type TemplateChoice,
} from './TemplateDialog.js';
import { StartScreen } from './StartScreen.js';
import { importedName } from './templates.js';
import {
  OpenElsewhereError,
  ProjectTabs,
  changedOutside,
  isDirty,
  isUnnamed,
  keptCopyOf,
  newTab,
  outsideAnswered,
  projectNameOf,
  tabName,
  type ProjectTab,
} from './projectTabs.js';
import { TabContextMenu, TabStrip } from './TabStrip.js';
import { printStatusFor, releaseDerived, sheetPlanFor } from './sheets.js';
import { DesignNote, SheetsSummary } from './ViewSwitch.js';
import { PartsList } from './PartsList.js';
import { PointerValue, usePointerValue } from './pointerValue.js';
import { historyText } from './historyText.js';
import { describeProblem } from './problemText.js';
import { deltaWords } from './moveWords.js';
import { ProblemsPanel } from './ProblemsPanel.js';
import { nextDiagnostic } from './problemNavigation.js';
import { PropertyPanel } from './PropertyPanel.js';
import { SheetsParts, SheetsProperties } from './SheetsPanels.js';
import { selectedParts } from './sheetContents.js';
import { ToolOptions, useWorkRowFit } from './ToolOptions.js';
import { ToolPalette } from './ToolPalette.js';
import { OverwriteDialog } from './OverwriteDialog.js';
import { UnsavedChangesDialog, type DiscardingAction } from './UnsavedChangesDialog.js';
import { WrittenNote } from './WrittenNote.js';
import { FirstPieceCard, FirstPieceChip, FirstPieceLine } from './FirstPieceCard.js';
import { broughtBack, kept, measured, localDay, picked, postponed, sampled } from './firstPiece.js';
import { useFirstPiece } from './useFirstPiece.js';
import { HelpButton } from './HelpButton.js';
import { useProblemReport } from './useProblemReport.js';
import { useI18n } from './i18n.js';
import { RecoveryDialog } from './RecoveryDialog.js';
import type { MakerTools } from './irons.js';
import { toolHardware, type JustAHole } from './myHardware.js';
import { SettingsDialog, type SettingsSection } from './SettingsDialog.js';
import { IS_MAC } from './keyCaps.js';
import { applyBindings, commandFor, keysOf, matches, type CommandId } from './keymap.js';
import {
  CHIP_ICON,
  PanelChip,
  PanelToggle,
  PartsStrip,
  PropertiesStrip,
  type Press,
} from './PanelFold.js';
import { readBindings } from './rebind.js';
import { ShortcutSheet } from './ShortcutSheet.js';
import { isTyping, pressesControl, typesInto } from './shortcuts.js';
import { useRecovery } from './useRecovery.js';
import { getPlatformHost } from './platformBridge.js';
import { OptionHints } from './OptionHintsRow.js';
import { ALL_KEYS, SHEETS_HINTS, hintsFor } from './optionHints.js';
import { chipSubject } from './outlineSizes.js';
import { ALL_TOOLS, DRAWING_TOOL_IDS } from './tools.js';
import { Tooltip } from './Tooltip.js';
import { useMediaQuery } from './useMediaQuery.js';
import { usePanelLayout } from './usePanelLayout.js';
import { ZoomControl, type ZoomCommand } from './ZoomControl.js';

/** What each zoom command asks of the canvas: its key and the zoom control run the same (U.4). */
const ZOOM: Readonly<Record<ZoomCommand, (canvas: CanvasHandle) => void>> = {
  zoomIn: (canvas) => canvas.step(1),
  zoomOut: (canvas) => canvas.step(-1),
  fit: (canvas) => canvas.fit(),
  fitSelection: (canvas) => canvas.fitSelection(),
  trueSize: (canvas) => canvas.zoomTo(100),
};

/**
 * The room the canvas legend opens with names in (U.10, R-09): at 1024 px wide
 * or narrower, or shorter than 720 px, it folds to its chip. The board is the
 * same either way — the legend floats over it.
 */
const LEGEND_ROOM = '(min-width: 1025px) and (min-height: 720px)';

export function App({
  initialPreferences,
  systemLanguages,
}: {
  /** Read before the first render, so the window opens in its own language. */
  initialPreferences: Preferences;
  /** The operating system's languages, most preferred first: what *Follow system* follows. */
  systemLanguages: readonly string[];
}) {
  useEffect(() => listenForContextMenuKeys(IS_MAC), []);
  const [version, setVersion] = useState<string | null>(null);
  // Wrapped, so an error that is itself a falsy value still counts as one.
  const [bridgeError, setBridgeError] = useState<{ error: unknown } | null>(null);
  const [status, setStatus] = useState<CanvasStatus | null>(null);
  // The point under the pointer, which only the readout reads: a move renders
  // it, not the window (PERF-007).
  const [cursor] = useState(() => new PointerValue<Vec2 | null>(null));
  const [move] = useState(() => new PointerValue<MoveReadout | null>(null));
  const [toolId, setToolId] = useState<string>('rectangle');

  // How the maker likes the frame, kept in preferences.json (8.2) — not
  // localStorage, which a second window blocks on for seconds because both
  // share one profile. Read before the first render (main.tsx).
  const [preferences, setPreferences] = useState<Preferences>(initialPreferences);
  const [settingsUnkept, setSettingsUnkept] = useState(false);
  const preferenceChanges = useRef(0);
  // The file may not have been to be read as the window opened, and be now.
  const rereadPreferences = useCallback(() => {
    const at = preferenceChanges.current;
    void getPlatformHost()
      .getPreferences()
      .then((kept) => {
        // One changed meanwhile was accepted, or asks again itself.
        if (preferenceChanges.current !== at) return;
        applyBindings(readBindings(kept.keyBindings, IS_MAC));
        setPreferences((shown) => (JSON.stringify(shown) === JSON.stringify(kept) ? shown : kept));
      })
      .catch(() => undefined);
  }, []);
  const changePreferences = useCallback(
    (asked: Partial<Preferences>) => {
      // The maker's keys are heard, and every cap shows them, from this press on
      // (U.12) — read as the main process reads them, so both hear the same keys.
      const keyBindings =
        asked.keyBindings === undefined ? undefined : readBindings(asked.keyBindings, IS_MAC);
      const changes = keyBindings === undefined ? asked : { ...asked, keyBindings };
      if (keyBindings !== undefined) applyBindings(keyBindings);
      setPreferences((previous) => ({ ...previous, ...changes }));
      preferenceChanges.current += 1;
      // A preference that could not be kept still applies to this session,
      // unless what was shown was not what the file says; the maker is told.
      void getPlatformHost()
        .setPreferences(changes)
        .then(
          () => setSettingsUnkept(false),
          () => {
            setSettingsUnkept(true);
            rereadPreferences();
          },
        );
    },
    [rereadPreferences],
  );

  // The open projects (8.12): one tab each, and the one the window shows.
  // Every document, its history and its file are a tab's; the window holds
  // the list, and the chrome below shows the active tab.
  const nextId = useMemo(() => createIdFactory(systemIdSource), []);
  // Without a name: shown as *Untitled* in the interface's words, and named
  // after its file when first saved (8.12).
  // On the paper the maker starts projects on (9.32).
  const { newProjectPaper: paper, newProjectOrientation: orientation } = preferences;
  const blank = useCallback(
    () => emptyDocument(nextId(), '', { paper, orientation }),
    [nextId, paper, orientation],
  );
  const tabFor = useCallback(
    (opened: Document, untitled = 0): ProjectTab =>
      newTab(
        nextId(),
        new DocumentStore(opened, (document) => {
          sheetPlanFor(document.project);
        }),
        untitled,
      ),
    [nextId],
  );
  // None at first: the start screen, unless the last session's tabs come back.
  const tabs = useMemo(() => new ProjectTabs(), []);
  const { tabs: openTabs, active } = useSyncExternalStore(tabs.subscribe, tabs.getSnapshot);
  // With every project closed the window shows its start screen (8.12), and
  // the chrome below is not shown. Its hooks still run, in their order, over
  // an empty project of their own that is never shown, saved or written to
  // recovery; the window's keys leave it alone.
  const idle = useMemo(() => tabFor(emptyDocument(nextId(), '')), [tabFor, nextId]);
  const tab = active ?? idle;
  const store = tab.store;
  // The start screen asks about no project, so nothing would let the last
  // one's plan and Sheets pages go until another opened (PERF-010).
  useEffect(() => {
    if (active === null) releaseDerived();
  }, [active]);

  // Design or Sheets (7.4c), the tab's own. View state, like the tool: never saved.
  const view = tab.view;
  /**
   * A part under the pointer — on a sheet, or on its Parts row — so the other
   * side can show it too (7.4d). View state, never saved.
   */
  const [hoveredPart, setHoveredPart] = useState<string | null>(null);
  /**
   * The Parts row of what the board's pointer would take (U.22). Changes with the pointer, so it
   * is kept out of React state, as the readout's point is (PERF-007). Never saved.
   */
  const [boardHoverRow] = useState(() => new PointerValue<string | null>(null));
  /** The tool the board had when the maker went to the sheets, to give back. */
  const designToolRef = useRef<string>('rectangle');

  /** Shows the active tab on Design or Sheets. */
  const showView = useCallback(
    (next: CanvasView) => {
      const shown = tabs.active;
      if (shown === null || shown.view === next) return;
      tabs.update(shown.id, (each) => {
        each.view = next;
      });
    },
    [tabs],
  );

  /**
   * Going to the sheets leaves the drawing tools behind — nothing is drawn on
   * paper — and coming back gives the board its tool again. Whatever changed
   * the view: the switch, a key, a problem gone to, or another tab (8.12).
   */
  const toolsView = useRef<CanvasView>(view);
  useEffect(() => {
    if (toolsView.current === view) return;
    toolsView.current = view;
    if (view === 'sheets') {
      setToolId((current) => {
        designToolRef.current = current;
        return 'select';
      });
    } else {
      setToolId(designToolRef.current);
    }
  }, [view]);

  // A view's own controls go with it — Design's tools, its Properties. A
  // maker on the keys whose focus was on one lands on the board, not on
  // nothing, which sent the next Tab back to the top of the window (U.19).
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      document.querySelector<HTMLElement>('[data-testid="editor-canvas"]')?.focus();
    }
  }, [view]);

  /**
   * Choosing a tool. On the Sheets view, any tool but Select means going back
   * to the board with it: tools act on the design, never on the paper.
   */
  const chooseTool = useCallback(
    (id: string) => {
      if (tabs.active?.view === 'sheets' && id !== 'select') {
        // The board takes this tool back when the view changes.
        designToolRef.current = id;
        showView('design');
      }
      setToolId(id);
    },
    [showView, tabs],
  );
  // What a drawn line becomes, and what the hardware tool punches. Owned
  // here because both outlive the tool they configure: switching to the arc
  // tool and back must not silently put the user back on 'Cut'.
  const [drawAs, setDrawAs] = useState<DrawMode>('outline');
  const [hardware, setHardware] = useState<JustAHole>(DEFAULT_HARDWARE);
  // The same until one of the three changes: the board draws again when it does.
  const hardwareToPlace = useMemo(
    () =>
      toolHardware(
        preferences.hardware.find(({ id }) => id === preferences.lastHardwareId),
        hardware,
      ),
    [preferences.hardware, preferences.lastHardwareId, hardware],
  );
  const [pointOptions, setPointOptions] = useState<EditPointsOptions>(DEFAULT_EDIT_POINTS);

  // The frame's own state (UI Foundations §7.1–7.2). None of it is the
  // document's, and none of it is persisted with it.

  // The maker's irons and starting values (U.13, Settings › My tools): what
  // the panel's Iron menu lists and what the app makes new things with.
  const tools = useMemo<MakerTools>(
    () => ({
      irons: preferences.irons,
      defaultIronId: preferences.defaultIronId,
      hardware: preferences.hardware,
      stitchMarginMm: preferences.stitchMarginMm,
      leatherThicknessMm: preferences.leatherThicknessMm,
      pocketEaseMm: preferences.pocketEaseMm,
    }),
    [
      preferences.irons,
      preferences.defaultIronId,
      preferences.hardware,
      preferences.stitchMarginMm,
      preferences.leatherThicknessMm,
      preferences.pocketEaseMm,
    ],
  );
  // The bar under the selected piece (U.17), unless Settings › Appearance turned it off.
  const selectionBarOn = preferences.selectionBar;
  const makerDefaults = useMemo(
    () => ({
      stitchMarginMm: tools.stitchMarginMm,
      leatherThicknessMm: tools.leatherThicknessMm,
    }),
    [tools.stitchMarginMm, tools.leatherThicknessMm],
  );

  // The interface's language (ADR 0018): a preference like any other, so a
  // change in Settings re-renders every word at once. The document's `lang`
  // follows, for the screen reader's voice and the browser's hyphenation.
  const i18n = useMemo(
    () =>
      createI18n(resolveLocale(preferences.language, systemLanguages), undefined, {
        length: preferences.lengthUnit,
        area: preferences.leatherAreaUnit,
      }),
    [preferences.language, preferences.lengthUnit, preferences.leatherAreaUnit, systemLanguages],
  );
  const { t } = i18n;
  useEffect(() => {
    document.documentElement.lang = i18n.locale;
  }, [i18n]);

  // The frame's room, the maker's folds, focus mode and a panel opened over
  // the board (U.5, R-04).
  const {
    room,
    layout,
    focus,
    setFocus,
    toggleRail,
    open,
    closeOverlay,
    togglePanel,
    overlayKeys,
  } = usePanelLayout(preferences, changePreferences);
  // The canvas legend opens with names on a window with room for it (U.10,
  // R-09); at 1024 px wide or less, or under 720 px tall, it folds to its chip
  // for the session. That fold answers the window, not a liking, so it never
  // reaches preferences.json — and opening the legend by hand clears it.
  const legendHasRoom = useMediaQuery(LEGEND_ROOM);
  const [legendOpenedInSmallWindow, setLegendOpenedInSmallWindow] = useState(false);
  const legendOpen = preferences.legendOpen && (legendHasRoom || legendOpenedInSmallWindow);
  const toggleLegend = useCallback(() => {
    const next = !legendOpen;
    setLegendOpenedInSmallWindow(next);
    changePreferences({ legendOpen: next });
  }, [legendOpen, changePreferences]);
  // Settings (8.7), open on a section, or closed.
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  // The shortcut sheet (U.32), and the row its *Change…* opens Settings at.
  const [shortcutSheet, setShortcutSheet] = useState(false);
  const [settingsShortcut, setSettingsShortcut] = useState<CommandId | null>(null);
  const showShortcuts = useCallback(() => {
    setSettings(null);
    setShortcutSheet(true);
  }, []);
  const changeShortcut = useCallback((id: CommandId) => {
    setShortcutSheet(false);
    setSettingsShortcut(id);
    setSettings('shortcuts');
  }, []);
  const showSection = useCallback((section: SettingsSection) => {
    setSettingsShortcut(null);
    setSettings(section);
  }, []);
  const closeSettings = useCallback(() => {
    setSettingsShortcut(null);
    setSettings(null);
  }, []);

  const [problemsOpen, setProblemsOpen] = useState(false);
  // Print's second half opens the drawer (R-06); from the keyboard, focus
  // goes to the drawer's handle, where the list begins.
  const showProblems = useCallback((press: Press) => {
    setProblemsOpen(true);
    if (press === 'keyboard') {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[data-testid="problems-toggle"]')?.focus(),
      );
    }
  }, []);

  // The canvas owns the viewport; this is the only handle on it. Anyone may
  // ask it to show a rectangle, zoom about its centre, or fit the pattern.
  const canvasRef = useRef<CanvasHandle>(null);
  const runZoom = useCallback((command: ZoomCommand) => {
    if (canvasRef.current !== null) ZOOM[command](canvasRef.current);
  }, []);
  const zoomTo = useCallback((percent: number) => canvasRef.current?.zoomTo(percent), []);

  // Mirror the active tab's store into React state so the chrome re-renders.
  // The canvas does not go through this path — it repaints from its own loop.
  // Another tab's store is read as the window renders it, React's pattern for
  // state that follows a prop: no pass showing the last tab's document.
  const [mirror, setMirror] = useState(() => ({ store, state: store.getState() }));
  if (mirror.store !== store) setMirror({ store, state: store.getState() });
  const storeState = mirror.store === store ? mirror.state : store.getState();
  useEffect(() => store.subscribe(() => setMirror({ store, state: store.getState() })), [store]);

  const seamWorkflow = useMemo(() => new SeamWorkflow(store), [store]);
  useEffect(() => () => seamWorkflow.dispose(), [seamWorkflow]);
  const seamDraft = useSyncExternalStore(seamWorkflow.subscribe, seamWorkflow.snapshot);
  const [highlightedSeam, setHighlightedSeam] = useState<string | null>(null);
  const sewingIds =
    storeState.selection.parts.size === 0
      ? sewableIds(storeState.document.project, storeState.selection.features)
      : [];
  const showSeamProperties = () => {
    if (layout.properties !== 'docked' && open !== 'properties')
      togglePanel('properties', 'keyboard');
  };
  const startSewing = () => {
    const [a, b] = sewingIds;
    if (a === undefined) return;
    const project = store.getState().document.project;
    seamWorkflow.open({ id: nextId(), ...sewingSides(project, a, b) }, false);
    showSeamProperties();
  };
  const selectedSeams = (storeState.document.project.seams ?? []).filter(
    (s) =>
      storeState.selection.features.has(s.a.holeSetId) ||
      storeState.selection.features.has(s.b.holeSetId),
  );
  const shownSeam =
    seamDraft?.seam ??
    selectedSeams.find((s) => s.id === highlightedSeam) ??
    selectedSeams[0] ??
    null;

  // What went wrong with no tab open to say it in (8.12): a template that
  // would not open, or the system's own *Open* dialog.
  const [startError, setStartError] = useState<unknown>(null);
  // A project new in a tab — Ctrl+N, + › New, the Project menu, a template,
  // Open, a recent one, the start screen — takes the keys to its board from
  // wherever they were: a size typed next draws, and Enter presses nothing
  // left behind (X20, QA7). Every way in comes through here.
  const boardWanted = useRef(false);
  const startTab = useCallback((opened: ProjectTab) => {
    boardWanted.current = true;
    const initial = opened.untitled > 0 ? 'rectangle' : 'select';
    // A tab restored on Sheets must bring Select back to Design too, rather
    // than the drawing tool the window last used (Q41).
    designToolRef.current = initial;
    setToolId(opened.view === 'sheets' ? 'select' : initial);
  }, []);
  // What opening older projects chose for the maker (9.1a), one line each:
  // several can open at once, as a session is restored.
  const [opened, setOpened] = useState<readonly string[]>([]);
  const noteOpened = useCallback(
    (project: Project, notes: readonly MigrationNote[]) => {
      if (notes.length === 0) return;
      setOpened((said) => [...said, ...openedText(project, notes, i18n)]);
    },
    [i18n],
  );
  // A save that would replace what another program wrote (QA3), asked about
  // with its project in view, wherever the save came from: Ctrl+S, *Save all*,
  // the question before closing. One at a time; a second is not saved.
  const [pendingOver, setPendingOver] = useState<{
    file: string;
    resolve: (answer: OverAnswer) => void;
  } | null>(null);
  const askingOver = useRef(false);
  const askOver = useCallback(
    (about: ProjectTab): Promise<OverAnswer> => {
      if (askingOver.current) return Promise.resolve('cancel');
      askingOver.current = true;
      tabs.activate(about.id);
      return new Promise((resolve) =>
        setPendingOver({
          file: fileName(about.file.path ?? ''),
          resolve: (answer) => {
            askingOver.current = false;
            setPendingOver(null);
            resolve(answer);
          },
        }),
      );
    },
    [tabs],
  );
  // Read: on to the project's board, as when there is nothing to tell (QA2-6).
  const closeOpened = useCallback(() => {
    setOpened([]);
    focusBoardSoon();
  }, []);
  // Files that were not opened (Q55), however they came: one dialog names them
  // all, whatever opens before or after them. One open since is told no more,
  // nor when its tab is closed.
  const [unopened, setUnopened] = useState<readonly Unopened[]>([]);
  const tellUnopened = useCallback(
    (files: readonly Unopened[]) => setUnopened((told) => withUnopened(told, files)),
    [],
  );
  const closeUnopened = useCallback(() => {
    setUnopened([]);
    focusBoardSoon();
  }, []);
  const notOpen = unopened.filter(({ path }) => !openTabs.some((each) => each.file.path === path));
  if (notOpen.length < unopened.length) setUnopened(notOpen);
  const file = useProjectFile(
    tabs,
    getPlatformHost,
    version ?? '0.0.0',
    tabFor,
    blank,
    t,
    setStartError,
    tellUnopened,
    startTab,
    noteOpened,
    askOver,
  );
  // Unsaved work that was not opened, told in one dialog, whatever it was kept for.
  const [leftOut, setLeftOut] = useState<readonly LeftOut[]>([]);
  const tellLeftOut = useCallback(
    (left: readonly LeftOut[]) => setLeftOut((said) => [...said, ...left]),
    [],
  );
  const closeLeftOut = useCallback(() => {
    setLeftOut([]);
    focusBoardSoon();
  }, []);
  // Read from the tab, which the store's mirror re-renders for.
  const dirty = isDirty(tab);
  const anyDirty = openTabs.some(isDirty);

  // The window says which project it shows, and whether it has unsaved work
  // (F.8): the taskbar and the window switcher read this title.
  // With none open, the product's name alone.
  const hasProject = active !== null;
  const shownName = tabName(tab, t);
  useEffect(() => {
    document.title = hasProject ? windowTitle(shownName, dirty, t) : 'LeatherCAD';
  }, [hasProject, shownName, dirty, t]);
  // And macOS's dot in the close button (U.7): the window's edited flag, lit
  // while any of its projects has unsaved work (8.12).
  useEffect(() => {
    void getPlatformHost()
      .setDocumentEdited(anyDirty)
      .catch(() => undefined);
  }, [anyDirty]);

  // Crash recovery (5.3b): a copy while there is unsaved work, and an offer of
  // what a crash left behind.
  const recovery = useRecovery({
    tabs,
    openTabs,
    revision: storeState.document,
    host: getPlatformHost,
    appVersion: version ?? '0.0.0',
    adoptRecovered: file.adoptRecovered,
    onLeftOut: tellLeftOut,
  });

  // Never lose work silently (5.3a): closing a project's tab, or the window,
  // asks first about each project with unsaved work, with one question and
  // one answer. Resolves true when the action may go ahead. Opening a project
  // and starting one replace nothing since 8.12 — each has a tab — so they ask
  // nothing.
  const [pendingDiscard, setPendingDiscard] = useState<{
    action: DiscardingAction;
    tab: ProjectTab;
    resolve: (proceed: boolean) => void;
  } | null>(null);
  const discarding = useRef(false);
  const confirmDiscard = useCallback(
    (action: DiscardingAction, about: ProjectTab): Promise<boolean> => {
      if (!isDirty(about)) return Promise.resolve(true);
      // One question at a time: a second close while it is on screen is
      // answered by the first.
      if (discarding.current) return Promise.resolve(false);
      discarding.current = true;
      // The question is about the project in view.
      tabs.activate(about.id);
      return new Promise((resolve) =>
        setPendingDiscard({
          action,
          tab: about,
          resolve: (proceed) => {
            discarding.current = false;
            setPendingDiscard(null);
            resolve(proceed);
          },
        }),
      );
    },
    [tabs],
  );

  /**
   * *Reload*, once its unsaved work is saved or let go. Saved elsewhere, that
   * is this tab now, and the file asked for opens in one of its own.
   */
  const reloadTab = useCallback(
    async (about: ProjectTab) => {
      const path = about.file.path;
      if (!(await confirmDiscard('reload', about))) return;
      if (path === null || about.file.path === path) await file.reload(about);
      else await file.openPath(path);
    },
    [confirmDiscard, file],
  );

  // The projects closed this session that had a file, the last closed last:
  // what Ctrl+Shift+T opens again (8.12). An untitled one's work was let go
  // when it closed, so there is nothing of it to open.
  const closedFiles = useRef<string[]>([]);

  /** Closes a project's tab, once its unsaved work is saved or let go. */
  const closeTab = useCallback(
    async (id: string) => {
      const closing = tabs.tabs.find((each) => each.id === id);
      if (closing === undefined) return;
      if (!(await confirmDiscard('close', closing))) return;
      const path = closing.file.path;
      tabs.close(id);
      if (path !== null) closedFiles.current = [...closedFiles.current, path].slice(-20);
    },
    [confirmDiscard, tabs],
  );

  /** Ctrl+Shift+T: the project last closed, opened again, unless it is open already. */
  const reopenTab = useCallback(() => {
    while (closedFiles.current.length > 0) {
      const path = closedFiles.current.pop()!;
      if (tabs.byPath(path) !== undefined) continue;
      void file.openPath(path);
      return;
    }
  }, [file, tabs]);

  /** Ctrl+Shift+Page Up and Down: the active tab one place along the strip. */
  const moveActiveTab = useCallback(
    (step: 1 | -1) => {
      const shown = tabs.active;
      if (shown === null) return;
      tabs.move(shown.id, tabs.tabs.indexOf(shown) + step);
    },
    [tabs],
  );

  /**
   * Asks about every project with unsaved work, one after another, as the
   * window closes (8.12). False as soon as one answer is *Cancel*.
   */
  const [pendingAll, setPendingAll] = useState<{
    tabs: readonly ProjectTab[];
    resolve: (proceed: boolean) => void;
  } | null>(null);
  const confirmDiscardAll = useCallback(async (): Promise<boolean> => {
    const unsaved = tabs.tabs.filter(isDirty);
    // One unsaved project: its own question, as for its tab.
    if (unsaved.length <= 1) {
      for (const each of unsaved) if (!(await confirmDiscard('close', each))) return false;
      return true;
    }
    // Several: one question about them all (8.12), answered once.
    if (discarding.current) return false;
    discarding.current = true;
    const answer = await new Promise<'save' | 'discard' | 'cancel'>((resolve) =>
      setPendingAll({
        tabs: unsaved,
        resolve: (proceed) => resolve(proceed ? 'discard' : 'cancel'),
      }),
    ).finally(() => {
      discarding.current = false;
    });
    return answer !== 'cancel';
  }, [confirmDiscard, tabs]);

  /**
   * *Save all*: each unsaved project in turn, in front as it is saved — an
   * untitled one asks where — stopping at the first the maker backs out of,
   * and then the window stays.
   */
  const saveAllThenClose = useCallback(
    async (unsaved: readonly ProjectTab[]): Promise<boolean> => {
      for (const each of unsaved) {
        if (!isDirty(each)) continue;
        tabs.activate(each.id);
        if (!(await file.save(each))) return false;
      }
      return true;
    },
    [file, tabs],
  );

  const newProject = file.newProject;
  const openProject = file.open;

  // The Project menu's recent projects (8.7), asked for each time it opens,
  // since saving and opening change them.
  const [recent, setRecent] = useState<readonly RecentFile[]>([]);
  // The start screen leads with them or with the templates (U.34), so it says
  // neither until the list is here.
  const [recentKnown, setRecentKnown] = useState(false);
  const refreshRecent = useCallback(() => {
    void getPlatformHost()
      .getRecentFiles()
      .then(setRecent)
      .catch(() => undefined)
      .finally(() => setRecentKnown(true));
  }, []);
  // Projects asked for that are no longer there, told in one dialog however
  // they were asked for. The list is read again as it closes, so the start
  // screen's card goes then, and the focus can move to its neighbour.
  const [gone, setGone] = useState<GoneProjects | null>(null);
  const openRecent = useCallback((path: string) => {
    // The main process checks it is on the list, grants it, and hands it back
    // through onOpenFile, which opens it in a tab.
    void getPlatformHost()
      .openRecent(path)
      .then((outcome) => {
        if (outcome === 'gone') setGone({ from: 'recent', paths: [path] });
      })
      .catch(() => undefined);
  }, []);
  const readRecent = useCallback((path: string) => getPlatformHost().readRecent(path), []);
  const [aboutOpen, setAboutOpen] = useState(false);
  // *Report a problem* (U.36), with the project as the board has it.
  const report = useProblemReport(
    tabs.active === null
      ? null
      : () => ({
          project: tab.store.committedDocument.project,
          applicationVersion: version ?? '0.0.0',
          at: new Date().toISOString(),
          ...(tab.createdUtc === undefined ? {} : { createdUtc: tab.createdUtc }),
        }),
  );

  // The Project menu (8.7), at the tab strip's left since 8.12, and *Rename…*,
  // which turns the active tab's name into a field. One edit, one undo step.
  const projectMenuRef = useRef<HTMLButtonElement>(null);
  const [renaming, setRenaming] = useState<Press | null>(null);
  // Something the maker must read about a project's file (8.12): why a rename
  // was refused — its new name is taken, or no file can have it — or why a
  // file could not go to the Trash.
  const [notice, setNotice] = useState<{ title: string; text: string } | null>(null);
  const setRenameRefusal = useCallback(
    (text: string) => setNotice({ title: t('rename.title'), text }),
    [t],
  );
  // The file follows the project's name (8.12): Rename renames both, and so
  // do Undo and Redo of it, so the two never part. Only a change with a
  // history behind it — reading the file again starts a history afresh, and a
  // project opened under another name keeps its file's. A name taken in the
  // folder leaves the file as it is, and says so. Nor does the file it has
  // follow a name given by a save to another: that save would write over it.
  const { renameFile, savingElsewhere } = file;
  const namesSeen = useRef(new Map<string, string>());
  useEffect(() => {
    const named = tabs.active;
    if (named === null) return;
    const name = storeState.document.project.name.trim();
    const last = namesSeen.current.get(named.id);
    namesSeen.current.set(named.id, name);
    const path = named.file.path;
    if (last === undefined || last === name || path === null || isUnnamed(name)) return;
    if (!storeState.canUndo && !storeState.canRedo) return;
    if (projectNameOf(path) === name || savingElsewhere(named)) return;
    void renameFile(named, path, name)
      .then((outcome) => {
        if (outcome.kind === 'exists') {
          setNotice({
            title: t('rename.title'),
            text: t('rename.followExists', { name, file: outcome.file }),
          });
        } else if (outcome.kind === 'open') {
          setRenameRefusal(fileErrorText(new OpenElsewhereError(outcome.path), t));
        }
      })
      .catch(() => undefined);
  }, [renameFile, savingElsewhere, setRenameRefusal, storeState, tabs, t]);

  /**
   * An SVG pattern (9.20b): chosen in the app's own dialog, which grants the
   * path, read by the main process, parsed here, and previewed before
   * anything reaches a project. What cannot be read is said, and changes
   * nothing.
   */
  const [svgImport, setSvgImport] = useState<{ tree: SvgElement; name: string } | null>(null);
  // The file being parsed: the parser holds the window, about two seconds
  // at the byte ceiling, and sorting into pieces up to as long again (ADR 0023).
  const [svgReading, setSvgReading] = useState<string | null>(null);
  const importSvg = useCallback(async () => {
    try {
      const host = getPlatformHost();
      const path = await host.showOpenDialog({
        title: t('svgImport.openTitle'),
        filters: [{ name: t('svgImport.fileType'), extensions: ['svg'] }],
      });
      if (path === null) return;
      const name = svgName(path);
      const bytes = await host.readFile(path);
      setSvgReading(name);
      // After the next paint, so the window says it is working before it stops.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      // Cleared in the same render that previews it, which sorts the pieces.
      setSvgImport({ tree: svgTree(bytes), name });
    } catch (error) {
      setNotice({
        title: t('svgImport.refusedTitle'),
        text:
          error instanceof SvgImportError || error instanceof ResourceLimitError
            ? refusalText(error, i18n)
            : fileErrorText(error, t),
      });
    } finally {
      setSvgReading(null);
    }
  }, [i18n, t]);

  // The templates (8.12): the picker, open with what the main process listed,
  // and the tab being saved as one.
  const [templateList, setTemplateList] = useState<readonly TemplateChoice[] | null>(null);
  // What *Save as template…* saves, and its name to begin with: a tab's
  // project, or pieces of one (9.7) with what their copy could not take.
  const [savingTemplate, setSavingTemplate] = useState<{
    project: Project;
    name: string;
    copied?: Copied;
  } | null>(null);
  const saveTabAsTemplate = (tab: ProjectTab | null): void =>
    setSavingTemplate(
      tab === null
        ? null
        : {
            project: tab.store.committedDocument.project,
            // The project's own name, as the summary calls it: *Untitled 2* only tells tabs apart.
            name:
              tab.file.path === null && isUnnamed(tab.store.committedDocument.project.name)
                ? t('app.untitled')
                : tabName(tab, t),
          },
    );

  // The first piece's checklist (9.42): in the status bar over a project, and
  // first on the start screen.
  const keepFirstPiece = useCallback(
    (next: FirstPiece) => changePreferences({ firstPiece: next }),
    [changePreferences],
  );
  const firstPiece = useFirstPiece({
    at: preferences.firstPiece,
    keep: keepFirstPiece,
    active,
    openTabs,
    // Drawn on, too: saving an empty *Untitled* names it, which can be undone.
    worked:
      hasProject && !dirty && storeState.canUndo && storeState.document.project.parts.length > 0,
    recent,
  });
  const { step: stepFirstPiece } = firstPiece;
  const [firstPieceOpen, setFirstPieceOpen] = useState(false);
  const startFromTemplate = useCallback(
    async (id: string) => {
      const before = tabs.active;
      await file.newFromTemplate(id);
      if (tabs.active !== before) stepFirstPiece(picked);
    },
    [file, stepFirstPiece, tabs],
  );
  // The picker chooses pieces to insert (9.7) rather than a project to start.
  const [insertingPieces, setInsertingPieces] = useState(false);
  // Each template read and loaded, so the picker can draw it. One that does
  // not load is still listed, without its picture.
  const listTemplates = useCallback(async (): Promise<TemplateChoice[]> => {
    const host = getPlatformHost();
    const entries = await host.listTemplates();
    return Promise.all(
      entries.map(async (entry): Promise<TemplateChoice> => {
        try {
          const data = await host.readTemplate(entry.id);
          if (data === null) return { entry, project: null, notes: [] };
          const { project, notes } = loadProject(data);
          evaluate(project); // Refuse oversized previews inside the same file boundary.
          return { entry, project, notes };
        } catch {
          return { entry, project: null, notes: [] };
        }
      }),
    );
  }, []);
  // The start screen's cards (U.23), read again each time it shows, with the
  // recent projects: a template saved or pinned since changes them.
  const [startChoices, setStartChoices] = useState<readonly TemplateChoice[]>([]);
  const refreshStart = useCallback(() => {
    refreshRecent();
    void listTemplates()
      .then(setStartChoices)
      .catch(() => undefined);
  }, [refreshRecent, listTemplates]);
  const showTemplates = useCallback(() => {
    setInsertingPieces(false);
    void listTemplates()
      .then(setTemplateList)
      .catch(() => undefined);
  }, [listTemplates]);

  /**
   * Managing templates from the picker (8.14). Each change is the main
   * process's to make; the picker then reads the library again, so what it
   * shows is what is on disk.
   */
  const templateActions = useMemo((): TemplateActions => {
    const host = getPlatformHost();
    // Read again, into the start screen's cards, which the picker opens over,
    // and into a picker still open: a removal can land after it closed.
    const refresh = async (): Promise<void> => {
      const fresh = await listTemplates();
      setStartChoices(fresh);
      setTemplateList((list) => (list === null ? null : fresh));
    };
    return {
      use: (id) => {
        setTemplateList(null);
        void startFromTemplate(id);
      },
      rename: async (id, name) => {
        const outcome = await host.renameTemplate(id, name);
        if (outcome.kind === 'saved') {
          await refresh();
          return { renamed: `mine:${outcome.name}` };
        }
        return {
          problem:
            outcome.kind === 'invalid'
              ? t('templates.invalid', { name: name.trim() })
              : t('templates.exists', { name: outcome.name }),
        };
      },
      duplicate: async (id, name) => {
        const saved = await host.duplicateTemplate(id, name);
        await refresh();
        return saved.kind === 'saved' ? `mine:${saved.name}` : null;
      },
      describe: async (id, description, tags) => {
        // Refused when the words shown were not known to be those kept: shown again.
        await host.describeTemplate(id, description, tags).finally(refresh);
      },
      pin: async (id, pinned) => {
        await host.pinTemplate(id, pinned);
        await refresh();
      },
      edit: (id) => {
        setTemplateList(null);
        void host
          .editTemplate(id)
          .then((path) => (path === null ? undefined : file.openPath(path)))
          .catch(() => undefined);
      },
      exportTo: async (id) => {
        const entry = templateList?.find((choice) => choice.entry.id === id)?.entry;
        await host.exportTemplate(id, {
          title: t('templates.exportTitle'),
          defaultPath: `${entry?.kind === 'mine' ? entry.name : 'template'}.lcp`,
          filters: [{ name: t('file.project'), extensions: ['lcp'] }],
        });
      },
      show: (id) => {
        void host.showTemplate(id).catch(() => undefined);
      },
      remove: async (id) => {
        await host.removeTemplate(id);
        await refresh();
      },
      // Read and loaded here, as opening a project is, before anything is
      // written (X29): what is listed always opens.
      importFile: async () => {
        const path = await host.showOpenDialog({
          title: t('templates.importTitle'),
          filters: [{ name: t('file.project'), extensions: ['lcp'] }],
        });
        if (path === null) return null;
        try {
          const data = await host.readFile(path);
          const { project } = loadProject(data);
          evaluate(project);
          let saved = await host.importTemplate(importedName(project.name, path), data);
          // A project's name no file can have is listed under its file's.
          if (saved.kind === 'invalid')
            saved = await host.importTemplate(projectNameOf(path), data);
          if (saved.kind === 'exists') return { problem: t('templates.exists', saved) };
          if (saved.kind === 'invalid') {
            return { problem: t('templates.invalid', { name: projectNameOf(path) }) };
          }
          await refresh();
          return { imported: `mine:${saved.name}` };
        } catch (error) {
          return {
            problem: t('templates.importRefused', {
              name: projectNameOf(path),
              reason: fileErrorText(error, t),
            }),
          };
        }
      },
    };
  }, [file, listTemplates, startFromTemplate, t, templateList]);

  // A tab's own menu (8.12), open at a point, and the tab whose file is being
  // asked about before it goes to the Trash.
  const [tabMenuAt, setTabMenuAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const menuTab =
    tabMenuAt === null ? undefined : openTabs.find((each) => each.id === tabMenuAt.id);
  const [trashing, setTrashing] = useState<ProjectTab | null>(null);

  // A rename of a saved project's file under way, resolving to whether the name
  // took. Ctrl+S from the rename field waits for it, then saves to the renamed file.
  const pendingRename = useRef<Promise<boolean> | null>(null);
  // Runs `action` once a rename under way has finished, and not at all if it
  // was refused (its own message stays): what Ctrl+S and ☰ › Save both do.
  const afterPendingRename = useCallback((action: () => void) => {
    const rename = pendingRename.current;
    if (rename === null) action();
    else void rename.then((took) => (took ? action() : undefined));
  }, []);
  const renamed = useCallback(
    (next: string | null) => {
      const named = tabs.active;
      const back = renaming === 'keyboard';
      setRenaming(null);
      if (back) requestAnimationFrame(() => projectMenuRef.current?.focus());
      if (named === null || next === null) return;
      if (next.trim() === named.store.getState().document.project.name.trim()) return;
      const run = (async (): Promise<boolean> => {
        // A project with a file renames its file too (8.12) — never over
        // another: then nothing is renamed, and the maker is told why. A
        // name cleared leaves the file as it is; the tab shows its name.
        // A save under way first: it would write the old name again (QA3).
        await file.saved(named);
        const path = named.file.path;
        if (path !== null && next.trim() !== '') {
          try {
            const outcome = await file.renameFile(named, path, next);
            if (outcome.kind === 'exists') {
              setRenameRefusal(t('rename.exists', { file: outcome.file }));
              return false;
            }
            if (outcome.kind === 'open') {
              setRenameRefusal(fileErrorText(new OpenElsewhereError(outcome.path), t));
              return false;
            }
            if (outcome.kind === 'invalid') {
              setRenameRefusal(t('rename.invalid', { name: next.trim() }));
              return false;
            }
          } catch (error) {
            setRenameRefusal(t('rename.failed', { reason: fileErrorText(error, t) }));
            return false;
          }
        }
        named.store.dispatch(setProjectName(next.trim()));
        return true;
      })();
      pendingRename.current = run;
      void run.finally(() => {
        if (pendingRename.current === run) pendingRename.current = null;
      });
    },
    [file, renaming, setRenameRefusal, t, tabs],
  );
  // General says how many are listed, so it asks as Settings opens.
  useEffect(() => {
    if (settings !== null) refreshRecent();
  }, [settings, refreshRecent]);

  // The start (8.12): the tabs open when the app last closed, in their order,
  // the one that was showing in front — then the projects double-clicked in the
  // file manager (8.5), in front of them. Asked for once the app is ready to
  // open them; the main process hands each over once, so a second run of this
  // effect (React's development double run) waits on the first.
  // `openPath` is stable.
  const openPath = file.openPath;
  // What the system hands over may be any file: *Open with* on a drawing.
  const openHandedOver = useCallback(
    async (path: string): Promise<void> => {
      if (namesProject(path)) await openPath(path);
      else tellUnopened([{ path, error: new Error(REFUSAL.otherKind) }]);
    },
    [openPath, tellUnopened],
  );
  const starting = useRef<Promise<void> | null>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    starting.current ??= (async () => {
      const host = getPlatformHost();
      try {
        const session = await host.takeSession();
        if (session.gone.length > 0) setGone({ from: 'tabs', paths: session.gone });
        // Each tab as it was left: its file, or the work kept for it, on its
        // view and at its place and zoom; then the one in front, in front.
        const opened: (string | undefined)[] = [];
        const unread = session.unread.map(({ project, fate, refusal }) => {
          const error: unknown = new Error(refusal);
          return { project, fate, error };
        });
        for (const entry of session.tabs) {
          const restore = { view: entry.view, camera: entry.camera };
          if (entry.data !== null && entry.kept !== null) {
            const copy = { id: entry.kept, data: entry.data };
            try {
              opened.push(file.restoreKept(copy, entry.path, restore).id);
              continue;
            } catch (error) {
              // Its file as last saved, then, if it has one; and it is said,
              // with what became of the copy, which nothing deletes.
              const fate = await putBy(error, {
                aside: () => host.setKeptAside(copy.id),
                leave: () => host.leaveKept(copy.id),
              });
              unread.push({ project: entry.path, fate, error });
            }
          }
          if (entry.path === null) opened.push(undefined);
          else {
            await openPath(entry.path, restore);
            opened.push(tabs.byPath(entry.path)?.id);
          }
        }
        const front = session.active === null ? undefined : opened[session.active];
        if (front !== undefined) tabs.activate(front);
        // Worded now, when it is known whether each one's own file opened.
        const left = unread.map(({ project: path, fate, error }): LeftOut => {
          const project = path === null ? null : { path, open: tabs.byPath(path) !== undefined };
          return { of: 'kept', project, fate, error };
        });
        if (session.unlisted !== null) {
          const error = new Error(session.unlisted);
          left.push({ of: 'kept', project: null, fate: null, error });
        }
        if (left.length > 0) tellLeftOut(left);
      } catch {
        // A start without its tabs is better than a start that fails over them.
      }
      try {
        for (const path of await host.takeLaunchFiles()) await openHandedOver(path);
      } catch {
        // As above: the window opens all the same.
      }
    })();
    void starting.current.then(() => setStarted(true));
  }, [file, openHandedOver, openPath, tabs, tellLeftOut]);

  /**
   * The open tabs, as the next start should find them (8.12): each with a
   * file, its view, and where its board is looking. `keptAs` names the copy
   * that holds a tab's unsaved work: the one it was handed over in, as the
   * tabs change, and the one just written for it as the window closes.
   */
  const sessionOf = useCallback(
    (keptAs: (tab: ProjectTab) => string | null = keptCopyOf): KeptSession => {
      const listed = tabs.tabs.filter((each) => each.file.path !== null || keptAs(each) !== null);
      const shown = tabs.active === null ? -1 : listed.indexOf(tabs.active);
      return {
        tabs: listed.map((each) => ({
          path: each.file.path,
          kept: keptAs(each),
          view: each.view,
          camera: cameraOf(each),
        })),
        active: shown === -1 ? null : shown,
      };
    },
    [tabs],
  );

  /**
   * Closing with *Keep unsaved projects* on (8.12): each unsaved tab's work
   * written to a kept copy, then the session naming them. A copy that could
   * not be written is asked about after all, as closing always did: nothing is
   * let go without a word. False when an answer is *Cancel*.
   */
  const keepUnsaved = preferences.keepUnsaved;
  const keepAllUnsaved = useCallback(async (): Promise<boolean> => {
    const host = getPlatformHost();
    const unsaved = tabs.tabs.filter(isDirty);
    const kept = new Set<string>();
    for (const each of unsaved) {
      try {
        const bytes = await encodeProject({
          project: each.store.committedDocument.project,
          applicationVersion: version ?? '0.0.0',
          at: new Date().toISOString(),
          ...(each.createdUtc === undefined ? {} : { createdUtc: each.createdUtc }),
        });
        await host.keepUnsaved(each.id, bytes);
        kept.add(each.id);
      } catch {
        // Asked about below, as before.
      }
    }
    const left = unsaved.filter((each) => !kept.has(each.id));
    for (const each of left) if (!(await confirmDiscard('unkept', each))) return false;
    closing.current = true;
    try {
      await host.keepSession(sessionOf((each) => (kept.has(each.id) ? each.id : null)));
    } catch {
      // Copies no session names are let go at the next start: so this work is
      // asked about too, as if it could not be kept.
      closing.current = false;
      for (const each of unsaved) {
        if (kept.has(each.id) && !(await confirmDiscard('unkept', each))) return false;
      }
      closing.current = true;
      await host.keepSession(sessionOf(() => null)).catch(() => undefined);
    }
    return true;
  }, [confirmDiscard, sessionOf, tabs, version]);

  // Kept as the tabs change, and every few seconds for the cameras, which
  // move without telling the window. Not before the start has opened the last
  // session's tabs, or the empty window would be kept over them.
  const lastKept = useRef('');
  // Refused, they are asked for again until they are kept: the preferences may
  // be there to read by then, for the first time.
  const sessionRefused = useRef(true);
  const keepSessionNow = useCallback(() => {
    // Closing with kept work: that session is the one to keep.
    if (closing.current) return;
    const session = sessionOf();
    const text = JSON.stringify(session);
    if (text === lastKept.current) return;
    lastKept.current = text;
    void getPlatformHost()
      .keepSession(session)
      .then(
        () => {
          if (sessionRefused.current) rereadPreferences();
          sessionRefused.current = false;
        },
        () => {
          sessionRefused.current = true;
          lastKept.current = '';
        },
      );
  }, [rereadPreferences, sessionOf]);
  useEffect(() => {
    if (!started) return;
    keepSessionNow();
    const timer = window.setInterval(keepSessionNow, 3000);
    return () => window.clearInterval(timer);
  }, [started, keepSessionNow, openTabs, active]);

  // Once the new tab's board is drawn, and after a menu or dialog closing
  // with it has given its focus back (`startTab`).
  useEffect(() => {
    if (!boardWanted.current || active === null) return;
    boardWanted.current = false;
    // A dialog open over the new tab keeps the keys — the crash-recovery offer
    // at launch, or a refusal — and its own buttons where they start.
    if (document.querySelector('[aria-modal="true"]') !== null) return;
    document.querySelector<HTMLElement>('[data-testid="editor-canvas"]')?.focus();
  }, [active]);

  // A recent project (8.2, 8.7), a second launch's (8.11), macOS's open-file,
  // a dropped one (8.12): the main process granted the path, and it opens in a
  // tab. One after another, after the start's own: in the order they were
  // handed over, and one handed over twice at once finds its tab rather than
  // open two.
  const handedOver = useRef<Promise<unknown>>(Promise.resolve());
  const openInTurn = useCallback(
    (paths: readonly string[]) => {
      handedOver.current = Promise.all([starting.current, handedOver.current]).then(async () => {
        for (const path of paths) await openHandedOver(path);
      });
    },
    [openHandedOver],
  );
  useEffect(() => getPlatformHost().onOpenFile((path) => openInTurn([path])), [openInTurn]);

  // Projects dropped on the window (8.12), each into a tab, as Open does; what
  // is not opened is told by name (Q55). Only files: a tab dragged along the
  // strip is the strip's own.
  useEffect(() => {
    const carriesFiles = (event: DragEvent): boolean =>
      event.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      const host = getPlatformHost();
      const paths = droppedPaths([...(event.dataTransfer?.files ?? [])], (each) =>
        host.pathForFile(each),
      );
      if (paths.length === 0) return;
      void host.openDropped(paths).then(
        ({ granted, left }) => {
          tellUnopened(left.map(({ path, refusal }) => ({ path, error: new Error(refusal) })));
          openInTurn(granted);
        },
        (error: unknown) => tellUnopened(paths.map((path) => ({ path, error }))),
      );
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [openInTurn, tellUnopened]);

  // The open projects' files, watched for another program's changes (8.12):
  // the list follows the tabs, and a change marks its tab, whose bar asks.
  const watched = JSON.stringify(
    openTabs.flatMap((each) => (each.file.path === null ? [] : [each.file.path])),
  );
  useEffect(() => {
    void getPlatformHost()
      .watchProjects(JSON.parse(watched) as string[])
      .catch(() => undefined);
  }, [watched]);
  useEffect(
    () =>
      getPlatformHost().onProjectChanged((path, change) => {
        const changed = tabs.byPath(path);
        if (changed === undefined) return;
        tabs.update(changed.id, (each) => changedOutside(each, change));
      }),
    [tabs],
  );

  // The window's close button, Ctrl+Q and a reload all unload the page. With
  // unsaved work the unload is refused — Electron then keeps the window — and
  // the question is asked instead. An answer that lets it go closes the window
  // again, past this guard.
  const closing = useRef(false);
  // The question is on screen, or the work is being kept: a second close, or
  // Ctrl+Q after the close button, waits for the same answer.
  const leaving = useRef(false);
  useEffect(() => {
    const letAllGo = async (): Promise<boolean> => {
      if (!(await confirmDiscardAll())) return false;
      closing.current = true;
      // Work let go is let go: no copy it was handed over in brings it back.
      await getPlatformHost()
        .keepSession(sessionOf(() => null))
        .catch(() => undefined);
      return true;
    };
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (closing.current) return;
      // A size typed and not entered is unsaved work too: leaving its field
      // enters it, as Ctrl+S does (QA3).
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      // Where every board is looking now, for the next start (8.12).
      keepSessionNow();
      if (!tabs.tabs.some(isDirty)) return;
      event.preventDefault();
      event.returnValue = false;
      if (leaving.current) return;
      leaving.current = true;
      // *Keep unsaved projects* (8.12): nothing is asked; the work goes with
      // the session, and comes back at the next start, unsaved.
      void (keepUnsaved ? keepAllUnsaved() : letAllGo())
        .then(async (proceed) => {
          if (proceed) window.close();
          // For a quit that asked: it is over, and the app goes on.
          else await getPlatformHost().windowStays();
        })
        .catch(() => undefined)
        .finally(() => {
          leaving.current = false;
        });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [confirmDiscardAll, keepAllUnsaved, keepSessionNow, keepUnsaved, sessionOf, tabs]);

  // Whether a newer release exists (8.9): asked only when the maker presses
  // *Check now* in Settings or the version in the status bar. The main
  // process keeps the last answer, so a new window on macOS still shows it.
  const [updates, setUpdates] = useState<UpdateStatus>({ state: 'idle' });
  useEffect(() => {
    void getPlatformHost()
      .getUpdateStatus()
      .then(setUpdates)
      .catch(() => undefined);
  }, []);
  // The mark is news about Updates, so the menu's Settings opens there while it shows.
  const openSettings = useCallback(
    () => setSettings(updates.state === 'available' ? 'updates' : 'general'),
    [updates.state],
  );
  const checkUpdates = useCallback(
    () =>
      getPlatformHost()
        .checkForUpdates()
        .then(setUpdates)
        .catch(() => setUpdates({ state: 'failed' })),
    [],
  );

  useEffect(() => {
    void (async () => {
      try {
        setVersion(await getPlatformHost().getAppVersion());
      } catch (error) {
        setBridgeError({ error });
      }
    })();
  }, []);

  // What the last export left the maker to check, until they close it. Null
  // when there was nothing to say, which is the common case.
  const [exportNotice, setExportNotice] = useState<ExportReport | null>(null);

  // Every file is made through one dialog (U.30), opened on the format asked
  // for: *Export PDF* and its key on PDF, the menu beside it on SVG or DXF.
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const exportPdf = useCallback(() => setExporting('pdf'), []);
  const exportRoles = useMemo(() => rolesNamed(preferences.exportRoles), [preferences.exportRoles]);

  // The Print Preview (7.6), open or not.
  const [printing, setPrinting] = useState(false);

  // Both are of the project they were opened for. Another one coming to the
  // front — opened from the file manager — took its place in the dialog, with
  // the copies chosen for the first (QA2-3).
  const [outputOf, setOutputOf] = useState(tab.id);
  if (outputOf !== tab.id) {
    setOutputOf(tab.id);
    setPrinting(false);
    setExporting(null);
  }

  // A cursor in this tab's diagnostic list, not a selected feature: the same
  // feature can have multiple problems, and another tab may reuse its ids.
  // Only ids: remembering a closed tab's store would retain its undo history.
  const [problemCursor, setProblemCursor] = useState<{
    readonly tabId: string;
    readonly key: string;
  } | null>(null);
  const problemTabId = tab.id;
  const currentProblem = problemCursor?.tabId === problemTabId ? problemCursor.key : null;

  /** Select the subject, frame the evidence, and show the shared explanation. */
  const goToDiagnostic = useCallback(
    (diagnostic: Diagnostic) => {
      const focusedAtRequest = document.activeElement;
      const project = store.getState().document.project;
      const target = diagnosticTarget(evaluate(project), diagnostic);
      if ('seamId' in diagnostic.problem.facts && diagnostic.problem.facts.seamId !== undefined)
        setHighlightedSeam(diagnostic.problem.facts.seamId);
      setProblemCursor({ tabId: problemTabId, key: problemKey(diagnostic.problem) });
      if (target.subject.kind === 'feature') store.select([target.subject.featureId]);
      else store.selectParts([target.subject.partId]);
      setFocus(false);
      setProblemsOpen(true);
      showView('design');
      // The drawer and a switch from Sheets can resize the board. Frame and
      // focus after that layout; rapid requests follow the latest current row.
      requestAnimationFrame(() => {
        if (tabs.active?.id !== problemTabId) return;
        const row = document.querySelector<HTMLElement>(
          '[data-testid="problems-panel"] [aria-current="true"]',
        );
        if (row === null) return;
        if (target.bounds !== null) canvasRef.current?.frame(target.bounds);
        // A field or another control may have received focus while layout
        // settled. The pending navigation must not take its next key.
        const focusedNow = document.activeElement;
        // Another handler can focus a field during the same key event,
        // before our request was recorded. That field keeps focus too.
        if (isTyping(focusedNow)) return;
        if (focusedNow !== focusedAtRequest && focusedNow !== document.body) return;
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: 'nearest' });
      });
    },
    [store, problemTabId, tabs, showView, setFocus],
  );

  const navigateProblems = useCallback(
    (direction: -1 | 1) => {
      if (document.querySelector('[aria-modal="true"]') !== null) return;
      const next = nextDiagnostic(
        diagnose(store.getState().document.project),
        currentProblem,
        direction,
      );
      if (next !== null) goToDiagnostic(next);
    },
    [store, currentProblem, goToDiagnostic],
  );

  useEffect(() => {
    // Through the keymap (U.3): each key by where it is on the keyboard, a
    // letter by the letter it types.
    const actions: Partial<Record<CommandId, () => void>> = {
      save: () => (tabs.active === null ? undefined : void file.save(tabs.active)),
      saveAs: () => (tabs.active === null ? undefined : void file.save(tabs.active, true)),
      openProject: () => void openProject(),
      newProject: () => void newProject(),
      exportPdf,
      print: () => setPrinting(true),
      // The project tabs (8.12).
      nextTab: () => tabs.cycle(1),
      previousTab: () => tabs.cycle(-1),
      closeTab: () => (tabs.active === null ? undefined : void closeTab(tabs.active.id)),
      moveTabLeft: () => moveActiveTab(-1),
      moveTabRight: () => moveActiveTab(1),
      reopenTab,
      design: () => showView('design'),
      sheets: () => showView('sheets'),
      // The shortcut map (8.2), as a sheet to read and search (U.32).
      keyboardShortcuts: showShortcuts,
      settings: openSettings,
      // F1 opens the guide (9.33), as Help's first item does.
      help: () =>
        void getPlatformHost()
          .openGettingStarted()
          .catch(() => undefined),
      // The view (8.4b, U.4): zoom in and out, fit, and true size.
      zoomIn: () => runZoom('zoomIn'),
      zoomOut: () => runZoom('zoomOut'),
      fit: () => runZoom('fit'),
      fitSelection: () => runZoom('fitSelection'),
      trueSize: () => runZoom('trueSize'),
      nextProblem: () => navigateProblems(1),
      previousProblem: () => navigateProblems(-1),
      // The panels (U.5): `[`, `]`, and `\` for focus mode.
      toggleParts: () => togglePanel('parts', 'keyboard'),
      toggleProperties: () => togglePanel('properties', 'keyboard'),
      focusMode: () => setFocus((on) => !on),
      // F6 (U.17): into the bar under the selected piece, and out again. Off
      // in Settings, there is no bar and no key.
      ...(selectionBarOn ? { selectionBar: () => canvasRef.current?.toggleSelectionBar() } : {}),
    };
    const onKey = (event: KeyboardEvent): void => {
      // A field's keys are its own, and so is a focused button's Space (U.12).
      // Save is the exception to a field's keys: there is no Save button to
      // reach for, and a name typed is unsaved work (MS.2).
      const savesFromField = isTyping(event.target) && commandFor(event, IS_MAC) === 'save';
      if ((typesInto(event) && !savesFromField) || pressesControl(event)) return;
      // Esc, once nothing before it claimed it — a menu, a field, a dialog,
      // the overlay it was pressed in, or a tool giving something up: an
      // overlay closes, then focus mode ends.
      if (keysOf('cancel').some((binding) => matches(event, binding, IS_MAC))) {
        if (event.defaultPrevented) return;
        if (open !== null) closeOverlay('keyboard');
        else if (focus) setFocus(false);
        else return;
        event.preventDefault();
        return;
      }
      const command = commandFor(event, IS_MAC);
      if (command === null) return;
      // On the start screen only the keys that need no project (8.12).
      if (tabs.active === null && !WITHOUT_PROJECT.has(command)) return;
      // A key something before the window claimed is not also a shortcut: the
      // active tool's (the polyline's A mid-run), a Parts row's, a menu's or a
      // tab list's arrows — whichever command the maker gave that key (U.12).
      if (event.defaultPrevented) return;
      if (command.startsWith('tool.')) {
        // Taken, so a tool moved to Ctrl+A is not Chromium's select-all too.
        event.preventDefault();
        chooseTool(command.slice('tool.'.length));
        return;
      }
      const action = actions[command];
      if (action === undefined) return;
      event.preventDefault();
      // Leaving the field first commits what is pending in it (a number
      // typed, a name), synchronously, so the file holds it.
      const field = savesFromField && event.target instanceof HTMLElement ? event.target : null;
      field?.blur();
      // A rename the blur started (a saved project's file moves) finishes
      // first, and a refused one saves nothing: its own message stays.
      afterPendingRename(() => {
        action();
        // The save has started: the maker's place is the field they typed in.
        if (field?.isConnected) field.focus();
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    file,
    tabs,
    afterPendingRename,
    openSettings,
    showShortcuts,
    closeTab,
    moveActiveTab,
    reopenTab,
    exportPdf,
    newProject,
    openProject,
    showView,
    chooseTool,
    runZoom,
    togglePanel,
    open,
    focus,
    setFocus,
    closeOverlay,
    selectionBarOn,
    navigateProblems,
  ]);

  // A shape under way is taken back before a finished step is; the board knows.
  const undo = useCallback(() => {
    if (canvasRef.current === null) store.undo();
    else canvasRef.current.undo();
  }, [store]);

  // macOS's native menu (8.7) sends what the platform keeps there; each runs
  // the handler its key and its button run.
  useEffect(
    () =>
      getPlatformHost().onMenuAction((action) => {
        if (action === 'undo') undo();
        else if (action === 'redo') store.redo();
        else if (action === 'about') setAboutOpen(true);
        else openSettings();
      }),
    [store, undo, openSettings],
  );

  const handleStatus = useCallback((next: CanvasStatus) => setStatus(next), []);

  // A delete waiting on a decision about what follows it (ADR 0009). Null when
  // no dialog is open.
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  /**
   * The one way anything asks to delete features: the panel's button and the
   * Delete key both come here. At once when nothing depends on them; otherwise
   * the dialog asks.
   */
  const requestDelete = useCallback(
    (ids: readonly string[]) => {
      const project = store.getState().document.project;
      const plan = planDelete(project, ids);
      if (plan.requested.length === 0) return;
      // Over the cascade, not only the request, and *before* the dialog: a
      // question about a delete that was never going to happen is worse than
      // no question. The command refuses it too — this is what keeps the user
      // from being asked (S7).
      if (deleteRefusal(project, ids) !== null) return;
      if (takesNothingElse(plan)) {
        store.dispatch(deleteFeatures(ids));
        store.clearSelection();
        return;
      }
      setPendingDelete({ ids });
    },
    [store],
  );

  const requestDeletePart = useCallback(
    (partId: string) => {
      const part = store.getState().document.project.parts.find((p) => p.id === partId);
      if (part === undefined) return;
      const ids = part.features.map((f) => f.id);
      const project = store.getState().document.project;
      if (deleteRefusal(project, ids) !== null) return;
      const plan = planDelete(project, ids);
      if (takesNothingElse(plan)) {
        store.dispatch(deletePart(partId));
        store.clearSelection();
        return;
      }
      setPendingDelete({ ids, partId });
    },
    [store],
  );

  // `step` is where step and repeat (8.8b) puts the copy, from its original.
  const requestDuplicatePart = useCallback(
    (partId: string, step: Vec2 | null = null) => {
      const part = store.getState().document.project.parts.find((p) => p.id === partId);
      if (part === undefined) return;

      // The command takes the ids rather than making them, so it stays a pure
      // description of an edit: one per feature, in document order.
      const newPartId = nextId();
      const featureIds = part.features.map(() => nextId());
      store.dispatch(duplicatePart(partId, newPartId, featureIds, step));
      // The copy is what you are now working on.
      store.selectParts([newPartId]);
      tab.steps.remember({ kind: 'pieces', ids: new Set([newPartId]) }, step ?? undefined);
    },
    [store, tab, nextId],
  );

  // Ctrl+D and the menu's Duplicate, one undo step. One piece goes the way it
  // always has (a name with "copy"); several go through copy and paste, so
  // their seams, mirrors and references are the paste's, and so do features
  // in one piece, into it (8.8b-4). Right after a duplicate that was then
  // moved, the same key repeats the move (step and repeat, 8.8b): the new copy
  // is that far on from the one duplicated.
  const duplicateSelected = useCallback(() => {
    const { document, selection } = store.getState();
    const scope = copyScope(document.project, selection);
    if (scope === null) return;
    const step = tab.steps.stepFor(scope);
    if (scope.kind === 'pieces' && scope.ids.size === 1) {
      requestDuplicatePart([...scope.ids][0]!, step);
      return;
    }
    const made = duplicateSelection(document.project, selection, nextId, step);
    if (made === null) return;
    store.dispatch(made.command);
    selectCopies(store, made.copies);
    tab.steps.remember(made.copies, step ?? undefined);
    // What came as drawn shapes, or was left out, said of the copies just made.
    const said = copyNotice(made.copied, i18n, 'duplicate');
    if (said !== null) setNotice({ title: t('pieces.duplicatedTitle'), text: said });
  }, [store, tab, nextId, requestDuplicatePart, i18n, t]);

  /**
   * Pieces copied in any tab, for *Paste* in any other (8.8b): the window's,
   * not a tab's, so switching tabs keeps it.
   */
  const [piecesClipboard, setPiecesClipboard] = useState<PiecesClipboard | null>(null);
  const copyPieces = useCallback(() => {
    const { document, selection } = store.getState();
    const copied = copySelection(document.project, selection);
    if (copied === null) return;
    // A copy of only what cannot come brings nothing to paste: said, not held.
    if (copied.clipboard.count > 0) setPiecesClipboard(copied.clipboard);
    // What the paste will not bring as it was is said now, before it is pasted.
    const said = copyNotice(copied, i18n, 'copy');
    if (said !== null) setNotice({ title: t('pieces.copiedTitle'), text: said });
  }, [store, i18n, t]);
  const pastePieces = useCallback(
    (at: Vec2 | null) => {
      if (piecesClipboard === null) return;
      // Features go into the piece the selection is in (8.8b-4), and into
      // none when it is in none, or in several.
      const { document, selection } = store.getState();
      const [into, ...more] = selectedParts(document.project, selection);
      let pasted: ReturnType<typeof pasteClipboard>;
      try {
        pasted = pasteClipboard(piecesClipboard, nextId, at, more.length === 0 ? into : undefined);
      } catch (error) {
        if (!(error instanceof InvalidProjectFileError)) throw error;
        setNotice({ title: t('pieces.pasteFailedTitle'), text: t('pieces.pasteFailed') });
        return;
      }
      if (pasted === null) {
        setNotice({ title: t('pieces.pasteIntoTitle'), text: t('pieces.pasteInto') });
        return;
      }
      store.dispatch(pasted.command);
      // What was pasted is what you are now working on, as a duplicate is.
      selectCopies(store, pasted.copies);
    },
    [piecesClipboard, nextId, store, t],
  );

  /** *Save as template…* on pieces (9.7): only them, as *Copy* takes them. */
  const savePiecesAsTemplate = (): void => {
    const { document, selection } = store.getState();
    const partIds = [...selectedParts(document.project, selection)];
    const [only] =
      partIds.length === 1 ? document.project.parts.filter((p) => p.id === partIds[0]) : [];
    const name = only?.name ?? document.project.name;
    const { project, copied } = pieceTemplate(document.project, partIds, nextId(), name);
    setSavingTemplate({ project, name, copied });
  };

  /**
   * *Insert pieces from template…* (9.7): the chosen pieces through 8.8b's
   * paste, one undo step, selected and framed as an import's are.
   */
  const insertFromTemplate = (id: string, partIds: readonly string[]): void => {
    const choice = templateList?.find((each) => each.entry.id === id);
    setTemplateList(null);
    if (choice === undefined || choice.project === null) return;
    const made = insertPieces(choice.project, partIds, nextId);
    store.dispatch(made.command);
    selectCopies(store, made.copies);
    runZoom('fitSelection');
    const said = copyNotice(made.copied, i18n, 'duplicate');
    if (said !== null) setNotice({ title: t('templates.insertedTitle'), text: said });
    // Only of the pieces it brought: the template's others are not here.
    noteOpened(
      choice.project,
      choice.notes.filter((note) => partIds.includes(note.partId)),
    );
    // It leads *Recently used*, as a project made from it would (8.14).
    void getPlatformHost()
      .templateUsed(id)
      .catch(() => undefined);
  };

  /**
   * An import's pieces, as one undo step (9.20b): into the open project,
   * selected and framed as a paste is, or as a new project's first step.
   * They are of the maker's leather, as a drawn piece is.
   */
  const importPiecesInto = useCallback(
    (pieces: readonly DrawnPiece[], target: ImportTarget) => {
      setSvgImport(null);
      const made = importPieces(pieces, nextId, preferences.leatherThicknessMm ?? undefined);
      if (target === 'new') {
        file.newWith(made.command);
        return;
      }
      store.dispatch(made.command);
      // Refused — the open project and these pieces need too many sheets: the
      // status bar says so, and the selection and the view stay as they were.
      if (store.getState().resourceLimit !== null) return;
      store.selectParts(made.partIds);
      runZoom('fitSelection');
    },
    [file, nextId, preferences.leatherThicknessMm, runZoom, store],
  );

  /**
   * The right-click menu (8.8), open at a point, or closed. One for the board
   * and the Parts list: both right-clicks come here. `boardAt` is where on the
   * board it was opened, for *Paste* (8.8b); `empty` when that was empty board.
   */
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    boardAt: Vec2 | null;
    empty: boolean;
  } | null>(null);
  const openContextMenu = useCallback(
    (clicked: RightClicked, at: { x: number; y: number }, boardAt?: Vec2) => {
      store.setSelection(selectionForRightClick(store.getState().selection, clicked));
      setContextMenu({ ...at, boardAt: boardAt ?? null, empty: false });
    },
    [store],
  );
  const openBoardMenu = useCallback(
    (at: { x: number; y: number }, boardAt: Vec2) =>
      setContextMenu({ ...at, boardAt, empty: true }),
    [],
  );
  const pasteChoice =
    piecesClipboard === null || contextMenu === null
      ? undefined
      : {
          kind: piecesClipboard.kind,
          count: piecesClipboard.count,
          onChoose: () => pastePieces(contextMenu.boardAt),
        };

  // What was under way on one tab is not the next one's (8.12): reset as the
  // window renders the next, like the store's mirror.
  const [shownTab, setShownTab] = useState(tab);
  if (shownTab !== tab) {
    setShownTab(tab);
    setHoveredPart(null);
    setContextMenu(null);
    setPendingDelete(null);
    setStatus(null);
  }

  // The Menu key and Shift+F10 (8.8). A Parts row answers for itself; from
  // anywhere else — the board, or the tool just chosen — the menu is about the
  // selection, opened where it is on the board. A
  // keyboard's menu comes with no button (-1); a right-click with the mouse
  // somewhere that has no menu of its own opens nothing.
  useEffect(() => {
    const onKeyboardMenu = (event: MouseEvent): void => {
      if (event.button !== -1 || event.defaultPrevented || isTyping(event.target)) return;
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"]')) {
        return;
      }
      if (isEmptySelection(store.getState().selection)) return;
      const at = canvasRef.current?.selectionPoint() ?? null;
      if (at === null) return;
      event.preventDefault();
      // No point on the board was chosen: a paste from it lands as Duplicate places.
      setContextMenu({ ...at, boardAt: null, empty: false });
    };
    window.addEventListener('contextmenu', onKeyboardMenu);
    return () => window.removeEventListener('contextmenu', onKeyboardMenu);
  }, [store]);

  const resolvePendingDelete = (resolution: DeleteResolution): void => {
    if (pendingDelete === null) return;
    store.dispatch(
      pendingDelete.partId === undefined
        ? deleteFeatures(pendingDelete.ids, resolution)
        : deletePart(pendingDelete.partId, resolution),
    );
    store.clearSelection();
    setPendingDelete(null);
  };

  // One list, read by the panel, the count, the property panel and the canvas
  // (X7). Memoised on the project object inside `diagnose`, so asking here and
  // again in the canvas costs one evaluation.
  const diagnostics = diagnose(storeState.document.project);

  // The same list again, folded into counts. One pass, and the panel, the
  // parts tree and the feature rows all read this rather than counting their
  // own way to a different number.
  const badges = badgesOf(diagnostics);
  // And by severity, once, for Print's indicator and the drawer (U.7).
  const counts = countBySeverity(diagnostics);

  // Fit selection frames what the board draws of the selection, on Design: it
  // says why when it cannot (U.4). `evaluate` is memoised on the project.
  const selectionDrawn = useMemo(() => {
    const { project } = storeState.document;
    return (
      drawnBounds(evaluate(project), new Set(selectedFeatureIds(project, storeState.selection))) !==
      null
    );
  }, [storeState.document, storeState.selection]);
  const fitSelectionRefusal =
    view === 'sheets'
      ? t('zoom.onDesignOnly')
      : selectionDrawn
        ? undefined
        : t('zoom.nothingSelected');

  const activeTool = ALL_TOOLS.find((entry) => entry.id === toolId)?.id ?? 'select';
  // What the tool row keeps as the window narrows, in the spec's order (MS.7).
  const [workFit, workBar] = useWorkRowFit(view === 'design' && DRAWING_TOOL_IDS.has(toolId));
  // The tool's hints in the status bar (U.11, MS.5): the active tool's, for what is
  // selected and whether a shape is between its clicks.
  const toolHints = useMemo(
    () =>
      hintsFor({
        tool: activeTool,
        selected: !isEmptySelection(storeState.selection),
        sizable: chipSubject(storeState.document.project, storeState.selection) !== null,
        underway: status?.underway ?? false,
        arcPending: status?.arcPending ?? false,
        crosshair: status?.crosshair ?? null,
      }),
    [
      activeTool,
      storeState.selection,
      storeState.document,
      status?.underway,
      status?.arcPending,
      status?.crosshair,
    ],
  );

  // The pieces the Sheets view's panels show as picked (U.9): the board's selection.
  const sheetsSelected = useMemo(
    () => selectedParts(storeState.document.project, storeState.selection),
    [storeState.document, storeState.selection],
  );

  // An area that failed to draw tries again after the maker's next step (QA2):
  // an Undo, another selection, another tab or view.
  const fileError = bridgeError === null ? tab.file.error : bridgeError.error;
  const statusError =
    storeState.resourceLimit !== null
      ? { of: 'file-error', said: fileErrorText(storeState.resourceLimit, t) }
      : status?.notice !== null && status?.notice !== undefined
        ? { of: 'tool-notice', said: describeProblem(status.notice, t) }
        : fileError !== null
          ? { of: 'file-error', said: fileErrorText(fileError, t) }
          : settingsUnkept && recovery.unwritten === null
            ? { of: 'settings-unkept', said: t('settings.unkept') }
            : null;
  const unwritten = recovery.unwritten === null ? null : unwrittenText(recovery.unwritten, t);
  const retryOn = [tab.id, view, storeState.document, storeState.selection];

  const pieceSampled = (fits: boolean): void => {
    stepFirstPiece(sampled);
    if (fits) saveTabAsTemplate(active);
    else setFirstPieceOpen(true);
  };
  const closeFirstPiece = (): void => stepFirstPiece((at) => ({ ...at, shown: false }));
  const showFirstPiece = (): void => {
    refreshRecent();
    stepFirstPiece(broughtBack);
    setFirstPieceOpen(hasProject);
  };
  const firstPieceView = {
    at: preferences.firstPiece,
    where: firstPiece.where,
    actions: {
      start: (id: string) => void startFromTemplate(id),
      print: () => setPrinting(true),
      measured: () =>
        stepFirstPiece((at) => measured(at, localDay(new Date()), active?.file.path ?? null)),
      guide: () =>
        void getPlatformHost()
          .openGettingStarted()
          .catch(() => undefined),
      sampled: pieceSampled,
      keepPattern: () => saveTabAsTemplate(active),
      openPiece: () => {
        const { path } = preferences.firstPiece;
        if (path === null) return;
        const there = tabs.byPath(path);
        if (there === undefined) openRecent(path);
        else tabs.activate(there.id);
      },
      close: closeFirstPiece,
    },
  };

  return (
    <AppContexts i18n={i18n} report={report.open}>
      {/* Out of reach under the report, a dialog in it too: one dialog at a time
          for the keys and a screen reader, and nothing unmounted. */}
      <div className={hasProject ? 'app' : 'app no-project'} inert={report.dialog !== null}>
        <TabStrip
          tabs={openTabs}
          active={active}
          menu={
            <ProjectMenu
              hasProject={hasProject}
              recent={recent}
              triggerRef={projectMenuRef}
              onMenuOpen={refreshRecent}
              onNew={newProject}
              onNewFromTemplate={showTemplates}
              onOpen={() => void openProject()}
              onImportSvg={() => void importSvg()}
              onSave={() =>
                afterPendingRename(() => (active === null ? undefined : void file.save(active)))
              }
              onSaveAs={() => (active === null ? undefined : void file.save(active, true))}
              onInsertPieces={() => {
                setInsertingPieces(true);
                void listTemplates()
                  .then(setTemplateList)
                  .catch(() => undefined);
              }}
              onSaveAsTemplate={() => saveTabAsTemplate(active)}
              onRename={setRenaming}
              onOpenRecent={openRecent}
              onSettings={openSettings}
              updateAvailable={updates.state === 'available'}
            />
          }
          history={
            hasProject ? (
              <div className="toolbar history" data-testid="history-group">
                {/* Names what it will undo. Disabled needs no reason beyond its own
              label: there is nothing to undo. */}
                <Tooltip
                  text={
                    storeState.undoLabel === null || status?.underway === true
                      ? null
                      : t('work.undoTooltip', { action: historyText(storeState.undoLabel, t) })
                  }
                  keys="undo"
                >
                  <button
                    type="button"
                    className="tool quiet icon-only"
                    data-testid="undo"
                    aria-label={t('work.undo')}
                    disabled={!storeState.canUndo && status?.underway !== true}
                    onClick={undo}
                  >
                    <Icon of="undo" />
                  </button>
                </Tooltip>
                <Tooltip
                  text={
                    storeState.redoLabel === null
                      ? null
                      : t('work.redoTooltip', { action: historyText(storeState.redoLabel, t) })
                  }
                  keys="redo"
                >
                  <button
                    type="button"
                    className="tool quiet icon-only"
                    data-testid="redo"
                    aria-label={t('work.redo')}
                    disabled={!storeState.canRedo}
                    onClick={() => store.redo()}
                  >
                    <Icon of="redo" />
                  </button>
                </Tooltip>
              </div>
            ) : null
          }
          add={
            <NewTabMenu
              recent={recent}
              onMenuOpen={refreshRecent}
              onNew={newProject}
              onNewFromTemplate={showTemplates}
              onOpen={() => void openProject()}
              onOpenRecent={openRecent}
            />
          }
          nudged={tabs.nudged}
          renaming={renaming !== null}
          onRenamed={renamed}
          onActivate={(id) => tabs.activate(id)}
          onClose={(id) => void closeTab(id)}
          onTabMenu={(id, at) => setTabMenuAt({ id, ...at })}
          onMove={(id, index) => tabs.move(id, index)}
        />
        {/* Not before the start has opened the last session's tabs: the start
            screen would show for a moment before them. */}
        {active === null ? (
          !started ? null : (
            <>
              <StartScreen
                recent={recentKnown ? recent : null}
                readRecent={readRecent}
                templates={startChoices}
                onRefresh={refreshStart}
                error={startError === null ? null : fileErrorText(startError, t)}
                onNew={newProject}
                onUseTemplate={(id) => void startFromTemplate(id)}
                lead={preferences.firstPiece.shown && <FirstPieceCard {...firstPieceView} wide />}
                onNewFromTemplate={showTemplates}
                onOpen={() => void openProject()}
                onOpenRecent={openRecent}
                onPin={(path, pinned) =>
                  void getPlatformHost()
                    .pinRecent(path, pinned)
                    .then(refreshRecent)
                    .catch(() => undefined)
                }
                onRemove={(path) =>
                  void getPlatformHost()
                    .removeRecent(path)
                    .then(refreshRecent)
                    .catch(() => undefined)
                }
              />
              <footer className="app-status" data-testid="status-bar">
                <span className="status-left">
                  {/* One item, so the row's gap does not part the "v" from the number. */}
                  <span>
                    v<span data-testid="app-version">{version ?? '…'}</span>
                  </span>
                </span>
                <HelpButton
                  onFirstPiece={showFirstPiece}
                  onShortcuts={showShortcuts}
                  onAbout={() => setAboutOpen(true)}
                  onReport={report.open}
                />
              </footer>
            </>
          )
        ) : (
          <>
            <ProjectBar
              project={storeState.document.project}
              selection={storeState.selection}
              store={store}
              dirty={dirty}
              saved={tab.file.path !== null}
              written={file.written}
              room={room}
              view={view}
              onView={showView}
              counts={counts}
              settled={!store.inTransaction}
              onShowProblems={showProblems}
              onExport={exportPdf}
              onExportSvg={() => setExporting('svg')}
              onExportDxf={() => setExporting('dxf')}
              onPrint={() => setPrinting(true)}
            />

            <div
              className={[
                'workspace',
                layout.railNames ? '' : 'rail-collapsed',
                view === 'sheets' ? 'no-rail' : '',
                room === 'wide' ? '' : 'narrow',
                `parts-${layout.parts}`,
                `properties-${layout.properties}`,
                open === null ? '' : `${open}-open`,
              ]
                .filter((name) => name !== '')
                .join(' ')}
              // The room the frame is laid out for. It follows the window a frame
              // late — media queries are evaluated as the window next renders — so
              // a test waits for it after resizing before it presses anything.
              data-room={room}
            >
              {view === 'design' && (
                <ToolPalette
                  activeId={toolId}
                  onSelect={chooseTool}
                  collapsed={!layout.railNames}
                  onToggleCollapsed={focus ? undefined : toggleRail}
                />
              )}
              {layout.parts === 'strip' && (
                <PartsStrip
                  view={view}
                  project={storeState.document.project}
                  selected={storeState.selection.features}
                  selectedParts={storeState.selection.parts}
                  onSelectPart={(partId) => store.selectParts([partId])}
                  toggle={
                    <PanelToggle
                      panel="parts"
                      view={view}
                      shown={open === 'parts'}
                      onToggle={(press) => togglePanel('parts', press, true)}
                    />
                  }
                />
              )}
              {/* A panel's place in the DOM, docked or not (F.2): no panel is ever
              removed. Esc pressed inside it, open over the board, closes it. */}
              <div className="panel-slot" onKeyDown={overlayKeys('parts')}>
                <AreaBoundary area="panel" testArea="parts" retryOn={retryOn}>
                  {view === 'sheets' ? (
                    <SheetsParts
                      store={store}
                      project={storeState.document.project}
                      printStatus={printStatusFor(storeState.document.project)}
                      selected={sheetsSelected}
                      hoveredPart={hoveredPart}
                      onHoverPart={setHoveredPart}
                      toggle={
                        <PanelToggle
                          panel="parts"
                          view={view}
                          shown
                          onToggle={(press) => togglePanel('parts', press, true)}
                        />
                      }
                    />
                  ) : (
                    <PartsList
                      // Made again for each tab, from the folds that tab keeps (PERF-016).
                      key={tab.id}
                      store={store}
                      project={storeState.document.project}
                      folds={tab.folds}
                      selected={storeState.selection.features}
                      selectedParts={storeState.selection.parts}
                      hoveredRow={boardHoverRow}
                      editing={
                        toolId === 'points'
                          ? (pointsUnderEdit(storeState.document.project, storeState.selection)
                              ?.id ?? null)
                          : null
                      }
                      badges={badges}
                      printStatus={printStatusFor(storeState.document.project)}
                      onRemovePart={requestDeletePart}
                      onDuplicatePart={requestDuplicatePart}
                      onContextMenu={openContextMenu}
                      toggle={
                        <PanelToggle
                          panel="parts"
                          view={view}
                          shown
                          onToggle={(press) => togglePanel('parts', press, true)}
                        />
                      }
                    />
                  )}
                </AreaBoundary>
              </div>
              {/* The work bar (F.8): the active tool's options, and the way to every key
              (MS.5), from where Parts ends — over what they act on, and after Parts
              in the order of the keys, as it stands. The project and its output are
              the bar above's; nothing here is about files. */}
              <div
                ref={workBar}
                className="work-bar"
                data-testid="work-bar"
                role="region"
                aria-label={t('work.region')}
              >
                {view === 'design' ? (
                  <ToolOptions
                    toolId={toolId}
                    drawAs={drawAs}
                    onDrawAs={setDrawAs}
                    hardware={hardware}
                    onHardware={setHardware}
                    myHardware={{
                      items: preferences.hardware,
                      chosenId: preferences.lastHardwareId,
                      onChoose: (lastHardwareId) => changePreferences({ lastHardwareId }),
                      onItems: (next) => changePreferences({ hardware: next }),
                    }}
                    points={pointOptions}
                    onPoints={setPointOptions}
                    fit={workFit}
                  />
                ) : (
                  /* The plan in words, for a screen reader: the sheet count, what is taped and
                    what is left off now sit in Parts and Properties. */
                  <>
                    <DesignNote />
                    <SheetsSummary project={storeState.document.project} />
                  </>
                )}
                <OptionHints hints={ALL_KEYS} testId="all-keys" shown={workFit.allKeys} />
              </div>
              {/* The drawing is what the window is for: its main landmark. A press
              on it closes a panel open over it. */}
              <main
                className="canvas-column"
                aria-label={t('app.drawing')}
                onPointerDown={open === null ? undefined : () => closeOverlay('pointer')}
              >
                <AreaBoundary area="board" testArea="board" retryOn={retryOn}>
                  <CanvasHost
                    // Made again for each tab: its tools and gestures are that
                    // project's, and its cameras the tab's (8.12).
                    key={tab.id}
                    seam={shownSeam}
                    onEditSeam={(seam) => {
                      seamWorkflow.open(seam, true);
                      showSeamProperties();
                    }}
                    cameras={tab.cameras}
                    ref={canvasRef}
                    store={store}
                    view={view}
                    hoveredPart={hoveredPart}
                    onHoverPart={setHoveredPart}
                    hoverRow={boardHoverRow}
                    toolId={toolId}
                    nextId={nextId}
                    onToolChange={chooseTool}
                    onStatus={handleStatus}
                    cursor={cursor}
                    move={move}
                    panelOver={open}
                    selectionBar={selectionBarOn ? tools : null}
                    drawAs={drawAs}
                    makerDefaults={makerDefaults}
                    smartGuides={preferences.smartGuides}
                    hardware={hardwareToPlace}
                    pointOptions={pointOptions}
                    requestDelete={requestDelete}
                    requestDeletePart={requestDeletePart}
                    onContextMenu={openContextMenu}
                    onBoardContextMenu={openBoardMenu}
                    onCopyPieces={copyPieces}
                    onPastePieces={pastePieces}
                    onDuplicatePiece={duplicateSelected}
                  >
                    {/* The legend explains the board's marks; the sheets are ink. */}
                    {view === 'design' && (
                      <CanvasLegend
                        project={storeState.document.project}
                        open={legendOpen}
                        onToggle={toggleLegend}
                      />
                    )}
                    {status !== null && (
                      <ZoomControl
                        percent={status.zoomPercent}
                        run={runZoom}
                        zoomTo={zoomTo}
                        fitSelectionRefusal={fitSelectionRefusal}
                      />
                    )}
                    {tab.file.outside !== undefined && tab.file.path !== null && (
                      <OutsideChangeBar
                        change={tab.file.outside}
                        file={fileName(tab.file.path)}
                        onReload={() => void reloadTab(tab)}
                        onSave={() => void file.save(tab)}
                        onKeep={() => tabs.update(tab.id, outsideAnswered)}
                      />
                    )}
                    {firstPiece.line !== null && tab.file.outside === undefined && (
                      <FirstPieceLine
                        line={firstPiece.line}
                        name={shownName}
                        onSampled={pieceSampled}
                        onLater={() => stepFirstPiece((at) => postponed(at, localDay(new Date())))}
                        onClose={closeFirstPiece}
                      />
                    )}
                  </CanvasHost>
                </AreaBoundary>
                <AreaBoundary area="panel" testArea="problems" retryOn={retryOn}>
                  <ProblemsPanel
                    project={storeState.document.project}
                    diagnostics={diagnostics}
                    counts={counts}
                    onGoTo={goToDiagnostic}
                    current={currentProblem}
                    onNavigate={navigateProblems}
                    open={problemsOpen}
                    onToggle={() => setProblemsOpen((open) => !open)}
                  />
                </AreaBoundary>
              </main>
              <div className="panel-slot" onKeyDown={overlayKeys('properties')}>
                <AreaBoundary area="panel" testArea="properties" retryOn={retryOn}>
                  {view === 'sheets' ? (
                    <SheetsProperties
                      store={store}
                      project={storeState.document.project}
                      selected={sheetsSelected}
                      toggle={
                        <PanelToggle
                          panel="properties"
                          shown
                          onToggle={(press) => togglePanel('properties', press, true)}
                        />
                      }
                    />
                  ) : (
                    <PropertyPanel
                      seamPanel={
                        <SeamPanel
                          store={store}
                          project={storeState.document.project}
                          selected={storeState.selection.features}
                          workflow={seamWorkflow}
                          draft={seamDraft}
                          onHighlight={setHighlightedSeam}
                        />
                      }
                      sewing={seamDraft !== null}
                      onSew={sewingIds.length > 0 ? startSewing : null}
                      store={store}
                      project={storeState.document.project}
                      name={shownName}
                      selected={storeState.selection.features}
                      selectedParts={storeState.selection.parts}
                      diagnostics={diagnostics}
                      nextId={nextId}
                      requestDelete={requestDelete}
                      requestDeletePart={requestDeletePart}
                      tools={tools}
                      onTools={changePreferences}
                      guidesMode={toolId === 'guide'}
                      drawingPiece={
                        DRAWING_TOOL_IDS.has(toolId) &&
                        (drawAs === 'outline' || drawAs === 'stitch-allowance')
                      }
                      sizing={status?.sizing ?? null}
                      toggle={
                        <PanelToggle
                          panel="properties"
                          shown
                          onToggle={(press) => togglePanel('properties', press, true)}
                        />
                      }
                    />
                  )}
                </AreaBoundary>
              </div>
              {layout.properties === 'strip' && (
                <PropertiesStrip
                  project={storeState.document.project}
                  selected={storeState.selection.features}
                  selectedParts={storeState.selection.parts}
                  onOpen={(press) => togglePanel('properties', press)}
                  toggle={
                    <PanelToggle
                      panel="properties"
                      shown={open === 'properties'}
                      onToggle={(press) => togglePanel('properties', press, true)}
                    />
                  }
                />
              )}
            </div>

            <footer className="app-status" data-testid="status-bar">
              {/* Always all three (R-04): whatever shape a panel is in, its chip
              reaches it, so nothing is ever out of reach. */}
              <span className="status-panels" role="group" aria-label={t('status.panels')}>
                <PanelChip
                  testId="toggle-parts"
                  icon={CHIP_ICON.parts}
                  label={t(view === 'sheets' ? 'view.sheets' : 'status.parts')}
                  command="toggleParts"
                  pressed={layout.parts === 'docked' || open === 'parts'}
                  hiding={layout.parts !== 'docked' && open !== 'parts'}
                  onPress={(press) => togglePanel('parts', press)}
                />
                <PanelChip
                  testId="toggle-focus"
                  icon={CHIP_ICON.focus}
                  label={t('status.focus')}
                  command="focusMode"
                  pressed={focus}
                  hiding={focus}
                  onPress={() => setFocus((on) => !on)}
                />
                <PanelChip
                  testId="toggle-properties"
                  icon={CHIP_ICON.properties}
                  label={t('status.properties')}
                  command="toggleProperties"
                  pressed={layout.properties === 'docked' || open === 'properties'}
                  hiding={layout.properties !== 'docked' && open !== 'properties'}
                  onPress={(press) => togglePanel('properties', press)}
                />
              </span>

              <span className="status-left">
                {statusError !== null && (
                  // One line of the bar: the whole of it under the pointer (QA-8).
                  <span
                    className="status-error"
                    data-testid={statusError.of}
                    role="alert"
                    title={statusError.said}
                  >
                    {statusError.said}
                  </span>
                )}
                {/* Beside whatever else went wrong, never under it: until it is over
                    nothing unsaved is protected. Kept there, it is spoken once (Q55). */}
                {unwritten !== null && (
                  <span
                    className="status-error"
                    data-testid="recovery-unwritten"
                    role="alert"
                    title={unwritten}
                  >
                    {unwritten}
                  </span>
                )}
                {tab.file.error === null && storeState.resourceLimit === null && (
                  <WrittenNote written={file.written} />
                )}
              </span>

              {/* What the active tool does with a click, a drag and a key, true for that
              tool and no other (F.1), and for the state it is in (U.11). The lowest
              ranked give way as the bar narrows, whole. */}
              {view === 'design' ? (
                <OptionHints hints={toolHints} testId="tool-how-to" />
              ) : (
                <OptionHints hints={SHEETS_HINTS} testId="sheets-hint" />
              )}
              <MoveStatus move={move} t={t} />
              <span className="status-right" data-testid="cursor-readout">
                {view === 'sheets' ? (
                  status?.sheet === null || status?.sheet === undefined ? (
                    '—'
                  ) : (
                    t('status.sheetOf', status.sheet)
                  )
                ) : (
                  <CursorReadout cursor={cursor} />
                )}
              </span>
              {preferences.firstPiece.shown && (
                <FirstPieceChip
                  {...firstPieceView}
                  open={firstPieceOpen}
                  onOpen={setFirstPieceOpen}
                />
              )}
              <HelpButton
                onFirstPiece={showFirstPiece}
                onShortcuts={showShortcuts}
                onAbout={() => setAboutOpen(true)}
                onReport={report.open}
              />
            </footer>
          </>
        )}

        {/* A menu about nothing is not shown. */}
        {contextMenu !== null &&
          (contextMenu.empty
            ? pasteChoice !== undefined
            : !isEmptySelection(storeState.selection)) && (
            <AreaBoundary
              area="dialog"
              testArea="context-menu"
              retryOn={[]}
              onClose={() => setContextMenu(null)}
            >
              <ContextMenu
                key={`${String(contextMenu.x)},${String(contextMenu.y)}`}
                at={contextMenu}
                label={t('contextMenu.label')}
                testId="context-menu"
                entries={
                  contextMenu.empty
                    ? boardMenu(i18n, pasteChoice)
                    : selectionMenu(i18n, storeState.document.project, storeState.selection, {
                        dispatch: (command) => store.dispatch(command),
                        sewTogether: startSewing,
                        duplicatePieces: duplicateSelected,
                        copyPieces,
                        saveAsTemplate: savePiecesAsTemplate,
                        paste: pasteChoice,
                        deleteFeatures: requestDelete,
                        deletePart: requestDeletePart,
                      })
                }
                onClose={() => setContextMenu(null)}
              />
            </AreaBoundary>
          )}

        {/* A text field's own (U.20): Cut, Copy, Paste and Select all. */}
        <TextFieldMenu />

        {shortcutSheet && (
          <AreaBoundary
            area="dialog"
            testArea="shortcuts"
            retryOn={[]}
            onClose={() => setShortcutSheet(false)}
          >
            <ShortcutSheet onChange={changeShortcut} onClose={() => setShortcutSheet(false)} />
          </AreaBoundary>
        )}

        {settings !== null && (
          <AreaBoundary area="dialog" testArea="settings" retryOn={[]} onClose={closeSettings}>
            <SettingsDialog
              section={settings}
              onSection={showSection}
              shortcut={settingsShortcut}
              preferences={preferences}
              onPreferences={changePreferences}
              systemLanguages={systemLanguages}
              recentCount={recent.length}
              onClearRecent={() =>
                void getPlatformHost()
                  .clearRecent()
                  .then(refreshRecent)
                  .catch(() => undefined)
              }
              onClose={closeSettings}
              nextId={nextId}
              updates={updates}
              onCheckUpdates={checkUpdates}
            />
          </AreaBoundary>
        )}

        {aboutOpen && (
          <AreaBoundary
            area="dialog"
            testArea="about"
            retryOn={[]}
            onClose={() => setAboutOpen(false)}
          >
            <AboutDialog version={version} updates={updates} onClose={() => setAboutOpen(false)} />
          </AreaBoundary>
        )}

        {templateList !== null && (
          <AreaBoundary
            area="dialog"
            testArea="templates"
            retryOn={[]}
            onClose={() => setTemplateList(null)}
          >
            <TemplateDialog
              templates={templateList}
              sort={preferences.templateSort}
              show={preferences.templateShow}
              onOrder={(templateSort, templateShow) =>
                changePreferences({ templateSort, templateShow })
              }
              pinnedFolded={preferences.templatePinnedFolded}
              onFoldPinned={(templatePinnedFolded) => changePreferences({ templatePinnedFolded })}
              actions={templateActions}
              insert={insertingPieces ? insertFromTemplate : undefined}
              onClose={() => setTemplateList(null)}
            />
          </AreaBoundary>
        )}

        {savingTemplate !== null && (
          <AreaBoundary
            area="dialog"
            testArea="save-template"
            retryOn={[]}
            onClose={() => setSavingTemplate(null)}
          >
            <SaveTemplateDialog
              initialName={savingTemplate.name}
              onSave={async (name, replace) => {
                const { project, copied } = savingTemplate;
                const outcome = await file
                  .saveAsTemplate(project, name, replace)
                  .then(async (saved) => {
                    // Pieces are tagged so, beside what the maker said of it before (9.7).
                    if (saved.kind === 'saved' && copied !== undefined) {
                      const host = getPlatformHost();
                      const id = `mine:${saved.name}`;
                      const was = (await host.listTemplates()).find((entry) => entry.id === id);
                      await host.describeTemplate(id, was?.description ?? '', [
                        ...(was?.tags ?? []),
                        PIECE_TAG,
                      ]);
                    }
                    return saved;
                  })
                  .then(async (saved) => {
                    // The first piece is kept (9.42): pinned, so the next project starts from it.
                    if (saved.kind === 'saved' && copied === undefined) {
                      const at = preferences.firstPiece;
                      const last = kept(at) !== at;
                      stepFirstPiece(kept);
                      if (last)
                        await getPlatformHost()
                          .pinTemplate(`mine:${saved.name}`, true)
                          .catch(() => undefined);
                    }
                    return saved;
                  })
                  .catch((error: unknown) => ({ kind: 'failed' as const, error }));
                if (outcome.kind === 'failed') {
                  return { said: fileErrorText(outcome.error, t), taken: false };
                }
                if (outcome.kind === 'saved') {
                  setSavingTemplate(null);
                  const said = copied === undefined ? null : copyNotice(copied, i18n, 'duplicate');
                  if (said !== null) setNotice({ title: t('templates.savedTitle'), text: said });
                  return null;
                }
                if (outcome.kind === 'exists') {
                  return { said: t('templates.exists', { name: outcome.name }), taken: true };
                }
                return { said: t('templates.invalid', { name: name.trim() }), taken: false };
              }}
              onClose={() => setSavingTemplate(null)}
            />
          </AreaBoundary>
        )}

        {/* Not a dialog: nothing to answer, and the parser holds the window, so
            no key or ✕ could be heard until it is done (U.27). */}
        {svgReading !== null && (
          <div className="busy-backdrop">
            <p className="busy-notice" role="status" data-testid="svg-import-reading">
              {t('svgImport.reading', { name: svgReading })}
            </p>
          </div>
        )}

        {svgImport !== null && (
          <AreaBoundary
            area="dialog"
            testArea="svg-import"
            retryOn={[]}
            onClose={() => setSvgImport(null)}
          >
            <SvgImportDialog
              tree={svgImport.tree}
              name={svgImport.name}
              canImportIntoOpen={hasProject}
              onCancel={() => setSvgImport(null)}
              onImport={importPiecesInto}
            />
          </AreaBoundary>
        )}

        {opened.length > 0 && (
          <AreaBoundary area="dialog" testArea="opened-notice" retryOn={[]} onClose={closeOpened}>
            <MessageDialog
              title={t('file.thicknessTitle')}
              testId="opened-notice"
              onClose={closeOpened}
            >
              {opened.map((said, i) => (
                <p key={i}>{said}</p>
              ))}
            </MessageDialog>
          </AreaBoundary>
        )}

        {notice !== null && (
          <AreaBoundary
            area="dialog"
            testArea="file-notice"
            retryOn={[]}
            onClose={() => setNotice(null)}
          >
            <MessageDialog
              title={notice.title}
              testId="file-notice"
              onClose={() => setNotice(null)}
            >
              <p>{notice.text}</p>
            </MessageDialog>
          </AreaBoundary>
        )}

        {tabMenuAt !== null && menuTab !== undefined && (
          <AreaBoundary
            area="dialog"
            testArea="tab-menu"
            retryOn={[]}
            onClose={() => setTabMenuAt(null)}
          >
            <TabContextMenu
              key={`${tabMenuAt.id}:${String(tabMenuAt.x)},${String(tabMenuAt.y)}`}
              tab={menuTab}
              at={tabMenuAt}
              othersOpen={openTabs.length > 1}
              actions={{
                rename: (how) => {
                  tabs.activate(menuTab.id);
                  setRenaming(how ?? 'pointer');
                },
                save: () => void file.save(menuTab),
                saveAs: () => void file.save(menuTab, true),
                saveAsTemplate: () => saveTabAsTemplate(menuTab),
                reload: () => void reloadTab(menuTab),
                duplicate: () => file.duplicate(menuTab),
                showInFolder: () => {
                  if (menuTab.file.path !== null) {
                    void getPlatformHost()
                      .showInFolder(menuTab.file.path)
                      .catch(() => undefined);
                  }
                },
                copyPath: () => {
                  if (menuTab.file.path !== null) {
                    void navigator.clipboard.writeText(menuTab.file.path).catch(() => undefined);
                  }
                },
                trash: () => setTrashing(menuTab),
                close: () => void closeTab(menuTab.id),
                closeOthers: () =>
                  void (async () => {
                    for (const other of tabs.tabs.filter((each) => each !== menuTab)) {
                      // Each asks about its own unsaved work; Cancel keeps it and goes on.
                      await closeTab(other.id);
                    }
                  })(),
              }}
              onClose={() => setTabMenuAt(null)}
            />
          </AreaBoundary>
        )}

        {trashing !== null && trashing.file.path !== null && (
          <AreaBoundary
            area="dialog"
            testArea="trash"
            retryOn={[]}
            onClose={() => setTrashing(null)}
          >
            <MessageDialog
              title={t('tabMenu.trashTitle', { name: tabName(trashing, t) })}
              testId="trash-dialog"
              onClose={() => setTrashing(null)}
              confirm={{
                label: t('tabMenu.trashConfirm'),
                danger: true,
                onConfirm: () => {
                  const doomed = trashing;
                  const path = doomed.file.path;
                  setTrashing(null);
                  if (path === null) return;
                  void getPlatformHost()
                    .trashProjectFile(path)
                    // Its file is gone: the tab goes without a question.
                    .then(() => tabs.close(doomed.id))
                    .catch((error: unknown) =>
                      setNotice({
                        title: t('tabMenu.trashFailedTitle', { name: tabName(doomed, t) }),
                        text: t('tabMenu.trashFailed', { reason: fileErrorText(error, t) }),
                      }),
                    );
                },
              }}
            >
              <p>
                {t(isDirty(trashing) ? 'tabMenu.trashBodyUnsaved' : 'tabMenu.trashBody', {
                  file: trashing.file.path,
                })}
              </p>
            </MessageDialog>
          </AreaBoundary>
        )}

        {printing && (
          <AreaBoundary
            area="dialog"
            testArea="print-preview"
            retryOn={[]}
            onClose={() => setPrinting(false)}
          >
            <PrintPreview
              project={storeState.document.project}
              store={store}
              appVersion={version ?? '0.0.0'}
              diagnostics={diagnostics}
              // A problem chosen there is gone to, as from the drawer.
              onGoTo={(diagnostic) => {
                setPrinting(false);
                goToDiagnostic(diagnostic);
              }}
              lastPrinter={preferences.lastPrinter}
              onPrinted={(printer) => {
                if (printer !== preferences.lastPrinter)
                  changePreferences({ lastPrinter: printer });
              }}
              // Where the app cannot print itself: the bytes previewed are the
              // bytes saved, and the export's own notice follows.
              onSavePdf={(bytes) => {
                setPrinting(false);
                void file.savePdfShown(bytes).then(setExportNotice);
              }}
              onClose={() => setPrinting(false)}
            />
          </AreaBoundary>
        )}

        {exporting !== null && (
          <AreaBoundary
            area="dialog"
            testArea="export"
            retryOn={[]}
            onClose={() => setExporting(null)}
          >
            <ExportDialog
              project={storeState.document.project}
              store={store}
              initialFormat={exporting}
              roles={exportRoles}
              onRoles={(roles) => changePreferences({ exportRoles: roles })}
              onExport={(format, signal, onWriting) =>
                format === 'pdf'
                  ? file.exportPdfFile(signal, onWriting)
                  : file.exportDrawingFile(format, exportRoles, onWriting)
              }
              onWritten={(report) => {
                setExporting(null);
                setExportNotice(report);
              }}
              onCancel={() => setExporting(null)}
            />
          </AreaBoundary>
        )}

        {exportNotice !== null && (
          <AreaBoundary
            area="dialog"
            testArea="export-notice"
            retryOn={[]}
            onClose={() => setExportNotice(null)}
          >
            <ExportNotice report={exportNotice} onClose={() => setExportNotice(null)} />
          </AreaBoundary>
        )}

        {recovery.offer !== null && (
          <AreaBoundary
            area="dialog"
            testArea="recovery"
            retryOn={[]}
            onClose={() => void recovery.decline()}
          >
            <RecoveryDialog
              projectName={recovery.offer.project?.name ?? null}
              savedAt={recovery.offer.savedAt}
              error={recovery.error === null ? null : fileErrorText(recovery.error, t)}
              onRecover={() => void recovery.recover()}
              onDecline={() => void recovery.decline()}
            />
          </AreaBoundary>
        )}

        {/* After what a crash left is answered for: a question comes first. */}
        {leftOut.length > 0 && recovery.offer === null && (
          <AreaBoundary area="dialog" testArea="left-out" retryOn={[]} onClose={closeLeftOut}>
            <LeftOutDialog left={leftOut} onClose={closeLeftOut} />
          </AreaBoundary>
        )}

        {/* After what is about unsaved work, one thing to read at a time. */}
        {notOpen.length > 0 && recovery.offer === null && leftOut.length === 0 && (
          <AreaBoundary area="dialog" testArea="unopened" retryOn={[]} onClose={closeUnopened}>
            <UnopenedDialog files={notOpen} onClose={closeUnopened} />
          </AreaBoundary>
        )}

        {gone !== null && (
          <AreaBoundary
            area="dialog"
            testArea="recent-gone"
            retryOn={[]}
            onClose={() => setGone(null)}
          >
            <GoneDialog
              gone={gone}
              onClose={() => {
                setGone(null);
                refreshRecent();
              }}
            />
          </AreaBoundary>
        )}

        {pendingAll !== null && (
          <AreaBoundary
            area="dialog"
            testArea="unsaved-projects"
            retryOn={[]}
            onClose={() => {
              setPendingAll(null);
              pendingAll.resolve(false);
            }}
          >
            <UnsavedProjectsDialog
              names={pendingAll.tabs.map((each) => tabName(each, t))}
              onSaveAll={() => {
                const unsaved = pendingAll.tabs;
                setPendingAll(null);
                void saveAllThenClose(unsaved).then((saved) => pendingAll.resolve(saved));
              }}
              onDiscard={() => {
                setPendingAll(null);
                pendingAll.resolve(true);
              }}
              onCancel={() => {
                setPendingAll(null);
                pendingAll.resolve(false);
              }}
            />
          </AreaBoundary>
        )}

        {pendingOver !== null && (
          <AreaBoundary
            area="dialog"
            testArea="overwrite"
            retryOn={[]}
            onClose={() => pendingOver.resolve('cancel')}
          >
            <OverwriteDialog file={pendingOver.file} onAnswer={pendingOver.resolve} />
          </AreaBoundary>
        )}

        {/* Its *Save* can ask about the file itself: one question at a time. */}
        {pendingDiscard !== null && pendingOver === null && (
          <AreaBoundary
            area="dialog"
            testArea="unsaved-changes"
            retryOn={[]}
            onClose={() => pendingDiscard.resolve(false)}
          >
            <UnsavedChangesDialog
              projectName={tabName(pendingDiscard.tab, t)}
              action={pendingDiscard.action}
              // Saving an untitled project asks where; backing out of that asks
              // nothing further and changes nothing.
              onSave={() =>
                void file.save(pendingDiscard.tab).then((saved) => pendingDiscard.resolve(saved))
              }
              onDiscard={() => pendingDiscard.resolve(true)}
              onCancel={() => pendingDiscard.resolve(false)}
            />
          </AreaBoundary>
        )}

        {pendingDelete !== null && (
          <AreaBoundary
            area="dialog"
            testArea="delete"
            retryOn={[]}
            onClose={() => setPendingDelete(null)}
          >
            <DeleteDialog
              what={describeDelete(storeState.document.project, pendingDelete, t)}
              plan={planDelete(storeState.document.project, pendingDelete.ids)}
              onResolve={resolvePendingDelete}
              onCancel={() => setPendingDelete(null)}
            />
          </AreaBoundary>
        )}
      </div>
      {report.dialog}
    </AppContexts>
  );
}

/** The keys to the board of the project in front, once a dialog that told something has gone. */
function focusBoardSoon(): void {
  requestAnimationFrame(() => {
    if (document.querySelector('[aria-modal="true"]') !== null) return;
    document.querySelector<HTMLElement>('[data-testid="editor-canvas"]')?.focus();
  });
}

/**
 * Where a tab's board is looking (8.12), for the next start: its centre in
 * millimetres and its zoom. A tab never shown keeps what it was restored to.
 */
/** Where the pointer is on the board, as the status bar says it: the one thing a move renders. */
function CursorReadout({ cursor }: { cursor: PointerValue<Vec2 | null> }) {
  const at = usePointerValue(cursor);
  const { length } = useI18n();
  return at === null ? '— , —' : `${length(bare(reading(at.x)))} , ${length(reading(at.y))}`;
}

/** How far the move under way has gone (3.17), beside the cursor's place; nothing between moves. */
function MoveStatus({ move, t }: { move: PointerValue<MoveReadout | null>; t: Translate }) {
  const readout = usePointerValue(move);
  if (readout === null) return null;
  return (
    <span className="status-move" data-testid="move-readout">
      {deltaWords(readout, t)}
    </span>
  );
}

function cameraOf(tab: ProjectTab): TabCamera | null {
  const { design, fitted, restore } = tab.cameras;
  if (!fitted) return restore;
  return { x: design.centreMm.x, y: design.centreMm.y, percent: zoomPercent(design.toView()) };
}

/** The window's keys that need no project: the ways in, and the app's own (8.12). */
const WITHOUT_PROJECT: ReadonlySet<CommandId> = new Set<CommandId>([
  'newProject',
  'openProject',
  'settings',
  'keyboardShortcuts',
  'help',
  'reopenTab',
]);

interface PendingDelete {
  readonly ids: readonly string[];
  /** Present when the whole part is being deleted, not only its features. */
  readonly partId?: string;
}

/** "Outline", "3 features" or the part's name, for the dialog's question. */
function describeDelete(project: Project, pending: PendingDelete, t: Translate): string {
  if (pending.partId !== undefined) {
    return (
      project.parts.find((part) => part.id === pending.partId)?.name ?? t('deleteDialog.thisPart')
    );
  }
  const named = project.parts
    .flatMap((part) => part.features)
    .filter((f) => pending.ids.includes(f.id));
  return named.length === 1 ? named[0]!.name : t('deleteDialog.features', { count: named.length });
}

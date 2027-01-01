import { approxEq } from '@leathercad/core';
import type { TabCamera } from '@leathercad/platform';
import {
  addGuide,
  drawnBounds,
  selectedFeatureIds,
  type DocumentStore,
} from '@leathercad/document';
import { evaluate, sameProblem, type Seam, type Problem } from '@leathercad/domain';
import { layoutSheets, pieceAt, sheetsLayers } from '@leathercad/export';
import { RectOps, type Rect, type Vec2 } from '@leathercad/geometry';
import { FONT_FAMILY } from '@leathercad/typography';
import {
  ToolManager,
  createArcTool,
  createCircleTool,
  createHardwareTool,
  createLineTool,
  createPolylineTool,
  createRectangleTool,
  DEFAULT_EDIT_POINTS,
  createEditPointsTool,
  createRotateTool,
  createMeasureTool,
  createScaleTool,
  createSelectTool,
  createGuideTool,
  createTextTool,
  pickAt,
  type CrosshairUse,
  type DrawMode,
  type EditPointsOptions,
  type HardwareOptions,
  type MakerDefaults,
  type MoveReadout,
  type PointerInput,
  type SizeDraft,
  type Viewport,
} from '@leathercad/editor';
import {
  CANVAS,
  DEFAULT_RULER_STYLE,
  GROUND,
  MOTION_TIMING,
  SHEET,
  clearCanvas,
  renderDisplayList,
  cornerNumbers,
  edgeLight,
  seamOverlay,
  renderGrid,
  guideDisplayList,
  renderRulers,
  zoomPercent,
  type CssBox,
} from '@leathercad/render';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import { selectedParts } from './sheetContents.js';
import { useI18n } from './i18n.js';
import { describeProblem } from './problemText.js';
import { announceCrosshair } from './crosshairWords.js';
import { announceMove, clearanceWords, deltaWords, gapWords, overhangWords } from './moveWords.js';
import type { RightClicked } from './contextMenu.js';
import { designContent } from './designContent.js';
import { CanvasFrames } from './canvasFrames.js';
import { observePixelRatio, pixelRatio, resizeBackingStore } from './canvasDensity.js';
import { sheetPlanFor, sheetsPagesFor } from './sheets.js';
import { featureKey, partKey } from './partsTree.js';
import { IS_MAC, useKeyLabel } from './keyCaps.js';
import {
  commandFor,
  keyForTools,
  keysOf,
  matches,
  meaningsForTools,
  meaningsOnBoard,
  typesSize,
} from './keymap.js';
import { pressesControl, typesInto } from './shortcuts.js';
import { ValueChips, type DrawnChips, type ValueChipsHandle } from './ValueChips.js';
import { SelectionBar, type SelectionBarHandle } from './SelectionBar.js';
import type { MakerTools } from './irons.js';
import { cornerFocus } from './cornerFocus.js';
import { edgeFocus } from './edgeFocus.js';
import { PointerValue, usePointerValue } from './pointerValue.js';
import { guideFromRuler, guideLandsOnBoard } from './rulerDrag.js';

/**
 * The canvas's viewport, as much of it as anything outside may touch.
 *
 * The viewport lives in here and nothing else may move it: no panel reaches for
 * a transform, and there is no second idea of where the view is. What a caller
 * has is a millimetre rectangle and a request to show it — which is the whole
 * vocabulary zoom-to-problem needs.
 *
 * This is **navigation**, not a command moving the view. The maker clicked a
 * problem and asked to be taken to it. Whether creating a part should move the
 * view is a different question, still deferred.
 */
/** Margin left around anything the view is asked to frame, in CSS pixels. */
const FIT_PADDING_PX = 60;

/** How far a press may wander, in CSS pixels, and still be a click on the Sheets view. */
const CLICK_SLOP_PX = 4;

/**
 * The two views of one pattern (7.4c): **Design**, the maker's board, and
 * **Sheets**, the same pieces as the sheet plan puts them on paper. View
 * state: never saved, never part of the document.
 */
export type CanvasView = 'design' | 'sheets';

/**
 * The board's two cameras (7.4c), kept by the tab so a project comes back
 * exactly where it was left. The canvas is made again for each tab it shows,
 * and takes these rather than new ones.
 */
export interface TabCameras {
  readonly design: Viewport;
  readonly sheets: Viewport;
  /** The design camera has been placed once: a tab shown again is not re-placed. */
  fitted: boolean;
  /** Its first placing frames the drawing: an opened project is shown whole. */
  frameDrawing: boolean;
  /**
   * Its first placing puts the board where the last session left it (8.12):
   * millimetres at the centre, and the zoom. Over `frameDrawing`.
   */
  restore: TabCamera | null;
  /** The sheets' extent the Sheets camera was last fitted to: a new one frames again. */
  sheetsFramed: string | null;
}

export interface CanvasHandle {
  /** Undo, from a button or a menu: the shape under way first, as the key does. */
  undo(): void;
  /** Frames a millimetre rectangle, leaving the usual margin. */
  frame(bounds: Rect): void;
  /**
   * The zoom keys (8.4b) and − and + (U.4): the current view to the next stop
   * of the zoom ladder up or down, about its centre.
   */
  step(direction: 1 | -1): void;
  /** Zooms the current view to a percentage about its centre, 100 % being true size (U.4). */
  zoomTo(percent: number): void;
  /**
   * Shift+1 (U.4): fits the pattern, as a double-click on empty board does —
   * on the Sheets view, the sheets.
   */
  fit(): void;
  /** Frames the pattern on the Design view's camera, whichever view is showing: an opened project. */
  fitDrawing(): void;
  /**
   * Shift+2 (U.4): frames what is selected on the board, a part picked by its
   * heading included. Nothing on the Sheets view, or with nothing drawn picked.
   */
  fitSelection(): void;
  /**
   * Where a menu about the selection opens from the keyboard (8.8), in CSS
   * pixels of the window: the middle of what is selected, when it is on the
   * board in view, otherwise the middle of the canvas.
   */
  selectionPoint(): { x: number; y: number } | null;
  /**
   * F6 (U.17): focus into the selection bar, or out of it to the board.
   * False when there is no bar in view to go to.
   */
  toggleSelectionBar(): boolean;
}

/** A point over the canvas in CSS pixels, from its top left: where a notice is said. */
interface CssPoint {
  readonly x: number;
  readonly y: number;
}

export interface CanvasStatus {
  /**
   * The showing view's zoom, 100 % being true size (U.4): its own camera's,
   * Design's or the Sheets', sent whenever that camera changes.
   */
  readonly zoomPercent: number;
  /** Why the active tool is not doing what it was asked, shown in the status bar. */
  readonly notice: Problem | null;
  /** On the Sheets view, the sheet under the pointer, 1-based, and how many there are (7.4d). */
  readonly sheet: { readonly number: number; readonly count: number } | null;
  /** The rectangle being drawn and its sizes, while one is (U.16): Properties mirrors them. */
  readonly sizing: SizeDraft | null;
  /** A shape is between its clicks (U.11): the work bar offers Esc, and the keys of that run. */
  readonly underway: boolean;
  /** An arc's end is placed and its through-point is awaited (Q52). */
  readonly arcPending: boolean;
  /** What Enter is to the tool while the arrow keys have the crosshair out (U.37); null while they do not. */
  readonly crosshair: CrosshairUse | null;
}

/**
 * The drawing surface.
 *
 * Owns the viewport and the tool manager; the document is owned by the store
 * and reached only through dispatched commands. React manages the host element
 * and nothing else — no reconciliation happens in the draw path, because a CAD
 * canvas repaints on every pointer move.
 */
export function CanvasHost({
  store,
  view,
  seam = null,
  onEditSeam,
  hoveredPart = null,
  onHoverPart,
  hoverRow,
  toolId,
  onToolChange,
  drawAs,
  makerDefaults,
  smartGuides,
  hardware,
  pointOptions = DEFAULT_EDIT_POINTS,
  requestDelete,
  requestDeletePart,
  onContextMenu,
  onBoardContextMenu,
  onCopyPieces,
  onPastePieces,
  onDuplicatePiece,
  nextId,
  onStatus,
  cursor,
  move,
  panelOver = null,
  selectionBar = null,
  cameras,
  ref,
  children,
}: {
  store: DocumentStore;
  seam?: Seam | null;
  onEditSeam?: (seam: Seam) => void;
  view: CanvasView;
  /** A part hovered in Parts, haloed on its sheets (7.4d). */
  hoveredPart?: string | null;
  /** The part under the pointer on the Sheets view, for Parts to highlight. */
  onHoverPart?: (partId: string | null) => void;
  /**
   * The Parts row of what a click on the board would take — or of what a lock
   * keeps it from taking — for Parts to highlight (U.22).
   */
  hoverRow?: PointerValue<string | null>;
  toolId: string;
  onToolChange: (id: string) => void;
  drawAs: DrawMode;
  /** The maker's margin and leather (U.13): what *Stitch + allowance* and a new fold take. */
  makerDefaults: MakerDefaults;
  /** Settings › General › Smart guides (3.20): whether a move aligns as well as snaps. */
  smartGuides: boolean;
  hardware: HardwareOptions;
  /** The corner radius Edit Points rounds to (3.9d). */
  pointOptions?: EditPointsOptions;
  requestDelete: (ids: readonly string[]) => void;
  /** The Delete key on a part picked by its heading (Q29). */
  requestDeletePart: (partId: string) => void;
  /**
   * A right-click on a feature (8.8): the app selects it, unless it already
   * is, and opens the menu. `boardAt` is the point clicked, in mm: where a
   * paste from that menu lands (8.8b).
   */
  onContextMenu?: (clicked: RightClicked, at: { x: number; y: number }, boardAt?: Vec2) => void;
  /** A right-click on empty board, at a point in mm: where *Paste* would put the pieces (8.8b). */
  onBoardContextMenu?: (at: { x: number; y: number }, boardAt: Vec2) => void;
  /** The board's Copy key (8.8b): the pieces the selection is in. */
  onCopyPieces?: () => void;
  /** The board's Paste key (8.8b), at the point under the pointer, or null off the board. */
  onPastePieces?: (at: Vec2 | null) => void;
  onDuplicatePiece?: () => void;
  nextId: () => string;
  onStatus?: (status: CanvasStatus) => void;
  /**
   * The point under the pointer, in mm, for the status bar's readout: set on
   * every move, so not in the status, whose every change renders the window
   * (PERF-007). Snapped where a click would snap; null off the board and on
   * the Sheets view. The crosshair's while the arrow keys have it out (U.37).
   */
  cursor: PointerValue<Vec2 | null>;
  /**
   * The move under way and how near the edges it is (3.17), for the chip
   * beside the pointer and the status bar: set each frame a move draws, kept
   * out of the status for the cursor's reason (PERF-007). Null between moves.
   */
  move: PointerValue<MoveReadout | null>;
  /** A panel open over the board (U.5), by its class: the value chips keep clear of it. */
  panelOver?: string | null;
  /**
   * The selection bar's My tools, which its step makes things with (U.17);
   * null when Settings › Appearance turns the bar off, which leaves nothing.
   */
  selectionBar?: MakerTools | null;
  /**
   * The project's cameras, which its tab keeps (8.12): the canvas is made
   * again for each tab it shows, and the board comes back where it was left.
   */
  cameras: TabCameras;
  ref?: React.Ref<CanvasHandle>;
  /** Drawn over the canvas without taking space from it: the legend (F.7). */
  children?: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The tab's, read once: the canvas is keyed by its tab, so they never change under it.
  const camerasRef = useRef(cameras);
  const viewportRef = useRef<Viewport>(cameras.design);
  /**
   * The Sheets view's own camera (7.4c), so going to the sheets and back finds
   * the board exactly where it was left. The tool manager only ever sees the
   * design one.
   */
  const sheetsViewportRef = useRef<Viewport>(cameras.sheets);
  const viewRef = useRef<CanvasView>(view);
  viewRef.current = view;
  /** The camera for whichever view is showing. */
  const camera = useCallback(
    (): Viewport =>
      viewRef.current === 'sheets' ? sheetsViewportRef.current : viewportRef.current,
    [],
  );
  const [frames] = useState(() => new CanvasFrames());
  const invalidate = useCallback(() => frames.invalidate(), [frames]);
  /** Where the canvas last sat in the window, so a resize can hold the drawing still. */
  const placedRef = useRef<{ left: number; top: number; dpr: number; view: CanvasView } | null>(
    null,
  );
  /** The canvas's sizing, for a change of view to run before it paints (U.33). */
  const resizeRef = useRef<(() => void) | null>(null);
  const panningRef = useRef<{ x: number; y: number } | null>(null);
  const rulerGuideRef = useRef<{ id: string; angleRad: number } | null>(null);
  /**
   * The same pointer, for the painter: the rulers' cursor tick (§9.2). A ref,
   * because painting reads it and must not wait for React.
   */
  const pointerRef = useRef<Vec2 | null>(null);
  /** The feature a click would pick, for the hover halo (§8.4). */
  const hoveredRef = useRef<string | null>(null);
  /** On the Sheets view, the part under the pointer (7.4d). */
  const hoveredPartRef = useRef<string | null>(null);
  const [notice, setNotice] = useState<Problem | null>(null);
  /** The rectangle being drawn, which the chips and Properties show the sizes of (U.16). */
  const [drawing, setDrawing] = useState<SizeDraft | null>(null);
  const [underway, setUnderway] = useState(false);
  const [arcPending, setArcPending] = useState(false);
  /** The crosshair is out (U.37): where its click lands is what the readout and the rulers show. */
  const [crosshair, setCrosshair] = useState<CrosshairUse | null>(null);
  const crosshairRef = useRef<Vec2 | null>(null);
  /** Where in the window the pointer last was: a move to where it is, is no move. */
  const pointerWasRef = useRef<{ x: number; y: number } | null>(null);
  /**
   * The showing camera's zoom (U.4), read as each frame is painted — every
   * change to a camera repaints, whatever made it: the wheel, a key, the zoom
   * control, a fit, a resize, the Sheets view framing its paper, a change of
   * view. Sent with the status, which once carried the Design camera's scale
   * alone and only when the pointer moved.
   */
  const [zoom, setZoom] = useState(() => zoomPercent(viewportRef.current.toView()));
  const i18n = useI18n();
  const { t } = i18n;
  /** The interface's words, which the board's captions are in, as the next paint reads them. */
  const i18nRef = useRef(i18n);
  useEffect(() => {
    i18nRef.current = i18n;
    invalidate();
  }, [i18n, invalidate]);
  /** On the Sheets view: the sheet under the pointer, for the status bar. */
  const [sheetUnder, setSheetUnder] = useState<CanvasStatus['sheet']>(null);
  /** Where a press on the Sheets view began, and on which piece. */
  const pressRef = useRef<{ x: number; y: number; partId: string | null; moved: boolean } | null>(
    null,
  );
  /** A piece dragged on the Sheets view: said beside the pointer, never moved. */
  const [sheetsNotice, setSheetsNotice] = useState(false);
  /**
   * The container's size in CSS pixels, for turning the notice back from the
   * canvas edge. State, set by the resize observer, rather than read off
   * `containerRef` during render: a ref read there only updates when
   * something else happens to re-render, so a resize left the notice
   * measuring the old canvas (Q3).
   */
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const seamLocale = i18n.locale;
  const seamRef = useRef(seam);
  const seamOverlayRef = useRef<ReturnType<typeof seamOverlay>>({ items: [] });
  useEffect(() => {
    seamRef.current = seam;
    const number = new Intl.NumberFormat(seamLocale);
    let previousProject: ReturnType<DocumentStore['getState']>['document']['project'] | null = null;
    const update = () => {
      const project = store.getState().document.project;
      if (project === previousProject) return;
      previousProject = project;
      const current = seamRef.current;
      seamOverlayRef.current =
        current === null
          ? { items: [] }
          : seamOverlay(project, current, (value) => number.format(value));
      invalidate();
    };
    update();
    return store.subscribe(update);
  }, [store, seam, seamLocale, invalidate]);
  /** The corners a focused corner field names, numbered on the board (Q48). */
  const cornerNumbersRef = useRef<ReturnType<typeof cornerNumbers>>({ items: [] });
  useEffect(() => {
    const number = new Intl.NumberFormat(seamLocale);
    const update = () => {
      const id = cornerFocus.get();
      cornerNumbersRef.current =
        id === null
          ? { items: [] }
          : cornerNumbers(store.getState().document.project, id, (value) => number.format(value));
      invalidate();
    };
    update();
    const leave = cornerFocus.subscribe(update);
    // Only while a field has focus does a change to the drawing move them.
    const follow = store.subscribe(() => {
      if (cornerFocus.get() !== null) update();
    });
    return () => {
      leave();
      follow();
    };
  }, [store, seamLocale, invalidate]);
  /** The edge a focused field measures from, lit (9.24b). */
  const edgeLightRef = useRef<ReturnType<typeof edgeLight>>({ items: [] });
  useEffect(() => {
    const update = () => {
      const edge = edgeFocus.get();
      edgeLightRef.current =
        edge === null ? { items: [] } : edgeLight(store.getState().document.project, edge);
      invalidate();
    };
    update();
    const leave = edgeFocus.subscribe(update);
    const follow = store.subscribe(() => {
      if (edgeFocus.get() !== null) update();
    });
    return () => {
      leave();
      follow();
    };
  }, [store, invalidate]);
  const hoveredPartPropRef = useRef<string | null>(hoveredPart);
  const onHoverPartRef = useRef(onHoverPart);
  useEffect(() => {
    hoveredPartPropRef.current = hoveredPart;
    onHoverPartRef.current = onHoverPart;
    invalidate();
  }, [hoveredPart, onHoverPart, invalidate]);
  /**
   * Where the pointer is over the canvas, in CSS pixels — where a notice is
   * said. Not state: only a notice shown reads it (PERF-007).
   */
  const [pointerCss] = useState(() => new PointerValue<CssPoint | null>(null));
  /** The pattern on the Design board, kept between the frames that show it unchanged. */
  const [content] = useState(designContent);

  /** The selected outline's sizes, beside it (U.14): placed as each frame is painted. */
  const chipsRef = useRef<ValueChipsHandle>(null);
  /** The bar under the selected piece (U.17): placed after the chips, clear of them. */
  const barRef = useRef<SelectionBarHandle>(null);
  /** What typing into a chip does to the shape being drawn: the tool's, never the document's. */
  const drawn = useMemo(
    (): DrawnChips => ({
      read: () => managerRef.current?.sizing() ?? null,
      set: (field, value) => {
        managerRef.current?.setSize(field, value);
        invalidate();
      },
      finish: () => {
        managerRef.current?.finishSizing();
        invalidate();
      },
      cancel: () => {
        managerRef.current?.key({
          key: 'Escape',
          code: 'Escape',
          means: new Set(),
          shiftKey: false,
          ctrlKey: false,
        });
        invalidate();
      },
    }),
    [invalidate],
  );
  /** The keys back to the board, without scrolling the window to it. */
  const toBoard = useCallback(() => canvasRef.current?.focus({ preventScroll: true }), []);
  const panelOverRef = useRef(panelOver);
  useEffect(() => {
    panelOverRef.current = panelOver;
    invalidate();
  }, [panelOver, invalidate]);
  /**
   * Where on the board the chips may sit, as it is laid out now: the canvas,
   * less a panel open over one side of it, and clear of the controls laid over
   * it — the legend, the zoom control, whatever says `data-over-board`.
   */
  const chipRoom = useCallback((): { area?: CssBox; obstacles: CssBox[] } => {
    const canvas = canvasRef.current;
    if (canvas === null) return { obstacles: [] };
    const board = canvas.getBoundingClientRect();
    const onBoard = (rect: DOMRect): CssBox => ({
      left: rect.left - board.left,
      top: rect.top - board.top,
      right: rect.right - board.left,
      bottom: rect.bottom - board.top,
    });
    const obstacles = [...(containerRef.current?.querySelectorAll('[data-over-board]') ?? [])].map(
      (control) => onBoard(control.getBoundingClientRect()),
    );
    const over = panelOverRef.current;
    const panel = over === null ? null : document.querySelector(`.panel.${over}`);
    if (panel === null) return { obstacles };
    const covered = panel.getBoundingClientRect();
    const fromLeft = covered.left + covered.width / 2 < board.left + board.width / 2;
    return {
      area: {
        left: fromLeft ? covered.right - board.left : 0,
        top: 0,
        right: fromLeft ? board.width : covered.left - board.left,
        bottom: board.height,
      },
      obstacles,
    };
  }, []);
  // A control that changes size without the board changing — the legend
  // folding to its chip — places the chips again.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const observer = new ResizeObserver(() => invalidate());
    for (const control of container.querySelectorAll('[data-over-board]'))
      observer.observe(control);
    return () => observer.disconnect();
  }, [view, invalidate]);

  /**
   * Frames a box on the Design board, clear of the legend in its corner
   * (X32): a fit that slid the drawing under the key would hide what it keys.
   */
  const frameOnBoard = useCallback((bounds: Rect) => {
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    const legend = containerRef.current?.querySelector('.canvas-legend') ?? null;
    let clearOf: { widthPx: number; heightPx: number } | undefined;
    if (canvas !== null && legend !== null) {
      const board = canvas.getBoundingClientRect();
      const held = legend.getBoundingClientRect();
      clearOf = {
        widthPx: (held.right - board.left) * viewport.dpr,
        heightPx: (board.bottom - held.top) * viewport.dpr,
      };
    }
    viewport.fitTo(bounds, FIT_PADDING_PX * viewport.dpr, clearOf);
  }, []);

  const fitDrawing = useCallback(() => {
    frameOnBoard(
      drawnBounds(evaluate(store.getState().document.project)) ??
        RectOps.fromCorners({ x: 0, y: 0 }, { x: 120, y: 90 }),
    );
    invalidate();
  }, [store, invalidate, frameOnBoard]);

  const handleDoubleClick = useCallback(() => {
    if (viewRef.current === 'sheets') {
      const viewport = sheetsViewportRef.current;
      const extent = layoutSheets(sheetPlanFor(store.getState().document.project)).extent;
      viewport.fitTo(extent, FIT_PADDING_PX * viewport.dpr);
      invalidate();
      return;
    }
    fitDrawing();
  }, [store, invalidate, fitDrawing]);

  /** What is selected, as the board draws it: a part picked by its heading is all of it (Q29). */
  const selectionBounds = useCallback((): Rect | null => {
    const { document, selection } = store.getState();
    return drawnBounds(
      evaluate(document.project),
      new Set(selectedFeatureIds(document.project, selection)),
    );
  }, [store]);

  // Settings the tools read at the moment they act. Refs rather than props
  // because the ToolContext below is built once and must not be rebuilt — a
  // new manager mid-drag would lose the half-drawn shape.
  const drawAsRef = useRef(drawAs);
  drawAsRef.current = drawAs;
  const makerDefaultsRef = useRef(makerDefaults);
  makerDefaultsRef.current = makerDefaults;
  const smartGuidesRef = useRef(smartGuides);
  smartGuidesRef.current = smartGuides;
  const tRef = useRef(t);
  tRef.current = t;
  const hardwareRef = useRef(hardware);
  hardwareRef.current = hardware;
  const pointOptionsRef = useRef(pointOptions);
  pointOptionsRef.current = pointOptions;
  const requestDeleteRef = useRef(requestDelete);
  requestDeleteRef.current = requestDelete;
  const requestDeletePartRef = useRef(requestDeletePart);
  requestDeletePartRef.current = requestDeletePart;
  const onToolChangeRef = useRef(onToolChange);
  onToolChangeRef.current = onToolChange;
  const onContextMenuRef = useRef(onContextMenu);
  onContextMenuRef.current = onContextMenu;
  const onBoardContextMenuRef = useRef(onBoardContextMenu);
  onBoardContextMenuRef.current = onBoardContextMenu;
  const onCopyPiecesRef = useRef(onCopyPieces);
  onCopyPiecesRef.current = onCopyPieces;
  const onPastePiecesRef = useRef(onPastePieces);
  onPastePiecesRef.current = onPastePieces;
  const onDuplicatePieceRef = useRef(onDuplicatePiece);
  onDuplicatePieceRef.current = onDuplicatePiece;

  const tools = useMemo(
    () => [
      createSelectTool(),
      createGuideTool(nextId),
      createRectangleTool(nextId),
      createCircleTool(nextId),
      createArcTool(nextId),
      createLineTool(nextId),
      createPolylineTool(nextId),
      createHardwareTool(nextId, () => hardwareRef.current),
      createTextTool(nextId),
      // Linear only in 4.10a; the kind is fixed rather than chosen, because a
      // mode that asked would be a mode with more than one result (X4).
      createMeasureTool(nextId, () => 'aligned'),
      createEditPointsTool(() => pointOptionsRef.current),
      createRotateTool(),
      createScaleTool(),
    ],
    [nextId],
  );

  /** What the live region last said, of a move kept (3.17) or the crosshair (U.37), and how many times it has spoken. */
  const [announced] = useState(() => new PointerValue<Announcement | null>(null));
  const announce = (words: string): void =>
    announced.set({ words, count: (announced.get()?.count ?? 0) + 1 });
  const managerRef = useRef<ToolManager | null>(null);
  if (managerRef.current === null) {
    managerRef.current = new ToolManager(
      {
        viewport: viewportRef.current,
        store,
        dispatch: (command) => store.dispatch(command),
        invalidate,
        drawAs: () => drawAsRef.current,
        makerDefaults: () => makerDefaultsRef.current,
        smartGuides: () => smartGuidesRef.current,
        alignmentWords: (label) =>
          tRef.current(label === 'centre' ? 'alignment.centre' : 'alignment.extentCentre'),
        distanceWords: (mm) => gapWords(mm, i18nRef.current),
        lengthUnit: () => i18nRef.current.units.length,
        moved: (readout) => announce(announceMove(readout, i18nRef.current)),
        crosshairStopped: (stop) => announce(announceCrosshair(stop, i18nRef.current.t)),
        requestDelete: (ids) => requestDeleteRef.current(ids),
        requestDeletePart: (partId) => requestDeletePartRef.current(partId),
      },
      tools[0]!,
      tools,
    );
  }

  useImperativeHandle(
    ref,
    (): CanvasHandle => ({
      undo() {
        const drawing = viewRef.current !== 'sheets' && managerRef.current?.takeBack() === true;
        if (!drawing) store.undo();
      },
      frame(bounds) {
        // The same padding the double-click fit uses, so being taken to a
        // problem looks like being taken to a part.
        frameOnBoard(bounds);
        invalidate();
      },
      step(direction) {
        camera().stepZoom(direction);
        invalidate();
      },
      zoomTo(percent) {
        camera().zoomToPercent(percent);
        invalidate();
      },
      fit: handleDoubleClick,
      fitDrawing,
      fitSelection() {
        if (viewRef.current === 'sheets') return;
        const box = selectionBounds();
        if (box === null) return;
        frameOnBoard(box);
        invalidate();
      },
      selectionPoint() {
        const canvas = canvasRef.current;
        if (canvas === null) return null;
        const rect = canvas.getBoundingClientRect();
        const middle = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        if (viewRef.current === 'sheets') return middle;

        const box = selectionBounds();
        if (box === null) return middle;

        const viewport = viewportRef.current;
        const at = viewport.toScreen({
          x: (box.minX + box.maxX) / 2,
          y: (box.minY + box.maxY) / 2,
        });
        const x = rect.left + at.x / viewport.dpr;
        const y = rect.top + at.y / viewport.dpr;
        const inView = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        return inView ? { x, y } : middle;
      },
      toggleSelectionBar() {
        if (viewRef.current === 'sheets') return false;
        return barRef.current?.toggleFocus() ?? false;
      },
    }),
    [camera, handleDoubleClick, fitDrawing, frameOnBoard, invalidate, selectionBounds, store],
  );

  // The pointer the tool asks for, from the tool the props name. Not
  // `managerRef.current.activeTool`: the manager only switches in the effect
  // below, after this render, so reading it here showed the previous tool's
  // cursor until something else re-rendered (Q3).
  const toolCursor = tools.find((tool) => tool.id === toolId)?.cursor ?? 'default';

  useEffect(() => {
    managerRef.current?.activate(toolId);
    invalidate();
  }, [toolId, invalidate]);

  // What the Hardware tool places, chosen or typed while the pointer is still:
  // its preview, and whether the board says a size is wanted (9.3b).
  useEffect(() => invalidate(), [hardware, invalidate]);

  // This board goes with its tab: nothing it had open may stay so in the project.
  useEffect(() => () => managerRef.current?.closed(), []);

  // Any change to the document or selection means a repaint.
  useEffect(() => store.subscribe(invalidate), [store, invalidate]);

  // A project read into this tab (reload) is a different document: a polyline
  // half drawn, a rubber band, a first click and the snap index all belong to
  // the one it replaced (Q39, PERF-010). Opening and switching tabs make this
  // component again, with new tools.
  useEffect(() => store.onReset(() => managerRef.current?.reset()), [store]);

  // The first frame can be painted before the vendored typeface has loaded,
  // which would leave the board's words in a fallback face. Repaint once every
  // weight the canvas sets is here: Regular, and the Medium and SemiBold of the
  // captions and values (R-01), which only the interface's own text loaded.
  // The positions never change, so this only affects the letterforms.
  useEffect(() => {
    void Promise.all(
      [CANVAS.text.meta, CANVAS.text.value, CANVAS.text.name].map(({ weight }) =>
        document.fonts.load(`${String(weight)} 16px "${FONT_FAMILY}"`),
      ),
    ).then(
      () => invalidate(),
      () => undefined,
    );
  }, [invalidate]);

  /**
   * The Sheets view (7.4c): the sheet plan the PDF writes, drawn as its paper.
   * No grid and no rulers — sheet positions are not the maker's to measure or
   * edit — and no tool overlay, because no tool acts here.
   */
  const paintSheets = useCallback(
    (context: CanvasRenderingContext2D) => {
      const viewport = sheetsViewportRef.current;
      const { document, selection } = store.getState();
      const plan = sheetPlanFor(document.project);
      const layout = layoutSheets(plan);

      // Framed when first shown, and again when the paper's extent changes —
      // a new paper or a new sheet — otherwise the maker's camera stays.
      const extent = layout.extent;
      const key = [extent.minX, extent.minY, extent.maxX, extent.maxY].join(',');
      if (camerasRef.current.sheetsFramed !== key) {
        camerasRef.current.sheetsFramed = key;
        viewport.fitTo(extent, FIT_PADDING_PX * viewport.dpr);
      }

      // The paper and its ink change with the plan and the words alone; what is
      // selected or under the pointer only puts a halo under a piece (PERF-003).
      const pages = sheetsPagesFor(document.project, i18nRef.current);

      const view = viewport.toView();
      clearCanvas(context, view, SHEET.ground);
      // Only the pages the camera can see any of (PERF-003): a long taped piece
      // is dozens of sheets, and the one on screen is a few.
      const emphasis = {
        selected: selectedParts(document.project, selection),
        hovered: hoveredPartRef.current ?? hoveredPartPropRef.current,
      };
      for (const layer of sheetsLayers(pages, view, emphasis)) {
        renderDisplayList(
          context,
          layer.list,
          view,
          layer.clipMm === null ? {} : { clipMm: layer.clipMm },
        );
      }
    },
    [store],
  );

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas === null || context === null || context === undefined) return;

    if (viewRef.current === 'sheets') {
      paintSheets(context);
      // After painting: the sheets frame themselves when first shown.
      setZoom(zoomPercent(sheetsViewportRef.current.toView()));
      return;
    }

    const viewport = viewportRef.current;
    const view = viewport.toView();
    setZoom(zoomPercent(view));
    const { document, selection } = store.getState();

    // Layer order matters: the wipe happens once, and each layer afterwards
    // only adds to what is already there.
    // The whole viewport is the light drafting ground (UI Foundations §5.2).
    clearCanvas(context, view, GROUND.ground);
    const unit = i18nRef.current.units.length;
    renderGrid(context, view, unit);
    renderDisplayList(
      context,
      guideDisplayList(document.project.guides ?? [], view, selection.guide),
      view,
    );
    renderDisplayList(
      context,
      content({
        project: document.project,
        selection,
        hovered: hoveredRef.current,
        view,
        i18n: i18nRef.current,
      }),
      view,
    );
    // The selected outline's dimension lines, under its value chips (U.14):
    // screen furniture like the rest of this, never printed.
    const room = chipRoom();
    const chips = chipsRef.current?.place(view, room) ?? null;
    if (chips !== null) renderDisplayList(context, chips.lines, view);
    // Under the piece and its chips (U.17), and away while a drag or a shape
    // is under way: it would only cover what the maker is moving.
    barRef.current?.place(
      view,
      room,
      chips?.taken ?? [],
      store.inTransaction || (managerRef.current?.underway() ?? false),
    );
    // The tool overlay is ephemeral feedback and never touches the document.
    renderDisplayList(context, seamOverlayRef.current, view);
    renderDisplayList(context, edgeLightRef.current, view);
    renderDisplayList(context, cornerNumbersRef.current, view);
    renderDisplayList(context, managerRef.current?.overlay() ?? { items: [] }, view);
    // A tool builds a fresh problem on every pointer move. Keeping the old one
    // when it says the same thing stops the chrome re-rendering every frame.
    const next = managerRef.current?.notice() ?? null;
    setNotice((current) => (sameProblem(current, next) ? current : next));
    move.set(managerRef.current?.readout() ?? null);
    // The shape being typed over, for the chips and for Properties (U.16): set
    // only when a number moved, not on every frame.
    const sizing = managerRef.current?.sizing() ?? null;
    setDrawing((current) => (sameDraft(current, sizing) ? current : sizing));
    setUnderway(managerRef.current?.underway() ?? false);
    setArcPending(managerRef.current?.arcPending() ?? false);
    // The crosshair stands in for the pointer (U.37): the readout and the rulers
    // read where it lands, and a refusal is said beside it.
    const landing = managerRef.current?.crosshair() ?? null;
    setCrosshair(landing === null ? null : (managerRef.current?.activeTool.crosshair ?? null));
    if (landing !== null) {
      const at = viewport.toScreen(landing);
      const beside = { x: at.x / viewport.dpr, y: at.y / viewport.dpr };
      const was = pointerCss.get();
      if (was === null || !approxEq(was.x, beside.x) || !approxEq(was.y, beside.y)) {
        pointerCss.set(beside);
      }
      cursor.set(landing);
      pointerRef.current = landing;
    } else if (crosshairRef.current !== null && cursor.get() === crosshairRef.current) {
      // Put away, and the pointer has not spoken since.
      cursor.set(null);
      pointerRef.current = null;
    }
    crosshairRef.current = landing;
    renderRulers(context, view, DEFAULT_RULER_STYLE, pointerRef.current, unit);
  }, [store, paintSheets, chipRoom, content, move, cursor, pointerCss]);

  useEffect(() => frames.start(paint), [frames, paint]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (container === null || canvas === null) return;

    const resize = (): void => {
      const dpr = pixelRatio();
      const { width, height, left, top } = container.getBoundingClientRect();
      if (width === 0 || height === 0) return;

      resizeBackingStore(canvas, Math.round(width * dpr), Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      // The drawing stays where it is in the window whatever moves the canvas's
      // edges — the drawer, the rail, a breakpoint, the window (F.3). Only the
      // first sizing, and a change of pixel density, simply resize.
      const placed = placedRef.current;
      // A selection wholly in view stays in view as the board shrinks (X34) — but
      // not when what shrank it is coming back from the Sheets view, whose wider
      // board showed more of the design: that would move it under the maker.
      const design = viewportRef.current;
      const onBoard = placed?.view === 'design' && viewRef.current === 'design';
      const selected = onBoard ? selectionBounds() : null;
      const keep =
        selected !== null && RectOps.containsRect(design.visibleBounds(), selected)
          ? selected
          : null;
      for (const viewport of [viewportRef.current, sheetsViewportRef.current]) {
        if (placed !== null && placed.dpr === dpr) {
          viewport.reframe(canvas.width, canvas.height, {
            x: (left - placed.left) * dpr,
            y: (top - placed.top) * dpr,
          });
        } else {
          viewport.resize(canvas.width, canvas.height, dpr);
        }
      }
      if (keep !== null && !RectOps.containsRect(design.visibleBounds(), keep)) {
        design.keepInView(keep, FIT_PADDING_PX * dpr);
      }
      placedRef.current = { left, top, dpr, view: viewRef.current };
      const { clientWidth, clientHeight } = container;
      setContainerSize((current) =>
        current.width === clientWidth && current.height === clientHeight
          ? current
          : { width: clientWidth, height: clientHeight },
      );

      // A tab's first showing (8.12): where the last session left it, an
      // opened project framed whole, a new one at the usual place. Shown
      // again, it is wherever it was left. An opened project fades in, so the
      // change of drawing reads as one.
      if (!camerasRef.current.fitted) {
        camerasRef.current.fitted = true;
        const restore = camerasRef.current.restore;
        if (restore !== null) {
          viewportRef.current.centreMm = { x: restore.x, y: restore.y };
          viewportRef.current.zoomToPercent(restore.percent);
          reveal(canvas);
        } else if (camerasRef.current.frameDrawing) {
          fitDrawing();
          reveal(canvas);
        } else {
          viewportRef.current.centreMm = { x: 60, y: 40 };
          viewportRef.current.scale = 3 * dpr;
        }
      }

      // Paint straight away: requestAnimationFrame does not run while a window
      // is unshown or occluded, which would leave the first frame blank.
      frames.paintNow();
    };

    resizeRef.current = resize;
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    const stopDensity = observePixelRatio(resize);
    resize();
    return () => {
      resizeRef.current = null;
      observer.disconnect();
      stopDensity();
    };
  }, [frames, fitDrawing, selectionBounds]);

  // The Sheets view has no tool rail (U.33), so its board is wider than
  // Design's. Sized before anything paints it, or the paper would be framed on
  // the board's width, and then held where that put it.
  useLayoutEffect(() => resizeRef.current?.(), [view]);

  // Changing view: nothing the tool had under way carries across, and the
  // view repaints on its own camera at once, as a resize does. The zoom
  // control says the camera painted last, so waiting for an animation frame —
  // which a hidden window never runs — left Design saying the Sheets' zoom.
  useEffect(() => {
    managerRef.current?.boardLeft();
    hoveredRef.current = null;
    hoverRow?.set(null);
    hoveredPartRef.current = null;
    frames.paintNow();
  }, [view, frames, hoverRow]);

  useEffect(() => {
    onStatus?.({
      zoomPercent: zoom,
      notice,
      sheet: sheetUnder,
      sizing: drawing,
      underway,
      arcPending,
      crosshair,
    });
  }, [notice, onStatus, sheetUnder, zoom, drawing, underway, arcPending, crosshair]);

  // The readout is the window's: blank once this board goes, for another tab or for none.
  useEffect(
    () => () => {
      cursor.set(null);
      move.set(null);
    },
    [cursor, move],
  );

  // Keyboard goes to the document: the board is one Tab stop (U.14), but
  // Escape or Delete should work wherever focus and the pointer happen to be.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // Never steal keys from a field, a list or anything editable (8.7), nor
      // a focused button's Space (U.12).
      if (typesInto(event) || pressesControl(event)) return;
      if (event.key === 'Escape' && rulerGuideRef.current !== null) {
        rulerGuideRef.current = null;
        store.rollback();
        event.preventDefault();
        return;
      }

      // Ctrl on Linux and Windows, ⌘ on macOS: the keymap's (U.3).
      const command = commandFor(event, IS_MAC);
      const onSheets = viewRef.current === 'sheets';
      // The board itself has the focus, or nothing has: where its own keys are
      // heard (3.14, U.14). A button, a Parts row or a tab keeps its arrows.
      const onBoard = event.target === document.body || event.target === canvasRef.current;

      // A number typed with the board focused while a rectangle is being drawn,
      // or about to be, goes into its first chip (U.16, R-13): the key lands
      // there, and Tab, Enter and Esc are the chips'. With no corner placed the
      // shape starts at the pointer.
      // Shift types the digit on some keyboards, where Shift+1 is still Fit: it
      // starts no shape, and is a size only for one already under way.
      const shortcut =
        event.shiftKey && command !== null && managerRef.current?.underway() !== true;
      if (
        !onSheets &&
        typesSize(event) &&
        !shortcut &&
        onBoard &&
        managerRef.current?.beginSizing() === true
      ) {
        // The chips exist and are placed before the key goes to one of them.
        flushSync(() => setDrawing(managerRef.current?.sizing() ?? null));
        frames.paintNow();
        // Not prevented: the key is typed into the chip that has the focus now.
        if (chipsRef.current?.open() === true) return;
      }

      // No tool acts on the Sheets view: Delete there must not delete. On the
      // board the active tool hears a key first, undo included, so a key the
      // maker gave a tool under way is never another command's (U.12).
      const before = managerRef.current?.activeTool;
      const claimed =
        !onSheets &&
        managerRef.current?.key({
          // The letter the keymap reads, so a tool claims the key the window would take.
          key: keyForTools(event),
          code: event.code,
          // What the press means to the board's tools, by the keymap (U.12),
          // and to the board itself while it has the focus (3.14).
          means: onBoard
            ? new Set([...meaningsForTools(event, IS_MAC), ...meaningsOnBoard(event, IS_MAC)])
            : meaningsForTools(event, IS_MAC),
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey || event.metaKey,
          repeat: event.repeat,
        }) === true;
      // A key the tool claimed is not also a shortcut: the window skips an
      // event whose default is prevented.
      if (claimed) {
        event.preventDefault();
        // Escape on an idle tool went back to Select (QA U11): the app's tool too.
        const now = managerRef.current?.activeTool;
        if (now !== undefined && now !== before) onToolChangeRef.current(now.id);
        return;
      }

      if (command === 'undo' || command === 'redo') {
        event.preventDefault();
        if (command === 'redo') store.redo();
        else if (onSheets || managerRef.current?.takeBack() !== true) store.undo();
        return;
      }
      if (onSheets) return;

      // Whole pieces (8.8b), on the board and with nothing under way: Copy
      // takes the pieces the selection is in, Paste puts them under the
      // pointer — or clear of the drawing, when the pointer is off the board.
      if (onBoard && managerRef.current?.underway() !== true) {
        const meant = meaningsOnBoard(event, IS_MAC);
        if (meant.includes('copyPieces')) {
          event.preventDefault();
          onCopyPiecesRef.current?.();
          return;
        }
        if (meant.includes('duplicatePiece')) {
          event.preventDefault();
          onDuplicatePieceRef.current?.();
          return;
        }
        if (meant.includes('pastePieces')) {
          event.preventDefault();
          onPastePiecesRef.current?.(cursor.get());
          return;
        }
      }

      // Enter on the board opens the selected outline's sizes (U.14) — on the
      // board only: a focused button, field or Parts row keeps its own Enter.
      if (
        onBoard &&
        keysOf('editSizes').some((binding) => matches(event, binding, IS_MAC)) &&
        chipsRef.current?.open() === true
      ) {
        event.preventDefault();
      }
    };

    // On the document, which a key bubbles through before the window: the tool
    // hears it before the app's shortcuts do, and a dialog that stops a key
    // still stops it before either.
    document.addEventListener('keydown', onKeyDown);

    // A held arrow's nudge ends when the key comes up (3.14). Heard as the
    // event goes down, so a field that keeps its key-ups to itself cannot
    // leave the move open. It is kept, too, when the window loses the keyboard
    // with the key still down — its key-up never comes — and before a press of
    // the pointer anywhere in the window: a button's command, or a guide pulled
    // from a ruler, would otherwise roll the move back or be ended by its key-up.
    const onKeyUp = (event: KeyboardEvent): void => managerRef.current?.keyUp(event.code);
    const endNudge = (): void => managerRef.current?.keysLost();
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('blur', endNudge);
    window.addEventListener('pointerdown', endNudge, { capture: true });
    // What the crosshair holds is let go of, kept, for whatever else is used:
    // a press anywhere, or the focus gone to a panel, a menu or a dialog (U.37).
    const letGo = (event: Event): void => {
      if (event.type === 'focusin' && event.target === canvasRef.current) return;
      managerRef.current?.letGo();
    };
    window.addEventListener('pointerdown', letGo, { capture: true });
    document.addEventListener('focusin', letGo);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      window.removeEventListener('blur', endNudge);
      window.removeEventListener('pointerdown', endNudge, { capture: true });
      window.removeEventListener('pointerdown', letGo, { capture: true });
      document.removeEventListener('focusin', letGo);
    };
  }, [store, frames, cursor]);

  const toInput = useCallback((event: React.PointerEvent<HTMLCanvasElement>): PointerInput => {
    const viewport = viewportRef.current;
    const rect = event.currentTarget.getBoundingClientRect();
    const atPx = {
      x: (event.clientX - rect.left) * viewport.dpr,
      y: (event.clientY - rect.top) * viewport.dpr,
    };
    return {
      at: viewport.toWorld(atPx),
      atPx,
      button: event.button,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
    };
  }, []);

  /** Where a guide dragged from a ruler lies: snapped like a tool's point, never to itself. */
  const rulerGuideAt = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>, id: string): Vec2 => {
      const input = toInput(event);
      return managerRef.current?.snapGesture(input, [id]).at ?? input.at;
    },
    [toInput],
  );

  /** The sheet and piece under an event on the Sheets view. */
  const pickOnSheets = useCallback(
    (
      event: React.PointerEvent<HTMLCanvasElement>,
    ): { sheet: CanvasStatus['sheet']; partId: string | null } => {
      const viewport = sheetsViewportRef.current;
      const rect = event.currentTarget.getBoundingClientRect();
      const at = viewport.fromCssPoint(event.clientX - rect.left, event.clientY - rect.top);
      const plan = sheetPlanFor(store.getState().document.project);
      const hit = pieceAt(plan, layoutSheets(plan), at);
      return hit === null
        ? { sheet: null, partId: null }
        : { sheet: { number: hit.sheet + 1, count: plan.sheets.length }, partId: hit.partId };
    },
    [store],
  );

  const handleWheel = useCallback(
    (event: React.WheelEvent<HTMLCanvasElement>) => {
      const viewport = camera();
      const rect = event.currentTarget.getBoundingClientRect();
      const anchor = {
        x: (event.clientX - rect.left) * viewport.dpr,
        y: (event.clientY - rect.top) * viewport.dpr,
      };
      viewport.zoomAt(anchor, Math.exp(-event.deltaY * 0.0015));
      cursor.set(viewRef.current === 'sheets' ? null : viewport.toWorld(anchor));
      invalidate();
    },
    [camera, cursor, invalidate],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);

      // Middle button pans, so the left button belongs to the active tool. On
      // the Sheets view no tool acts, so any button pans the paper.
      if (event.button === 1 || event.altKey || viewRef.current === 'sheets') {
        panningRef.current = { x: event.clientX, y: event.clientY };
        if (viewRef.current === 'sheets' && event.button === 0) {
          pressRef.current = {
            x: event.clientX,
            y: event.clientY,
            partId: pickOnSheets(event).partId,
            moved: false,
          };
        }
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const angleRad = event.button === 0 ? guideFromRuler({ x, y }, DEFAULT_RULER_STYLE) : null;
      if (angleRad !== null) {
        managerRef.current?.activate('select');
        onToolChange('select');
        const guide = { id: nextId(), angleRad };
        rulerGuideRef.current = guide;
        store.begin({ action: 'add-guide' });
        store.preview(addGuide({ ...guide, origin: rulerGuideAt(event, guide.id) }));
        invalidate();
        return;
      }
      // A press takes the focus only after this, so a size typed in the tool row
      // and not entered would miss the hole it was typed for (9.3b).
      const typing = document.activeElement;
      if (typing instanceof HTMLElement && typing.closest('.tool-options') !== null) {
        flushSync(() => typing.blur());
      }
      managerRef.current?.pointerDown(toInput(event));
    },
    [pickOnSheets, toInput, rulerGuideAt, onToolChange, nextId, store, invalidate],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      // Chromium sends a move for a pointer lying still when what is under it
      // changes; only a real one takes over from the crosshair (U.37).
      const was = pointerWasRef.current;
      pointerWasRef.current = { x: event.clientX, y: event.clientY };
      const still = was === null || (was.x === event.clientX && was.y === event.clientY);
      if (still && (managerRef.current?.crosshair() ?? null) !== null) return;

      const viewport = camera();
      const panning = panningRef.current;

      const rect = event.currentTarget.getBoundingClientRect();
      const raw = viewport.fromCssPoint(event.clientX - rect.left, event.clientY - rect.top);
      pointerCss.set({ x: event.clientX - rect.left, y: event.clientY - rect.top });
      const guide = rulerGuideRef.current;
      if (guide !== null) {
        if (!store.inTransaction) {
          rulerGuideRef.current = null;
          return;
        }
        store.preview(addGuide({ ...guide, origin: rulerGuideAt(event, guide.id) }));
        invalidate();
        return;
      }

      if (panning !== null) {
        const press = pressRef.current;
        if (press !== null && !press.moved) {
          const far = Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP_PX;
          if (far) {
            press.moved = true;
            // Pressed on a piece and dragged: the piece stays where the plan
            // put it, and the maker is told why.
            if (press.partId !== null) setSheetsNotice(true);
          }
        }
        viewport.panByPx(
          (event.clientX - panning.x) * viewport.dpr,
          (event.clientY - panning.y) * viewport.dpr,
        );
        panningRef.current = { x: event.clientX, y: event.clientY };
        invalidate();
        cursor.set(viewRef.current === 'sheets' ? null : raw);
        return;
      }

      if (viewRef.current === 'sheets') {
        cursor.set(null);
        const under = pickOnSheets(event);
        // The same sheet is the same state: a pointer move within it re-renders nothing.
        setSheetUnder((was) =>
          was?.number === under.sheet?.number && was?.count === under.sheet?.count
            ? was
            : under.sheet,
        );
        if (under.partId !== hoveredPartRef.current) {
          hoveredPartRef.current = under.partId;
          onHoverPartRef.current?.(under.partId);
          invalidate();
        }
        return;
      }

      managerRef.current?.pointerMove(toInput(event));
      // The snapped point when there is one: the readout has to agree with
      // what a click would commit, or it is telling the user the wrong number
      // at exactly the moment they are relying on it.
      const at = managerRef.current?.snapPoint() ?? raw;
      cursor.set(at);
      pointerRef.current = at;

      // Hover says what a click would pick, so only where a click picks: a
      // line, or a piece by its body, haloed by its outline (3.13). Where a
      // click takes nothing because of a lock, the locked line or piece, which
      // the board draws with its padlock (U.22).
      const resolved =
        managerRef.current?.activeTool.id === 'select'
          ? evaluate(store.getState().document.project)
          : null;
      const tolerance = viewport.pickToleranceMm();
      const pick =
        resolved === null
          ? null
          : (pickAt(resolved, raw, tolerance) ??
            pickAt(resolved, raw, tolerance, { locked: true }));
      hoveredRef.current =
        pick?.kind === 'feature' ? pick.id : pick?.kind === 'part' ? pick.outline : null;
      hoverRow?.set(
        pick?.kind === 'feature'
          ? featureKey(pick.id)
          : pick?.kind === 'part'
            ? partKey(pick.id)
            : null,
      );
      invalidate();
    },
    [camera, cursor, hoverRow, invalidate, pickOnSheets, pointerCss, rulerGuideAt, store, toInput],
  );

  /**
   * A right-click on the board (8.8): what a click would pick, with any tool,
   * since the panels already run these commands whatever tool is active.
   * Nothing on the sheets — no tool acts there — and nothing mid-drag, or with
   * Alt, which pans. On empty board the selection stays — a right-click that
   * missed an edge must not undo a multi-selection — and the app offers what
   * needs no selection: *Paste* (8.8b). A locked piece is found, unlike by a
   * click: this is where it is unlocked.
   */
  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      // From the keys there is no pointer to ask under: the window's own menu,
      // about the selection, answers.
      if (event.button === -1) return;
      event.preventDefault();
      if (viewRef.current === 'sheets' || store.inTransaction || event.altKey) return;
      const viewport = viewportRef.current;
      const rect = event.currentTarget.getBoundingClientRect();
      const at = viewport.fromCssPoint(event.clientX - rect.left, event.clientY - rect.top);
      const pick = pickAt(
        evaluate(store.getState().document.project),
        at,
        viewport.pickToleranceMm(),
        { locked: true },
      );
      const menuAt = { x: event.clientX, y: event.clientY };
      if (pick === null) {
        onBoardContextMenuRef.current?.(menuAt, at);
        return;
      }
      // A piece's body offers the piece's menu, as its heading in Parts does (3.13).
      if (pick.kind === 'guide') return;
      onContextMenuRef.current?.(
        pick.kind === 'part' ? { kind: 'part', id: pick.id } : { kind: 'feature', id: pick.id },
        menuAt,
        at,
      );
    },
    [store],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (panningRef.current !== null) {
        panningRef.current = null;
        const press = pressRef.current;
        pressRef.current = null;
        setSheetsNotice(false);
        // A click, not a drag: select the piece's part — the same selection
        // the board and Parts show — or clear it on empty paper.
        if (viewRef.current === 'sheets' && press !== null && !press.moved) {
          const part = store
            .getState()
            .document.project.parts.find((candidate) => candidate.id === press.partId);
          // The piece's outline, so Properties shows the part — its name, how
          // many to cut, its size — as clicking it on the board would.
          const outline =
            part?.features.find(
              (feature) => feature.kind === 'cut-contour' && feature.role === 'outer',
            ) ?? part?.features[0];
          if (outline === undefined) store.clearSelection();
          else store.select([outline.id]);
        }
        return;
      }
      if (viewRef.current === 'sheets') return;
      const guide = rulerGuideRef.current;
      if (guide !== null) {
        rulerGuideRef.current = null;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        if (
          event.type === 'pointercancel' ||
          !guideLandsOnBoard({ x, y }, rect, DEFAULT_RULER_STYLE)
        ) {
          store.rollback();
        } else {
          store.preview(addGuide({ ...guide, origin: rulerGuideAt(event, guide.id) }));
          store.commit();
          store.selectGuide(guide.id);
        }
        invalidate();
        return;
      }
      managerRef.current?.pointerUp(toInput(event));
    },
    [store, toInput, rulerGuideAt, invalidate],
  );

  // The board's name, for the one Tab stop it is (U.14).
  const boardName = view === 'sheets' ? t('view.sheetsBoard') : t('view.designBoard');
  // How the tool in hand is used from here without a pointer (U.37), for who cannot see the hints.
  const keyLabel = useKeyLabel();
  const crosshairUse = tools.find((tool) => tool.id === toolId)?.crosshair;
  const crosshairHow =
    view === 'sheets' || crosshairUse === undefined
      ? undefined
      : t(crosshairUse === 'drags' ? 'crosshair.howDrags' : 'crosshair.howClicks', {
          key: keyLabel('crosshairClick'),
        });

  return (
    <div className="canvas-host" ref={containerRef}>
      <canvas
        ref={canvasRef}
        data-testid="editor-canvas"
        data-view={view}
        // One Tab stop for the board (U.14): its keys are the tools', and
        // Enter there opens the selected outline's sizes.
        tabIndex={0}
        role="application"
        aria-label={boardName}
        aria-description={crosshairHow}
        style={{ cursor: view === 'sheets' ? 'default' : toolCursor }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (crosshairRef.current === null) {
            cursor.set(null);
            pointerRef.current = null;
          }
          hoveredRef.current = null;
          hoverRow?.set(null);
          if (hoveredPartRef.current !== null) onHoverPartRef.current?.(null);
          hoveredPartRef.current = null;
          setSheetUnder(null);
          if (viewRef.current === 'design') managerRef.current?.pointerLeave();
          invalidate();
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />
      {view === 'design' && (
        <ValueChips
          ref={chipsRef}
          store={store}
          drawing={drawing}
          drawn={drawn}
          invalidate={invalidate}
          toBoard={toBoard}
        />
      )}
      {view === 'design' && selectionBar !== null && (
        <SelectionBar
          ref={barRef}
          onEditSeam={onEditSeam}
          store={store}
          tools={selectionBar}
          nextId={nextId}
          invalidate={invalidate}
          toBoard={toBoard}
        />
      )}
      {children}
      {sheetsNotice && <SheetsNotice pointer={pointerCss} />}
      {notice !== null && (
        <CanvasNotice problem={notice} pointer={pointerCss} bounds={containerSize} />
      )}
      <MoveChip move={move} pointer={pointerCss} bounds={containerSize} />
      <MoveAnnouncer said={announced} />
    </div>
  );
}

/** Whether two drafts are the same shape: a frame that changed nothing sets nothing. */
function sameDraft(a: SizeDraft | null, b: SizeDraft | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    approxEq(a.origin.x, b.origin.x) &&
    approxEq(a.origin.y, b.origin.y) &&
    approxEq(a.width, b.width) &&
    approxEq(a.height, b.height) &&
    approxEq(a.corner, b.corner) &&
    a.refusals === b.refusals
  );
}

/** Room kept for the notice, so it can be turned back from the canvas edge. */
const NOTICE_WIDTH_PX = 320;
const NOTICE_HEIGHT_PX = 72;

/**
 * A refused gesture, said beside the pointer (UI Foundations §7.4).
 *
 * The status bar said it alone, 700 px from where the maker was looking — so a
 * fold drawn with nothing selected looked like a tool that did nothing. It
 * follows the pointer for as long as the tool's notice holds, and turns back
 * from the canvas edge rather than running off it. The status bar keeps saying
 * it too; this is where it is seen.
 */
function CanvasNotice({
  problem,
  pointer,
  bounds,
}: {
  problem: Problem;
  pointer: PointerValue<CssPoint | null>;
  bounds: { width: number; height: number };
}) {
  const { t } = useI18n();
  const at = usePointerValue(pointer);
  if (at === null) return null;
  const right = at.x + 16 + NOTICE_WIDTH_PX > bounds.width;
  const below = at.y + 20 + NOTICE_HEIGHT_PX > bounds.height;
  return (
    <div
      className="canvas-notice"
      data-testid="canvas-notice"
      role="status"
      style={{
        left: right ? undefined : at.x + 16,
        right: right ? Math.max(8, bounds.width - at.x + 12) : undefined,
        top: below ? undefined : at.y + 20,
        bottom: below ? Math.max(8, bounds.height - at.y + 12) : undefined,
      }}
    >
      {describeProblem(problem, t)}
    </div>
  );
}

/** A move kept, as the live region says it: counted, so the same words are said again. */
interface Announcement {
  readonly words: string;
  readonly count: number;
}

/**
 * How far a move has gone, and a hole's clearance from the edge, beside the
 * pointer while it goes (3.17, smart-guides spec §7). The clearance carries
 * the rule's name where the rule warns of it, in the warning tone besides, and
 * a cap that hangs over the edge has a warning of its own under it (9.23b).
 * Not live: the live region says the move once it is kept.
 */
function MoveChip({
  move,
  pointer,
  bounds,
}: {
  move: PointerValue<MoveReadout | null>;
  pointer: PointerValue<CssPoint | null>;
  bounds: { width: number; height: number };
}) {
  const readout = usePointerValue(move);
  // Only a move under way follows the pointer: a hover renders nothing here (PERF-007).
  return readout === null ? null : (
    <MoveChipAt readout={readout} pointer={pointer} bounds={bounds} />
  );
}

function MoveChipAt({
  readout,
  pointer,
  bounds,
}: {
  readout: MoveReadout;
  pointer: PointerValue<CssPoint | null>;
  bounds: { width: number; height: number };
}) {
  const { t } = useI18n();
  const at = usePointerValue(pointer);
  if (at === null) return null;
  const { clearance } = readout;
  const overhang = clearance === null ? null : overhangWords(clearance, t);
  const right = at.x + 16 + NOTICE_WIDTH_PX > bounds.width;
  const below = at.y + 20 + NOTICE_HEIGHT_PX > bounds.height;
  return (
    <div
      className="move-chip"
      data-testid="move-chip"
      style={{
        left: right ? undefined : at.x + 16,
        right: right ? Math.max(8, bounds.width - at.x + 12) : undefined,
        top: below ? undefined : at.y + 20,
        bottom: below ? Math.max(8, bounds.height - at.y + 12) : undefined,
      }}
    >
      <span data-testid="move-delta">{deltaWords(readout, t)}</span>
      {clearance !== null && (
        <span
          className="move-clearance"
          data-testid="move-clearance"
          data-tone={clearance.verdict === 'clear' ? undefined : 'warning'}
        >
          {clearanceWords(clearance, t)}
        </span>
      )}
      {overhang !== null && (
        <span className="move-clearance" data-testid="move-overhang" data-tone="warning">
          {overhang}
        </span>
      )}
    </div>
  );
}

/**
 * Says a move once it is kept — a drag's or a nudge's — in the readout's words
 * (smart-guides spec §11), and where the crosshair stopped (U.37). Two live regions take turns, so two nudges of the
 * same step are both said: the same words again in one region, though in a
 * fresh node, are no change to a screen reader.
 */
function MoveAnnouncer({ said }: { said: PointerValue<Announcement | null> }) {
  const announcement = usePointerValue(said);
  return (
    <div className="visually-hidden" data-testid="move-announcer">
      {[0, 1].map((turn) => (
        <div key={turn} aria-live="polite">
          {announcement !== null && announcement.count % 2 === turn && (
            <span>{announcement.words}</span>
          )}
        </div>
      ))}
    </div>
  );
}

/** A piece dragged on the Sheets view stays where the plan put it, and says so beside the pointer. */
function SheetsNotice({ pointer }: { pointer: PointerValue<CssPoint | null> }) {
  const { t } = useI18n();
  const at = usePointerValue(pointer);
  if (at === null) return null;
  return (
    <div
      className="canvas-notice"
      data-testid="sheets-notice"
      role="status"
      style={{ left: at.x + 16, top: at.y + 20 }}
    >
      {t('sheets.placedForYou')}
    </div>
  );
}

/** Fades the board in over the theme's motion: a project has just replaced the last. */
function reveal(canvas: HTMLCanvasElement): void {
  // The one fade a script starts; the stylesheet's reduced-motion rule
  // cannot reach it, so it asks for itself.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  canvas.animate({ opacity: [0, 1] }, MOTION_TIMING);
}

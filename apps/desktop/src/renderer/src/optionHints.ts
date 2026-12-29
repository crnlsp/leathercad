import type { MessageKey } from '../../shared/i18n.js';
import type { Binding, CommandId } from './keymap.js';
import type { ToolId } from './tools.js';

/**
 * The tool's hints (U.11, R-11), in the status bar since MS.5: a key as a cap and
 * a few words, per tool and per state, so the keys are learned while they are
 * wanted — in place of one long sentence that was cut off at most widths. "?
 * all keys" is not one of them: it stays at the tool row's right (`ALL_KEYS`).
 *
 * A hint names its key by the keymap's command, never by a letter, so a hint
 * follows the layout and the platform (U.3) and, once keys can be changed
 * (U.12), follows that. The words are the catalogue's (`hints.*`, ADR 0018),
 * written to follow the cap: *Esc* + "cancels".
 */
export interface Hint {
  /** The cap before the words; absent for a pointer gesture, which has none. */
  readonly key?: CommandId | Binding;
  readonly words: MessageKey;
  /** 1 is the last to go as the row narrows, 2 the next, and so on, each once in a set. */
  readonly rank: number;
}

/** What a tool's hints depend on. */
export interface HintSituation {
  readonly tool: ToolId;
  /** Anything is selected, a piece picked by its heading included. */
  readonly selected: boolean;
  /** The selection is an outline whose sizes open on the board (U.14). */
  readonly sizable: boolean;
  /** A shape is between its clicks (`Tool.underway`). */
  readonly underway: boolean;
  /** A polyline's arc has its end and awaits the point it passes through (Q52). */
  readonly arcPending?: boolean;
  /** The arrow keys have the crosshair out (U.37). */
  readonly crosshair?: boolean;
}

/** Shift, held: a modifier on its own, which no command binds. */
const SHIFT: Binding = { code: 'Shift' };

const gesture = (words: MessageKey, rank: number): Hint => ({ words, rank });
const press = (key: CommandId | Binding, words: MessageKey, rank: number): Hint => ({
  key,
  words,
  rank,
});

const BACK_TO_SELECT = (rank: number): Hint => press('tool.select', 'hints.backToSelect', rank);
const CANCELS = (rank: number): Hint => press('cancel', 'hints.cancels', rank);

/** Select: what a click, a key and a drag do, with nothing picked and with something. */
const SELECT = {
  none: [
    gesture('hints.clickSelects', 1),
    press(SHIFT, 'hints.addsOrRemoves', 3),
    gesture('hints.dragBox', 2),
  ],
  some: [
    gesture('hints.dragMoves', 2),
    press(SHIFT, 'hints.addsOrRemoves', 4),
    press('delete', 'hints.deletes', 1),
    CANCELS(3),
  ],
  // Enter opens the outline's sizes beside it (U.14): the key worth learning.
  outline: [
    press('editSizes', 'hints.editsSizes', 1),
    gesture('hints.dragMoves', 3),
    press(SHIFT, 'hints.addsOrRemoves', 4),
    press('delete', 'hints.deletes', 2),
  ],
} satisfies Record<string, readonly Hint[]>;

interface ToolHints {
  readonly idle: readonly Hint[];
  /** Between clicks; for a tool with no such state, as `idle`. */
  readonly underway?: readonly Hint[];
  /** Polyline only: an arc's end is placed and its through-point is awaited. */
  readonly arcPending?: readonly Hint[];
  /** With nothing selected, for a tool that works on a selection. */
  readonly nothingSelected?: readonly Hint[];
}

const BY_TOOL: Readonly<Record<Exclude<ToolId, 'select'>, ToolHints>> = {
  guide: {
    idle: [
      gesture('guides.placeHint', 1),
      press(SHIFT, 'guides.verticalHint', 2),
      gesture('guides.dragHint', 3),
      BACK_TO_SELECT(4),
    ],
    underway: [gesture('guides.dragHint', 1), CANCELS(2)],
  },
  rectangle: {
    idle: [
      gesture('hints.rectangleDrag', 1),
      press(SHIFT, 'hints.keepSquare', 2),
      gesture('hints.typeSize', 3),
      BACK_TO_SELECT(4),
    ],
    underway: [
      gesture('hints.rectangleCorner', 1),
      CANCELS(2),
      gesture('hints.typeSize', 3),
      press(SHIFT, 'hints.keepSquare', 4),
    ],
  },
  circle: {
    idle: [gesture('hints.circleDrag', 1), BACK_TO_SELECT(2)],
    underway: [gesture('hints.circleRim', 1), CANCELS(2)],
  },
  arc: {
    idle: [gesture('hints.arcStart', 1), BACK_TO_SELECT(2)],
    underway: [gesture('hints.arcNext', 1), press('takeBack', 'hints.takesBack', 3), CANCELS(2)],
  },
  line: {
    idle: [gesture('hints.lineDrag', 1), press(SHIFT, 'hints.holdsSteps', 2), BACK_TO_SELECT(3)],
    underway: [gesture('hints.lineEnd', 1), CANCELS(2), press(SHIFT, 'hints.holdsSteps', 3)],
  },
  polyline: {
    idle: [gesture('hints.polylinePoints', 1), BACK_TO_SELECT(2)],
    underway: [
      press('finishPolyline', 'hints.finishes', 1),
      // The key only a polyline has, and the one a maker is least likely to guess.
      press('arc', 'hints.arcsNext', 2),
      press('takeBack', 'hints.takesBack', 3),
      gesture('hints.polylineClose', 4),
    ],
    // An arc's end is placed: the next click is its through-point, and L, Esc or A let it go.
    arcPending: [
      gesture('hints.polylineThrough', 1),
      press('straight', 'hints.goesStraight', 2),
      CANCELS(3),
    ],
  },
  measure: {
    idle: [gesture('hints.measureFirst', 1), BACK_TO_SELECT(2)],
    underway: [gesture('hints.measureSecond', 1), CANCELS(2)],
  },
  hardware: {
    idle: [gesture('hints.hardwarePunch', 1), BACK_TO_SELECT(2)],
    nothingSelected: [
      press('tool.select', 'hints.hardwarePick', 1),
      gesture('hints.hardwarePunch', 2),
    ],
  },
  text: {
    idle: [gesture('hints.textPlace', 1), gesture('hints.textType', 2), BACK_TO_SELECT(3)],
    nothingSelected: [
      press('tool.select', 'hints.textPick', 1),
      gesture('hints.textPlace', 2),
      gesture('hints.textType', 3),
    ],
  },
  points: {
    idle: [
      gesture('hints.pointsMove', 1),
      gesture('hints.pointsAdd', 2),
      press('removePoint', 'hints.pointsRemove', 3),
      press('roundCorner', 'hints.pointsRound', 4),
    ],
    nothingSelected: [
      press('tool.select', 'hints.pointsPick', 1),
      gesture('hints.pointsMove', 2),
      gesture('hints.pointsAdd', 3),
    ],
  },
  rotate: {
    idle: [gesture('hints.rotateDrag', 1), press(SHIFT, 'hints.holdsSteps', 2), BACK_TO_SELECT(3)],
    nothingSelected: [press('tool.select', 'hints.rotatePick', 1), gesture('hints.rotateDrag', 2)],
  },
  scale: {
    idle: [
      gesture('hints.scaleDrag', 1),
      press(SHIFT, 'hints.holdsProportions', 2),
      BACK_TO_SELECT(3),
    ],
    nothingSelected: [press('tool.select', 'hints.scalePick', 1), gesture('hints.scaleDrag', 2)],
  },
};

/** The most hints a state has. */
const MOST = 4;

/** The tools whose Enter is a drag's two ends, not a click (`Tool.crosshair`). */
const DRAGS: ReadonlySet<ToolId> = new Set(['points', 'rotate', 'scale']);

/** The hints for a tool in a state, in the order they are shown. */
export function hintsFor(situation: HintSituation): readonly Hint[] {
  const hints = toolHintsFor(situation);
  if (situation.crosshair !== true || situation.tool === 'select') return hints;
  // While the crosshair is out, Enter is its click first: what the pointer's
  // hints call a click is that key, and the lowest of them gives way to it.
  return [
    press(
      'crosshairClick',
      DRAGS.has(situation.tool) ? 'hints.crosshairDrags' : 'hints.crosshairClicks',
      1,
    ),
    ...hints
      .filter((hint) => hint.rank < MOST)
      .map((hint) => ({
        ...hint,
        ...(hint.key === 'finishPolyline' ? { words: 'hints.finishesInPlace' as const } : {}),
        rank: hint.rank + 1,
      })),
  ];
}

function toolHintsFor({
  tool,
  selected,
  sizable,
  underway,
  arcPending,
}: HintSituation): readonly Hint[] {
  if (tool === 'select') return !selected ? SELECT.none : sizable ? SELECT.outline : SELECT.some;
  const hints = BY_TOOL[tool];
  if (arcPending === true && hints.arcPending !== undefined) return hints.arcPending;
  if (underway && hints.underway !== undefined) return hints.underway;
  if (!selected && hints.nothingSelected !== undefined) return hints.nothingSelected;
  return hints.idle;
}

/**
 * "? all keys", at the tool row's right (MS.5): the way to every other key — `?`
 * by default, the keymap's first for the list, so it follows a change (U.12).
 * Fitted as the hints are, so a row with no room for it lets it go whole
 * rather than past the window; the ? corner still lists every key.
 */
export const ALL_KEYS: readonly Hint[] = [press('keyboardShortcuts', 'hints.allKeys', 1)];

/** The Sheets view: what a click does on paper, and the keys that are about paper. */
export const SHEETS_HINTS: readonly Hint[] = [
  gesture('hints.sheetsClick', 1),
  press('print', 'hints.sheetsPrint', 2),
  press('exportPdf', 'hints.sheetsExport', 3),
];

/**
 * Which hints fit, as one answer for each, in the order they were given.
 *
 * The lowest-ranked drops first, and nothing is dropped out of turn: a hint is
 * never kept because it is narrower than the one above it that did not fit,
 * so what the maker sees at a width is always the top of the ranking and a
 * hint reappears only for the room it ranks. A hint is whole or absent: its
 * width is measured, never cut.
 *
 * @param sizes each hint's width in CSS pixels, and its rank
 * @param room the width the hints may take
 * @param gap the space between two neighbours
 */
export function fitHints(
  sizes: readonly { readonly width: number; readonly rank: number }[],
  room: number,
  gap: number,
): readonly boolean[] {
  const kept = sizes.map(() => false);
  const byRank = sizes.map((size, index) => ({ ...size, index })).sort((a, b) => a.rank - b.rank);
  let used = 0;
  for (const [taken, hint] of byRank.entries()) {
    const width = hint.width + (taken === 0 ? 0 : gap);
    if (used + width > room) break;
    kept[hint.index] = true;
    used += width;
  }
  return kept;
}

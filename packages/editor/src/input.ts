import type { Vec2 } from '@leathercad/geometry';

import type { NudgeKey } from './nudge.js';
import type { SnapCandidate } from './snap.js';

/** A pointer event, already converted to millimetres. */
export interface PointerInput {
  /** Position in millimetres. Tools work in millimetres and never in pixels. */
  readonly at: Vec2;
  /** Position in device pixels, for hit tolerances only. */
  readonly atPx: Vec2;
  readonly button: number;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  /**
   * The snap `at` was moved onto, set by `ToolManager` when it caught one:
   * how a tool tells a press on a corner from a press beside it (3.16).
   */
  readonly snap?: SnapCandidate;
}

/**
 * What a key means to the board's tools (U.12): the app's keymap decides, so
 * a key the maker moved in Settings moves here too. `ToolKey` names the
 * commands a tool answers to; their keys are the app's to show and change.
 */
export type ToolKey =
  | 'delete'
  | 'takeBack'
  | 'arc'
  | 'straight'
  | 'removePoint'
  | 'roundCorner'
  | 'selectAllPieces'
  | 'crosshairClick'
  | NudgeKey;

export interface KeyInput {
  /** The key's name, for Escape and Enter, whose roles no keymap changes. */
  readonly key: string;
  /** Where the key is on the keyboard: what tells a held key coming up from another (3.14). */
  readonly code: string;
  /** The commands this press is, by the keymap: a tool acts on these, not on `key`. */
  readonly means: ReadonlySet<string>;
  readonly shiftKey: boolean;
  /** Ctrl, or ⌘ on macOS. */
  readonly ctrlKey: boolean;
  /** Sent again because the key is held down. */
  readonly repeat?: boolean;
}

/** Whether a press means this tool command. */
export const means = (event: KeyInput, command: ToolKey): boolean => event.means.has(command);

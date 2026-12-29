import { ResourceLimitError } from '@leathercad/core';
import type { FeatureId, PartId, Project } from '@leathercad/domain';

import {
  EMPTY_SELECTION,
  type Command,
  type Document,
  type HistoryLabel,
  type Selection,
} from './document.js';

interface HistoryEntry {
  readonly document: Document;
  readonly selection: Selection;
  /** What produced this state; shown as "Undo <label>". */
  readonly label: HistoryLabel;
}

export interface StoreState {
  readonly document: Document;
  readonly selection: Selection;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: HistoryLabel | null;
  readonly redoLabel: HistoryLabel | null;
  /**
   * A gesture is under way (`begin` without its `commit` or `rollback`). The
   * document is a preview until it ends, so crash recovery does not snapshot
   * it (5.3b).
   */
  readonly inTransaction: boolean;
  readonly resourceLimit: ResourceLimitError | null;
}

/** A step of history, as `onHistory` reports it. */
export type HistoryEvent =
  | { readonly kind: 'edit'; readonly label: HistoryLabel }
  | { readonly kind: 'undo' }
  | { readonly kind: 'redo' };

const NEW_DOCUMENT: HistoryLabel = { action: 'new-document' };
const OPEN: HistoryLabel = { action: 'open' };

/**
 * Owns the document. The only thing that mutates it.
 *
 * Tools dispatch commands; React components read. Nothing writes to the
 * document directly — see CLAUDE.md invariant 5. It is deliberately not in
 * Zustand or Redux: a CAD document needs transactions and snapshot history,
 * and a generic state container gives neither while inviting mutation from
 * anywhere.
 */
export class DocumentStore {
  private resourceLimit: ResourceLimitError | null = null;
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private present: HistoryEntry;

  /** Set while a drag is in progress; not yet in history. */
  private transaction: {
    readonly label: HistoryLabel;
    readonly base: HistoryEntry;
    /** Nothing is holding it down: see `hold`. */
    readonly held: boolean;
  } | null = null;

  private listeners = new Set<() => void>();
  private resetListeners = new Set<() => void>();
  private historyListeners = new Set<(event: HistoryEvent) => void>();

  /**
   * How many steps of history to keep.
   *
   * A pattern document is a few hundred kilobytes and untouched parts are
   * shared by reference, so this costs far less than the number suggests.
   */
  static readonly HISTORY_LIMIT = 200;

  constructor(
    initial: Document,
    private readonly checkDocument: (document: Document) => void = () => undefined,
  ) {
    checkDocument(initial);
    this.present = { document: initial, selection: EMPTY_SELECTION, label: NEW_DOCUMENT };
  }

  getState(): StoreState {
    // What a held gesture has done is the step an Undo takes back.
    const held =
      this.transaction?.held === true && this.present.document !== this.transaction.base.document
        ? this.transaction
        : null;
    const canUndo = held !== null || this.past.length > 0;
    return {
      document: this.present.document,
      selection: this.present.selection,
      canUndo,
      canRedo: held === null && this.future.length > 0,
      undoLabel: canUndo ? (held?.label ?? this.present.label) : null,
      redoLabel: held === null ? (this.future[this.future.length - 1]?.label ?? null) : null,
      inTransaction: this.transaction !== null,
      resourceLimit: this.resourceLimit,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Called when `reset` replaces the document — open, reload — and for no
   * other change, so what is half done against the old one can be dropped
   * (Q39).
   */
  onReset(listener: () => void): () => void {
    this.resetListeners.add(listener);
    return () => this.resetListeners.delete(listener);
  }

  /**
   * Told of each step of history as it lands: an edit with its label, or an
   * undo or a redo — and of nothing else, so a selection or a drag's preview
   * is not one. For what is remembered only while nothing else is done
   * (step and repeat, 8.8b), which has to know what came between.
   */
  onHistory(listener: (event: HistoryEvent) => void): () => void {
    this.historyListeners.add(listener);
    return () => this.historyListeners.delete(listener);
  }

  /**
   * Applies a command and pushes one history entry. A gesture still under way
   * is cancelled first, so the command applies to what was there before it and
   * the half-finished preview never enters history — unless it is held, and so
   * a step of its own already (`hold`).
   */
  dispatch(command: Command): void {
    this.interrupt();
    const next = this.checkedApply(command, this.present.document);
    if (next === null) return;
    if (next === this.present.document) return; // A no-op earns no history.

    // Read from the document the command was applied to, while it still holds
    // the names of what the command removed.
    const label = command.labelFor?.(this.present.document) ?? command.label;

    this.past.push(this.present);
    if (this.past.length > DocumentStore.HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.present = {
      document: next,
      selection: keptSelection(this.present.selection, this.present.document, next),
      label,
    };
    this.emit();
    this.said({ kind: 'edit', label });
  }

  /**
   * Starts a transaction.
   *
   * A drag produces hundreds of intermediate states and only the last belongs
   * in history. Without this, one drag of a rectangle would need three hundred
   * presses of undo to reverse.
   */
  begin(label: HistoryLabel): void {
    this.interrupt();
    this.transaction = { label, base: this.present, held: false };
  }

  /**
   * The gesture under way rests with no button down (U.37): it can stay open
   * for as long as the maker likes, so what it shows is the document to
   * whoever reads it — a save, a close, a print — and whatever comes next keeps
   * it as a step. Only `rollback`, Escape's, gives it up.
   */
  hold(): void {
    if (this.transaction === null || this.transaction.held) return;
    this.transaction = { ...this.transaction, held: true };
    this.emit();
  }

  /** Ends whatever gesture is open, for something else to begin. */
  private interrupt(): void {
    if (this.transaction?.held === true) this.commit();
    else if (this.transaction !== null) this.rollback();
  }

  /**
   * Updates the visible document without touching history. With no
   * transaction open it does nothing: the gesture was cancelled — by undo,
   * Escape or a command — and the pointer moving on must not make each move a
   * step of history, applied onto the last.
   */
  preview(command: Command): void {
    if (this.transaction === null) return;
    const next = this.checkedApply(command, this.transaction.base.document);
    if (next === null) return;
    this.present = { ...this.present, document: next };
    this.emit();
  }

  /** Ends a transaction, keeping the result as one undoable step. */
  commit(): void {
    const transaction = this.transaction;
    this.transaction = null;
    if (transaction === null) return;

    if (this.present.document === transaction.base.document) return;

    this.past.push(transaction.base);
    if (this.past.length > DocumentStore.HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.present = {
      ...this.present,
      selection: keptSelection(
        this.present.selection,
        transaction.base.document,
        this.present.document,
      ),
      label: transaction.label,
    };
    this.emit();
    this.said({ kind: 'edit', label: transaction.label });
  }

  /** Abandons a transaction, restoring the state before it began. */
  rollback(): void {
    this.resourceLimit = null;
    const transaction = this.transaction;
    this.transaction = null;
    if (transaction === null) return;

    this.present = transaction.base;
    this.emit();
  }

  get inTransaction(): boolean {
    return this.transaction !== null;
  }

  /** The gesture open is one held with no button down (`hold`). */
  get held(): boolean {
    return this.transaction?.held === true;
  }

  /**
   * The document as it stands without a gesture still under way: what a drag
   * began from, or the present one with none, or with one held (`hold`). Whatever is written to disk
   * takes this, never a preview, which may yet be cancelled (Q36).
   */
  get committedDocument(): Document {
    const from = this.transaction;
    return (from === null || from.held ? this.present : from.base).document;
  }

  undo(): void {
    this.resourceLimit = null;
    if (this.held) this.commit();
    if (this.transaction !== null) {
      this.rollback();
      return;
    }
    const previous = this.past.pop();
    if (previous === undefined) return;

    this.future.push(this.present);
    this.present = previous;
    this.emit();
    this.said({ kind: 'undo' });
  }

  redo(): void {
    this.resourceLimit = null;
    this.interrupt();
    const next = this.future.pop();
    if (next === undefined) return;

    this.past.push(this.present);
    this.present = next;
    this.emit();
    this.said({ kind: 'redo' });
  }

  /**
   * Replaces the document and discards all history.
   *
   * Opening a file is not an edit, so there is nothing meaningful to undo back
   * into — the previous project is a different document, and letting Ctrl+Z
   * walk from one into the other would be worse than useless.
   */
  reset(document: Document, label: HistoryLabel = OPEN): void {
    this.checkDocument(document);
    this.resourceLimit = null;
    this.transaction = null;
    this.past = [];
    this.future = [];
    this.present = { document, selection: EMPTY_SELECTION, label };
    for (const listener of this.resetListeners) listener();
    this.emit();
  }

  /**
   * Selection changes do not enter history on their own — an accidental click
   * should not consume an undo — but the selection at each step is remembered,
   * so undoing a delete brings back what was deleted, still selected.
   */
  setSelection(selection: Selection): void {
    const held = heldSelection(selection, this.present.document.project);
    if (held === null) return;
    this.present = { ...this.present, selection: held };
    this.emit();
  }

  /** Picks features, and drops any part heading that was picked. */
  select(ids: Iterable<FeatureId>): void {
    this.setSelection({ parts: new Set(), features: new Set(ids) });
  }

  /** Picks parts, and drops any features that were picked. */
  selectParts(ids: Iterable<PartId>): void {
    this.setSelection({ parts: new Set(ids), features: new Set() });
  }

  clearSelection(): void {
    this.setSelection(EMPTY_SELECTION);
  }

  selectGuide(id: string): void {
    this.setSelection({ parts: new Set(), features: new Set(), guide: id });
  }

  /** Validate before committing or notifying subscribers; a refusal earns no history. */
  private checkedApply(command: Command, base: Document): Document | null {
    try {
      const applied = command.apply(base);
      // The same project in a new wrapper is a command that changed nothing:
      // answered here, so no command has to remember it.
      const next = applied.project === base.project ? base : applied;
      if (next !== base) this.checkDocument(next);
      const wasLimited = this.resourceLimit !== null;
      this.resourceLimit = null;
      if (wasLimited && next === base) this.emit();
      return next;
    } catch (error) {
      if (!(error instanceof ResourceLimitError)) throw error;
      this.resourceLimit = error;
      this.emit();
      return null;
    }
  }

  private said(event: HistoryEvent): void {
    for (const listener of this.historyListeners) listener(event);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

/**
 * What of a selection the document holds; null when it names nothing that is
 * there. A command refused for a resource limit never makes the ids its caller
 * selects next — an import's pieces — and selecting them must neither report
 * pieces that are not there nor drop what was picked before (QA F7).
 */
function heldSelection(selection: Selection, project: Project): Selection | null {
  if (selection.parts.size === 0 && selection.features.size === 0) return selection;
  const partIds = new Set<PartId>();
  const featureIds = new Set<FeatureId>();
  for (const part of project.parts) {
    partIds.add(part.id);
    for (const feature of part.features) featureIds.add(feature.id);
  }
  const parts = [...selection.parts].filter((id) => partIds.has(id));
  const features = [...selection.features].filter((id) => featureIds.has(id));
  if (parts.length === 0 && features.length === 0) return null;
  if (parts.length === selection.parts.size && features.length === selection.features.size) {
    return selection;
  }
  return { ...selection, parts: new Set(parts), features: new Set(features) };
}

/**
 * The selection an edit leaves behind: what it removed, or hid, is dropped.
 *
 * A selection that outlives its features is one the next keypress acts on
 * unseen — hiding a part once left its outline selected, so Delete removed it
 * with nothing on the canvas to show for it (Q14). Only what the edit itself
 * hid is dropped: a feature the maker picked while already hidden, from the
 * parts panel, stays picked through later edits, because picking it there is
 * how it is shown again.
 */
function keptSelection(selection: Selection, before: Document, after: Document): Selection {
  if (selection.guide !== undefined) {
    return after.project.guides?.some((guide) => guide.id === selection.guide)
      ? selection
      : EMPTY_SELECTION;
  }
  if (selection.parts.size === 0 && selection.features.size === 0) return selection;

  const visibleBefore = new Map<FeatureId, boolean>();
  for (const part of before.project.parts) {
    for (const feature of part.features) visibleBefore.set(feature.id, feature.visible);
  }
  const visibleAfter = new Map<FeatureId, boolean>();
  for (const part of after.project.parts) {
    for (const feature of part.features) visibleAfter.set(feature.id, feature.visible);
  }
  const partsAfter = new Set<PartId>(after.project.parts.map((part) => part.id));

  const features = [...selection.features].filter((id) => {
    const now = visibleAfter.get(id);
    if (now === undefined) return false;
    return now || visibleBefore.get(id) === false;
  });
  const parts = [...selection.parts].filter((id) => partsAfter.has(id));

  if (features.length === selection.features.size && parts.length === selection.parts.size) {
    return selection;
  }
  return { parts: new Set(parts), features: new Set(features) };
}

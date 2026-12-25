import { EPS_LENGTH, approxEq, type Mm } from '@leathercad/core';
import { addSeam, setSeam, type DocumentStore } from '@leathercad/document';
import {
  evaluate,
  resolveSeam,
  seamVerdict,
  type Part,
  type Feature,
  type Project,
  type Seam,
  type SeamAnchor,
  type SeamSide,
} from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';

import type { Translate } from '../../shared/i18n.js';

/** Only explicitly selected hole sets start a seam; choosing a whole piece does not. */
export function sewableIds(project: Project, selected: ReadonlySet<string>): string[] {
  const features = project.parts.flatMap((p) => p.features).filter((f) => selected.has(f.id));
  return features.length >= 1 &&
    features.length <= 2 &&
    features.every((f) => f.kind === 'stitch-hole-set')
    ? features.map((f) => f.id)
    : [];
}

export function holeSets(project: Project): { part: Part; feature: Feature }[] {
  return project.parts.flatMap((part) =>
    part.features.filter((f) => f.kind === 'stitch-hole-set').map((feature) => ({ part, feature })),
  );
}

/** Where a seam's stretch can start and end on a hole set's line, in the order it is walked. */
export function seamAnchors(project: Project, id: string): SeamAnchor[] {
  return placesAlong(project, id).map(({ anchor }) => anchor);
}

interface Place {
  readonly anchor: SeamAnchor;
  readonly atMm: Mm;
}

function lineOf(project: Project, id: string) {
  const entry = evaluate(project)
    .parts.flatMap((p) => p.features)
    .find((f) => f.feature.id === id);
  return entry?.ok === true ? entry : undefined;
}

/**
 * A run's own corners keep their outline's numbers, which need not rise along
 * it: a pocket stitched *Open at the top* meets corner 3, then 4, then 1.
 */
function placesAlong(project: Project, id: string): Place[] {
  const entry = lineOf(project, id);
  if (entry === undefined) return [];
  const corners = entry.anchors
    .flatMap((atMm, anchor) => (atMm === null ? [] : [{ anchor, atMm }]))
    .sort((a, b) => a.atMm - b.atMm);
  if (entry.path.closed) return corners;
  const end = { anchor: 'end' as const, atMm: PathOps.length(entry.path) };
  return [{ anchor: 'start', atMm: 0 }, ...corners, end];
}

/**
 * The stretches a maker is offered: the whole line first, then each part of it
 * from one corner to the next. None is empty, though a run that begins at a
 * corner has both that corner and its start in one place.
 */
export function stretchChoices(project: Project, id: string) {
  const closed = lineOf(project, id)?.path.closed === true;
  const places = placesAlong(project, id);
  const stretches: SeamSide['stretch'][] = [];
  if (closed) stretches.push({ kind: 'whole' });
  const parts = places.flatMap((from, i) => {
    const to = places[i + 1] ?? (closed ? places[0] : undefined);
    if (to === undefined || (to !== from && approxEq(from.atMm, to.atMm, EPS_LENGTH))) return [];
    return [{ kind: 'between' as const, fromAnchor: from.anchor, toAnchor: to.anchor }];
  });
  if (!closed && parts.length > 1) {
    stretches.push({ kind: 'between', fromAnchor: 'start', toAnchor: 'end' });
  }
  stretches.push(...parts);
  return stretches.map((stretch) => {
    const side = { holeSetId: id, stretch };
    const result = resolveSeam(project, { id: 'preview', a: side, b: side });
    return {
      stretch,
      lengthMm: result.ok ? result.a.lengthMm : null,
      count: result.ok ? result.a.holes.length : null,
    };
  });
}

/** The first of `stretchChoices`: all of the line, closed or open. */
export function defaultSide(project: Project, id: string): SeamSide {
  return {
    holeSetId: id,
    stretch: stretchChoices(project, id)[0]?.stretch ?? {
      kind: 'between',
      fromAnchor: 'start',
      toAnchor: 'end',
    },
  };
}

/**
 * Where Sew together… starts: the two selected hole sets, or with one, the
 * first hole set of another piece (QA5). A lone piece keeps its own set on
 * both sides, which the verdict refuses until the maker picks a second stretch.
 */
export function sewingSides(project: Project, a: string, second?: string): Pick<Seam, 'a' | 'b'> {
  const owner = (id: string) => project.parts.find((p) => p.features.some((f) => f.id === id));
  const other = holeSets(project).find(({ part }) => part !== owner(a))?.feature.id;
  return { a: defaultSide(project, a), b: defaultSide(project, second ?? other ?? a) };
}

interface Draft {
  readonly seam: Seam;
  readonly editing: boolean;
}

/** Owns a preview transaction; any outside command, undo or reset cancels it. */
export class SeamWorkflow {
  private current: Draft | null = null;
  private listeners = new Set<() => void>();
  private unsubscribe: () => void;
  constructor(private store: DocumentStore) {
    this.unsubscribe = store.subscribe(() => {
      if (this.current !== null && !store.getState().inTransaction) {
        this.current = null;
        this.emit();
      }
    });
  }
  snapshot = (): Draft | null => this.current;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  open(seam: Seam, editing: boolean): void {
    this.cancel();
    const command = editing ? setSeam(seam) : addSeam(seam);
    const document = this.store.getState().document;
    this.store.begin(command.labelFor?.(document) ?? command.label);
    this.current = { seam, editing };
    this.store.preview(command);
    this.emit();
  }
  update(seam: Seam): void {
    if (this.current === null) return;
    this.current = { ...this.current, seam };
    this.store.preview(this.current.editing ? setSeam(seam) : addSeam(seam));
    this.emit();
  }
  commit(): void {
    if (this.current === null) return;
    if (!seamVerdict(this.store.getState().document.project, this.current.seam).ok) return;
    const draft = this.current;
    const command = draft.editing ? setSeam(draft.seam) : addSeam(draft.seam);
    const label = command.labelFor?.(this.store.committedDocument) ?? command.label;
    this.current = null;
    this.store.begin(label);
    this.current = draft;
    this.store.preview(command);
    this.store.commit();
    // An unchanged edit does not emit a document event.
    this.current = null;
    this.emit();
  }
  cancel(): void {
    if (this.current === null) return;
    this.current = null;
    this.store.rollback();
    this.emit();
  }
  dispose(): void {
    this.cancel();
    this.unsubscribe();
  }
  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

/** A seam being edited, saying of its gusset what the previewed project does. */
export function asPreviewed(project: Project, { gusset: _, ...seam }: Seam): Seam {
  const gusset = project.seams?.find(({ id }) => id === seam.id)?.gusset;
  return gusset === undefined ? seam : { ...seam, gusset };
}

export function seamStretchName(stretch: SeamSide['stretch'], t: Translate): string {
  if (stretch.kind === 'whole') return t('seams.allRound');
  const anchor = (value: SeamAnchor) =>
    typeof value === 'number' ? t('seams.corner', { number: value + 1 }) : t(`seams.${value}`);
  return stretch.kind === 'between'
    ? t('seams.between', { from: anchor(stretch.fromAnchor), to: anchor(stretch.toAnchor) })
    : t('seams.from', { anchor: anchor(stretch.anchor), direction: t(`seams.${stretch.toward}`) });
}

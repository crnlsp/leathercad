import { EPS_LENGTH, quantise, type Mm } from '@leathercad/core';
import { MatOps, PathOps, RectOps, Vec2Ops, type Mat2x3, type Path } from '@leathercad/geometry';

import type { ResolvedFeature, ResolvedPart, ResolvedProject } from './evaluate.js';
import type { FeatureId, FoldHardware, HardwareHole, PartId } from './feature.js';
import { hardwareThrough } from './foldedTogether.js';
import { straightLineOf } from './foldOpening.js';
import {
  foldOriginals,
  hardwareOriginals,
  isPunched,
  shownName,
  type PunchedFeature,
} from './hardware.js';
import { creasesBeside, leatherAlongFold, type Crease } from './leatherAlongFold.js';
import { materialOf, punchedBy, type Material, type PunchedHole } from './material.js';
import { turnedOver } from './mirroredPair.js';
import { resolveSeam } from './seams.js';

/**
 * Thread, as makers quote it: four times the length stitched, rounded up to the
 * next 10 cm (product-roadmap decision 8). An estimate — it knows nothing of
 * thickness, stitch style or waste — and the app says so, with this rule.
 */
export const THREAD_STITCH_FACTOR = 4;
export const THREAD_ROUND_MM: Mm = 100;

export interface ProductionPiece {
  readonly partId: PartId;
  readonly name: string;
  readonly quantity: number;
  /** Of the quantity, how many are cut with the template turned over (Q21). */
  readonly turnedOver: number;
  /** Holes in one piece: stitch holes and rows of holes, as the job's totals count them. */
  readonly holes: number;
  /** One piece's leather: the outline's area less its cut-outs. Never negative. */
  readonly areaMm2: number;
}

/**
 * One thing to buy, as its holes say it (9.38). By the maker's name for it and
 * its width: two widths under one name are two things in the shop, and one snap
 * whose two halves take two punches is one. Without a name, by what its holes
 * are for and how wide they are punched, which is all there is to go by. Or as a
 * fold that goes round it says it (9.39): by its name, its inside and its wire.
 */
type HardwareKind =
  | { readonly name: string; readonly widthMm: Mm }
  | FoldHardware
  | {
      readonly name: null;
      readonly hardwareType: HardwareHole['hardwareType'];
      readonly diameterMm: Mm;
    };

/** One line of the list to buy from. */
export type HardwareLine = HardwareKind & {
  /** Every hole it goes in, every piece cut included. None for a ring or a buckle. */
  readonly holes: number;
  /**
   * How many to buy: one for each crease that goes round one, and one for each
   * hole, but a hole counted with another adds none, nor does one that a fold
   * lays on its counterpart (`hardwareThrough`). **0** when each of its holes is
   * counted with another: a line still, since a maker may have said so of both.
   */
  readonly pieces: number;
};

/**
 * What the pattern asks of the bench, computed from the evaluated project and
 * never stored (invariant 4). Numbers only: the app words them (ADR 0018).
 *
 * A piece is **cut** when it has a visible, closed outer outline, as the sheets
 * print one; a label, a hidden or an open outline is not leather. Everything
 * here counts cut pieces only, each times its quantity.
 */
export interface ProductionSummary {
  /** Cut pieces, in the parts list's order. */
  readonly pieces: readonly ProductionPiece[];
  /** Pieces to cut, each times its quantity. */
  readonly toCut: number;
  /** Holes to punch, each set times its piece's quantity. */
  readonly holes: number;
  /** What to buy: what has a name by name, then the rest by type and hole. */
  readonly hardware: readonly HardwareLine[];
  /** Length to stitch, a seam's stretch counted once (see `stitchingOf`). */
  readonly stitchingMm: Mm;
  /** **An estimate**: `THREAD_STITCH_FACTOR` × stitching, rounded up to `THREAD_ROUND_MM`. */
  readonly threadMm: Mm;
  /** Net leather, never "how much to buy": waste, grain and flaws are the maker's. */
  readonly leatherMm2: number;
}

export function productionSummary(resolved: ResolvedProject): ProductionSummary {
  const pieces: ProductionPiece[] = [];
  const hardware = new Map<string, HardwareLine>();
  /** Each name by its look, as one of its holes or folds has it typed. */
  const typed = new Map<string, string>();
  const sets = new Map<FeatureId, StitchedSet>();
  const originalOf = hardwareOriginals(resolved.project);
  const originalFold = foldOriginals(resolved.project);

  const list = (kind: HardwareKind, holes: number, pieces: number): void => {
    const look = kind.name === null ? null : lookOf(kind.name);
    const key = JSON.stringify({ ...kind, name: look });
    if (kind.name !== null && look !== null) {
      // The last in code order, whichever is read first: of two that differ in
      // spaces, the one with fewer.
      const other = typed.get(look) ?? '';
      typed.set(look, kind.name > other ? kind.name : other);
    }
    const known = hardware.get(key) ?? { ...kind, holes: 0, pieces: 0 };
    hardware.set(key, { ...known, holes: known.holes + holes, pieces: known.pieces + pieces });
  };

  for (const part of resolved.parts) {
    const { quantity } = part.part;
    const outer = part.features.find(
      (entry) => entry.ok && entry.feature.kind === 'cut-contour' && entry.feature.role === 'outer',
    );
    if (outer === undefined || !outer.ok || !outer.feature.visible || !outer.path.closed) continue;

    // Each hole with its counterparts, whose hardware is their original's (9.3a).
    const punched = new Map<FeatureId, PunchedGroup>();
    const material = materialOf(part);
    const shown = part.features.filter(({ feature }) => feature.visible);
    let holes = 0;
    for (const entry of shown) {
      if (!entry.ok) continue;
      holes += entry.holes?.count ?? 0;
      if (entry.feature.kind === 'stitch-hole-set') {
        sets.set(entry.feature.id, { lengthMm: PathOps.length(entry.path), quantity });
      } else if (isPunched(entry.feature)) {
        const original = originalOf(entry.feature);
        const group = punched.get(original.id);
        if (group !== undefined) {
          group.features.push(placesOf(entry));
          continue;
        }
        const kind = hardwareKind(original, entry.path);
        if (kind !== null)
          punched.set(original.id, { original, kind, features: [placesOf(entry)] });
      } else if (entry.feature.kind === 'fold-line') {
        const { holds } = originalFold(entry.feature);
        if (holds === undefined) continue;
        const beside = creasesBeside(entry.feature, shown, originalFold);
        if (!isListedBefore(material, entry.path, beside)) list(ringKind(holds), 0, quantity);
      }
    }

    const folds = foldsOf(part);
    for (const { original, kind, features } of punched.values()) {
      const toBuy = isCountedElsewhere(original) ? 0 : hardwareThrough(features, folds);
      list(kind, sum(features, (each) => each.length) * quantity, toBuy * quantity);
    }

    const cutOut = material.holes.reduce(
      (sum, hole) => sum + (hole.closed ? PathOps.area(hole) : 0),
      0,
    );
    pieces.push({
      partId: part.part.id,
      name: part.part.name,
      quantity,
      turnedOver: turnedOver(part.part),
      holes,
      areaMm2: Math.max(0, PathOps.area(outer.path) - cutOut),
    });
  }

  const stitchingMm = stitchingOf(resolved, sets);
  return {
    pieces,
    toCut: sum(pieces, (p) => p.quantity),
    holes: sum(pieces, (p) => p.holes * p.quantity),
    hardware: [...hardware.values()]
      .map((line) =>
        line.name === null ? line : { ...line, name: typed.get(lookOf(line.name)) ?? line.name },
      )
      .sort(inListOrder),
    stitchingMm,
    threadMm:
      stitchingMm <= EPS_LENGTH
        ? 0
        : Math.ceil((THREAD_STITCH_FACTOR * stitchingMm - EPS_LENGTH) / THREAD_ROUND_MM) *
          THREAD_ROUND_MM,
    leatherMm2: sum(pieces, (p) => p.areaMm2 * p.quantity),
  };
}

/** The holes of one original in one piece: its own, and each counterpart's. */
interface PunchedGroup {
  readonly original: PunchedFeature;
  readonly kind: HardwareKind;
  readonly features: (readonly PunchedHole[])[];
}

interface StitchedSet {
  readonly lengthMm: Mm;
  readonly quantity: number;
}

/**
 * Where the needle goes: every hole set's line times its piece's quantity — but
 * a seam sews two sets with one thread, so its stretch counts once, for as many
 * times as both pieces are cut (the one cut more often rides along through the
 * same holes: two pockets on one outer). What a seam leaves of a set counts as
 * the set on its own.
 */
function stitchingOf(resolved: ResolvedProject, sets: ReadonlyMap<FeatureId, StitchedSet>): Mm {
  const covered = new Map<FeatureId, Mm>();
  let total = 0;

  for (const seam of resolved.project.seams ?? []) {
    const walked = resolveSeam(resolved.project, seam);
    const a = sets.get(seam.a.holeSetId);
    const b = sets.get(seam.b.holeSetId);
    if (!walked.ok || a === undefined || b === undefined) continue;
    const stretchMm = Math.max(walked.a.lengthMm, walked.b.lengthMm);
    total += stretchMm * Math.min(a.quantity, b.quantity);
    for (const id of [seam.a.holeSetId, seam.b.holeSetId]) {
      covered.set(id, (covered.get(id) ?? 0) + stretchMm);
    }
  }

  for (const [id, set] of sets) {
    total += Math.max(0, set.lengthMm - (covered.get(id) ?? 0)) * set.quantity;
  }
  return total;
}

/**
 * What a hole is bought for, read from its original and the path it cuts; null
 * for a row that names no hardware, whose holes a belt's buckle goes through.
 *
 * A name is read as `setFastener` and its field would have kept it, so spaces a
 * file has round one do not make a second line of it.
 */
function hardwareKind(original: PunchedFeature, path: Path): HardwareKind | null {
  const { fastener } = original;
  if (fastener !== undefined) {
    return { name: shownName(fastener.name), widthMm: quantise(fastener.widthMm) };
  }
  const box = PathOps.bbox(path);
  if (original.kind === 'hole-row' || box === null) return null;
  const { hardwareType } = original;
  return { name: null, hardwareType, diameterMm: quantise(box.maxX - box.minX) };
}

/** What a fold goes round, read as `hardwareKind` reads a hole's. */
const ringKind = ({ name, insideMm, thicknessMm }: FoldHardware): FoldHardware => ({
  name: shownName(name),
  insideMm: quantise(insideMm),
  thicknessMm: quantise(thicknessMm),
});

/** Whether a fold is more of a crease whose ring is listed at an earlier fold (`isRepeat`). */
const isListedBefore = (material: Material, path: Path, beside: readonly Crease[]): boolean =>
  // Most rings are said once, and then there is no leather to read.
  beside.some((other) => other.isSameRingBefore) &&
  leatherAlongFold(material, path, beside)?.isRepeat === true;

/**
 * A name as it looks, to tell names apart by: two that differ only in how many
 * spaces part their words, or in how an accent is encoded, are one to a reader.
 */
function lookOf(name: string): string {
  return name.normalize('NFC').replace(/\s+/gu, ' ');
}

/** Numbers in a name are read as numbers; the language is fixed, so one project has one order. */
const byName = new Intl.Collator('en', { numeric: true });

function inListOrder(a: HardwareLine, b: HardwareLine): number {
  if (a.name === null || b.name === null) {
    if (a.name !== null) return -1;
    if (b.name !== null) return 1;
    return a.hardwareType.localeCompare(b.hardwareType) || a.diameterMm - b.diameterMm;
  }
  const [ofA, ofB] = [sizesOf(a), sizesOf(b)];
  return byName.compare(a.name, b.name) || ofA.mm - ofB.mm || ofA.wireMm - ofB.wireMm;
}

/** The sizes one name's lines go by. At one size, what goes in holes is before a ring. */
const sizesOf = (kind: Extract<HardwareKind, { readonly name: string }>) =>
  'insideMm' in kind
    ? { mm: kind.insideMm, wireMm: kind.thicknessMm }
    : { mm: kind.widthMm, wireMm: 0 };

/** The maker's word that its hardware is counted at another hole (9.38). */
function isCountedElsewhere(original: PunchedFeature): boolean {
  return original.kind === 'hardware-hole' && original.countedElsewhere === true;
}

/**
 * Where a hardware hole or a row is punched. A hardware hole is one, whatever a
 * file has drawn for it, so it is read from the box round it, as its size is.
 */
function placesOf(entry: Extract<ResolvedFeature, { ok: true }>): readonly PunchedHole[] {
  if (entry.feature.kind === 'hole-row') return punchedBy(entry);
  const box = PathOps.bbox(entry.path);
  return box === null ? [] : [{ centre: RectOps.centre(box), radiusMm: RectOps.width(box) / 2 }];
}

/**
 * A mirror about each fold the piece can be laid flat along: a bent one has no
 * line. Hidden ones too, as every rule reads them.
 */
function foldsOf(part: ResolvedPart): readonly Mat2x3[] {
  return part.features.flatMap((entry) => {
    const line = entry.ok && entry.feature.kind === 'fold-line' ? straightLineOf(entry.path) : null;
    return line === null ? [] : [MatOps.fromMirror(line.origin, Vec2Ops.angleOf(line.direction))];
  });
}

function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

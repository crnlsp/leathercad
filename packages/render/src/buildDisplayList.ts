import type { LengthUnit } from '@leathercad/core';
import {
  alignmentMarks,
  grainMark,
  draftDimensionLine,
  hardwareOriginals,
  isHolesAlongALine,
  isPunched,
  punchedBy,
  type Diagnostic,
  type Feature,
  type FeatureId,
  type ResolvedPart,
  type ResolvedProject,
  type Severity,
} from '@leathercad/domain';
import {
  MatOps,
  PathOps,
  RectOps,
  Shapes,
  arc,
  line as segment,
  open,
  type Path,
  type Rect,
  type Vec2,
} from '@leathercad/geometry';
import { FONT, layoutText } from '@leathercad/typography';

import {
  ROLE_STROKES,
  boardTextItem,
  dotsItem,
  fillItem,
  foldTickItem,
  hatchItem,
  linkTickItem,
  markerItem,
  pathItem,
  placedTextItem,
  slitsItem,
  type DisplayItem,
  type DisplayList,
} from './displayList.js';
import { alignmentTick } from './alignmentTick.js';
import { grainArrow } from './grainArrow.js';
import { skiveTicks } from './skiveTicks.js';
import { captionStacks } from './captions.js';
import { dimensionNumber } from './dimensionNumber.js';
import { takenRoom, widthPx } from './textBox.js';
import {
  foldTicksAlong,
  linkTickOn,
  nominalTooth,
  roundHoleRadiusMm,
  slitsFor,
} from './leather.js';
import {
  CANVAS,
  DIMENSION_MARKS,
  FASTENER_LINE,
  GROUND,
  ROLE_STYLES,
  STATE,
} from './theme/index.js';
import { TRUE_SIZE_CSS_PX_PER_MM, cssPxPerMm, visibleBoundsMm, type ViewportView } from './view.js';

/** What a piece is called on the board: its name and size, and the detail under them (R-01). */
export interface Caption {
  /** "Card pocket ×2". */
  readonly name: string;
  /** "95 × 60 mm", quietly after the name; null for a piece with no outline. */
  readonly size: string | null;
  /** "52 holes · pitch 3.85 mm"; null with nothing to add. */
  readonly detail: string | null;
}

export interface BuildOptions {
  /** Haloed beneath, never repainted (UI Foundations §8.4). */
  readonly selected?: ReadonlySet<FeatureId>;
  /** The feature under the pointer: a fainter halo than selection. */
  readonly hovered?: FeatureId | null;
  /**
   * What is wrong with the design, from `diagnose`.
   *
   * Anything with a location is marked on the canvas by a severity marker at
   * its evidence — including the geometry a **failed** feature was being built
   * from, which is what keeps a feature that cannot resolve from simply
   * vanishing (domain-model.md §4.4), without painting its healthy source red.
   */
  readonly diagnostics?: readonly Diagnostic[];
  /**
   * The words of each piece's caption, which the app supplies: a caption on the
   * board is the interface's, and this package holds no sentence for it (R-01,
   * ADR 0018). Absent, no piece is captioned.
   */
  readonly caption?: (part: ResolvedPart) => Caption;
  /**
   * The camera. With it, a caption whose piece's top is off the canvas pins to
   * the canvas's top-left (R-01), and the zoom is read from it.
   */
  readonly view?: ViewportView;
  /**
   * The zoom, in CSS pixels per millimetre (`cssPxPerMm`), which picks the
   * zoom band (§9.3), spaces the fold ticks and turns the board's words'
   * pixels into millimetres. Absent, the camera's; with no camera, the working
   * zoom — what a test or an export of the screen wants.
   */
  readonly pxPerMm?: number;
  /**
   * The unit a dimension's number is shown in (9.32). In inches it names it,
   * `3.75 in`: the same dimension prints a bare number of millimetres, and the
   * two must never be taken for one another. Absent, or in millimetres, it is
   * the number evaluation laid out, as it prints.
   */
  readonly lengthUnit?: LengthUnit;
  /**
   * What the app lays over the pattern that is not of it: where a taped
   * piece's sheets will join (7.4b). Over the pieces and their lines, and under
   * every word, which are drawn after the lines; its own words are left out
   * where a caption, a number or a marker is.
   */
  readonly furniture?: readonly DisplayItem[];
}

/** How a problem marks the drawing: the severity's value on the ground. */
export const DIAGNOSTIC_COLOURS: Readonly<Record<Severity, string>> = STATE.ground;

/**
 * Turns an evaluated project into something drawable.
 *
 * The one place a layer role becomes an appearance. Because the role is
 * decided by the domain, the user never picks a stroke style: a cut line is
 * solid because it is a cut line.
 */
export function buildDisplayList(
  resolved: ResolvedProject,
  options: BuildOptions = {},
): DisplayList {
  const selected = options.selected ?? new Set<FeatureId>();
  const zoom =
    options.pxPerMm ??
    (options.view === undefined ? CANVAS.bands.workingPxPerMm : cssPxPerMm(options.view));
  const overview = zoom < CANVAS.bands.overviewBelowPxPerMm;
  const words = boardWords(zoom, options.view);
  const items: DisplayItem[] = [];
  /**
   * The pieces themselves (R-02), beneath everything on the board, so one
   * piece laid over another never hides its lines.
   */
  const pieces: DisplayItem[] = [];
  const hidden = new Set<FeatureId>();
  /** Each piece's caption and box, placed once every piece is known (U17). */
  const captioned: { readonly caption: Caption; readonly bounds: Rect }[] = [];
  /** The room each dimension's number takes, halo and all. */
  const values: Rect[] = [];

  // What every feature resolved to, so a seam allowance can find the stitching
  // it grew from.
  const resolvedPaths = new Map<FeatureId, Path>();
  for (const part of resolved.parts) {
    for (const entry of part.features) {
      if (entry.ok) resolvedPaths.set(entry.feature.id, entry.path);
    }
  }

  /**
   * A halo beneath a line: the accent, broad and translucent, laid down before
   * the line so the role colour and dash stay exactly as they are (§8.4).
   */
  const halo = (id: FeatureId, path: Path, locked: boolean): void => {
    const band = selected.has(id)
      ? { colour: CANVAS.halo.selected, widthPx: CANVAS.halo.widthPx }
      : options.hovered !== id
        ? null
        : {
            colour: locked ? CANVAS.halo.locked : CANVAS.halo.hover,
            widthPx: CANVAS.halo.hoverWidthPx,
          };
    if (band === null) return;
    items.push(pathItem('construction', path, { ...band, dashPx: [] }));
    // A locked line pointed at says why a click passes over it (U.22).
    if (locked && !selected.has(id)) {
      const box = PathOps.bbox(path);
      if (box !== null) padlock.push(...padlockAt({ x: box.maxX, y: box.maxY }, zoom));
    }
  };
  // On top of everything, as a marker is.
  const padlock: DisplayItem[] = [];

  const hardwareOf = hardwareOriginals(resolved.project);

  // Alignment marks (9.13) are the seam's, drawn on each piece they fall on.
  const marks = alignmentMarks(resolved);

  for (const part of resolved.parts) {
    const drawn: Rect[] = [];
    // Bands and hatches: beneath every halo and line in the part, so nothing
    // drawn on top of a region is tinted by it.
    const beneath: DisplayItem[] = [];
    // How wide each hole's hardware is, over every halo in the part.
    const caps: DisplayItem[] = [];
    const partStart = items.length;
    // The leather: the outline, and the cut-outs it is left open at.
    let outline: Path | null = null;
    const cutOuts: Path[] = [];

    for (const entry of part.features) {
      if (!entry.feature.visible) hidden.add(entry.feature.id);
      if (!entry.ok || !entry.feature.visible) continue;

      const box = PathOps.bbox(entry.path);
      if (box !== null) drawn.push(box);
      const id = entry.feature.id;
      const { feature } = entry;

      // A label draws its words. The layout came from evaluation, so the
      // canvas and the printed sheet place the same glyphs in the same spots.
      if (entry.text !== undefined) {
        if (entry.feature.kind === 'measurement') {
          // A dimension halos its dimension line only: extension lines, arrows
          // and the number stay untouched (§8.4). The dimension line is the
          // middle of the three segments evaluation builds.
          const line = entry.path.segments[1];
          if (line !== undefined) halo(id, { closed: false, segments: [line] }, feature.locked);
        } else {
          halo(id, entry.path, feature.locked);
        }
        // A label's `path` is the box its words occupy, which is for selection
        // and bounds and must never be drawn. A **dimension** is the other
        // case: its path is the dimension line and its two extension lines,
        // and a number floating with no line under it says nothing about what
        // it measures.
        if (entry.feature.kind !== 'measurement') {
          items.push(placedTextItem(entry.role, entry.text));
          continue;
        }
        // Its number is the board's own: the same size at every zoom, centred
        // on the line (R-01). Paper sets the glyphs evaluation laid out.
        const [extensionFrom, dimensionLine, extensionTo] = entry.path.segments;
        if (
          extensionFrom === undefined ||
          dimensionLine?.kind !== 'line' ||
          extensionTo === undefined
        ) {
          continue;
        }
        const unit = options.lengthUnit ?? 'mm';
        const shown = dimensionNumber(
          entry.text.layout.text,
          entry.path,
          entry.feature.source,
          unit,
        );
        const value = unit === 'mm' ? shown : `${shown} ${unit}`;
        const colour = ROLE_STROKES[entry.role].colour;
        // Drawn like drafting (4.10b): arrowheads, and the line broken where
        // the number sits, or the number beside it when the line is too short
        // for it — the marks as constant on screen as the number.
        const { arrow } = DIMENSION_MARKS;
        const drafted = draftDimensionLine(dimensionLine, {
          arrowLengthMm: arrow.lengthPx / zoom,
          arrowWidthMm: arrow.widthPx / zoom,
          gapMm: words.valueRoomMm(value),
        });
        const number = words.value(drafted.number, value, entry.text.rotationRad, colour);
        for (const extension of [extensionFrom, extensionTo]) {
          items.push(pathItem(entry.role, { closed: false, segments: [extension] }));
        }
        for (const piece of drafted.lines) items.push(pathItem(entry.role, piece));
        items.push(fillItem(entry.role, drafted.arrowheads, colour));
        items.push(number.item);
        // It counts towards the part's extent, as it does on paper: the
        // caption goes above it, and above an arrowhead turned outside.
        values.push(number.box);
        drawn.push(number.box, ...drafted.arrowheads.flatMap((head) => PathOps.bbox(head) ?? []));
        continue;
      }

      // How wide the hardware is, round each hole it is for (9.3a). The board's
      // alone: `packages/export` reads no fastener.
      const fastener = isPunched(feature) ? hardwareOf(feature).fastener : undefined;
      if (fastener !== undefined) {
        for (const { centre } of punchedBy(entry)) {
          const cap = Shapes.circle(centre, fastener.widthMm / 2);
          caps.push(pathItem(entry.role, cap, FASTENER_LINE));
        }
      }

      // A hole set is haloed along the line its holes are placed on — a halo
      // per hole is a cloud of blobs — and the holes stay as they are (§8.4).
      if (entry.holes !== undefined) {
        halo(id, entry.path, feature.locked);
        const { radiusMm } = entry.holes;
        if (radiusMm !== undefined) {
          // A row of punched holes (4.14): each a circle at its true size, as
          // a hardware hole is, at every zoom — a 4 mm punch and a 6 mm one
          // are not the same hole. The line they sit on draws itself.
          for (const hole of entry.holes.holes) {
            items.push(pathItem(entry.role, Shapes.circle(hole.point, radiusMm)));
          }
        } else if (overview) {
          // Zoomed out, the holes stop being drawn and the set renders as its
          // stitch line, in stitch blue: still stitching, on the stitch line,
          // only less detailed (§9.3).
          items.push(
            pathItem(entry.role, entry.path, {
              colour: ROLE_STROKES.stitch.colour,
              dashMm: ROLE_STYLES.stitch.dashMm,
            }),
          );
        } else {
          // Each hole as the iron's tooth cuts it (9.26), or, where the iron
          // was not said, F.7's nominal slit sized from the iron's pitch — not
          // the spacing achieved (D26). A mirrored set carries its source's.
          const { holes, tooth, pitchMm, achievedPitchMm } = entry.holes;
          if (tooth?.kind === 'round') {
            const radius = roundHoleRadiusMm(tooth.diameterMm, zoom);
            for (const hole of holes) {
              items.push(pathItem(entry.role, Shapes.circle(hole.point, radius)));
            }
          } else {
            const slit = tooth ?? nominalTooth(pitchMm ?? achievedPitchMm);
            const { slits, widthPx } = slitsFor(holes, slit, zoom);
            items.push(slitsItem(slits, widthPx));
          }
        }
        continue;
      }

      // A seam allowance is the material between the stitching and the edge
      // grown from it, so it is drawn as that band (F.7). Both are closed:
      // 4.9 refuses an allowance on an open line or a partial run.
      const stitching = allowanceSource(feature);
      const stitchPath = stitching === null ? undefined : resolvedPaths.get(stitching);
      if (stitchPath !== undefined && stitchPath.closed && entry.path.closed) {
        beneath.push(fillItem(entry.role, [entry.path, stitchPath], CANVAS.allowance));
      }
      // A cut-out is removal, not boundary: hatched inward (§8.2).
      if (feature.kind === 'cut-contour' && feature.role === 'inner' && entry.path.closed) {
        beneath.push(hatchItem(entry.path));
        cutOuts.push(entry.path);
      }
      // A part has one outline (S5); were a file to hold two, the first is
      // the leather, as `materialOf` reads it.
      if (feature.kind === 'cut-contour' && feature.role === 'outer' && entry.path.closed) {
        outline ??= entry.path;
      }

      halo(id, entry.path, feature.locked);
      items.push(pathItem(entry.role, entry.path));
      // A skive band is hatched across, between its inner edge and the edge
      // it is thinned along (9.21), as it prints.
      for (const tick of skiveTicks(entry, part)) items.push(pathItem(entry.role, tick));

      // A fold says which way it folds, on the drawing itself (F.7).
      if (feature.kind === 'fold-line') {
        for (const at of foldTicksAlong(entry.path, zoom)) {
          items.push(foldTickItem(at, feature.direction));
        }
      }
      // Derived is a state, not a colour: the line keeps its role and wears a
      // link (§8.3).
      if (isLinked(feature)) {
        const tick = linkTickOn(entry.path);
        if (tick !== null) items.push(linkTickItem(entry.role, tick.at, tick.tangent));
      }
    }
    items.push(...caps);
    for (const mark of marks) {
      if (mark.partId === part.part.id) items.push(pathItem('mark', alignmentTick(mark)));
    }
    const grain = grainMark(part);
    if (grain !== null) for (const path of grainArrow(grain)) items.push(pathItem('mark', path));
    items.splice(partStart, 0, ...beneath);

    // Filled even-odd, so a cut-out shows the ground through it as a hole in
    // the leather does. The one being worked on — anything in it selected,
    // which a part picked by its heading is — is warmer.
    if (outline !== null) {
      const worked = part.features.some((entry) => selected.has(entry.feature.id));
      pieces.push(
        fillItem(
          'cut',
          [outline, ...cutOuts],
          worked ? GROUND.pieceFillSelected : GROUND.pieceFill,
        ),
      );
    }

    const bounds = RectOps.unionAll(drawn);
    if (options.caption !== undefined && bounds !== null) {
      captioned.push({ caption: options.caption(part), bounds });
    }
  }

  // Drawn last, so a problem is never under the geometry it is about.
  // The evidence keeps its own look; the failure is the marker (§8.5).
  const markers: DisplayItem[] = [];
  for (const diagnostic of options.diagnostics ?? []) {
    if (diagnostic.location === undefined) continue;
    // A warning the maker accepted is quiet on the board too (9.16).
    if (diagnostic.accepted === true) continue;
    if (diagnostic.featureId !== undefined && hidden.has(diagnostic.featureId)) continue;

    const colour = DIAGNOSTIC_COLOURS[diagnostic.severity];
    const isSelected = diagnostic.featureId !== undefined && selected.has(diagnostic.featureId);
    const { location } = diagnostic;
    if (location.kind === 'path') {
      const measure = PathOps.measure(location.path);
      markers.push(
        markerItem(
          measure.pointAtDistance(measure.totalLength() / 2),
          diagnostic.severity,
          colour,
          isSelected,
        ),
      );
    } else if (location.points.length > 0) {
      // The points are the problem itself — the holes off the material, the
      // crossing — so they are shown, and the marker points at the first.
      markers.push(dotsItem('construction', location.points, 3, colour));
      markers.push(markerItem(location.points[0]!, diagnostic.severity, colour, isSelected));
    }
  }

  // Stacked pieces share one stack of captions above them all (U17), so no
  // caption is written over another, or over the holes of the piece beneath.
  const captions: PlacedCaption[] = [];
  for (const { members, topMm } of captionStacks(captioned.map(({ bounds }) => bounds))) {
    let liftPx = 0;
    for (const member of members) {
      const { caption, bounds } = captioned[member]!;
      const placed = words.caption(caption, { ...bounds, maxY: topMm }, liftPx);
      captions.push(placed);
      liftPx += placed.heightPx;
    }
  }
  const markerBoxes = markers.flatMap((item) =>
    item.kind === 'marker' ? [words.markerBox(item.at, item.selected)] : [],
  );
  const { drawn: said, furniture } = words.clear(
    captions,
    [...values, ...markerBoxes],
    options.furniture ?? [],
  );

  return { items: [...pieces, ...items, ...said, ...markers, ...padlock, ...furniture] };
}

/**
 * A padlock (U.22), its body's bottom-left `CANVAS.lock.gapPx` up and right of
 * `corner`: a filled body and a stroked shackle, sized in screen pixels.
 */
function padlockAt(corner: Vec2, pxPerMm: number): DisplayItem[] {
  const { widthPx, heightPx, shackleRadiusPx, shackleLegPx, strokePx, gapPx, colour } = CANVAS.lock;
  const mm = (px: number): number => px / pxPerMm;
  const left = corner.x + mm(gapPx);
  const bottom = corner.y + mm(gapPx);
  const top = bottom + mm(heightPx);
  const centre = { x: left + mm(widthPx) / 2, y: top + mm(shackleLegPx) };
  const r = mm(shackleRadiusPx);
  const shackle = open([
    segment({ x: centre.x + r, y: top }, { x: centre.x + r, y: centre.y }),
    arc(centre, r, 0, Math.PI),
    segment({ x: centre.x - r, y: centre.y }, { x: centre.x - r, y: top }),
  ]);
  return [
    fillItem(
      'construction',
      [Shapes.rect({ x: left, y: bottom }, mm(widthPx), mm(heightPx))],
      colour,
    ),
    pathItem('construction', shackle, { colour, widthPx: strokePx, dashPx: [] }),
  ];
}

/** A 12/16 line's baseline, up from the line's bottom: the half-leading and the typeface's descent. */
function baselineAbove(voice: { sizePx: number; lineHeightPx: number }): number {
  const em = (FONT.ascender - FONT.descender) / FONT.unitsPerEm;
  return (
    (voice.lineHeightPx - em * voice.sizePx) / 2 - (FONT.descender / FONT.unitsPerEm) * voice.sizePx
  );
}

/**
 * How far a dimension's number, halo and all, reaches above and below its line
 * on screen, in CSS px: the box the caption clears, and what the selection
 * bar keeps off (U.17) — one measure, so the two cannot disagree.
 */
export function valueReachPx(): { readonly above: number; readonly below: number } {
  const voice = CANVAS.text.value;
  const capital = (FONT.capHeight / FONT.unitsPerEm) * voice.sizePx;
  const halo = CANVAS.text.haloPx;
  return {
    above: voice.lineHeightPx - baselineAbove(voice) - capital / 2 + halo,
    below: capital / 2 + baselineAbove(voice) + halo,
  };
}

type OverlayText = Extract<DisplayItem, { kind: 'overlay-text' }>;

/** A caption's words where they go, before what is in their way is known. */
interface PlacedCaption {
  /** The name's line; always drawn, or a piece has no name. */
  readonly name: DisplayItem;
  /** Null with none of the caption on the canvas, where nothing can meet it. */
  readonly nameBox: Rect | null;
  /** The same line with the size after it; null with no size to say here. */
  readonly sized: Line | null;
  readonly detail: Line | null;
  /** What the caption takes of its stack, gap and all. */
  readonly heightPx: number;
}

/** Words with a number in them, and the box they fill. */
interface Line {
  readonly item: DisplayItem;
  readonly box: Rect;
}

/**
 * The board's own words (R-01), placed at this zoom: each is a constant size on
 * screen, so where it sits in millimetres, and the room it takes, depends on
 * the zoom. Where a caption's or a value's pixels become millimetres.
 */
function boardWords(zoom: number, view: ViewportView | undefined) {
  const { text, caption: spacing } = CANVAS;
  const mm = (px: number): number => px / zoom;
  // A 12/16 line's baseline, up from the line's bottom — 3.5 px for Plex Sans.
  const below = baselineAbove;
  const detailed = (zoom / TRUE_SIZE_CSS_PX_PER_MM) * 100 >= spacing.detailFromPercent;
  // The canvas the drawing is seen through: inside the rulers.
  const visible = view === undefined ? null : visibleBoundsMm(view);
  const area: Rect | null =
    visible === null
      ? null
      : {
          ...visible,
          minX: visible.minX + mm(CANVAS.ruler.leftThicknessPx),
          maxY: visible.maxY - mm(CANVAS.ruler.thicknessPx),
        };
  // How far down from the canvas's top the pinned captions reach, in CSS px.
  let pinnedPx = 0;
  /**
   * The room a dimension's value takes along its line: the number and its
   * halo either side — the break in the line, or what has to fit beside it.
   */
  const valueRoomMm = (words: string): number =>
    layoutText(words, mm(text.value.sizePx)).widthMm + 2 * mm(text.haloPx);

  /** A line's box: `leftPx` to `rightPx` along from `at`, its baseline's start. */
  const lineBox = (at: Vec2, leftPx: number, rightPx: number): Rect => ({
    minX: at.x + mm(leftPx),
    maxX: at.x + mm(rightPx),
    minY: at.y - mm(below(text.name)),
    maxY: at.y + mm(text.name.lineHeightPx - below(text.name)),
  });

  // One label said at every join, and measured once.
  const furnitureWidths = new Map<string, number>();
  const furnitureWidthPx = (words: string, sizePx: number): number => {
    const known = furnitureWidths.get(words) ?? widthPx(words, { weight: 500, sizePx }).most;
    furnitureWidths.set(words, known);
    return known;
  };
  /** A furniture label's box, hung from its place, or level with it to its right. */
  const furnitureBox = ({ at, text: words, sizePx, align }: OverlayText): Rect => {
    const wide = mm(furnitureWidthPx(words, sizePx));
    const high = mm(text.name.lineHeightPx);
    const minX = align === 'center' ? at.x - wide / 2 : at.x;
    const maxY = align === 'center' ? at.y : at.y + high / 2;
    return { minX, maxX: minX + wide, minY: maxY - high, maxY };
  };

  return {
    /**
     * A dimension's value, centred on its line's middle and turned along it,
     * its baseline half a capital below the line so the figures sit on the
     * line. With the room it takes, halo and all, for the caption to clear.
     */
    value(middle: Vec2, words: string, rotationRad: number, colour: string) {
      const voice = text.value;
      const capital = (FONT.capHeight / FONT.unitsPerEm) * voice.sizePx;
      const turn = MatOps.fromRotationAround(middle, rotationRad);
      const halfWidth = valueRoomMm(words) / 2;
      const reach = valueReachPx();
      const box = RectOps.transform(
        {
          minX: middle.x - halfWidth,
          maxX: middle.x + halfWidth,
          minY: middle.y - mm(reach.below),
          maxY: middle.y + mm(reach.above),
        },
        turn,
      );
      const at = MatOps.apply(turn, { x: middle.x, y: middle.y - mm(capital / 2) });
      const item = boardTextItem(at, words, voice, colour, { align: 'center', rotationRad });
      return { item, box };
    },

    valueRoomMm,

    /**
     * A piece's caption: its name and size over its detail, left-aligned above
     * the piece. Below 40 % the detail goes, and the size stays only where the
     * line is no longer than the piece, so an overview has the sizes of the
     * pieces with room for them and is no more crowded than by the names.
     * `clear` has the last word on both. Once it would run under the ruler —
     * the piece's top off the canvas, or so near it that the name would hide —
     * while the piece is still on the canvas, pinned to the canvas's top-left,
     * under any caption pinned there already. `liftPx` higher, above the
     * captions stacked under it (U17); with the room it takes, gap and all.
     */
    caption(caption: Caption, bounds: Rect, liftPx: number): PlacedCaption {
      const line = text.name.lineHeightPx;
      const lines = caption.detail !== null && detailed ? 2 : 1;

      // The first line's baseline, and the left edge of both.
      let x = bounds.minX;
      let first = bounds.maxY + mm(liftPx + spacing.gapPx + below(text.name) + (lines - 1) * line);
      // Pinned once the caption would run under the ruler — the piece's top
      // off the canvas, or so near its top that the name would be hidden —
      // while the piece is still on the canvas.
      const top = bounds.maxY + mm(liftPx + spacing.gapPx + lines * line);
      if (area !== null && top > area.maxY && RectOps.intersects(bounds, area)) {
        x = area.minX + mm(spacing.insetPx);
        first = area.maxY - mm(pinnedPx + spacing.insetPx + line - below(text.name));
        pinnedPx += lines * line + spacing.gapPx;
      }

      const at = { x, y: first };
      const under = { x, y: first - mm(line) };
      const { name, size, detail } = caption;
      const heightPx = lines * line + spacing.gapPx;
      const named = boardTextItem(at, name, text.name, GROUND.ink);
      // Off the canvas, and nothing on it: not measured.
      if (
        area !== null &&
        (x > area.maxX || first - mm(line * 2) > area.maxY || first + mm(line) < area.minY)
      ) {
        return { name: named, nameBox: null, sized: null, detail: null, heightPx };
      }

      const nameWidth = widthPx(name, text.name);
      const sizeEndPx = nameWidth.most + spacing.sizeGapPx + widthPx(size ?? '', text.meta).most;
      const then = {
        text: size ?? '',
        weight: text.meta.weight,
        colour: GROUND.label,
        gapPx: spacing.sizeGapPx,
      };
      return {
        name: named,
        nameBox: lineBox(at, 0, nameWidth.most),
        sized:
          size !== null && (detailed || sizeEndPx <= RectOps.width(bounds) * zoom)
            ? {
                item: boardTextItem(at, name, text.name, GROUND.ink, { then }),
                // From where the name can end soonest.
                box: lineBox(at, nameWidth.least + then.gapPx, sizeEndPx),
              }
            : null,
        detail:
          detail !== null && detailed
            ? {
                item: boardTextItem(under, detail, text.meta, GROUND.label),
                box: lineBox(under, 0, widthPx(detail, text.meta).most),
              }
            : null,
        heightPx,
      };
    },

    /**
     * The captions as they are drawn: every name, and a size or a detail only
     * where all of it can be read. A halo laid over the end of one, or the
     * canvas ending in it, leaves a shorter number that looks whole — a
     * 30 × 150 mm strap read 30 × 15. So each is drawn clear of `blocked`, of
     * the other captions and of the canvas's edge, or not at all, and its line
     * is left empty. Names first, then sizes, then details; of two that want
     * the same place, the first piece's. The furniture's words last of all.
     */
    clear(
      captions: readonly PlacedCaption[],
      blocked: readonly Rect[],
      furniture: readonly DisplayItem[],
    ): { readonly drawn: DisplayItem[]; readonly furniture: DisplayItem[] } {
      const taken = takenRoom(mm(text.name.lineHeightPx));
      for (const box of blocked) taken.take(box);
      for (const by of captions) if (by.nameBox !== null) taken.take(by.nameBox, by);
      const halo = mm(text.haloPx);
      const drawnBy = (part: 'sized' | 'detail') =>
        captions.map((by) => {
          const line = by[part];
          if (line === null) return null;
          const { box } = line;
          if (area !== null && (box.minX < area.minX || box.maxX > area.maxX)) return null;
          const room = { ...box, minX: box.minX - halo, maxX: box.maxX + halo };
          if (!taken.isFree(room, by)) return null;
          taken.take(box, by);
          return line.item;
        });
      const sized = drawnBy('sized');
      const details = drawnBy('detail');
      return {
        drawn: captions.flatMap(({ name }, index) => {
          const detail = details[index] ?? null;
          return [sized[index] ?? name, ...(detail === null ? [] : [detail])];
        }),
        furniture: furniture.filter(
          (item) =>
            item.kind !== 'overlay-text' || taken.isFree(RectOps.expand(furnitureBox(item), halo)),
        ),
      };
    },

    /** The box of what is drawn over the words: a severity glyph, up and right of its evidence (`markerShape`). */
    markerBox(at: Vec2, isSelected: boolean): Rect {
      const { leaderPx, sizePx } = CANVAS.marker;
      const reach = mm(leaderPx + (isSelected ? sizePx : sizePx / 2));
      return { minX: at.x, minY: at.y, maxX: at.x + reach, maxY: at.y + reach };
    },
  };
}

/** The stitch line a seam allowance grew from: an edge offset outward from it. */
function allowanceSource(feature: Feature): FeatureId | null {
  const { source } = feature;
  return feature.kind === 'cut-contour' &&
    source.kind === 'derived' &&
    source.op.type === 'offset' &&
    source.op.side === 'outward'
    ? source.sourceId
    : null;
}

/**
 * Whether a line wears the link tick: built from another feature, and not a
 * hole set, which is always built from its stitch line and would say nothing
 * by wearing one. A frozen feature is drawn geometry now, and has no link.
 */
function isLinked(feature: Feature): boolean {
  return feature.source.kind === 'derived' && !isHolesAlongALine(feature.kind);
}

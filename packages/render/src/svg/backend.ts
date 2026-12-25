import { EPS_ANGLE } from '@leathercad/core';
import { MatOps, PathOps, SegmentOps, type Path, type Segment } from '@leathercad/geometry';
import { FONT_FAMILY, outlinesOf, textWidthMm } from '@leathercad/typography';

import type { DisplayItem, DisplayList } from '../displayList.js';
import { foldTickShape, hatchLines, linkTickShape } from '../leather.js';
import { markerShape } from '../marker.js';
import { CANVAS, GROUND, screenDash } from '../theme/index.js';
import { cssPxPerMm, worldToCss, type ViewportView } from '../view.js';
import { captionLines } from '../wrapLines.js';

export interface SvgOptions {
  /** Defaults to the vendored typeface. Never a platform font. */
  readonly fontFamily?: string;
  /** Painted behind everything. Omitted entirely when not given. */
  readonly background?: string;
  /** Decimal places kept in the output. */
  readonly precision?: number;
}

/**
 * Four decimals is 0.1 µm — finer than the storage grid, and far finer than
 * anything a knife follows. Fixing it is what makes a snapshot stable: without
 * rounding, the last bit of a float changes between platforms and every
 * snapshot churns for no reason.
 */
const DEFAULT_PRECISION = 4;

/**
 * Renders a display list to an SVG document.
 *
 * The second backend for the same `DisplayList`, which is what lets an SVG
 * string stand in for "what does the canvas draw" in tests — deterministic,
 * diffable in review, no image tooling, milliseconds to run. See
 * docs/testing.md §5.1.
 *
 * It mirrors the Canvas2D backend deliberately, including the awkward parts:
 * geometry is emitted in **millimetres** inside a group carrying the world
 * transform, so arcs stay arcs and a snapshot diff reads in the units the user
 * typed; stroke widths and dashes are divided by the scale, keeping them
 * constant on screen while the geometry stays true; and text is emitted in a
 * second, screen-space pass, because the world transform flips Y and text
 * drawn through it would come out mirrored.
 *
 * The flip itself is not defined here. It lives in `worldToScreen` in
 * `view.ts`, and both backends only apply it — see CLAUDE.md invariant 2.
 *
 * The document is as many device pixels as the canvas, and its user space is
 * **CSS pixels**: the viewBox is where the display's ratio is applied, once,
 * as the canvas backend applies it to its screen passes (U.1).
 */
export function renderToSvgString(
  list: DisplayList,
  view: ViewportView,
  options: SvgOptions = {},
): string {
  const precision = options.precision ?? DEFAULT_PRECISION;
  const n = (value: number): string => format(value, precision);
  const transform = worldToCss(view);
  const perMm = cssPxPerMm(view);

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(view.widthPx)}" height="${n(view.heightPx)}" ` +
      `viewBox="0 0 ${n(view.widthPx / view.dpr)} ${n(view.heightPx / view.dpr)}">`,
  ];

  if (options.background !== undefined) {
    parts.push(`<rect width="100%" height="100%" fill="${options.background}"/>`);
  }

  const m = transform;
  parts.push(
    `<g transform="matrix(${n(m.a)} ${n(m.b)} ${n(m.c)} ${n(m.d)} ${n(m.e)} ${n(m.f)})" ` +
      `fill="none" stroke-linecap="round" stroke-linejoin="round">`,
  );

  let hatches = 0;
  for (const item of list.items) {
    if (item.kind === 'path') {
      // As on the canvas: a tool's dash in pixels, a role's in true millimetres
      // or not at all (F.4).
      const dash =
        item.stroke.dashPx !== undefined
          ? item.stroke.dashPx.map((d) => d / perMm)
          : screenDash(item.stroke.dashMm ?? [], perMm);
      const dashAttr =
        dash.length === 0 ? '' : ` stroke-dasharray="${dash.map((d) => n(d)).join(' ')}"`;

      parts.push(
        `<path d="${pathData(item.path, n)}" stroke="${item.stroke.colour}" ` +
          `stroke-width="${n(item.stroke.widthPx / perMm)}"${dashAttr}/>`,
      );
    } else if (item.kind === 'dots') {
      const radius = n(item.radiusPx / perMm);
      for (const point of item.points) {
        parts.push(
          `<circle cx="${n(point.x)}" cy="${n(point.y)}" r="${radius}" fill="${item.fill}"/>`,
        );
      }
    } else if (item.kind === 'slits') {
      // One path of separate strokes, butt-capped, as the canvas draws them.
      const d = item.slits.map(([a, b]) => `M ${n(a.x)} ${n(a.y)} L ${n(b.x)} ${n(b.y)}`).join(' ');
      parts.push(
        `<path d="${d}" stroke="${item.stroke.colour}" ` +
          `stroke-width="${n(item.stroke.widthPx / perMm)}" stroke-linecap="butt"/>`,
      );
    } else if (item.kind === 'fill') {
      const d = item.paths.map((path) => pathData(path, n)).join(' ');
      parts.push(`<path d="${d}" fill="${item.colour}" fill-rule="evenodd" stroke="none"/>`);
    } else if (item.kind === 'hatch') {
      const bounds = PathOps.bbox(item.path);
      if (bounds === null) continue;
      // An id per hatch in this document, counted, so the output is the same
      // on every run.
      const id = `hatch-${String(hatches++)}`;
      const d = hatchLines(bounds, item.spacingPx / perMm)
        .map(([a, b]) => `M ${n(a.x)} ${n(a.y)} L ${n(b.x)} ${n(b.y)}`)
        .join(' ');
      parts.push(
        `<clipPath id="${id}"><path d="${pathData(item.path, n)}"/></clipPath>`,
        `<path d="${d}" clip-path="url(#${id})" stroke="${item.colour}" ` +
          `stroke-width="${n(item.widthPx / perMm)}" stroke-linecap="butt"/>`,
      );
    } else if (item.kind === 'document-text') {
      // Outlines, not `<text>`: no font is referenced, so the file shows the
      // same shapes in every viewer and cutter program, and a snapshot of it
      // compares numbers rather than a font name (ADR 0011). Inside the world
      // group, because the glyphs are in millimetres like everything else.
      for (const outline of outlinesOf(item.placed)) {
        parts.push(`<path d="${pathData(outline, n)}" fill="${item.colour}"/>`);
      }
    }
  }

  parts.push('</g>');

  const texts = list.items.filter(
    (i): i is Extract<DisplayItem, { kind: 'overlay-text' }> => i.kind === 'overlay-text',
  );
  if (texts.length > 0) {
    // Weight 500, as the canvas backend sets it: overlay text is a tool's
    // readout, and a measurement is set one weight above body.
    parts.push(
      `<g font-family="${options.fontFamily ?? `'${FONT_FAMILY}', sans-serif`}" font-weight="500">`,
    );
    for (const item of texts) {
      const at = MatOps.apply(transform, item.at);
      const weight =
        item.weight === undefined || item.weight === 500 ? '' : ` font-weight="${item.weight}"`;
      // The ground under every glyph, as the canvas strokes it (R-01).
      const halo =
        item.halo === undefined
          ? ''
          : ` stroke="${item.halo.colour}" stroke-width="${n(item.halo.widthPx * 2)}" ` +
            `stroke-linejoin="round" paint-order="stroke"`;
      // Turned through the world transform, as the canvas turns it.
      const turn = item.rotationRad ?? 0;
      const along = MatOps.applyDirection(transform, { x: Math.cos(turn), y: Math.sin(turn) });
      const rotate =
        turn === 0
          ? ''
          : ` transform="rotate(${n((Math.atan2(along.y, along.x) * 180) / Math.PI)} ` +
            `${n(at.x)} ${n(at.y)})"`;
      // Broken as the canvas breaks it (U.24g), measured by the vendored
      // outlines' advances: a file has no canvas to ask.
      const lines =
        item.wrap === undefined
          ? [item.text]
          : captionLines(item.text, item.wrap, perMm, (line) => textWidthMm(line, item.sizePx));
      const lineHeightPx = item.wrap?.lineHeightPx ?? 0;
      const firstY = at.y - (item.baseline === 'bottom' ? (lines.length - 1) * lineHeightPx : 0);
      // On from wherever the first ends: the viewer has the font (R-01).
      const then =
        item.then === undefined
          ? ''
          : `<tspan dx="${n(item.then.gapPx)}" font-weight="${item.then.weight}" ` +
            `fill="${item.then.colour}">${escapeText(item.then.text)}</tspan>`;
      lines.forEach((line, i) => {
        parts.push(
          `<text x="${n(at.x)}" y="${n(firstY + i * lineHeightPx)}" font-size="${n(item.sizePx)}" fill="${item.colour}"` +
            `${weight}${halo}${rotate}${anchor(item.align)}${baseline(item.baseline)}>` +
            `${escapeText(line)}${then}</text>`,
        );
      });
    }
    parts.push('</g>');
  }

  // Fold ticks and link ticks, in screen pixels over the lines, as the canvas
  // draws them (F.7).
  for (const item of list.items) {
    if (item.kind === 'fold-tick') {
      const points = foldTickShape(MatOps.apply(transform, item.at), item.fold)
        .map((p) => `${n(p.x)},${n(p.y)}`)
        .join(' ');
      parts.push(
        `<polyline points="${points}" fill="none" stroke="${item.colour}" ` +
          `stroke-width="${n(CANVAS.foldTick.strokePx)}" stroke-linecap="round" ` +
          `stroke-linejoin="round" data-glyph="${item.fold}"/>`,
      );
    } else if (item.kind === 'link-tick') {
      const rings = linkTickShape(
        MatOps.apply(transform, item.at),
        MatOps.applyDirection(transform, item.tangent),
      );
      // The ground under both, then both rings: interlocked.
      for (const { centre, radius } of rings) {
        parts.push(
          `<circle cx="${n(centre.x)}" cy="${n(centre.y)}" r="${n(radius)}" ` +
            `fill="${GROUND.ground}"/>`,
        );
      }
      for (const { centre, radius } of rings) {
        parts.push(
          `<circle cx="${n(centre.x)}" cy="${n(centre.y)}" r="${n(radius)}" fill="none" ` +
            `stroke="${item.colour}" stroke-width="${n(CANVAS.linkTick.strokePx)}" ` +
            `data-glyph="link"/>`,
        );
      }
    }
  }

  // Severity markers, in screen pixels and on top, as the canvas draws them.
  for (const item of list.items) {
    if (item.kind !== 'marker') continue;
    const shape = markerShape(
      MatOps.apply(transform, item.at),
      item.glyph,
      CANVAS.marker.sizePx,
      CANVAS.marker.leaderPx,
    );
    if (item.selected) {
      parts.push(
        `<circle cx="${n(shape.halo.centre.x)}" cy="${n(shape.halo.centre.y)}" ` +
          `r="${n(shape.halo.radius)}" fill="${CANVAS.halo.selected}"/>`,
      );
    }
    const [from, to] = shape.leader;
    parts.push(
      `<line x1="${n(from.x)}" y1="${n(from.y)}" x2="${n(to.x)}" y2="${n(to.y)}" ` +
        `stroke="${item.colour}" stroke-width="1.25"/>`,
    );
    const glyph = shape.glyph;
    if (glyph.kind === 'dot') {
      parts.push(
        `<circle cx="${n(glyph.centre.x)}" cy="${n(glyph.centre.y)}" r="${n(glyph.radius)}" ` +
          `fill="${item.colour}"/>`,
      );
    } else {
      const points = glyph.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ');
      parts.push(
        glyph.filled
          ? `<polygon points="${points}" fill="${item.colour}" data-glyph="${item.glyph}"/>`
          : `<polygon points="${points}" fill="${GROUND.ground}" stroke="${item.colour}" ` +
              `stroke-width="1.5" data-glyph="${item.glyph}"/>`,
      );
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

/** One path as an SVG `d` attribute, in millimetres. */
export function pathData(p: Path, n: (v: number) => string): string {
  if (p.segments.length === 0) return '';

  const first = SegmentOps.start(p.segments[0]!);
  const out: string[] = [`M ${n(first.x)} ${n(first.y)}`];

  for (const segment of p.segments) out.push(...commandsFor(segment, n));
  if (p.closed) out.push('Z');

  return out.join(' ');
}

function commandsFor(s: Segment, n: (v: number) => string): string[] {
  if (s.kind === 'line') return [`L ${n(s.b.x)} ${n(s.b.y)}`];

  if (s.kind === 'cubic') {
    return [`C ${n(s.p1.x)} ${n(s.p1.y)} ${n(s.p2.x)} ${n(s.p2.y)} ${n(s.p3.x)} ${n(s.p3.y)}`];
  }

  // A full turn has coincident endpoints, and an SVG arc command between two
  // identical points draws nothing at all. Halving it gives two arcs that each
  // have somewhere to go.
  const full = Math.abs(s.sweepAngle) >= SegmentOps.FULL_TURN - EPS_ANGLE;
  if (full) {
    const [firstHalf, secondHalf] = SegmentOps.split(s, 0.5);
    return [...commandsFor(firstHalf, n), ...commandsFor(secondHalf, n)];
  }

  const end = SegmentOps.end(s);
  const largeArc = Math.abs(s.sweepAngle) > Math.PI ? 1 : 0;
  // Sweep flag is read in the current user space, which here is millimetres
  // with Y up — so a positive sweep is a positive flag, and the group's flip
  // takes care of the rest.
  const sweep = s.sweepAngle > 0 ? 1 : 0;

  return [`A ${n(s.radius)} ${n(s.radius)} 0 ${largeArc} ${sweep} ${n(end.x)} ${n(end.y)}`];
}

function anchor(align: CanvasTextAlign | undefined): string {
  if (align === 'center') return ' text-anchor="middle"';
  if (align === 'right' || align === 'end') return ' text-anchor="end"';
  return '';
}

function baseline(value: CanvasTextBaseline | undefined): string {
  if (value === 'middle') return ' dominant-baseline="middle"';
  if (value === 'top' || value === 'hanging') return ' dominant-baseline="hanging"';
  return '';
}

/** Strips the negative zero a flip produces, so snapshots do not show "-0". */
export function format(value: number, precision: number): string {
  const rounded = Number(value.toFixed(precision));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

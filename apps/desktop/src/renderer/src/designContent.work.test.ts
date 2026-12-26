import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { EMPTY_SELECTION } from '@leathercad/document';
import type { Feature, Project } from '@leathercad/domain';
import type * as Geometry from '@leathercad/geometry';
import { loadProject } from '@leathercad/persist';
import { scaleAtZoomPercent } from '@leathercad/render';
import type * as Typography from '@leathercad/typography';
import { describe, expect, it, vi } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { designContent } from './designContent.js';

/**
 * What keeping the board's words whole costs a frame (9.37), counted rather
 * than timed: lines of words measured, and boxes held against each other. It
 * once measured every *Tape join* again for every caption, and held each word
 * against all the rest, and a frame of 200 taped pieces took three times as
 * long.
 */
const work = vi.hoisted(() => ({ measured: 0, compared: 0 }));

vi.mock('@leathercad/typography', async (original) => {
  const real = await original<typeof Typography>();
  return {
    ...real,
    layoutText: (...args: Parameters<typeof real.layoutText>) => {
      work.measured += 1;
      return real.layoutText(...args);
    },
  };
});

vi.mock('@leathercad/geometry', async (original) => {
  const real = await original<typeof Geometry>();
  return {
    ...real,
    RectOps: {
      ...real.RectOps,
      intersects: (...args: Parameters<typeof real.RectOps.intersects>) => {
        work.compared += 1;
        return real.RectOps.intersects(...args);
      },
    },
  };
});

const FIXTURE = resolve(import.meta.dirname, '../../../../../fixtures/perf/bag-50.lcp');
const { project: bag } = loadProject(new Uint8Array(readFileSync(FIXTURE)));

/** The bag's first strap `count` times over, six a row: 300 mm long, so taped, and dimensioned. */
function taped(count: number): Project {
  const of = (kind: Feature['kind']) => bag.parts[0]!.features.find((f) => f.kind === kind)!;
  const following = (kind: Feature['kind'], id: string, sourceId: string) =>
    ({ ...of(kind), id, source: { ...of(kind).source, sourceId } }) as Feature;
  return {
    ...bag,
    parts: Array.from({ length: count }, (_, i) => {
      const cut = of('cut-contour');
      if (cut.source.kind !== 'shape' || cut.source.shape.type !== 'rect') throw new Error();
      const origin = { x: (i % 6) * 330, y: Math.floor(i / 6) * 70 };
      const n = String(i);
      const corner = { kind: 'extent', featureId: `cut-${n}`, y: 'max' } as const;
      return {
        ...bag.parts[0]!,
        id: `part-${n}`,
        name: `Strap ${n}`,
        features: [
          {
            ...cut,
            id: `cut-${n}`,
            source: { kind: 'shape', shape: { ...cut.source.shape, origin, width: 300 } },
          } as Feature,
          following('stitch-line', `line-${n}`, `cut-${n}`),
          following('stitch-hole-set', `holes-${n}`, `line-${n}`),
          {
            id: `width-${n}`,
            kind: 'measurement',
            name: 'Width',
            visible: true,
            locked: false,
            source: {
              kind: 'measurement',
              measure: 'horizontal',
              a: { ...corner, x: 'min' },
              b: { ...corner, x: 'max' },
              offsetMm: 6,
              precision: 1,
            },
          },
        ],
      };
    }),
  };
}

function frameOf(count: number, percent: number) {
  const project = taped(count);
  const inputs = {
    project,
    selection: EMPTY_SELECTION,
    hovered: null,
    i18n: createI18n('en'),
  };
  const view = { scale: scaleAtZoomPercent(percent, 1), widthPx: 1600, heightPx: 1000, dpr: 1 };
  const content = designContent();
  // The first frame evaluates and plans; the ones after it are the frame.
  content({ ...inputs, view: { ...view, centreMm: { x: 900, y: 1000 } } });
  work.measured = 0;
  work.compared = 0;
  content({ ...inputs, view: { ...view, centreMm: { x: 901, y: 1000 } } });
  return { ...work };
}

describe('the work of a frame of the Design board (9.37)', () => {
  it('grows with the pieces, not with the pairs of their words', () => {
    for (const percent of [12, 45, 100]) {
      for (const count of [50, 200]) {
        const { measured, compared } = frameOf(count, percent);
        // A caption's name, size and detail, and a dimension's number twice.
        expect(measured, `${String(count)} at ${String(percent)} %`).toBeLessThanOrEqual(5 * count);
        // Sorting pieces that lie on each other into stacks looks at each pair
        // once (`captionStacks`); the words add a few a piece.
        const pairs = (count * (count - 1)) / 2;
        expect(compared - pairs, `${String(count)} at ${String(percent)} %`).toBeLessThanOrEqual(
          60 * count,
        );
      }
    }
  });
});

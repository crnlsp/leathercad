import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { setFastener } from '@leathercad/document';
import type { Project } from '@leathercad/domain';
import { loadProject } from '@leathercad/persist';
import { MatOps } from '@leathercad/geometry';
import { worldToScreen } from '@leathercad/render';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { LIES_DOWN_FROM, pictureOf, templatePreview } from './templatePreview.js';

const mm = (min: number, max: number) => fc.double({ min, max, noNaN: true });
/** Drawings from a rivet to a rein, up to what a project may hold, and every size a picture has. */
const drawing = fc.record({
  x: mm(-5_000, 5_000),
  y: mm(-5_000, 5_000),
  width: mm(0.5, 20_000),
  height: mm(0.5, 20_000),
});
const size = fc.constantFrom([64, 42] as const, [152, 96] as const, [360, 200] as const);

const boundsOf = ({
  x,
  y,
  width,
  height,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
}) => ({
  minX: x,
  minY: y,
  maxX: x + width,
  maxY: y + height,
});

describe('a template’s picture', () => {
  it('holds the whole drawing, in proportion and not mirrored, whatever its size', () => {
    fc.assert(
      fc.property(drawing, size, (each, [width, height]) => {
        const bounds = boundsOf(each);
        const picture = pictureOf(bounds, width, height);
        const at = (x: number, y: number) => {
          const p = MatOps.apply(worldToScreen(picture.view), { x, y });
          return picture.lying ? { x: picture.widthPx - p.y, y: p.x } : p;
        };
        const origin = at(bounds.minX, bounds.minY);
        const right = at(bounds.maxX, bounds.minY);
        const top = at(bounds.minX, bounds.maxY);
        const far = at(bounds.maxX, bounds.maxY);
        for (const p of [origin, right, top, far]) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(picture.widthPx);
          expect(p.y).toBeLessThanOrEqual(picture.heightPx);
        }
        const a = { x: right.x - origin.x, y: right.y - origin.y };
        const b = { x: top.x - origin.x, y: top.y - origin.y };
        // One scale for both ways, and square to each other.
        const across = Math.hypot(a.x, a.y) / each.width;
        const up = Math.hypot(b.x, b.y) / each.height;
        expect(across / up).toBeCloseTo(1, 4);
        // The screen's y runs down, so an unmirrored drawing turns this way.
        expect(a.x * b.y - a.y * b.x).toBeLessThan(0);
      }),
    );
  });

  it('lies down only what is far taller than it is wide', () => {
    fc.assert(
      fc.property(drawing, size, (each, [width, height]) => {
        expect(pictureOf(boundsOf(each), width, height).lying).toBe(
          each.height > LIES_DOWN_FROM * each.width,
        );
      }),
    );
  });

  it('writes its dimensions in the unit the maker reads', () => {
    const bytes = readFileSync(
      resolve(import.meta.dirname, '../../../../../fixtures/projects/belt.lcp'),
    );
    const { project } = loadProject(new Uint8Array(bytes));
    const drawn = (dimensionsIn: 'mm' | 'in') =>
      decodeURIComponent(templatePreview(project, 360, 200, { dimensionsIn })!);
    expect(drawn('mm')).toContain('>950.0<');
    expect(drawn('in')).toContain('>37.40 in<');
    expect(drawn('in')).not.toContain('950.0');
  });

  it('leaves how wide hardware is to the large preview: a row draws only its holes (9.40)', () => {
    const shipped = loadProject(
      new Uint8Array(
        readFileSync(resolve(import.meta.dirname, '../../../../../fixtures/projects/bag.lcp')),
      ),
    ).project;
    const unsaid = ['front-stud', 'flap-hole'].reduce(
      (document, id) => setFastener(id, undefined).apply(document),
      { project: shipped },
    ).project;
    const row = (project: Project) => templatePreview(project, 64, 42, 'shape');
    const large = (project: Project) => templatePreview(project, 360, 200, { dimensionsIn: 'mm' });
    expect(row(shipped)).toBe(row(unsaid));
    expect(large(shipped)).not.toBe(large(unsaid));
  });

  it('draws the belt lying down and the wallet as the board has it', () => {
    const svg = (name: string): string => {
      const bytes = readFileSync(
        resolve(import.meta.dirname, `../../../../../fixtures/projects/${name}.lcp`),
      );
      const picture = templatePreview(loadProject(new Uint8Array(bytes)).project, 64, 42, 'shape')!;
      return decodeURIComponent(picture.slice(picture.indexOf(',') + 1));
    };
    expect(svg('belt')).toMatch(
      /^<svg [^>]*width="128" height="84"[^>]*><g transform="matrix\(0 1 -1 0 128 0\)"><svg/,
    );
    const wallet = svg('bifold-wallet');
    expect(wallet).toMatch(/^<svg [^>]*width="128" height="84"/);
    expect(wallet).not.toContain('matrix(0 1 -1 0');
  });
});

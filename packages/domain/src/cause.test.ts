import { QUANTUM_MM, quantise } from '@leathercad/core';
import { SegmentOps, type Segment, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { asCause, shiftBetween } from './cause.js';

const point = fc.record({
  x: fc.double({ min: -1e4, max: 1e4, noNaN: true }),
  y: fc.double({ min: -1e4, max: 1e4, noNaN: true }),
});
const angle = fc.double({ min: -6, max: 6, noNaN: true });

/** Segments of every kind, each line and curve from where the last ended or from anywhere. */
const segments = fc
  .array(
    fc.oneof(
      fc.record({ kind: fc.constant('line' as const), joined: fc.boolean(), a: point, b: point }),
      fc.record({
        ...{ kind: fc.constant('cubic' as const), joined: fc.boolean() },
        ...{ p0: point, p1: point, p2: point, p3: point },
      }),
      fc.record({
        ...{ kind: fc.constant('arc' as const), joined: fc.constant(false), centre: point },
        radius: fc.double({ min: 0.1, max: 1e3, noNaN: true }),
        ...{ startAngle: angle, sweepAngle: angle },
      }),
    ),
    { minLength: 1, maxLength: 8 },
  )
  .map((drawn) => {
    const made: Segment[] = [];
    for (const { joined, ...segment } of drawn) {
      const last = made.at(-1);
      const from = joined && last !== undefined ? SegmentOps.end(last) : null;
      if (from === null || segment.kind === 'arc') made.push(segment);
      else if (segment.kind === 'line') made.push({ ...segment, a: from });
      else made.push({ ...segment, p0: from });
    }
    return made;
  });

const textOf = (of: readonly Segment[]): string => {
  const cause = asCause({ segments: of });
  return (cause as { segments: string }).segments;
};

/** Every number of the segments, `change` made to each point. */
const mapped = (of: readonly Segment[], change: (p: Vec2) => Vec2): Segment[] =>
  of.map(
    (segment) =>
      Object.fromEntries(
        Object.entries(segment).map(([key, value]: [string, unknown]) => [
          key,
          typeof value === 'object' ? change(value as Vec2) : value,
        ]),
      ) as unknown as Segment,
  );

describe('an outline as an acceptance stores it (9.16)', () => {
  it('is one text, exact, whatever order a file’s keys are in', () => {
    fc.assert(
      fc.property(segments, (drawn) => {
        const text = textOf(drawn);
        expect(typeof text).toBe('string');
        const sorted = JSON.parse(
          JSON.stringify(drawn.map((s) => Object.fromEntries(Object.entries(s).toReversed()))),
        ) as Segment[];
        expect(textOf(sorted)).toBe(text);
        // Written again from what it says, nothing is lost: every number is there.
        const numbers = drawn.flatMap((s) =>
          Object.values(s).flatMap((v: unknown) =>
            typeof v === 'object' ? Object.values(v as Vec2) : typeof v === 'number' ? [v] : [],
          ),
        );
        const said = new Set(text.split(/[ ,]/).map(Number));
        for (const number of numbers) expect(said).toContain(number + 0);
        // And one already written is left as it is.
        expect(asCause({ segments: text })).toEqual({ segments: text });
      }),
    );
  });

  it('lies one shift from itself moved, and from nothing with any point or number changed', () => {
    const by = fc.integer({ min: -5_000_000, max: 5_000_000 }).map((n) => n / 10_000);
    fc.assert(
      fc.property(segments, by, by, fc.nat(), (drawn, x, y, pick) => {
        const from = mapped(drawn, (p) => ({ x: quantise(p.x), y: quantise(p.y) }));
        const to = mapped(from, (p) => ({ x: quantise(p.x + x), y: quantise(p.y + y) }));
        const shift = shiftBetween(textOf(from), textOf(to))!;
        for (const end of [shift.first, shift.least, shift.most]) {
          expect(Math.abs(end.x - x)).toBeLessThanOrEqual(QUANTUM_MM);
          expect(Math.abs(end.y - y)).toBeLessThanOrEqual(QUANTUM_MM);
        }

        let at = -1;
        const points = to.flatMap((s) => Object.values(s)).filter((v) => typeof v === 'object');
        const changed = mapped(to, (p) =>
          ++at === pick % points.length ? { x: p.x + 1, y: p.y } : p,
        );
        const apart = shiftBetween(textOf(from), textOf(changed))!;
        expect(apart.most.x - apart.least.x > 0.5 || points.length === 1).toBe(true);

        const arc = to.findIndex((s) => s.kind === 'arc');
        if (arc < 0) return;
        const turned = to.map((s, i) =>
          i === arc && s.kind === 'arc' ? { ...s, sweepAngle: s.sweepAngle + 0.01 } : s,
        );
        expect(shiftBetween(textOf(from), textOf(turned))).toBeNull();
      }),
    );
  });

  it('leaves what is not a path’s segments as a file holds it', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const held = JSON.parse(JSON.stringify([value])) as unknown[];
        expect(asCause(held)).toEqual(held);
      }),
    );
    const extra = [{ kind: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, more: 1 }];
    expect(asCause({ segments: extra })).toEqual({ segments: extra });
  });
});

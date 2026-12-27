import { QUANTUM_MM, quantise } from '@leathercad/core';
import * as D from '@leathercad/document';
import { evaluate } from '@leathercad/domain';
import {
  cornerNeeds,
  cornerRoom,
  fittedRadii,
  uniformRadii,
  type CornerRadii,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import {
  CORNERS,
  chipCommand,
  chipRefusal,
  chipSubject,
  chipsOf,
  chipValue,
  cornerRefusal,
  drawnSubject,
  sizeRefusal,
  type ChipSubject,
  sharedRadius,
} from './outlineSizes.js';

/**
 * U.14, R-12: the sizes a selected outline shows beside it on the board — what
 * they are, the one command each typed value is, and the corner refused when
 * the rectangle would draw it smaller than typed.
 */

const { t } = createI18n('en');
const words = { t, enter: 'Enter' };

/** An 80 × 60 piece, 4 mm corners, with a stitch line 3.5 mm in. */
function store(): D.DocumentStore {
  const s = new D.DocumentStore(D.emptyDocument('doc'));
  s.dispatch(
    D.addPart(D.rectanglePart('part', 'outline', 'Panel', D.rectShape({ x: 0, y: 0 }, 80, 60, 4))),
  );
  s.dispatch(D.addStitchLine('part', 'stitch', 'outline', 3.5));
  s.select(['outline']);
  return s;
}

const subjectOf = (s: D.DocumentStore): ChipSubject => {
  const { document, selection } = s.getState();
  return chipSubject(document.project, selection)!;
};

describe('chipSubject', () => {
  it('is a selected outline drawn as a rectangle, with the stitch line that follows it', () => {
    const subject = subjectOf(store());
    expect(subject.outlineId).toBe('outline');
    expect(subject.margin?.id).toBe('stitch');
    expect(chipsOf(subject)).toEqual(['width', 'height', 'corner', 'margin']);
  });

  it('has no margin chip without exactly one stitch line following the outline', () => {
    const s = store();
    s.dispatch(D.addStitchLine('part', 'second', 'outline', 6));
    s.select(['outline']);
    expect(subjectOf(s).margin).toBeNull();
    expect(chipsOf(subjectOf(s))).toEqual(['width', 'height', 'corner']);
  });

  it('is nothing for a stitch line, two features, a piece picked by its heading, or a locked outline', () => {
    const s = store();
    const project = s.getState().document.project;
    expect(chipSubject(project, D.selectionOf(['stitch']))).toBeNull();
    expect(chipSubject(project, D.selectionOf(['outline', 'stitch']))).toBeNull();
    expect(chipSubject(project, D.partSelectionOf(['part']))).toBeNull();
    s.dispatch(D.setFeatureLocked(['outline'], true));
    expect(chipSubject(s.getState().document.project, D.selectionOf(['outline']))).toBeNull();
  });
});

describe('chipValue', () => {
  it('reads the width, height, corner and margin', () => {
    const subject = subjectOf(store());
    expect(
      ['width', 'height', 'corner', 'margin'].map((c) => chipValue(subject, c as never)),
    ).toEqual([80, 60, 4, 3.5]);
  });

  it('reads no corner when the four differ: the chip says they are mixed', () => {
    const subject = subjectOf(store());
    const mixed = {
      ...subject,
      shape: { ...subject.shape, radii: { ...subject.shape.radii, topLeft: 6 } },
    };
    expect(chipValue(mixed, 'corner')).toBeNull();
  });
});

describe('sharedRadius', () => {
  it('is the one radius all four corners have, and nothing once any differs', () => {
    const radius = fc.double({ min: 0, max: 50, noNaN: true }).map(quantise);
    fc.assert(
      fc.property(
        radius,
        fc.constantFrom(...CORNERS),
        radius.filter((mm) => mm > 0),
        (mm, corner, more) => {
          const same = uniformRadii(mm);
          expect(sharedRadius(same)).toBe(mm);
          expect(sharedRadius({ ...same, [corner]: mm + more })).toBeNull();
        },
      ),
    );
  });
});

describe('chipCommand', () => {
  it('is one undo step for each value applied', () => {
    const s = store();
    for (const [chip, value] of [
      ['width', 95],
      ['height', 40],
      ['corner', 8],
      ['margin', 4],
    ] as const) {
      const before = s.getState().document;
      s.dispatch(chipCommand(subjectOf(s), chip, value));
      expect(chipValue(subjectOf(s), chip)).toBe(value);
      s.undo();
      expect(s.getState().document).toBe(before);
      s.redo();
    }
    expect(s.getState().undoLabel).toEqual({ action: 'edit-derivation' });
  });

  it('sets all four corners at once, mixed or not', () => {
    const s = store();
    s.dispatch(chipCommand(subjectOf(s), 'corner', 5));
    expect(subjectOf(s).shape.radii).toEqual(uniformRadii(5));
  });

  it('reshapes the outline alone: a new width does not move the piece', () => {
    const s = store();
    s.dispatch(chipCommand(subjectOf(s), 'width', 120));
    expect(subjectOf(s).shape.origin).toEqual({ x: 0, y: 0 });
    // The stitch line follows the new edge.
    const stitch = evaluate(s.getState().document.project).parts[0]!.features.find(
      (entry) => entry.feature.id === 'stitch',
    )!;
    expect(stitch.ok).toBe(true);
  });
});

describe('chipRefusal', () => {
  it('refuses a corner larger than half the height, offering the half', () => {
    const subject = subjectOf(store());
    expect(chipRefusal(subject, 'corner', 48, words)).toEqual({
      reason: 'Corner radius is more than half the height (30). Enter uses 30.',
      use: 30,
    });
    expect(chipRefusal(subject, 'corner', 30, words)).toBeNull();
    expect(chipRefusal(subject, 'width', 1000, words)).toBeNull();
  });

  it('refuses exactly what the rectangle would draw smaller than typed', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5_000_000 }),
        fc.integer({ min: 1, max: 5_000_000 }),
        fc.integer({ min: 0, max: 5_000_000 }),
        (w, h, r) => {
          const [width, height, radius] = [w, h, r].map((n) => quantise(n * QUANTUM_MM));
          const subject = subjectOf(store());
          const shaped = {
            ...subject,
            shape: { ...subject.shape, width: width!, height: height! },
          };
          const refusal = chipRefusal(shaped, 'corner', radius!, words);
          const drawn = fittedRadii(uniformRadii(radius!), width!, height!).topRight;
          // Refused if and only if it would be drawn smaller than typed; the
          // radius offered is on the storage grid and drawn as it is.
          if (refusal === null) return Math.abs(drawn - radius!) < 1e-9;
          return (
            drawn < radius! &&
            quantise(refusal.use) === refusal.use &&
            Math.abs(
              fittedRadii(uniformRadii(refusal.use), width!, height!).topRight - refusal.use,
            ) < 1e-9
          );
        },
      ),
    );
  });
});

describe('sizeRefusal', () => {
  /** 3 + 20 along the top limits the width, 5 + 20 down the right the height. */
  const lopsided: CornerRadii = { bottomLeft: 10, bottomRight: 5, topRight: 20, topLeft: 3 };

  it('refuses a width or height the corners do not fit in, offering the least they do', () => {
    // The 80 × 60 panel's 4 mm corners need 8 of each.
    const subject = subjectOf(store());
    expect(chipRefusal(subject, 'width', 7, words)).toEqual({
      reason: 'Width is less than its corners need (8). Enter uses 8.',
      use: 8,
    });
    expect(chipRefusal(subject, 'height', 7.5, words)).toEqual({
      reason: 'Height is less than its corners need (8). Enter uses 8.',
      use: 8,
    });
    expect(chipRefusal(subject, 'width', 8, words)).toBeNull();
    expect(chipRefusal(subject, 'height', 8, words)).toBeNull();
  });

  it('reads the side that limits each: the top for the width, the right for the height', () => {
    expect(sizeRefusal(lopsided, 'width', 22.9, words)?.use).toBe(23);
    expect(sizeRefusal(lopsided, 'width', 23, words)).toBeNull();
    expect(sizeRefusal(lopsided, 'height', 24.9, words)?.use).toBe(25);
    expect(sizeRefusal(lopsided, 'height', 25, words)).toBeNull();
  });

  it('reads only the side typed: corners already too large for the other are not this size’s', () => {
    // A file from before U.14: 40 mm corners on 80 × 60, drawn at 30.
    const legacy = uniformRadii(40);
    expect(sizeRefusal(legacy, 'width', 90, words)).toBeNull();
    expect(sizeRefusal(legacy, 'height', 70, words)?.use).toBe(80);
  });

  it('refuses exactly the size the rectangle would draw a corner smaller in', () => {
    const onGrid = fc.integer({ min: 0, max: 1_000_000 }).map((n) => quantise(n * QUANTUM_MM));
    fc.assert(
      fc.property(
        fc.record({ bottomLeft: onGrid, bottomRight: onGrid, topRight: onGrid, topLeft: onGrid }),
        fc.integer({ min: 1, max: 3_000_000 }).map((n) => quantise(n * QUANTUM_MM)),
        fc.boolean(),
        (radii, typed, width) => {
          // The other side roomy enough, so only the side typed decides.
          const room = cornerNeeds(radii);
          const other = (width ? room.heightMm : room.widthMm) + 1;
          const drawnIn = (size: number) =>
            width ? fittedRadii(radii, size, other) : fittedRadii(radii, other, size);
          const asStored = (drawn: CornerRadii) =>
            (['bottomLeft', 'bottomRight', 'topRight', 'topLeft'] as const).every(
              (corner) => Math.abs(drawn[corner] - radii[corner]) < 1e-9,
            );
          const refusal = sizeRefusal(radii, width ? 'width' : 'height', typed, words);
          if (refusal === null) return asStored(drawnIn(typed));
          return (
            !asStored(drawnIn(typed)) &&
            quantise(refusal.use) === refusal.use &&
            asStored(drawnIn(refusal.use))
          );
        },
      ),
    );
  });
});

describe('cornerRefusal', () => {
  it('says a single corner is larger than what the side leaves it', () => {
    const room = cornerRoom(80, 60, { bottomLeft: 10, bottomRight: 4, topRight: 5, topLeft: 0 }, [
      'bottomRight',
    ]);
    expect(cornerRefusal(room, 56, words)?.reason).toBe(
      'Corner radius is more than the height allows (55). Enter uses 55.',
    );
    expect(cornerRefusal(room, 55, words)).toBeNull();
  });

  it('names the key it is given, not one of its own', () => {
    const room = cornerRoom(80, 60, uniformRadii(0), [
      'topLeft',
      'topRight',
      'bottomLeft',
      'bottomRight',
    ]);
    expect(cornerRefusal(room, 31, { t, enter: '↩' })?.reason).toContain('↩ uses 30');
  });
});

describe('drawnSubject (U.16)', () => {
  const draft = { origin: { x: 10, y: 20 }, width: 105, height: 75, corner: 8, refusals: 0 };

  it('has the three sizes of the shape in progress and no margin', () => {
    const subject = drawnSubject(draft);
    expect(chipsOf(subject)).toEqual(['width', 'height', 'corner']);
    expect([
      chipValue(subject, 'width'),
      chipValue(subject, 'height'),
      chipValue(subject, 'corner'),
    ]).toEqual([105, 75, 8]);
  });

  it('is refused as an outline is: a corner too large, a size its corners do not fit', () => {
    const subject = drawnSubject(draft);
    expect(chipRefusal(subject, 'corner', 40, words)?.use).toBe(37.5);
    expect(chipRefusal(subject, 'corner', 37.5, words)).toBeNull();
    expect(chipRefusal(subject, 'height', 10, words)?.use).toBe(16);
    expect(chipRefusal(subject, 'height', 16, words)).toBeNull();
  });
});

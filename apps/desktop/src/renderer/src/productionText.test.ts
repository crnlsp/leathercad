import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { setFeatureVisible, setPartVisible } from '@leathercad/document';
import { evaluate, productionSummary, type HardwareLine, type Project } from '@leathercad/domain';
import { loadProject } from '@leathercad/persist';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { productionRows, productionSheet, productionText } from './productionText.js';

/**
 * The production summary on the shipped templates (9.12): the numbers the
 * seams-and-manufacturing spec §10 gives the card holder, as the app words them.
 */

const english = createI18n('en');

function template(id: string): Project {
  const file = resolve(import.meta.dirname, `../../../../../fixtures/projects/${id}.lcp`);
  return loadProject(new Uint8Array(readFileSync(file))).project;
}

const summaryOf = (project: Project) => productionSummary(evaluate(project));

describe('the card holder', () => {
  const project = template('card-holder');
  const summary = summaryOf(project);

  it('is three pieces to cut — the outer once, the pocket twice — with no hardware', () => {
    expect(summary.pieces.map((p) => [p.name, p.quantity])).toEqual([
      ['Outer', 1],
      ['Pocket', 2],
    ]);
    expect(summary.toCut).toBe(3);
    expect(summary.hardware).toEqual([]);
  });

  it('punches 86 holes in the outer and 49 in each pocket', () => {
    expect(summary.pieces.map((p) => p.holes)).toEqual([86, 49]);
    expect(summary.holes).toBe(86 + 2 * 49);
  });

  it('takes about 1.3 m of thread when the pockets are sewn to the outer, 2.8 m when not', () => {
    expect(summary.stitchingMm).toBeCloseTo(324.28, 1);
    expect(summary.threadMm).toBe(1300);
    const unsewn = summaryOf({ ...project, seams: [] });
    expect(unsewn.stitchingMm).toBeCloseTo(324.28 + 2 * 180.84, 1);
    expect(unsewn.threadMm).toBe(2800);
  });

  it('needs about 173 cm² of leather, net', () => {
    expect(summary.leatherMm2 / 100).toBeCloseTo(172.58, 1);
  });

  it('says so in words, an estimate as an estimate, and copies exactly those words', () => {
    const rows = productionRows(summary, english);
    expect(productionText('Card holder', rows, english)).toBe(
      [
        'Card holder: production',
        'To cut: 3',
        '  Outer ×1, 86 holes',
        '  Pocket ×2, 49 holes',
        'Holes to punch: 184',
        'Hardware: None',
        'Thread: about 1.3 m',
        '  An estimate: 4 × 324 mm of stitching, rounded up to the next 10 cm.',
        'Leather, net: about 173 cm² (1.73 dm²)',
        '  Net of cut-outs, not what to buy: waste, grain and flaws are yours to allow.',
      ].join('\n'),
    );
  });

  it('shows four figures at a glance, the long words kept for tooltips', () => {
    const { figures } = productionSheet(summary, english);
    expect(figures.map((f) => [f.id, f.value, f.caption])).toEqual([
      ['pieces', '3', 'to cut'],
      ['holes', '184', 'holes'],
      ['thread', '1.3 m', 'thread'],
      ['leather', '1.7 dm²', 'leather'],
    ]);
    expect(figures.find((f) => f.id === 'thread')?.tip).toBe(
      'An estimate: 4 × 324 mm of stitching, rounded up to the next 10 cm.',
    );
  });

  it('lists each piece once with how many to cut, and no hardware', () => {
    const sheet = productionSheet(summary, english);
    expect(sheet.cutList).toEqual([
      { partId: 'outer', name: 'Outer', quantity: '×1', mirrored: null },
      { partId: 'pocket', name: 'Pocket', quantity: '×2', mirrored: null },
    ]);
    expect(sheet.hardware).toEqual([]);
  });
});

describe('the bifold wallet', () => {
  const project = template('bifold-wallet');
  const summary = summaryOf(project);

  it('cuts 4 pieces and punches 146 + 52 ×2 holes', () => {
    expect(summary.toCut).toBe(4);
    expect(summary.holes).toBe(146 + 2 * 52);
    expect(summary.pieces.map((p) => [p.name, p.quantity])).toEqual([
      ['Outer', 1],
      ['Lining', 1],
      ['Card pocket', 2],
    ]);
  });

  it('threads every hole set once, a card pocket twice', () => {
    expect(summary.stitchingMm).toBeCloseTo(562.57 + 2 * 195, 1);
    expect(summary.threadMm).toBe(3900);
  });

  it('leaves a hidden piece out of what is cut and punched, since it does not print', () => {
    const hidden = summaryOf(setPartVisible('pocket', false).apply({ project }).project);
    expect(hidden.toCut).toBe(2);
    expect(hidden.holes).toBe(146);
  });

  it('leaves out a hidden hole set on a piece that prints', () => {
    const hidden = summaryOf(setFeatureVisible(['outer-holes'], false).apply({ project }).project);
    expect(hidden.toCut).toBe(4);
    expect(hidden.holes).toBe(2 * 52);
  });

  it('takes the lining’s two cut-outs out of its leather', () => {
    const lining = summary.pieces.find((p) => p.name === 'Lining');
    expect(lining?.areaMm2).toBeCloseTo(18978.5 - 2 * 190.1, 0);
  });
});

describe('the key fob', () => {
  it('buys one rivet for the pair of holes that meet across its fold', () => {
    const summary = summaryOf(template('key-fob'));
    expect(summary.hardware).toEqual([
      { name: null, hardwareType: 'rivet', diameterMm: 4, holes: 2, pieces: 1 },
    ]);
  });

  it('lists that rivet under the cut list, with the two holes it is for', () => {
    const { hardware } = productionSheet(summaryOf(template('key-fob')), english);
    expect(hardware).toEqual(['Rivet Ø 4 mm × 1, for 2 holes']);
  });
});

describe('the list to buy from (9.38)', () => {
  const summary = summaryOf(template('card-holder'));
  const line = (what: object, holes: number, pieces: number) =>
    ({ ...what, holes, pieces }) as HardwareLine;
  const rivet = (widthMm: number) => ({ name: 'Rivet', widthMm });
  const hardware = [
    line({ name: 'Line 24 snap', widthMm: 14.3 }, 2, 1),
    line(rivet(7), 1, 1),
    line(rivet(9.5), 10, 10),
    line({ name: null, hardwareType: 'rivet', diameterMm: 4 }, 1, 0),
    line({ name: null, hardwareType: 'screw', diameterMm: 5 }, 2, 2),
  ];
  const lines = [
    'Line 24 snap × 1, for 2 holes',
    // One name at two widths: each says which it is.
    'Rivet (7 mm) × 1',
    'Rivet (9.5 mm) × 10',
    'Rivet Ø 4 mm: counted with another hole',
    'Screw Ø 5 mm × 2',
  ];

  it('names each thing once, with how many to buy and the holes they are for', () => {
    expect(productionSheet({ ...summary, hardware }, english).hardware).toEqual(lines);
  });

  it('is copied as it is shown, in millimetres in inches too, as hardware is sold', () => {
    const inches = createI18n('en', undefined, { length: 'in', area: 'ft2' });
    for (const i18n of [english, inches]) {
      const rows = productionRows({ ...summary, hardware }, i18n);
      expect(productionText('Bag', rows, i18n)).toContain(
        ['Hardware:', ...lines.map((each) => `  ${each}`), 'Thread:'].join('\n'),
      );
    }
  });
});

describe('the rings and buckles in it (9.39)', () => {
  const summary = summaryOf(template('card-holder'));
  const ring = (name: string, insideMm: number, thicknessMm: number, pieces = 1) =>
    ({ name, insideMm, thicknessMm, holes: 0, pieces }) as HardwareLine;
  const snap = { name: 'D-ring', widthMm: 25, holes: 2, pieces: 1 } as HardwareLine;
  const lines = (hardware: HardwareLine[], i18n = english) =>
    productionSheet({ ...summary, hardware }, i18n).hardware;

  it('are how many to buy, and no holes', () => {
    expect(lines([ring('D-ring', 25, 4, 2)])).toEqual(['D-ring × 2']);
  });

  it('say both their sizes where two share a name, so neither is taken for the other', () => {
    const hardware = [ring('D-ring', 25, 3), ring('D-ring', 25, 4, 2), ring('D-ring', 30, 4), snap];
    const said = [
      'D-ring (25 mm inside, 3 mm thick) × 1',
      'D-ring (25 mm inside, 4 mm thick) × 2',
      'D-ring (30 mm inside, 4 mm thick) × 1',
      'D-ring (25 mm) × 1, for 2 holes',
    ];
    expect(lines(hardware)).toEqual(said);
    expect(lines(hardware, createI18n('en', undefined, { length: 'in', area: 'ft2' }))).toEqual(
      said,
    );
  });
});

describe('the card holder with its pockets cut as a mirrored pair (Q21)', () => {
  const project = template('card-holder');
  const paired: Project = {
    ...project,
    parts: project.parts.map((part) =>
      part.name === 'Pocket' ? { ...part, mirroredPair: true as const } : part,
    ),
  };
  const summary = summaryOf(paired);

  it('still cuts three pieces and punches as many holes', () => {
    expect(summary.toCut).toBe(3);
    expect(summary.holes).toBe(86 + 2 * 49);
  });

  it('says the pocket is 1 + 1 mirrored', () => {
    const pieces = productionRows(summary, english).find((row) => row.id === 'pieces');
    expect(pieces?.details).toEqual(['Outer ×1, 86 holes', 'Pocket 1 + 1 mirrored, 49 holes']);
  });

  it('marks the pocket mirrored in the cut list, still two to cut', () => {
    const pocket = productionSheet(summary, english).cutList[1];
    expect(pocket).toEqual({
      partId: 'pocket',
      name: 'Pocket',
      quantity: '×2',
      mirrored: '1 + 1 mirrored',
    });
  });
});

describe('the summary in the units a maker buys by (9.32)', () => {
  const summary = summaryOf(template('card-holder'));
  const american = createI18n('en', undefined, { length: 'in', area: 'ft2' });
  const row = (i18n: typeof american, id: string) =>
    productionRows(summary, i18n).find((each) => each.id === id);

  it('totals leather in square feet, and in dm² when only lengths are in inches', () => {
    const ft2 = summary.leatherMm2 / 304.8 ** 2;
    const in2 = Math.round(ft2 * 144);
    expect(row(american, 'leather')?.value).toBe(
      `about ${String(in2)} in² (${String(Number(ft2.toFixed(2)))} ft²)`,
    );
    const leather = productionSheet(summary, american).figures.find((f) => f.id === 'leather');
    expect(leather).toMatchObject({
      value: `${String(Number(ft2.toFixed(2)))} ft²`,
      caption: 'leather',
    });
    const mixed = createI18n('en', undefined, { length: 'in', area: 'dm2' });
    expect(row(mixed, 'leather')).toEqual(row(createI18n('en'), 'leather'));
  });

  it('measures thread in yards beside inches, and its rule in inches', () => {
    const yards = Number((Math.ceil(summary.threadMm / 91.44) / 10).toFixed(1));
    expect(row(american, 'thread')?.value).toBe(`about ${String(yards)} yd`);
    expect(row(american, 'thread')?.details[0]).toMatch(
      /× [\d.]+ in of stitching, rounded up to the next 0\.1 yd\.$/,
    );
  });

  it('never reads less thread than the estimate, nor a tenth of a yard more', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5000 }), (tenths) => {
        // The estimate is a whole number of 100 mm: 0.5 m read 0.5 yd, 43 mm short.
        const threadMm = tenths * 100;
        const figure = productionSheet({ ...summary, threadMm }, american).figures[2]!;
        const shownMm = Number(figure.value.replace(/,| yd/g, '')) * 914.4;
        expect(shownMm).toBeGreaterThan(threadMm - 1e-6);
        expect(shownMm).toBeLessThan(threadMm + 91.44);
      }),
    );
  });
});

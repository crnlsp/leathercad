import { EPS_RATIO, MM_PER_INCH, formatEditable } from '@leathercad/core';
import {
  THREAD_ROUND_MM,
  THREAD_STITCH_FACTOR,
  type HardwareLine,
  type PartId,
  type ProductionSummary,
} from '@leathercad/domain';

import type { I18n } from '../../shared/i18n.js';
import { toolSize, typed, written } from '../../shared/lengths.js';
import { MM2_PER_CM2, MM2_PER_DM2, MM2_PER_FT2, MM2_PER_IN2 } from './areaText.js';

/** One row of the summary, in words: what Properties shows and *Copy* writes. */
export interface ProductionRow {
  readonly id: 'pieces' | 'holes' | 'hardware' | 'thread' | 'leather';
  readonly label: string;
  readonly value: string;
  /** What stands under the value: the pieces, the hardware, the rule of an estimate. */
  readonly details: readonly string[];
}

const MM_PER_M = 1000;
const MM_PER_YARD = 36 * MM_PER_INCH;

const roundTo = (value: number, places: number) => Number(value.toFixed(places));

/** Yards of thread are shown to a tenth. */
const YARD_STEP = 0.1;

/**
 * Thread, by the unit lengths are read in (9.32): metres, or yards with
 * inches. The one place that says so. The estimate is a whole number of tenths
 * of a metre and not of a yard, so yards round up: never less than it.
 */
function threadOf(summary: ProductionSummary, { units }: I18n) {
  const tenths = Math.ceil(summary.threadMm / (MM_PER_YARD * YARD_STEP) - EPS_RATIO);
  return units.length === 'in'
    ? ({ in: 'Yards', length: roundTo(tenths * YARD_STEP, 1) } as const)
    : ({ in: '', length: roundTo(summary.threadMm / MM_PER_M, 1) } as const);
}

function threadRule(summary: ProductionSummary, { t, units }: I18n): string {
  return t('production.threadRule', {
    factor: THREAD_STITCH_FACTOR,
    stitching: written(Math.round(summary.stitchingMm), 0),
    round:
      units.length === 'mm'
        ? `${String(THREAD_ROUND_MM / 10)} cm`
        : t('production.figureThreadYards', { length: YARD_STEP }),
  });
}

/**
 * The list to buy from (9.38): the maker's name for each thing, or what its
 * holes are for and how wide. Two things under one name say how wide each is,
 * so neither is bought for the other. A ring or a buckle says its inside and
 * its wire, so it is not taken for a snap as wide (9.39).
 */
function hardwareLines({ hardware }: ProductionSummary, { t }: I18n): string[] {
  const what = (line: HardwareLine): string => {
    if (line.name === null) {
      return t('production.hardwareUnnamed', {
        type: t(`hardware.${line.hardwareType}`),
        diameter: toolSize(typed(line.diameterMm, 4)),
      });
    }
    if (!hardware.some((other) => other !== line && other.name === line.name)) return line.name;
    return 'insideMm' in line
      ? t('production.hardwareSameNameRing', {
          name: line.name,
          inside: toolSize(typed(line.insideMm, 4)),
          thickness: toolSize(typed(line.thicknessMm, 4)),
        })
      : t('production.hardwareSameName', {
          name: line.name,
          width: toolSize(typed(line.widthMm, 4)),
        });
  };
  return hardware.map((line) => {
    const words = { what: what(line), pieces: line.pieces };
    // What a fold goes round goes in no hole.
    if ('insideMm' in line) return t('production.hardwareLine', words);
    if (line.pieces === 0) return t('production.hardwareLineElsewhere', words);
    return line.holes === line.pieces
      ? t('production.hardwareLine', words)
      : t('production.hardwareLineShared', { ...words, count: line.holes });
  });
}

/** One of the summary's four figures: a number, the word under it, and what it means. */
export interface ProductionFigure {
  readonly id: 'pieces' | 'holes' | 'thread' | 'leather';
  readonly value: string;
  readonly caption: string;
  /** The tooltip: what the figure counts, or the rule of an estimate. */
  readonly tip: string;
}

/** A line of the cut list: a piece, how many, and whether half of them are turned over. */
export interface CutLine {
  readonly partId: PartId;
  readonly name: string;
  readonly quantity: string;
  /** "1 + 1 mirrored", or null for a piece cut only as drawn. */
  readonly mirrored: string | null;
}

/** What the Summary panel shows: the figures at a glance, then the list to cut by. */
export interface ProductionSheet {
  readonly figures: readonly ProductionFigure[];
  readonly cutList: readonly CutLine[];
  readonly hardware: readonly string[];
}

/**
 * The summary as the panel shows it: short words for a glance, the long ones
 * in tooltips. *Copy* keeps writing `productionRows`, every word spelled out.
 */
export function productionSheet(summary: ProductionSummary, i18n: I18n): ProductionSheet {
  const { t, locale } = i18n;
  const number = new Intl.NumberFormat(locale);
  const thread = threadOf(summary, i18n);
  const squareFeet = i18n.units.area === 'ft2';
  return {
    figures: [
      {
        id: 'pieces',
        value: number.format(summary.toCut),
        caption: t('production.figurePieces', { count: summary.toCut }),
        tip: t('production.pieces'),
      },
      {
        id: 'holes',
        value: number.format(summary.holes),
        caption: t('production.figureHoles', { count: summary.holes }),
        tip: t('production.holes'),
      },
      {
        id: 'thread',
        value: t(`production.figureThread${thread.in}`, {
          // One decimal at most: a glance, not a quote. The tooltip and Copy keep the detail.
          length: formatEditable(thread.length, 1),
        }),
        caption: t('production.figureThreadCaption'),
        tip: summary.threadMm === 0 ? t('production.noStitching') : threadRule(summary, i18n),
      },
      {
        id: 'leather',
        // A wallet is a fraction of a square foot, which one decimal hides.
        value: squareFeet
          ? t('production.figureLeatherFeet', {
              area: formatEditable(summary.leatherMm2 / MM2_PER_FT2, 2),
            })
          : t('production.figureLeather', {
              area: formatEditable(summary.leatherMm2 / MM2_PER_DM2, 1),
            }),
        caption: t('production.figureLeatherCaption'),
        tip: t('production.leatherNote'),
      },
    ],
    cutList: summary.pieces.map((piece) => ({
      partId: piece.partId,
      name: piece.name,
      quantity: t('production.quantity', { count: piece.quantity }),
      mirrored:
        piece.turnedOver > 0
          ? t('production.mirroredPair', {
              drawn: piece.quantity - piece.turnedOver,
              turned: piece.turnedOver,
            })
          : null,
    })),
    hardware: hardwareLines(summary, i18n),
  };
}

/**
 * The production summary's words (9.12): facts from the domain, worded here
 * (ADR 0018). A count is written as the language groups it; a length or an
 * area as every other one in the window, with a point and no grouping.
 */
export function productionRows(summary: ProductionSummary, i18n: I18n): ProductionRow[] {
  const { t, locale } = i18n;
  const number = new Intl.NumberFormat(locale);
  const thread = threadOf(summary, i18n);

  return [
    {
      id: 'pieces',
      label: t('production.pieces'),
      value: number.format(summary.toCut),
      details: summary.pieces.map((piece) => {
        if (piece.turnedOver > 0) {
          const pair = {
            name: piece.name,
            drawn: piece.quantity - piece.turnedOver,
            turned: piece.turnedOver,
          };
          return piece.holes === 0
            ? t('production.pieceLineMirroredNoHoles', pair)
            : t('production.pieceLineMirrored', { ...pair, count: piece.holes });
        }
        return piece.holes === 0
          ? t('production.pieceLineNoHoles', { name: piece.name, quantity: piece.quantity })
          : t('production.pieceLine', {
              name: piece.name,
              quantity: piece.quantity,
              count: piece.holes,
            });
      }),
    },
    { id: 'holes', label: t('production.holes'), value: number.format(summary.holes), details: [] },
    {
      id: 'hardware',
      label: t('production.hardware'),
      value: summary.hardware.length === 0 ? t('production.none') : '',
      details: hardwareLines(summary, i18n),
    },
    {
      id: 'thread',
      label: t('production.thread'),
      value:
        summary.threadMm === 0
          ? t('production.none')
          : t(`production.threadValue${thread.in}`, { length: formatEditable(thread.length, 1) }),
      details: summary.threadMm === 0 ? [] : [threadRule(summary, i18n)],
    },
    {
      id: 'leather',
      label: t('production.leather'),
      value:
        i18n.units.area === 'ft2'
          ? t('production.leatherValueFeet', {
              in2: formatEditable(summary.leatherMm2 / MM2_PER_IN2, 0),
              ft2: formatEditable(summary.leatherMm2 / MM2_PER_FT2, 2),
            })
          : t('production.leatherValue', {
              cm2: formatEditable(summary.leatherMm2 / MM2_PER_CM2, 0),
              dm2: formatEditable(summary.leatherMm2 / MM2_PER_DM2, 2),
            }),
      details: [t('production.leatherNote')],
    },
  ];
}

/** The summary as plain text, for the clipboard: the rows as Properties shows them. */
export function productionText(name: string, rows: readonly ProductionRow[], { t }: I18n): string {
  return [
    t('production.textTitle', { name }),
    ...rows.flatMap((row) => [
      row.value === '' ? `${row.label}:` : `${row.label}: ${row.value}`,
      ...row.details.map((detail) => `  ${detail}`),
    ]),
  ].join('\n');
}

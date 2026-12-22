import type { MigrationNote } from './note.js';

/**
 * Version 17 to version 18 — thickness moves from a fold to its piece (9.1a).
 *
 * Version 17 stored `materialThicknessMm` on each fold, and nothing read it. A
 * piece is one hide at one thickness, so version 18 stores one
 * `leatherThicknessMm` on the piece, which a fold's allowance is read from.
 *
 * Where a piece's folds agree, that is the piece's. Where they do not, the
 * **largest** is kept, since too long can be trimmed and too short cannot, and
 * `note` says so, once: the file saved next has one thickness to say. A fold
 * that said nothing disagrees with nobody.
 *
 * Version 17 allowed 0, which claims leather with no thickness: it is read as
 * not said. Anything version 17 would have refused is handed to the piece as
 * it is, so the schema, which runs next, still refuses the file.
 */
export function v17ToV18(document: unknown, note: (note: MigrationNote) => void): unknown {
  if (!isRecord(document) || !Array.isArray(document['parts'])) return document;
  return { ...document, parts: document['parts'].map((part) => onThePiece(part, note)) };
}

function onThePiece(part: unknown, note: (note: MigrationNote) => void): unknown {
  if (!isRecord(part) || !Array.isArray(part['features'])) return part;

  const said: unknown[] = [];
  const features = part['features'].map((feature: unknown) => {
    if (!isRecord(feature) || feature['kind'] !== 'fold-line') return feature;
    if (!('materialThicknessMm' in feature)) return feature;
    const { materialThicknessMm, ...fold } = feature;
    said.push(materialThicknessMm);
    return fold;
  });

  const refused = said.find((mm) => typeof mm !== 'number' || !(mm >= 0));
  if (refused !== undefined) return { ...part, features, leatherThicknessMm: refused };

  const thicknesses = [...new Set(said as number[])].filter((mm) => mm > 0).sort((a, b) => a - b);
  const keptMm = thicknesses.at(-1);
  if (keptMm === undefined) return { ...part, features };
  if (thicknesses.length > 1) {
    note({
      kind: 'fold-thickness-differed',
      partId: String(part['id']),
      partName: String(part['name']),
      saidMm: thicknesses,
      keptMm,
    });
  }
  return { ...part, features, leatherThicknessMm: keptMm };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NO_CORRECTION } from '@leathercad/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs', async (importOriginal) => {
  const { refusing } = await import('./refusals.js');
  return refusing(await importOriginal(), ['readFileSync']);
});

import { PrinterCorrections, parsePrinters } from './printerCorrections.js';
import { refusals } from './refusals.js';

/**
 * `printers.json` (7.5): each printer's scale correction, in the app's
 * configuration directory and never in a project. A damaged file is no
 * correction — never a crash, never a wrong scale.
 */

let dir: string;
let file: string;

beforeEach(() => {
  refusals.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'leathercad-printers-'));
  file = join(dir, 'printers.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('reading printers.json', () => {
  it('knows no correction before one is stored', () => {
    expect(new PrinterCorrections(file).of('Brother_HL_L2442DW')).toEqual(NO_CORRECTION);
  });

  it('reads a damaged file as no correction at all', () => {
    for (const text of ['{', 'null', '[]', '"x"', '{"version":1,"corrections":[1]}']) {
      expect(parsePrinters(text).size, text).toBe(0);
    }
  });

  it('keeps each usable correction, and drops one beyond ±2 % or not a number', () => {
    const corrections = parsePrinters(
      JSON.stringify({
        version: 1,
        corrections: {
          Laser: { x: 1.004, y: 0.997 },
          Wrong: { x: 1.03, y: 1 },
          Text: { x: '1.001', y: 1 },
          Half: { x: 1.001 },
          '': { x: 1.001, y: 1 },
        },
      }),
    );
    expect([...corrections]).toEqual([['Laser', { x: 1.004, y: 0.997 }]]);
  });
});

describe('storing a correction', () => {
  it('stores it for that printer only, and reads it back at the next start', async () => {
    const store = new PrinterCorrections(file);
    await store.set('Laser', { x: 1.004, y: 0.997 });

    expect(store.of('Laser')).toEqual({ x: 1.004, y: 0.997 });
    expect(store.of('Inkjet')).toEqual(NO_CORRECTION);
    expect(new PrinterCorrections(file).of('Laser')).toEqual({ x: 1.004, y: 0.997 });
  });

  it('forgets it with null, back to no correction', async () => {
    const store = new PrinterCorrections(file);
    await store.set('Laser', { x: 1.004, y: 0.997 });
    await store.set('Laser', null);

    expect(new PrinterCorrections(file).of('Laser')).toEqual(NO_CORRECTION);
  });

  it('refuses what came over IPC unchecked: beyond ±2 %, not a number, or no printer', async () => {
    const store = new PrinterCorrections(file);
    await expect(store.set('Laser', { x: 1.03, y: 1 })).rejects.toThrow();
    await expect(store.set('Laser', { x: Number.NaN, y: 1 })).rejects.toThrow();
    await expect(store.set('Laser', 'big')).rejects.toThrow();
    await expect(store.set('', { x: 1.001, y: 1 })).rejects.toThrow();
    await expect(store.set(42, { x: 1.001, y: 1 })).rejects.toThrow();

    expect(store.of('Laser')).toEqual(NO_CORRECTION);
    expect(() => readFileSync(file)).toThrow();
  });

  it('keeps the correction it had when the file cannot be written', async () => {
    const store = new PrinterCorrections(file);
    await store.set('Laser', { x: 1.004, y: 0.997 });
    // Where the file was, a folder: nothing can be renamed over it.
    rmSync(file);
    mkdirSync(file);

    await expect(store.set('Laser', { x: 1.01, y: 1 })).rejects.toThrow();
    expect(store.of('Laser')).toEqual({ x: 1.004, y: 0.997 });
  });

  it('writes what it reads back, one printer to an entry', async () => {
    writeFileSync(file, 'not json');
    const store = new PrinterCorrections(file);
    await store.set('Laser', { x: 1.004, y: 0.997 });

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      corrections: { Laser: { x: 1.004, y: 0.997 } },
    });
  });
});

/** A print without its correction is not 1:1, and nothing on the sheet says so. */
describe('corrections that cannot be read', () => {
  const laser = { x: 1.004, y: 0.997 };
  const refuse = (code: string, times: number) => {
    for (let i = 0; i < times; i++) refusals.push({ call: 'readFileSync', code });
  };
  beforeEach(() => {
    writeFileSync(file, JSON.stringify({ version: 1, corrections: { Laser: laser } }));
  });

  it.each(['EBUSY', 'EMFILE'])('once, with %s, are read again when one is asked for', (code) => {
    refuse(code, 1);
    const store = new PrinterCorrections(file);
    expect(store.of('Laser')).toEqual(laser);
    expect(store.of('Inkjet')).toEqual(NO_CORRECTION);
  });

  it('are not known, which is not the same as none', () => {
    refuse('EBUSY', 2);
    expect(new PrinterCorrections(file).of('Laser')).toBeNull();
    writeFileSync(file, '{ "version": 1, "corr');
    expect(new PrinterCorrections(file).of('Laser')).toBeNull();
    expect(new PrinterCorrections(join(dir, 'none.json')).of('Laser')).toEqual(NO_CORRECTION);
  });

  it('are all still there after another printer is calibrated', async () => {
    refuse('EMFILE', 1);
    const store = new PrinterCorrections(file);
    await store.set('Inkjet', { x: 1.01, y: 1 });
    const next = new PrinterCorrections(file);
    expect([next.of('Laser'), next.of('Inkjet')]).toEqual([laser, { x: 1.01, y: 1 }]);
    expect(readdirSync(dir)).toEqual(['printers.json']);
  });

  it.each(['EBUSY', 'EACCES'])('are not written over, nor moved, for %s', async (code) => {
    const before = readFileSync(file, 'utf8');
    refuse(code, 9);
    const store = new PrinterCorrections(file);
    await expect(store.set('Inkjet', { x: 1.01, y: 1 })).rejects.toThrow(code);
    refusals.length = 0;
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readdirSync(dir)).toEqual(['printers.json']);
    expect(store.of('Laser')).toEqual(laser);
  });

  it('are set aside when damaged, and not known until each printer is calibrated again', async () => {
    writeFileSync(file, 'damaged');
    const store = new PrinterCorrections(file);
    await store.set('Laser', laser);
    expect(readFileSync(`${file}.corrupt`, 'utf8')).toBe('damaged');
    expect(store.of('Laser')).toEqual(laser);
    expect(store.of('Inkjet')).toBeNull();
    // Measured, and found to need none: that is known.
    await store.set('Inkjet', null);
    expect(store.of('Inkjet')).toEqual(NO_CORRECTION);
    // And so at the next start, when the damaged file is no longer there to say it.
    const next = new PrinterCorrections(file);
    expect([next.of('Laser'), next.of('Inkjet'), next.of('Other')]).toEqual([
      laser,
      NO_CORRECTION,
      null,
    ]);
  });
});

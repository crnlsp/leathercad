import {
  NO_CORRECTION,
  isAllowedCorrection,
  isNoCorrection,
  type ScaleCorrection,
} from '@leathercad/core';

import { OwnFile } from './ownFile.js';

/** The longest printer name CUPS allows, and then some. */
const MAX_NAME = 255;

/** A print queue's name as CUPS lists it: one line, not empty. */
function isPrinterName(value: unknown): value is string {
  return (
    typeof value === 'string' && value !== '' && value.length <= MAX_NAME && !/\p{Cc}/u.test(value)
  );
}

/** A correction a maker could have stored: two finite factors within ±2 %. */
function readCorrection(value: unknown): ScaleCorrection | null {
  if (typeof value !== 'object' || value === null) return null;
  const { x, y } = value as Record<string, unknown>;
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  const correction = { x, y };
  return isAllowedCorrection(correction) ? correction : null;
}

/**
 * Reads `printers.json`, keeping each correction that is still usable.
 *
 * A correction scales every sheet sent to its printer, so one that is not
 * what it should be is dropped rather than guessed at: no correction is the
 * safe answer, and the gauge on every sheet shows if it was needed.
 */
export function parsePrinters(text: string | null): Map<string, ScaleCorrection> {
  const corrections = new Map<string, ScaleCorrection>();
  if (text === null) return corrections;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return corrections;
  }
  if (typeof raw !== 'object' || raw === null) return corrections;
  const stored = (raw as Record<string, unknown>)['corrections'];
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return corrections;
  for (const [name, value] of Object.entries(stored)) {
    const correction = readCorrection(value);
    if (isPrinterName(name) && correction !== null) corrections.set(name, correction);
  }
  return corrections;
}

/**
 * Each printer's scale correction (7.5), kept in `printers.json` in the app's
 * configuration directory — the maker's hardware, never their pattern, so
 * never in a `.lcp` (docs/printing.md §8.2, docs/file-format.md §6).
 *
 * Owned by the main process: the renderer names a printer and a correction,
 * both checked here. Writes are atomic and one at a time, and a correction
 * counts as stored only once it is on disk: a write that fails leaves the
 * one before it, in the file and here.
 */
export class PrinterCorrections {
  private corrections: ReadonlyMap<string, ScaleCorrection> = new Map();
  /**
   * A file that could not be used held corrections that are not known now: a
   * printer not measured since may have had one. So it is at every start with
   * such a file set aside, for the one in its place does not list them.
   */
  private lost = false;
  private writing: Promise<void> = Promise.resolve();
  private readonly file: OwnFile;

  constructor(file: string) {
    this.file = new OwnFile(file);
    this.read();
  }

  private read(): void {
    const text = this.file.read();
    this.corrections = parsePrinters(text);
    this.lost = this.file.trouble !== null || this.file.wasSetAside;
  }

  /** Why the file is not being used, for the log; null when it is, or there is none. */
  get trouble(): string | null {
    return this.file.trouble;
  }

  /**
   * The printer's correction; none for a printer never calibrated, or no
   * printer at all. Null when that is not known: the file that would say
   * could not be read, or was damaged, and the printer was not calibrated since.
   */
  of(printer: unknown): ScaleCorrection | null {
    if (this.file.unread !== null) this.read();
    if (!isPrinterName(printer)) return NO_CORRECTION;
    return this.corrections.get(printer) ?? (this.lost ? null : NO_CORRECTION);
  }

  /** Stores a printer's correction, or forgets it with `null`. Both came over IPC. */
  set(printer: unknown, correction: unknown): Promise<void> {
    if (!isPrinterName(printer)) return Promise.reject(new Error('no printer'));
    const checked = correction === null ? NO_CORRECTION : readCorrection(correction);
    if (checked === null) {
      return Promise.reject(
        new Error(`not a correction within ±2 %: ${JSON.stringify(correction)}`),
      );
    }
    const write = async (): Promise<void> => {
      if (this.file.unread !== null) this.read();
      await this.file.makeRoom();
      const next = new Map(this.corrections).set(printer, checked);
      // Measured and found true is worth a word only where the rest is not known.
      if (!this.lost && isNoCorrection(checked)) next.delete(printer);
      await this.file.write({ version: 1, corrections: Object.fromEntries(next) });
      this.corrections = next;
    };
    this.writing = this.writing.catch(() => undefined).then(write);
    return this.writing;
  }
}

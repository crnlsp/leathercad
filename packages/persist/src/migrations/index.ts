/**
 * The migration chain.
 *
 * Three rules, and they are not negotiable (docs/file-format.md §4.2):
 *
 * 1. A shipped migration is **immutable**. If one was wrong, write another
 *    after it. Editing one changes the meaning of files already on disk.
 * 2. Never delete a migration. The chain must reach back to version 1 forever.
 * 3. Every version bump commits a fixture under `fixtures/format/`, and a test
 *    that opens it. That corpus is the only thing proving the chain still
 *    works.
 *
 * Migrations run on **raw JSON, before validation** — validating first would
 * reject old files by definition.
 */
import type { MigrationNote } from './note.js';
import { v1ToV2 } from './v1_to_v2.js';
import { v2ToV3 } from './v2_to_v3.js';
import { v3ToV4 } from './v3_to_v4.js';
import { v4ToV5 } from './v4_to_v5.js';
import { v5ToV6 } from './v5_to_v6.js';
import { v6ToV7 } from './v6_to_v7.js';
import { v7ToV8 } from './v7_to_v8.js';
import { v8ToV9 } from './v8_to_v9.js';
import { v9ToV10 } from './v9_to_v10.js';
import { v10ToV11 } from './v10_to_v11.js';
import { v11ToV12 } from './v11_to_v12.js';
import { v12ToV13 } from './v12_to_v13.js';
import { v13ToV14 } from './v13_to_v14.js';
import { v14ToV15 } from './v14_to_v15.js';
import { v15ToV16 } from './v15_to_v16.js';
import { v16ToV17 } from './v16_to_v17.js';
import { v17ToV18 } from './v17_to_v18.js';
import { v18ToV19 } from './v18_to_v19.js';
import { v19ToV20 } from './v19_to_v20.js';
import { v20ToV21 } from './v20_to_v21.js';
import { v21ToV22 } from './v21_to_v22.js';

export interface Migration {
  readonly from: number;
  readonly to: number;
  migrate(document: unknown, note: (note: MigrationNote) => void): unknown;
}

export const MIGRATIONS: readonly Migration[] = [
  // Version 1 is the first shipped format; nothing precedes it.
  { from: 1, to: 2, migrate: v1ToV2 },
  { from: 2, to: 3, migrate: v2ToV3 },
  { from: 3, to: 4, migrate: v3ToV4 },
  { from: 4, to: 5, migrate: v4ToV5 },
  { from: 5, to: 6, migrate: v5ToV6 },
  // The first that rewrites data rather than passing it through.
  { from: 6, to: 7, migrate: v6ToV7 },
  { from: 7, to: 8, migrate: v7ToV8 },
  // Fills in the paper every earlier file already printed on.
  { from: 8, to: 9, migrate: v8ToV9 },
  { from: 9, to: 10, migrate: v9ToV10 },
  { from: 10, to: 11, migrate: v10ToV11 },
  { from: 11, to: 12, migrate: v11ToV12 },
  { from: 12, to: 13, migrate: v12ToV13 },
  { from: 13, to: 14, migrate: v13ToV14 },
  { from: 14, to: 15, migrate: v14ToV15 },
  { from: 15, to: 16, migrate: v15ToV16 },
  { from: 16, to: 17, migrate: v16ToV17 },
  // Moves each fold's thickness to its piece, and notes where two disagreed.
  { from: 17, to: 18, migrate: v17ToV18 },
  { from: 18, to: 19, migrate: v18ToV19 },
  { from: 19, to: 20, migrate: v19ToV20 },
  { from: 20, to: 21, migrate: v20ToV21 },
  { from: 21, to: 22, migrate: v21ToV22 },
];

export const CURRENT_FORMAT_VERSION = 22;

export class NewerFormatError extends Error {
  /**
   * `savedBy` is the application version the file's manifest names, when
   * there is one: the version to update to, at least.
   */
  constructor(
    readonly fileVersion: number,
    readonly savedBy?: string,
  ) {
    // What happened, then what to do about it (8.4, the pre-1.0 audit): the
    // maker can act on "update", and not on a format number.
    super(
      `This file was saved by ${savedBy === undefined ? 'a newer version of LeatherCAD' : `LeatherCAD ${savedBy}, a newer version than this one`}. ` +
        `Update LeatherCAD to open it. ` +
        `(The file is format ${fileVersion}; this version reads up to format ${CURRENT_FORMAT_VERSION}.)`,
    );
    this.name = 'NewerFormatError';
  }
}

/**
 * Walks a document forward to the current version.
 *
 * A file from the future is **refused, not guessed at**. Silently dropping
 * fields we do not recognise would hand the user back a quietly damaged
 * project.
 *
 * `note` is told what a migration had to choose for the maker.
 */
export function migrate(
  document: unknown,
  fileVersion: number,
  note: (note: MigrationNote) => void = () => undefined,
): unknown {
  if (fileVersion > CURRENT_FORMAT_VERSION) throw new NewerFormatError(fileVersion);

  let current = document;
  for (const migration of MIGRATIONS) {
    if (migration.from >= fileVersion) current = migration.migrate(current, note);
  }
  return current;
}

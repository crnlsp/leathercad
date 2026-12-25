import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

/** What reading asks of an open file. */
interface Handle {
  stat(): Promise<{ size: number; isFile(): boolean }>;
  read(
    into: Uint8Array,
    offset: number,
    length: number,
    position: number,
  ): Promise<{ bytesRead: number }>;
  close(): Promise<void>;
}
export type OpenToRead = (path: string) => Promise<Handle>;

// Without waiting, where the system can, so that a pipe in a file's place does
// not hold the read for ever. Windows has no O_NONBLOCK, and no such pipe.
const NO_WAIT = (constants as { O_NONBLOCK?: number }).O_NONBLOCK ?? 0;
const openToRead: OpenToRead = (path) => open(path, constants.O_RDONLY | NO_WAIT);

/**
 * The bytes of a project on the recent list, to draw it (U.34): null for a
 * path that is not on it, for what is not a file, and for one larger than
 * `limit`. The file is opened once, and checked and read through that one
 * handle; one that grows past the limit after it was checked is refused too.
 */
export async function readListed(
  path: unknown,
  lists: (path: string) => boolean,
  limit: number,
  openFile: OpenToRead = openToRead,
): Promise<Uint8Array | null> {
  if (typeof path !== 'string' || !lists(path)) return null;
  const handle = await openFile(path);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) return null;
    // Room for one byte more than it said, to see whether there is more.
    let bytes = new Uint8Array(info.size + 1);
    let length = 0;
    for (;;) {
      if (length === bytes.length) {
        if (length > limit) return null;
        const larger = new Uint8Array(limit + 1);
        larger.set(bytes);
        bytes = larger;
      }
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    return length > limit ? null : bytes.subarray(0, length);
  } finally {
    await handle.close();
  }
}

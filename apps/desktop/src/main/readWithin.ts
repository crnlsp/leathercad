import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

/**
 * A file's bytes, or null if it is not a file or is larger than `limit`. It is
 * opened once, and checked and read through that one handle, so what is read
 * is what was checked. Opened without waiting, where the system can, so that a
 * pipe in a file's place does not hold the read for ever.
 */
export async function readWithin(path: string, limit: number): Promise<Uint8Array | null> {
  // Windows has no O_NONBLOCK, and no pipe a path on disk can name.
  const noWait = (constants as { O_NONBLOCK?: number }).O_NONBLOCK ?? 0;
  const handle = await open(path, constants.O_RDONLY | noWait);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) return null;
    const bytes = new Uint8Array(info.size);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    return bytes.subarray(0, length);
  } finally {
    await handle.close();
  }
}

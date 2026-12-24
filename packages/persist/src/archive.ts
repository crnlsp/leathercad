import { checkResourceLimit } from '@leathercad/core';
import { Unzip, UnzipInflate, strFromU8, unzipSync } from 'fflate';

/**
 * Bound both the ZIP's advertised sizes and its actual expansion (PERF-012).
 * A 1 KiB compressed chunk can expand by about 1032× in DEFLATE. Streaming
 * therefore bounds transient output as well as retained bytes, even when a
 * file lies about its size. Unknown entries are never expanded.
 */
export function readArchive(
  bytes: Uint8Array,
  wanted: readonly string[],
): Record<string, Uint8Array> {
  checkResourceLimit('archiveBytes', bytes.byteLength);
  let declared = 0;
  let entries = 0;
  const checksums = checksumsOf(bytes);
  // Read the central directory without allocating any entry's contents.
  unzipSync(bytes, {
    filter: (entry) => {
      checkResourceLimit('entries', ++entries);
      declared += entry.originalSize;
      checkResourceLimit('expandedBytes', declared);
      checkResourceLimit('archiveBytes', entry.size);
      return false;
    },
  });

  const result: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>;
  const found = new Set<string>();
  let expanded = 0;
  let localEntries = 0;
  const unzip = new Unzip((file) => {
    checkResourceLimit('entries', ++localEntries);
    if (!wanted.includes(file.name)) return;
    if (found.has(file.name)) throw new Error('Duplicate project archive entry');
    found.add(file.name);
    if (file.originalSize !== undefined) checkResourceLimit('expandedBytes', file.originalSize);
    const chunks: Uint8Array[] = [];
    let length = 0;
    file.ondata = (error, chunk, final) => {
      if (error !== null) throw error;
      expanded += chunk.byteLength;
      checkResourceLimit('expandedBytes', expanded);
      length += chunk.byteLength;
      chunks.push(chunk);
      if (final) {
        const joined = new Uint8Array(length);
        let offset = 0;
        for (const part of chunks) {
          joined.set(part, offset);
          offset += part.length;
        }
        // A changed byte can inflate, and parse, as another number (QA3).
        if (checksums.get(file.name) !== crc32(joined)) {
          throw new Error(`${file.name} is damaged: its checksum does not match`);
        }
        result[file.name] = joined;
        chunks.length = 0;
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  const chunkSize = 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    unzip.push(bytes.subarray(offset, offset + chunkSize), offset + chunkSize >= bytes.length);
  }
  return result;
}

/**
 * Each entry's CRC-32 as the archive's central directory gives it, by name:
 * the one copy that is always there, since an entry written as a stream has
 * none in its own header. fflate reads past them and checks nothing.
 */
function checksumsOf(bytes: Uint8Array): Map<string, number> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = new Map<string, number>();
  // The end record: 22 bytes, and a comment of up to 65,535 after it.
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return found;
  let at = view.getUint32(end + 16, true);
  while (at + 46 <= end && view.getUint32(at, true) === 0x02014b50) {
    const name = at + 46;
    const length = view.getUint16(at + 28, true);
    found.set(strFromU8(bytes.subarray(name, name + length)), view.getUint32(at + 16, true));
    at = name + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return found;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

/** ZIP's CRC-32 (PKWARE APPNOTE §4.4.7). */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bound JSON traversal before migrations or zod clone any nested arrays. */
export function checkJsonSize(value: unknown): void {
  const stack: unknown[] = [value];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop();
    checkResourceLimit('nodes', ++nodes);
    if (current !== null && typeof current === 'object') {
      const children: unknown[] = Object.values(current);
      checkResourceLimit('nodes', nodes + stack.length + children.length);
      for (const child of children) stack.push(child);
    }
  }
}

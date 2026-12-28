// Minimal ZIP reader for OOXML (PPTX) archives using only node:zlib. Supports stored (0) and deflate (8) entries.
// Bounded against archive bombs: entry count, per-entry and total uncompressed size limits.
import { inflateRawSync } from 'node:zlib';

export class ZipError extends Error {}

const MAX_ENTRIES = 5000;
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  read(): Buffer;
}

export function readZip(buf: Buffer): Map<string, ZipEntry> {
  // End of central directory: signature 0x06054b50 within the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('not a ZIP archive (no end-of-central-directory record)');
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new ZipError(`archive has too many entries (${count})`);

  const entries = new Map<string, ZipEntry>();
  let total = 0;
  for (let n = 0; n < count; n += 1) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) throw new ZipError('corrupt central directory');
    const method = buf.readUInt16LE(offset + 10);
    const compressed = buf.readUInt32LE(offset + 20);
    const size = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const local = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (name.includes('..') || name.startsWith('/')) throw new ZipError(`unsafe entry name ${name}`);
    if (size > MAX_ENTRY_BYTES) throw new ZipError(`entry ${name} exceeds size limit`);
    total += size;
    if (total > MAX_TOTAL_BYTES) throw new ZipError('archive exceeds total size limit');
    entries.set(name, {
      name,
      read() {
        if (buf.readUInt32LE(local) !== 0x04034b50) throw new ZipError(`corrupt local header for ${name}`);
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const raw = buf.subarray(start, start + compressed);
        if (method === 0) return Buffer.from(raw);
        if (method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
        throw new ZipError(`unsupported compression method ${method} for ${name}`);
      },
    });
  }
  return entries;
}

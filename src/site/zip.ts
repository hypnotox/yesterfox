// The zip archives the site offers, written without a dependency: deflated
// entries, laid out by the same code that the download picker uses
// (`zipContainer`), so the same files always give the same bytes.

import { crc32, deflateRawSync } from "node:zlib";
import { zipContainer } from "./picker.ts";

export interface ZipEntry {
  /** A relative path with `/` between folders. */
  readonly name: string;
  readonly data: Uint8Array;
}

/** Packs the entries, in order, into one archive. */
export function zip(entries: readonly ZipEntry[]): Buffer {
  const archive = zipContainer(
    entries.map(({ name, data }) => ({
      name,
      payload: deflateRawSync(data, { level: 9 }),
      size: data.length,
      crc: crc32(data),
      method: 8,
    })),
  );
  return Buffer.from(archive.buffer, archive.byteOffset, archive.length);
}

import { crc32, inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { zip } from "../../src/site/zip.ts";

interface Read {
  readonly name: string;
  readonly data: Buffer;
  readonly crc: number;
}

/**
 * Reads a zip archive from its end of central directory, as an unpacker
 * does: every entry through its central record and then its local header.
 */
function unzip(archive: Buffer): readonly Read[] {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end).toBe(archive.length - 22);
  const count = archive.readUInt16LE(end + 10);
  const size = archive.readUInt32LE(end + 12);
  let at = archive.readUInt32LE(end + 16);
  expect(at + size).toBe(end);
  const entries: Read[] = [];
  for (let i = 0; i < count; i++) {
    expect(archive.readUInt32LE(at)).toBe(0x02014b50);
    const method = archive.readUInt16LE(at + 10);
    const crc = archive.readUInt32LE(at + 16);
    const compressed = archive.readUInt32LE(at + 20);
    const uncompressed = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.toString("utf8", at + 46, at + 46 + nameLength);
    expect(archive.readUInt32LE(local)).toBe(0x04034b50);
    expect(archive.readUInt32LE(local + 14)).toBe(crc);
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const stored = archive.subarray(start, start + compressed);
    const data = method === 8 ? inflateRawSync(stored) : Buffer.from(stored);
    expect(data.length).toBe(uncompressed);
    entries.push({ name, data, crc });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const entries = [
  { name: "chrome/userChrome.css", data: Buffer.from(":root { --a: 1; }\n".repeat(500)) },
  { name: "chrome/empty.txt", data: Buffer.alloc(0) },
  { name: "chrome/LICENSE-MPL-2.0.txt", data: Buffer.from("Mozilla Public License\n") },
];

describe("zip", () => {
  it("holds every entry by its name, with its bytes and their CRC-32", () => {
    const read = unzip(zip(entries));
    expect(read.map(({ name }) => name)).toEqual(entries.map(({ name }) => name));
    for (const [i, { data, crc }] of read.entries()) {
      expect(data.equals(entries[i]?.data ?? Buffer.alloc(1))).toBe(true);
      expect(crc).toBe(crc32(data));
    }
  });

  it("compresses what compresses", () => {
    expect(zip(entries).length).toBeLessThan(2000);
  });

  it("gives the same bytes for the same entries", () => {
    expect(zip(entries).equals(zip(entries))).toBe(true);
  });

  it("refuses a name that would unpack outside its folder", () => {
    expect(() => zip([{ name: "../userChrome.css", data: Buffer.alloc(1) }])).toThrow(/name/);
    expect(() => zip([{ name: "/chrome/userChrome.css", data: Buffer.alloc(1) }])).toThrow(/name/);
  });
});

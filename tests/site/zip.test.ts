import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { zip } from "../../src/site/zip.ts";
import { unzip } from "../helpers/zip.ts";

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

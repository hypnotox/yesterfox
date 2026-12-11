import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { crc32 as zlibCrc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { PlannedEntry } from "../../src/site/model.ts";
import { assembleSelection, crc32, pickerScript, storedZip } from "../../src/site/picker.ts";
import { unzip } from "../helpers/zip.ts";

const files = [
  { name: "chrome/userChrome.css", data: Buffer.from(":root { --a: 1; }\n".repeat(500)) },
  { name: "chrome/userContent.css", data: Buffer.alloc(0) },
  { name: "chrome/LICENSE-MPL-2.0.txt", data: Buffer.from("Mozilla Public License\n") },
];
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The zip the site generator states for `files`, each one file of the site, and the site's files by path. */
function site(): {
  entries: PlannedEntry[];
  wanted: { file: string; sha256: string };
  served: Map<string, Uint8Array>;
} {
  const served = new Map(files.map(({ data }) => [`parts/${sha256(data)}`, data as Uint8Array]));
  return {
    entries: files.map(({ name, data }) => ({
      name,
      pieces: [{ href: `parts/${sha256(data)}`, sha256: sha256(data), bytes: data.length }],
    })),
    wanted: {
      file: "yesterfox-v1-firefox-162.0-linux-icons.zip",
      sha256: sha256(storedZip(files)),
    },
    served,
  };
}
const fetchFrom = (served: ReadonlyMap<string, Uint8Array>) => async (href: string) => {
  const data = served.get(href);
  if (!data) throw new Error(`${href} could not be loaded (404)`);
  return data;
};

describe("crc32", () => {
  it("is zlib's CRC-32", () => {
    for (const data of [Buffer.alloc(0), Buffer.from("a"), files[0]?.data ?? Buffer.alloc(1)]) {
      expect(crc32(data)).toBe(zlibCrc32(data));
    }
  });
});

describe("storedZip", () => {
  it("holds every file by its name, uncompressed, with its CRC-32", () => {
    const read = unzip(Buffer.from(storedZip(files)));
    expect(read.map(({ name, method }) => ({ name, method }))).toEqual(
      files.map(({ name }) => ({ name, method: 0 })),
    );
    for (const [i, { data, crc }] of read.entries()) {
      expect(data.equals(files[i]?.data ?? Buffer.alloc(1))).toBe(true);
      expect(crc).toBe(zlibCrc32(data));
    }
  });

  it("gives the same bytes for the same files", () => {
    expect(Buffer.from(storedZip(files)).equals(Buffer.from(storedZip(files)))).toBe(true);
  });
});

describe("assembleSelection", () => {
  it("puts the checked files together into the zip the site generator built", async () => {
    const { entries, wanted, served } = site();
    expect(sha256(await assembleSelection(entries, wanted, fetchFrom(served)))).toBe(wanted.sha256);
  });

  it("refuses a zip that is not the one built", async () => {
    const { entries, wanted, served } = site();
    await expect(
      assembleSelection(entries, { ...wanted, sha256: "0".repeat(64) }, fetchFrom(served)),
    ).rejects.toThrow(/not the .*icons\.zip that was built/);
  });

  it("refuses when a file cannot be loaded", async () => {
    const { entries, wanted } = site();
    await expect(assembleSelection(entries, wanted, fetchFrom(new Map()))).rejects.toThrow(
      /could not be loaded/,
    );
  });
});

describe("pickerScript", () => {
  it("stands on its own: its text assembles the same zip with nothing of this module", async () => {
    const { entries, wanted, served } = site();
    const script = pickerScript();
    expect(script).toMatch(
      /^\/\/ Yesterfox's download picker\. SPDX-License-Identifier: AGPL-3\.0-only/,
    );
    expect(script).not.toMatch(/\bimport\b|\brequire\(|__vite|exports\./);
    // Only the browser's globals: the page has no manifest here, so `start` does nothing.
    const context = {
      crypto,
      TextEncoder,
      document: { getElementById: () => null },
      fetchBytes: fetchFrom(served),
      entries,
      wanted,
    };
    const zip = await runInNewContext(
      `${script}\nassembleSelection(entries, wanted, fetchBytes);`,
      context,
    );
    expect(sha256(zip)).toBe(wanted.sha256);
  });
});

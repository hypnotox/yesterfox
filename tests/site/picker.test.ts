import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { crc32 as zlibCrc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { PlannedEntry } from "../../src/site/model.ts";
import {
  assembleSelection,
  crc32,
  detectBrowser,
  pickerScript,
  recommend,
  storedZip,
} from "../../src/site/picker.ts";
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

describe("detectBrowser", () => {
  it("reads the system and Firefox's major version from a desktop Firefox", () => {
    expect(
      detectBrowser("Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0"),
    ).toEqual({ system: "linux", firefox: 162, mobile: false });
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0",
      ),
    ).toEqual({ system: "windows", firefox: 162, mobile: false });
    expect(
      detectBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:163.0) Gecko/20100101 Firefox/163.0",
      ),
    ).toEqual({ system: "macos", firefox: 163, mobile: false });
  });

  it("knows no Firefox in another browser, and no system on a phone", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
      ),
    ).toEqual({ system: "windows", firefox: undefined, mobile: false });
    expect(
      detectBrowser("Mozilla/5.0 (Android 15; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0"),
    ).toEqual({ system: undefined, firefox: 162, mobile: true });
  });
});

describe("recommend", () => {
  const systems = { linux: "Linux", windows: "Windows", macos: "macOS" };
  /** Both releases, as before any beta or Nightly was offered. */
  const offered = ["162.0", "163.0"].flatMap((version) =>
    Object.keys(systems).map((system) => ({
      version,
      release: true,
      name: `Firefox ${version.split(".")[0]}`,
      system,
    })),
  );
  /** The release with a beta and a Nightly beside it. */
  const channels = [
    { version: "162.0", release: true, name: "Firefox 162" },
    { version: "163.0", release: false, name: "Firefox 163 Beta and Developer Edition" },
    { version: "164.0a1", release: false, name: "Firefox 164 Nightly" },
  ].flatMap((each) => Object.keys(systems).map((system) => ({ ...each, system })));
  const firefox = (system: string | undefined, version: number | undefined) => ({
    system,
    firefox: version,
    mobile: false,
  });

  it("puts the visitor's own version and system first, with nothing to say", () => {
    expect(recommend(offered, systems, firefox("macos", 162))).toEqual({
      pick: { version: "162.0", system: "macos" },
      notice: "",
    });
  });

  it("offers the newest version to any other, saying that it was checked on another", () => {
    const { pick, notice } = recommend(offered, systems, firefox("linux", 170));
    expect(pick).toEqual({ version: "163.0", system: "linux" });
    expect(notice).toMatch(/Firefox 170.*made for Firefox 163\./);
  });

  it("offers a beta or Nightly to who runs it, and the release, never those, to any other", () => {
    expect(recommend(channels, systems, firefox("linux", 163))).toEqual({
      pick: { version: "163.0", system: "linux" },
      notice: "",
    });
    expect(recommend(channels, systems, firefox("linux", 164)).pick).toEqual({
      version: "164.0a1",
      system: "linux",
    });
    for (const other of [161, 170, undefined]) {
      expect(recommend(channels, systems, firefox("macos", other)).pick).toEqual({
        version: "162.0",
        system: "macos",
      });
    }
  });

  it("says so when the browser is not Firefox", () => {
    const { pick, notice } = recommend(offered, systems, firefox("windows", undefined));
    expect(pick).toEqual({ version: "163.0", system: "windows" });
    expect(notice).toBe(
      "This browser is not Firefox. Here is the download for Firefox 163 on Windows.",
    );
  });

  it("puts nothing first for a system it has no download for, or a phone", () => {
    expect(recommend(offered, systems, firefox(undefined, 162)).pick).toBeUndefined();
    const phone = recommend(offered, systems, { system: undefined, firefox: 162, mobile: true });
    expect(phone.pick).toBeUndefined();
    expect(phone.notice).toMatch(/phones and tablets/);
  });
});

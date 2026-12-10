import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { crc32 as zlibCrc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { Assembled } from "../../src/site/model.ts";
import {
  assemble,
  choiceOf,
  crc32,
  linkState,
  pickerScript,
  storedZip,
} from "../../src/site/picker.ts";
import { unzip } from "../helpers/zip.ts";

const files = [
  { name: "chrome/userChrome.css", data: Buffer.from(":root { --a: 1; }\n".repeat(500)) },
  { name: "chrome/userContent.css", data: Buffer.alloc(0) },
  { name: "chrome/LICENSE-MPL-2.0.txt", data: Buffer.from("Mozilla Public License\n") },
];
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The zip the site generator states for `files`, and the site's files by path. */
function site(): { wanted: Assembled; served: Map<string, Uint8Array> } {
  const served = new Map(files.map(({ data }) => [`parts/${sha256(data)}`, data as Uint8Array]));
  const zip = storedZip(files);
  return {
    wanted: {
      file: "yesterfox-v1-firefox-162.0-linux-look.zip",
      sha256: sha256(zip),
      bytes: zip.length,
      entries: files.map(({ name, data }) => ({
        name,
        href: `parts/${sha256(data)}`,
        sha256: sha256(data),
        bytes: data.length,
      })),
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

describe("assemble", () => {
  it("puts the checked files together into the zip the site generator built", async () => {
    const { wanted, served } = site();
    expect(sha256(await assemble(wanted, fetchFrom(served)))).toBe(wanted.sha256);
  });

  it("refuses a file that is not the one checked, naming it", async () => {
    const { wanted, served } = site();
    const [first] = wanted.entries;
    served.set(first?.href ?? "", Buffer.from("/* tampered */"));
    await expect(assemble(wanted, fetchFrom(served))).rejects.toThrow(
      new RegExp(`${first?.href} is not the file that was checked`),
    );
  });

  it("refuses a zip that is not the one built", async () => {
    const { wanted, served } = site();
    await expect(
      assemble({ ...wanted, sha256: "0".repeat(64) }, fetchFrom(served)),
    ).rejects.toThrow(/not the .*look\.zip that was built/);
  });

  it("refuses when a file cannot be loaded", async () => {
    const { wanted } = site();
    await expect(assemble(wanted, fetchFrom(new Map()))).rejects.toThrow(/could not be loaded/);
  });
});

describe("choiceOf", () => {
  it("offers the whole restore, one part, or nothing with neither ticked", () => {
    expect(choiceOf(true, true)).toBe("both");
    expect(choiceOf(true, false)).toBe("look");
    expect(choiceOf(false, true)).toBe("icons");
    expect(choiceOf(false, false)).toBe("none");
  });
});

describe("linkState", () => {
  const whole = {
    file: "yesterfox-v1-firefox-162.0-linux.zip",
    sha256: "a".repeat(64),
    size: "60\u00a0KB",
    href: "downloads/yesterfox-v1-firefox-162.0-linux.zip",
  };
  const look = { ...site().wanted, bytes: 30 * 1024 };
  const icons = {
    ...look,
    file: "yesterfox-v1-firefox-162.0-linux-icons.zip",
    sha256: "b".repeat(64),
  };

  it("links to the whole restore's zip with both parts ticked", () => {
    expect(linkState("both", whole, { look, icons })).toEqual({
      ...whole,
      download: true,
      disabled: false,
    });
  });

  it("names the zip of one part, and gives no way to the whole one by following the link", () => {
    for (const [choice, zip] of [
      ["look", look],
      ["icons", icons],
    ] as const) {
      // A middle click, "Save Link As" or dragging the link follow its href, not the click handler.
      expect(linkState(choice, whole, { look, icons })).toEqual({
        file: zip.file,
        sha256: zip.sha256,
        size: "30\u00a0KB",
        href: "#",
        download: false,
        disabled: false,
      });
    }
  });

  it("offers nothing with neither part ticked", () => {
    expect(linkState("none", whole, { look, icons })).toMatchObject({
      href: "#",
      download: false,
      disabled: true,
    });
  });

  it("offers nothing for one part that the page has no zip for", () => {
    expect(linkState("look", whole, undefined)).toMatchObject({ href: "#", disabled: true });
  });
});

describe("pickerScript", () => {
  it("stands on its own: its text assembles the same zip with nothing of this module", async () => {
    const { wanted, served } = site();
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
      wanted,
    };
    const zip = await runInNewContext(`${script}\nassemble(wanted, fetchBytes);`, context);
    expect(sha256(zip)).toBe(wanted.sha256);
    // `start` also uses the functions that say what each link shows.
    const state = runInNewContext(
      `${script}\nlinkState(choiceOf(true, false), whole, undefined);`,
      { ...context, whole: { file: "a.zip", sha256: "", size: "", href: "downloads/a.zip" } },
    );
    expect(state).toMatchObject({ href: "#", disabled: true });
  });
});

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { type PartSheets, packParts, selections } from "../../src/site/downloads.ts";
import type { PartList, PartPieces, SelectionZip } from "../../src/site/model.ts";
import {
  assembleSelection,
  describeSelection,
  linkStateFor,
  normalise,
  pickerScript,
  planZip,
  selectionKey,
  storedZip,
} from "../../src/site/picker.ts";
import { unzip } from "../helpers/zip.ts";

const run = promisify(execFile);
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The parts the site is to offer, in their order. */
const PARTS: PartList = {
  base: "colours",
  areas: ["tabs", "window", "urlbar", "sidebar", "menus"],
  content: "icons",
};
const ALL = [PARTS.base, ...PARTS.areas, PARTS.content];
const LICENCE = Buffer.from("Mozilla Public License\n");

/** A system's part files, each with text of its own, and a whole sheet unlike any join of them. */
function sheetsFor(platform: PartSheets["platform"]): PartSheets {
  const text = (name: string) => Buffer.from(`/* ${platform} ${name} */\n`);
  return {
    platform,
    head: text("head"),
    parts: Object.fromEntries(ALL.map((id) => [id, text(id)])),
    userChrome: text("whole userChrome"),
    emptyUserChrome: text("empty userChrome"),
    emptyUserContent: text("empty userContent"),
  };
}

/** Every one of the 2^7 ways to tick the boxes, as the ticked ids. */
const tickStates = () =>
  Array.from({ length: 2 ** ALL.length }, (_, mask) => ALL.filter((_, bit) => mask & (1 << bit)));

/** The site's files by path, as `fetchBytes` serves them. */
const served = (files: readonly { path: string; data: Uint8Array }[]) =>
  new Map(files.map(({ path, data }) => [path, data]));
const fetchFrom = (site: ReadonlyMap<string, Uint8Array>) => async (href: string) => {
  const data = site.get(href);
  if (!data) throw new Error(`${href} could not be loaded (404)`);
  return data;
};

const [linux] = packParts("162.0", PARTS, [sheetsFor("linux")], LICENCE, "v1");
if (!linux) throw new Error("packParts packed nothing");
const zipFor = (key: string): SelectionZip => {
  const zip = linux.zips.find((each) => each.key === key);
  if (!zip) throw new Error(`no zip for ${key}`);
  return zip;
};
const plan = (ticked: readonly string[], pieces: PartPieces = linux.pieces) => {
  const entries = planZip(PARTS, ticked, pieces);
  if (!entries) throw new Error(`nothing to plan for ${ticked.join("+")}`);
  return entries;
};
const assembled = (ticked: readonly string[]) =>
  assembleSelection(
    plan(ticked),
    zipFor(selectionKey(PARTS, ticked)),
    fetchFrom(served(linux.files)),
  );

describe("normalise and selectionKey", () => {
  it("give 65 selections and none for the 128 ways to tick the boxes", () => {
    const keys = new Set(tickStates().map((ticked) => selectionKey(PARTS, ticked)));
    expect(keys.size).toBe(66);
    expect(keys.has("none")).toBe(true);
    expect(
      selections(PARTS)
        .map((ids) => selectionKey(PARTS, ids))
        .sort(),
    ).toEqual([...keys].filter((key) => key !== "none").sort());
  });

  it("add the base to any area, and give none for nothing ticked", () => {
    expect(normalise(PARTS, ["tabs"])).toEqual(["colours", "tabs"]);
    expect(normalise(PARTS, ["icons"])).toEqual(["icons"]);
    expect(normalise(PARTS, [])).toEqual([]);
    expect(selectionKey(PARTS, [])).toBe("none");
    expect(selectionKey(PARTS, ["icons", "tabs"])).toBe("colours+tabs+icons");
  });

  it("do not depend on the order the boxes were ticked in", () => {
    const ticked = ["menus", "icons", "tabs", "urlbar"];
    const orders = [ticked, [...ticked].reverse(), ["urlbar", "tabs", "menus", "icons", "tabs"]];
    for (const order of orders) {
      expect(selectionKey(PARTS, order)).toBe("colours+tabs+urlbar+menus+icons");
      expect(planZip(PARTS, order, linux.pieces)).toEqual(plan(ticked));
    }
  });

  it("refuse a part that is not in the list", () => {
    expect(() => normalise(PARTS, ["tabs", "look"])).toThrow(/Not a part: look/);
  });
});

describe("planZip", () => {
  const names = (ticked: readonly string[]) =>
    plan(ticked).map(({ name, pieces }) => [name, pieces.map(({ href }) => href)]);
  const { head, parts, userChrome, emptyUserChrome, emptyUserContent, licence } = linux.pieces;
  const hrefOf = (id: string) => parts[id]?.href;

  it("joins the head, the base and the ticked areas in the list's order", () => {
    expect(names(["urlbar", "tabs"])).toEqual([
      ["chrome/userChrome.css", [head.href, hrefOf("colours"), hrefOf("tabs"), hrefOf("urlbar")]],
      ["chrome/userContent.css", [emptyUserContent.href]],
      ["chrome/LICENSE-MPL-2.0.txt", [licence.href]],
    ]);
  });

  it("gives the whole userChrome.css for every area, and the base alone after the head", () => {
    expect(names(PARTS.areas)[0]).toEqual(["chrome/userChrome.css", [userChrome.href]]);
    expect(names(["colours"])[0]).toEqual([
      "chrome/userChrome.css",
      [head.href, hrefOf("colours")],
    ]);
  });

  it("gives the sheet without rules for a stylesheet with no part ticked", () => {
    expect(names(["icons"]).slice(0, 2)).toEqual([
      ["chrome/userChrome.css", [emptyUserChrome.href]],
      ["chrome/userContent.css", [hrefOf("icons")]],
    ]);
  });

  it("plans nothing for nothing ticked", () => {
    expect(planZip(PARTS, [], linux.pieces)).toBeUndefined();
  });

  it("refuses a ticked part that has no file, naming it", () => {
    const { tabs: _, ...withoutTabs } = linux.pieces.parts;
    expect(() => plan(["tabs"], { ...linux.pieces, parts: withoutTabs })).toThrow(
      /No file for the part tabs/,
    );
  });
});

describe("assembleSelection", () => {
  it("puts together the zip that packParts states, for every selection but the whole", async () => {
    expect(linux.zips).toHaveLength(64);
    const whole = selectionKey(PARTS, ALL);
    expect(linux.zips.map(({ key }) => key)).not.toContain(whole);
    for (const { key, sha256: stated } of linux.zips) {
      expect(sha256(await assembled(key.split("+"))), key).toBe(stated);
    }
  });

  it("holds the whole restore's userChrome.css byte for byte with every area ticked", async () => {
    const read = unzip(Buffer.from(await assembled(PARTS.areas)));
    expect(read.map(({ name, data }) => [name, data.toString()])).toEqual([
      ["chrome/userChrome.css", "/* linux whole userChrome */\n"],
      ["chrome/userContent.css", "/* linux empty userContent */\n"],
      ["chrome/LICENSE-MPL-2.0.txt", LICENCE.toString()],
    ]);
  });

  it("joins the part files' bytes one after another", async () => {
    const [chrome] = unzip(Buffer.from(await assembled(["tabs", "menus", "icons"])));
    expect(chrome?.data.toString()).toBe(
      ["head", "colours", "tabs", "menus"].map((name) => `/* linux ${name} */\n`).join(""),
    );
  });

  it("gives the same bytes every time", async () => {
    const ticked = ["sidebar", "icons"];
    expect(Buffer.from(await assembled(ticked)).equals(Buffer.from(await assembled(ticked)))).toBe(
      true,
    );
  });

  it("refuses a part file that is not the one checked, naming it", async () => {
    const site = served(linux.files);
    const tabs = linux.pieces.parts.tabs?.href ?? "";
    site.set(tabs, Buffer.from("/* tampered */\n"));
    const key = "colours+tabs";
    await expect(assembleSelection(plan(["tabs"]), zipFor(key), fetchFrom(site))).rejects.toThrow(
      new RegExp(`${tabs} is not the file that was checked`),
    );
  });

  it("refuses when a part file is missing, naming it", async () => {
    const site = served(linux.files);
    const head = linux.pieces.head.href;
    site.delete(head);
    await expect(
      assembleSelection(plan(["tabs"]), zipFor("colours+tabs"), fetchFrom(site)),
    ).rejects.toThrow(new RegExp(`${head} could not be loaded`));
  });

  it("refuses a zip that is not the one built", async () => {
    await expect(
      assembleSelection(
        plan(["tabs"]),
        { ...zipFor("colours+tabs"), sha256: "0".repeat(64) },
        fetchFrom(served(linux.files)),
      ),
    ).rejects.toThrow(/not the .*-colours\+tabs\.zip that was built/);
  });
});

describe("linkStateFor", () => {
  const whole = {
    file: "yesterfox-v1-firefox-162.0-linux.zip",
    sha256: "a".repeat(64),
    size: "60 KB",
    href: "downloads/yesterfox-v1-firefox-162.0-linux.zip",
  };

  it("links to the whole restore's zip with everything ticked", () => {
    expect(linkStateFor(PARTS, [...ALL].reverse(), whole, linux.zips)).toEqual({
      ...whole,
      download: true,
      disabled: false,
    });
  });

  it("names the selection's zip, and gives no way to another by following the link", () => {
    const zip = zipFor("colours+tabs+icons");
    expect(linkStateFor(PARTS, ["icons", "tabs"], whole, linux.zips)).toEqual({
      file: zip.file,
      sha256: zip.sha256,
      size: `${Math.round(zip.bytes / 1024)} KB`,
      href: "#",
      download: false,
      disabled: false,
    });
  });

  it("offers nothing with nothing ticked, or for a selection the page has no zip for", () => {
    for (const [ticked, zips] of [
      [[], linux.zips],
      [["tabs"], undefined],
      [["tabs"], []],
    ] as const) {
      expect(linkStateFor(PARTS, ticked, whole, zips)).toMatchObject({
        file: "",
        sha256: "",
        size: "",
        href: "#",
        download: false,
        disabled: true,
      });
    }
  });
});

describe("describeSelection", () => {
  const labels = {
    colours: "Proton base",
    tabs: "Tabs",
    window: "Toolbars and window",
    urlbar: "Address bar",
    sidebar: "Sidebar",
    menus: "Menus and panels",
    icons: "Proton icons",
  };

  it("names what each zip holds, the base with any area, and the range of their sizes", () => {
    expect(describeSelection(PARTS, labels, ["icons", "window"], [400 * 1024, 420 * 1024])).toBe(
      "Each zip holds \u201cProton base\u201d, \u201cToolbars and window\u201d and \u201cProton icons\u201d: 400\u00a0KB to 420\u00a0KB.",
    );
    expect(describeSelection(PARTS, labels, ["colours"], [10 * 1024, 10 * 1024])).toBe(
      "Each zip holds \u201cProton base\u201d: 10\u00a0KB.",
    );
  });

  it("says the whole restore with everything ticked, and refuses nothing ticked", () => {
    expect(describeSelection(PARTS, labels, ALL, [])).toBe(
      "Each zip holds the whole restore, every part.",
    );
    expect(describeSelection(PARTS, labels, [], [])).toMatch(/^Tick at least one part/);
  });
});

describe("packParts", () => {
  it("names each zip after the release, version, system and selection", () => {
    expect(zipFor("colours+tabs+icons").file).toBe(
      "yesterfox-v1-firefox-162.0-linux-colours+tabs+icons.zip",
    );
    expect(zipFor("icons").file).toBe("yesterfox-v1-firefox-162.0-linux-icons.zip");
  });

  it("writes each file once, named by its content", () => {
    const paths = linux.files.map(({ path }) => path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const { path, data } of linux.files) {
      expect(path).toMatch(new RegExp(`^parts/${sha256(data)}\\.(css|txt)$`));
    }
    expect(paths).toHaveLength(7 + 4 + 1);
  });

  it("gives the same zips every time", () => {
    expect(packParts("162.0", PARTS, [sheetsFor("linux")], LICENCE, "v1")).toEqual([linux]);
  });

  it("refuses a system without a file for a part", () => {
    const { tabs: _, ...withoutTabs } = sheetsFor("linux").parts;
    expect(() =>
      packParts("162.0", PARTS, [{ ...sheetsFor("linux"), parts: withoutTabs }], LICENCE, "v1"),
    ).toThrow(/No file for the part tabs/);
  });

  it("refuses a system with a file for a part the list does not name", () => {
    const sheets = sheetsFor("linux");
    const parts = { ...sheets.parts, look: Buffer.from("/* look */\n") };
    expect(() => packParts("162.0", PARTS, [{ ...sheets, parts }], LICENCE, "v1")).toThrow(
      /Not a part: look/,
    );
  });

  it("refuses a tag it cannot name files after", () => {
    expect(() => packParts("162.0", PARTS, [sheetsFor("linux")], LICENCE, "../v1")).toThrow(
      /Not a tag/,
    );
  });

  it("packs three systems with parts of the spike's sizes in 30 s at most", () => {
    // Part sizes of 162.0 on Linux in the second spike, in bytes.
    const sizes: Readonly<Record<string, number>> = {
      colours: 789_648,
      tabs: 759_191,
      window: 1_250_078,
      urlbar: 675_231,
      sidebar: 664_906,
      menus: 935_231,
      icons: 260_809,
    };
    const restores = (["linux", "win32", "darwin"] as const).map(
      (platform, system): PartSheets => ({
        ...sheetsFor(platform),
        head: Buffer.alloc(2_519, 1 + system),
        parts: Object.fromEntries(
          ALL.map((id, index) => [id, Buffer.alloc(sizes[id] ?? 0, 10 * system + index)]),
        ),
        userChrome: Buffer.alloc(3_035_899, 40 + system),
      }),
    );
    const started = performance.now();
    const packed = packParts("162.0", PARTS, restores, LICENCE, "v1");
    expect(packed.map(({ zips }) => zips.length)).toEqual([64, 64, 64]);
    expect(performance.now() - started).toBeLessThanOrEqual(30_000);
  }, 60_000);
});

describe("the zips", () => {
  /** Whether a reader's run on a zip says it is sound; a missing reader fails the test by name. */
  const sound = (reader: string, args: readonly string[], judge: (stdout: string) => boolean) =>
    run(reader, args).then(
      ({ stdout }) => judge(stdout),
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") throw new Error(`${reader} is needed to test the zips`);
        return false;
      },
    );

  /** What unzip and Python's zipfile each make of a zip. */
  async function readersOf(data: Uint8Array) {
    const dir = await mkdtemp(join(tmpdir(), "yesterfox-parts-"));
    try {
      const file = join(dir, zipFor("colours+tabs+icons").file);
      await writeFile(file, data);
      return {
        unzip: await sound("unzip", ["-t", file], () => true),
        // Python's zipfile names a corrupt file but still prints "Done testing" and exits 0,
        // so only that line alone says the zip is sound.
        python: await sound(
          "python3",
          ["-I", "-m", "zipfile", "-t", file],
          (stdout) => stdout === "Done testing\n",
        ),
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("are accepted by unzip and by Python's zipfile", async () => {
    expect(await readersOf(await assembled(["tabs", "icons"]))).toEqual({
      unzip: true,
      python: true,
    });
  });

  it("would be refused by both readers if a checksum were wrong", async () => {
    const files = unzip(Buffer.from(await assembled(["tabs", "icons"]))).map(({ name, data }) => ({
      name,
      data,
    }));
    expect(await readersOf(storedZip(files, () => 0))).toEqual({ unzip: false, python: false });
  });
});

describe("pickerScript", () => {
  it("plans and puts together a selection's zip with nothing of this module", async () => {
    const context = {
      crypto,
      TextEncoder,
      document: { getElementById: () => null },
      parts: PARTS,
      pieces: linux.pieces,
      zips: linux.zips,
      fetchBytes: fetchFrom(served(linux.files)),
    };
    const zip = await runInNewContext(
      `${pickerScript()}
const ticked = ["urlbar", "icons"];
const key = selectionKey(parts, ticked);
assembleSelection(planZip(parts, ticked, pieces), zips.find((each) => each.key === key), fetchBytes);`,
      context,
    );
    expect(sha256(zip)).toBe(zipFor("colours+urlbar+icons").sha256);
    const state = runInNewContext(
      `${pickerScript()}\nlinkStateFor(parts, normalise(parts, []), whole, zips);`,
      { ...context, whole: { file: "a.zip", sha256: "", size: "", href: "downloads/a.zip" } },
    );
    expect(state).toMatchObject({ href: "#", disabled: true });
  });
});

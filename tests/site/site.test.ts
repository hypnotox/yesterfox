import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LICENCE_FILE, pack } from "../../src/site/downloads.ts";
import { checkRuns } from "../../src/site/inputs.ts";
import { type FirefoxVersion, PART_LIST, type Site } from "../../src/site/model.ts";
import {
  AREA_HINTS,
  baseShare,
  CONTENT_SECURITY_POLICY,
  escapeHtml,
  renderSite,
  SOME_AREAS,
} from "../../src/site/site.ts";
import { unzip } from "../helpers/zip.ts";
import { foundRun } from "./fixture.ts";

const [target] = checkRuns([foundRun("linux"), foundRun("win32"), foundRun("darwin")]).targets;
if (!target) throw new Error("The fixture offers no target.");
const { restores } = target;
const packed = pack("162.0", PART_LIST, restores, Buffer.from("MPL"), "v0.1.0");

const version = (overrides: Partial<FirefoxVersion> = {}): FirefoxVersion => ({
  version: "162.0",
  buildId: "20261202184225",
  downloads: packed.map(({ download }) => download),
  limitations: [],
  ...overrides,
});

const site = (overrides: Partial<Site> = {}): Site => ({
  tag: "v0.1.0",
  commit: "0123456789abcdef0123456789abcdef01234567",
  versions: [version()],
  cannotBringBack: [
    [
      { text: "Behaviour.", strong: true, code: false },
      { text: " CSS cannot reach it.", strong: false, code: false },
    ],
  ],
  ...overrides,
});

const index = (value: Site) => renderSite(value)["index.html"] ?? "";

describe("pack", () => {
  it("names each system's zip after the tag, version, and system", () => {
    expect(packed.map(({ download }) => download.file)).toEqual([
      "yesterfox-v0.1.0-firefox-162.0-linux.zip",
      "yesterfox-v0.1.0-firefox-162.0-windows.zip",
      "yesterfox-v0.1.0-firefox-162.0-macos.zip",
    ]);
  });

  it("puts the whole restore's two stylesheets and the licence in the chrome folder", () => {
    const [linux] = packed;
    const [restore] = restores;
    expect(unzip(linux?.archive ?? Buffer.alloc(0)).map(({ name, data }) => [name, data])).toEqual([
      ["chrome/userChrome.css", restore?.userChrome],
      ["chrome/userContent.css", restore?.parts.icons],
      [`chrome/${LICENCE_FILE}`, Buffer.from("MPL")],
    ]);
  });

  it("lists every other selection's zip with the files it is assembled from, named by content", () => {
    const [linux] = packed;
    expect(linux?.download.zips).toHaveLength(64);
    expect(linux?.download.zips.map(({ key }) => key)).not.toContain(
      "colours+tabs+window+urlbar+sidebar+menus+icons",
    );
    expect(linux?.download.pieces.head.href).toBe(
      `parts/${createHash("sha256")
        .update(restores[0]?.head ?? "")
        .digest("hex")}.css`,
    );
    for (const { path, data } of linux?.parts ?? []) {
      expect(path).toBe(
        `parts/${createHash("sha256").update(data).digest("hex")}.${path.endsWith(".txt") ? "txt" : "css"}`,
      );
    }
    expect(linux?.download.coloursShare).toEqual(restores[0]?.coloursShare);
  });

  it("refuses a tag that is no file name", () => {
    expect(() => pack("162.0", PART_LIST, restores, Buffer.from("MPL"), "feature/x")).toThrow(
      /tag/,
    );
  });
});

describe("renderSite", () => {
  it("links every download with its size and hash", () => {
    const page = index(site());
    for (const download of version().downloads) {
      expect(page).toContain(`href="downloads/${download.file}"`);
      expect(page).toContain(download.sha256);
    }
    expect(page).toContain("For Firefox 162.0");
  });

  it("offers each version given, so that a later target is data", () => {
    const later = version({ version: "163.0", buildId: "20270101000000" });
    const page = index(site({ versions: [version(), later] }));
    expect(page).toContain("For Firefox 162.0");
    expect(page).toContain("For Firefox 163.0");
  });

  it("escapes text from the data", () => {
    const page = index(
      site({
        tag: "v0.1.0",
        cannotBringBack: [[{ text: "<b> & co", strong: false, code: true }]],
        versions: [version({ limitations: [{ what: "A <tab> & more.", systems: ["win32"] }] })],
      }),
    );
    expect(page).toContain("<code>&#60;b&#62; &#38; co</code>");
    expect(page).toContain("A &#60;tab&#62; &#38; more.");
    expect(page).not.toContain("<tab>");
  });

  it("lists the accepted differences of a version with the systems they are on", () => {
    const page = index(
      site({
        versions: [
          version({
            limitations: [
              { what: "Higher icon.", systems: ["win32", "darwin"] },
              { what: "Everywhere.", systems: ["linux", "win32", "darwin"] },
            ],
          }),
        ],
      }),
    );
    expect(page).toContain("Also on Firefox 162.0:");
    expect(page).toContain('Higher icon. <span class="systems">(Windows and macOS)</span>');
    expect(page).toContain("<li>Everywhere.</li>");
  });

  it("never has a chrome folder copied over one the profile already has", () => {
    // Finder's default for copying a folder over another of its name replaces
    // the whole folder, with whatever else a user keeps in it.
    const page = index(site());
    expect(page).not.toMatch(/copy the <code>chrome<\/code> folder/);
    expect(page).toContain(
      "create a folder <code>chrome</code> in the profile folder if it has none",
    );
  });

  it("says it is independent of Mozilla and names the commit", () => {
    const page = index(site());
    expect(page).toContain("not affiliated with or endorsed by Mozilla");
    expect(page).toContain("/commit/0123456789abcdef0123456789abcdef01234567");
    expect(page).not.toMatch(/<img/);
  });

  it("runs no script but the picker, under a policy that allows only the site's own files", () => {
    const page = index(site());
    expect(page.match(/<script[^>]*>/g)).toEqual([
      '<script src="picker.js" defer>',
      '<script type="application/json" id="yesterfox-manifest">',
    ]);
    expect(page).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`,
    );
    expect(CONTENT_SECURITY_POLICY).toMatch(/script-src 'self'/);
    expect(page).not.toMatch(/ on[a-z]+=/);
    expect(renderSite(site())["picker.js"]).toMatch(/^\/\/ Yesterfox's download picker/);
  });

  it("gives the picker the parts and every selection's zip, as data that cannot end its element", () => {
    const tagged = version({
      downloads: version().downloads.map((download) => ({
        ...download,
        zips: download.zips.map((zip) => ({ ...zip, file: "</script><b>.zip" })),
      })),
    });
    const page = index(site({ versions: [tagged] }));
    const data = /id="yesterfox-manifest">([^<]*)<\/script>/.exec(page)?.[1] ?? "";
    const manifest = JSON.parse(data);
    expect(manifest.parts).toEqual(PART_LIST);
    expect(manifest.labels.colours).toBe("Proton base");
    expect(manifest.downloads.map((d: { system: string }) => d.system)).toEqual([
      "linux",
      "windows",
      "macos",
    ]);
    expect(manifest.downloads[0].zips[0].file).toBe("</script><b>.zip");
    expect(manifest.downloads[2].pieces).toEqual(tagged.downloads[2]?.pieces);
  });

  it("offers every part, all ticked, only to a browser that runs the picker", () => {
    const page = index(site());
    expect(page).toContain('<fieldset class="parts" data-version="162.0" hidden>');
    const boxes = [
      ...page.matchAll(
        /<input type="checkbox" name="part" value="(\w+)" checked> <strong>([^<]+)<\/strong>/g,
      ),
    ];
    expect(boxes.map(([, id, label]) => [id, label])).toEqual([
      ["colours", "Proton base"],
      ["tabs", "Tabs"],
      ["window", "Toolbars and window"],
      ["urlbar", "Address bar"],
      ["sidebar", "Sidebar"],
      ["menus", "Menus and panels"],
      ["icons", "Proton icons"],
    ]);
    expect(page).toContain("<legend>Proton's shapes, area by area</legend>");
    expect(page).toContain('<p class="locked" hidden>');
    // Without the script, every link gives the whole restore.
    for (const download of version().downloads) {
      expect(page).toContain(`href="downloads/${download.file}" download`);
    }
  });

  it("describes each area without a figure, and says what choosing only some leaves", () => {
    const page = index(site());
    for (const hint of Object.values(AREA_HINTS)) {
      expect(page).toContain(hint.replace(/'/g, "&#39;"));
      expect(hint).not.toMatch(/\d/);
    }
    // Vertical tabs count as tabs, but the whole restore leaves them Nova's, as the
    // project topic's list, published on the page, says; the hint must not promise them.
    expect(AREA_HINTS.tabs).toMatch(/[Vv]ertical tabs[^.]*keep Nova's look/);
    expect(AREA_HINTS.tabs).toMatch(/[Vv]ertical tabs[^.]*no check looks at them/);
    expect(page).toContain(`<strong>Choosing only some areas.</strong> ${escapeHtml(SOME_AREAS)}`);
    // A limit of the whole restore belongs in that list, not among those of some areas.
    expect(SOME_AREAS).not.toMatch(/vertical tabs/i);
    // The same text is published in that list, so it cannot point at it.
    expect(SOME_AREAS).not.toMatch(/\blist\b/);
    expect(SOME_AREAS).toMatch(/every area and Proton icons/);
  });
});

describe("baseShare", () => {
  it("states each system's share, with the systems that share one named together, and why they differ", () => {
    expect(baseShare(version())).toBe(
      "On its own it gives Proton's value for this share of what the whole restore changes in the idle window of Firefox 162.0, sizes and positions aside: on Linux 68.5% (39.9% of the colours, 86.3% of the rest); on Windows and macOS 99.2% (99.9% of the colours, 88.3% of the rest). The share is higher where the restore also changes the default text and accent colours, which almost every element takes and the base brings.",
    );
  });

  it("names every system once, and gives no reason where the shares are close", () => {
    const close = version({
      downloads: version().downloads.map((download) => ({
        ...download,
        coloursShare: { all: 70, colour: 40, shape: 86 },
      })),
    });
    expect(baseShare(close)).toMatch(
      /: on Linux, Windows and macOS 70% \(40% of the colours, 86% of the rest\)\.$/,
    );
  });
});

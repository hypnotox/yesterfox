import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LICENCE_FILE, pack } from "../../src/site/downloads.ts";
import { checkRuns } from "../../src/site/inputs.ts";
import { type FirefoxVersion, PART_LIST, type Site } from "../../src/site/model.ts";
import {
  AREA_HINTS,
  CONTENT_SECURITY_POLICY,
  checkedOn,
  firefoxName,
  renderSite,
} from "../../src/site/site.ts";
import { unzip } from "../helpers/zip.ts";
import { foundRun } from "./fixture.ts";

const [target] = checkRuns([foundRun("linux"), foundRun("win32"), foundRun("darwin")]).targets;
if (!target) throw new Error("The fixture offers no target.");
const { restores } = target;
const packed = pack("162.0", PART_LIST, restores, Buffer.from("MPL"), "v0.1.0");

const version = (overrides: Partial<FirefoxVersion> = {}): FirefoxVersion => ({
  version: "162.0",
  channel: "release",
  build: "162.0",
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
      expect(page).toContain(`<code class="hash">${download.sha256}</code>`);
    }
    expect(page).toMatch(/<summary>SHA-256.*for Linux, Firefox 162.*<\/summary>/);
    expect(page).toContain("<h3>Firefox 162</h3>");
    expect(page).toContain(
      "Made for Firefox 162 and checked on Firefox 162.0 (build 20261202184225).",
    );
  });

  it("offers each version given, so that a later target is data", () => {
    const later = version({ version: "163.0", buildId: "20270101000000" });
    const page = index(site({ versions: [version(), later] }));
    expect(page).toContain("<h3>Firefox 162</h3>");
    expect(page).toContain("<h3>Firefox 163</h3>");
    expect(page).toContain('data-version="163.0" data-system="linux"');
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
    expect(page).toContain("Also on Firefox 162:");
    expect(page).toContain('Higher icon. <span class="systems">(Windows and macOS)</span>');
    expect(page).toContain("<li>Everywhere.</li>");
  });

  it("never has a chrome folder copied over one the profile already has", () => {
    // Finder's default for copying a folder over another of its name replaces
    // the whole folder, with whatever else a user keeps in it.
    const page = index(site());
    expect(page).not.toMatch(/copy the <code>chrome<\/code> folder/);
    expect(page).toContain(
      "Create a folder <code>chrome</code> in the profile folder if it has none",
    );
    expect(page).toMatch(
      /<summary>[^<]*<code>userChrome.css<\/code> or <code>userContent.css<\/code>/,
    );
  });

  it("gives the recommended download the checked beta build or Nightly date", () => {
    const beta = version({ version: "163.0", channel: "beta", build: "163.0b3" });
    const nightly = version({ version: "164.0a1", channel: "nightly", buildId: "20261211214655" });
    const page = index(site({ versions: [beta, nightly] }));
    const data = /id="yesterfox-manifest">([^<]*)<\/script>/.exec(page)?.[1] ?? "";
    const { downloads } = JSON.parse(data);
    expect(downloads[0].checked).toMatch(/163\.0b3.*Later betas may differ/);
    expect(downloads.at(-1).checked).toMatch(/2026-12-11.*Newer builds may differ/);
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
    expect(manifest.systems).toEqual({ linux: "Linux", windows: "Windows", macos: "macOS" });
    expect(manifest.downloads[1].file).toBe(tagged.downloads[1]?.file);
    expect(manifest.downloads[1].sha256).toBe(tagged.downloads[1]?.sha256);
    expect(manifest.downloads[1].bytes).toBe(tagged.downloads[1]?.bytes);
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
    expect(page).toContain('<details class="customise" hidden>');
    const boxes = [
      ...page.matchAll(
        /<input type="checkbox" name="part" value="(\w+)" checked><span><strong>([^<]+)<\/strong>/g,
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
  });

  it("lists every download of the whole restore, open, for a browser that runs no script", () => {
    const page = index(site());
    // The download for the visitor's own browser is only put first by the picker.
    expect(page).toContain('<div class="pick" hidden>');
    expect(page).toContain('<details class="others" open>');
    for (const download of version().downloads) {
      expect(page).toContain(`href="downloads/${download.file}" download data-version="162.0"`);
    }
  });

  it("describes where each area is, without a figure, and points at what choosing only some leaves", () => {
    const page = index(site());
    for (const hint of Object.values(AREA_HINTS)) {
      expect(page).toContain(hint.replace(/'/g, "&#39;"));
      expect(hint).not.toMatch(/\d/);
    }
    // Vertical tabs count as tabs, but the whole restore leaves them Nova's, as the
    // project topic's list, published on the page, says; the hint must not promise them.
    expect(AREA_HINTS.tabs).toMatch(/[Vv]ertical tabs[^.]*keep Nova's look/);
    expect(AREA_HINTS.tabs).toMatch(/[Vv]ertical tabs[^.]*no check looks at them/);
    expect(page).toContain(
      '“Choosing only some areas” under <a href="#limits">What stays Nova</a>',
    );
    expect(page).toContain('<section id="limits">');
  });
});

describe("firefoxName", () => {
  it("names a version by its major version, or in full where another offered one shares it", () => {
    const release = (version: string) => ({ version, channel: "release" as const });
    expect(firefoxName(release("162.0"), ["162.0", "163.0"])).toBe("Firefox 162");
    expect(firefoxName(release("162.0.1"), ["162.0", "162.0.1"])).toBe("Firefox 162.0.1");
  });

  it("names a beta for Developer Edition too, and a Nightly as one", () => {
    const offered = ["162.0", "163.0", "164.0a1"];
    expect(firefoxName({ version: "163.0", channel: "beta" }, offered)).toBe(
      "Firefox 163 Beta and Developer Edition",
    );
    expect(firefoxName({ version: "164.0a1", channel: "nightly" }, offered)).toBe(
      "Firefox 164 Nightly",
    );
  });
});

describe("checkedOn", () => {
  it("names the build a version was checked on, a Nightly's by its day, and how far it may hold", () => {
    expect(checkedOn(version(), "Firefox 162")).toMatch(
      /^Made for Firefox 162 and checked on Firefox 162\.0 \(build 20261202184225\)\. Updates such as 162\.0\.1/,
    );
    const beta = version({ version: "163.0", channel: "beta", build: "163.0b3" });
    expect(checkedOn(beta, "Firefox 163 Beta and Developer Edition")).toMatch(
      /checked on Firefox 163\.0b3 \(build 20261202184225\)\. Later betas may differ/,
    );
    const nightly = version({
      version: "164.0a1",
      channel: "nightly",
      build: "164.0a1",
      buildId: "20261211214655",
    });
    expect(checkedOn(nightly, "Firefox 164 Nightly")).toBe(
      "Made for Firefox 164 Nightly and checked on the Nightly build of 2026-12-11 (build 20261211214655). Nightly changes every day, so newer builds may differ.",
    );
  });
});

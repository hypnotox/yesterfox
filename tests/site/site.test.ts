import { describe, expect, it } from "vitest";
import { HEADER } from "../../src/restore/restore.ts";
import { LICENCE_FILE, pack } from "../../src/site/downloads.ts";
import type { SystemRestore } from "../../src/site/inputs.ts";
import type { FirefoxVersion, Site } from "../../src/site/model.ts";
import { renderSite } from "../../src/site/site.ts";

const restores: readonly SystemRestore[] = (["linux", "win32", "darwin"] as const).map(
  (platform) => ({
    platform,
    userChrome: Buffer.from(`${HEADER}/* chrome ${platform} */`),
    userContent: Buffer.from(`${HEADER}/* content ${platform} */`),
  }),
);

const version = (overrides: Partial<FirefoxVersion> = {}): FirefoxVersion => ({
  version: "162.0",
  buildId: "20261202184225",
  downloads: pack("162.0", restores, Buffer.from("MPL"), "v0.1.0").map(({ download }) => download),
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
    const files = pack("162.0", restores, Buffer.from("MPL"), "v0.1.0").map(
      ({ download }) => download.file,
    );
    expect(files).toEqual([
      "yesterfox-v0.1.0-firefox-162.0-linux.zip",
      "yesterfox-v0.1.0-firefox-162.0-windows.zip",
      "yesterfox-v0.1.0-firefox-162.0-macos.zip",
    ]);
  });

  it("puts both stylesheets and the licence in the chrome folder", () => {
    const [linux] = pack("162.0", restores, Buffer.from("MPL"), "v0.1.0");
    const names = linux?.archive.toString("latin1") ?? "";
    for (const name of [
      "chrome/userChrome.css",
      "chrome/userContent.css",
      `chrome/${LICENCE_FILE}`,
    ]) {
      expect(names).toContain(name);
    }
  });

  it("refuses a tag that is no file name", () => {
    expect(() => pack("162.0", restores, Buffer.from("MPL"), "feature/x")).toThrow(/tag/);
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
    expect(page).not.toMatch(/<script|<img/);
  });
});

import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { buildFolder } from "../../src/firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD, TARGET_BUILD } from "../../src/firefox/pins.ts";

const run = promisify(execFile);

describe("the pinned builds", () => {
  for (const [what, pins] of Object.entries({ REFERENCE_BUILD, TARGET_BUILD })) {
    it(`${what} names a release on Mozilla's archive and a SHA-256 for each system`, () => {
      for (const [platform, pin] of Object.entries(pins)) {
        const releases = `https://archive.mozilla.org/pub/firefox/releases/${pin.version}/`;
        expect(pin.url.startsWith(releases), `${what}.${platform}: ${pin.url}`).toBe(true);
        expect(pin.sha256, `${what}.${platform}`).toMatch(/^[0-9a-f]{64}$/);
      }
    });
  }

  it("pins one version per build", () => {
    expect(new Set(Object.values(REFERENCE_BUILD).map((pin) => pin.version))).toEqual(
      new Set(["161.0"]),
    );
    expect(new Set(Object.values(TARGET_BUILD).map((pin) => pin.version))).toEqual(
      new Set(["162.0"]),
    );
  });
});

describe("ci-pins", () => {
  it("names a cache key and the install folder of each build on this system", async () => {
    const script = join(import.meta.dirname, "..", "..", "src", "ci-pins.ts");
    const { stdout } = await run(process.execPath, [script]);
    const platform = currentPlatform();
    const reference = REFERENCE_BUILD[platform];
    const target = TARGET_BUILD[platform];
    expect(stdout.trim().split("\n")).toEqual([
      `reference_key=firefox-${platform}-${reference.version}-${reference.sha256}`,
      `reference_dir=.cache/${buildFolder(reference, platform)}`,
      `target_key=firefox-${platform}-${target.version}-${target.sha256}`,
      `target_dir=.cache/${buildFolder(target, platform)}`,
    ]);
  });
});

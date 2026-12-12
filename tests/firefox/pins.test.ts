import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { buildFolder } from "../../src/firefox/install.ts";
import {
  type BuildPin,
  type Channel,
  currentPlatform,
  type Platform,
  REFERENCE_BUILD,
  TARGET_BUILD,
  TARGETS,
  targetOf,
} from "../../src/firefox/pins.ts";

const run = promisify(execFile);

/** Where Mozilla's archive keeps a build of the channel, by its name there. */
const ARCHIVE: Readonly<Record<Channel, (build: string) => RegExp>> = {
  release: (build) => new RegExp(`^https://archive\\.mozilla\\.org/pub/firefox/releases/${build}/`),
  beta: (build) => new RegExp(`^https://archive\\.mozilla\\.org/pub/firefox/releases/${build}/`),
  // A Nightly's own folder, by the time it was built, never latest-mozilla-central.
  nightly: (build) =>
    new RegExp(
      `^https://archive\\.mozilla\\.org/pub/firefox/nightly/\\d{4}/\\d{2}/\\d{4}-\\d{2}-\\d{2}-\\d{2}-\\d{2}-\\d{2}-mozilla-central/firefox-${build}\\.`,
    ),
};

describe("the pinned builds", () => {
  const builds = [
    { what: "REFERENCE_BUILD", channel: "release" as const, build: "161.0", pins: REFERENCE_BUILD },
    ...TARGETS.map(({ channel, build, pins }) => ({
      what: `target ${build}`,
      channel,
      build,
      pins,
    })),
  ];
  for (const { what, channel, build, pins } of builds) {
    it(`${what} names a build on Mozilla's archive and a SHA-256 for each system`, () => {
      for (const [platform, pin] of Object.entries(pins)) {
        expect(pin.url, `${what}.${platform}`).toMatch(ARCHIVE[channel](build));
        expect(pin.sha256, `${what}.${platform}`).toMatch(/^[0-9a-f]{64}$/);
      }
    });
  }

  it("pins one version per build", () => {
    expect(new Set(Object.values(REFERENCE_BUILD).map((pin) => pin.version))).toEqual(
      new Set(["161.0"]),
    );
    for (const { version, pins } of TARGETS) {
      expect(new Set(Object.values(pins).map((pin) => pin.version))).toEqual(new Set([version]));
    }
  });

  it("names each target by a version of its own, the release first and measured by the instrument check", () => {
    const versions = TARGETS.map(({ version }) => version);
    expect(new Set(versions).size).toBe(versions.length);
    expect(TARGETS[0]?.channel).toBe("release");
    expect(TARGET_BUILD).toBe(TARGETS[0]?.pins);
    expect(TARGETS.filter(({ channel }) => channel === "release")).toHaveLength(1);
  });

  it("finds a target by its version and names the known ones otherwise", () => {
    expect(targetOf("162.0")).toBe(TARGETS[0]);
    expect(() => targetOf("1.0")).toThrow(/162\.0/);
  });
});

describe("ci-pins", () => {
  const script = join(import.meta.dirname, "..", "..", "src", "ci-pins.ts");
  const linesOf = async (...args: string[]) =>
    (await run(process.execPath, [script, ...args])).stdout.trim().split("\n");
  const cacheOf = (reference: BuildPin, target: BuildPin, platform: Platform) => [
    `reference_key=firefox-${platform}-${reference.version}-${reference.sha256}`,
    `reference_dir=.cache/${buildFolder(reference, platform)}`,
    `target_key=firefox-${platform}-${target.version}-${target.sha256}`,
    `target_dir=.cache/${buildFolder(target, platform)}`,
  ];

  it("names a cache key and the install folder of the reference and release builds on this system", async () => {
    const platform = currentPlatform();
    expect(await linesOf()).toEqual(
      cacheOf(REFERENCE_BUILD[platform], TARGET_BUILD[platform], platform),
    );
  });

  it("names those of the target whose version is given", async () => {
    const platform = currentPlatform();
    for (const { version, pins } of TARGETS) {
      expect(await linesOf(version)).toEqual(
        cacheOf(REFERENCE_BUILD[platform], pins[platform], platform),
      );
    }
    await expect(linesOf("1.0")).rejects.toThrow(/No target is Firefox 1\.0/);
  });

  it("lists every target's version for the restore check's matrix", async () => {
    expect(await linesOf("--targets")).toEqual([
      `targets=${JSON.stringify(TARGETS.map(({ version }) => version))}`,
    ]);
  });
});

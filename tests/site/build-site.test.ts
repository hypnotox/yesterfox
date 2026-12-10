import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { type Platform, REFERENCE_BUILD } from "../../src/firefox/pins.ts";
import { HEADER, MARKER_PROPERTY } from "../../src/restore/restore.ts";
import { pack } from "../../src/site/downloads.ts";
import { PLATFORMS } from "../../src/site/model.ts";

const run = promisify(execFile);
const root = join(import.meta.dirname, "..", "..");
const script = join(root, "src", "build-site.ts");
const REFERENCE = REFERENCE_BUILD.linux.version;

const sheet = (text: string) => Buffer.from(`${HEADER}\n${text}\n`);
const userChrome = (marker: string) => sheet(`:root { ${MARKER_PROPERTY}: ${marker} !important; }`);

/**
 * Writes one passing run's artifacts into `dir`, as `gh run download` does,
 * with a restore of its own for each target and system. `marker` gives the
 * marker a target's summary names, which its userChrome.css sets unless told.
 */
async function writeRun(
  dir: string,
  versions: readonly string[],
  named: (platform: Platform, version: string) => string = (platform, version) =>
    `yesterfox-${platform}-${version}`,
) {
  for (const platform of PLATFORMS) {
    const artifact = join(dir, `reference-${platform}`);
    await mkdir(join(artifact, "reference"), { recursive: true });
    await writeFile(
      join(artifact, "reference", "summary.json"),
      JSON.stringify({ platform, version: REFERENCE, problems: [] }),
    );
    await mkdir(join(artifact, "restore"), { recursive: true });
    await writeFile(
      join(artifact, "restore", "summary.json"),
      JSON.stringify({ platform, reference: REFERENCE, problems: [] }),
    );
    for (const version of versions) {
      const target = join(artifact, "restore", `target-${version}`);
      await mkdir(join(target, "chrome"), { recursive: true });
      await writeFile(
        join(target, "summary.json"),
        JSON.stringify({
          platform,
          version,
          buildId: "20261202184225",
          reference: REFERENCE,
          restore: named(platform, version),
          problems: [],
        }),
      );
      await writeFile(
        join(target, "chrome", "userChrome.css"),
        userChrome(`yesterfox-${platform}-${version}`),
      );
      await writeFile(join(target, "chrome", "userContent.css"), sheet(`/* ${version} */`));
    }
  }
}

describe("npm run site", () => {
  let dir = "";
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("refuses to replace a folder outside out/, before reading anything", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-out-"));
    await writeFile(join(dir, "keep.txt"), "mine");
    const built = run(process.execPath, [script, "--from", join(dir, "none"), "--out", dir]);
    await expect(built).rejects.toThrow(/--out must be a folder inside out\//);
    expect(await readFile(join(dir, "keep.txt"), "utf8")).toBe("mine");
  });

  it("packs each Firefox version from that version's own restore", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-runs-"));
    const out = join(root, "out", `test-site-${process.pid}`);
    try {
      await writeRun(dir, ["162.0", "163.0"]);
      await run(process.execPath, [script, "--from", dir, "--out", out, "--tag", "v1"]);
      const licence = await readFile(join(root, "LICENSE-MPL-2.0"));
      for (const version of ["162.0", "163.0"]) {
        const restores = PLATFORMS.map((platform) => ({
          platform,
          userChrome: userChrome(`yesterfox-${platform}-${version}`),
          userContent: sheet(`/* ${version} */`),
        }));
        for (const { download, archive } of pack(version, restores, licence, "v1")) {
          expect(await readFile(join(out, "downloads", download.file))).toEqual(archive);
        }
      }
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("refuses a target whose userChrome.css is not the restore its judgement names", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-runs-"));
    const out = join(root, "out", `test-site-${process.pid}`);
    try {
      await writeRun(dir, ["162.0"], (platform, version) =>
        platform === "darwin" ? "yesterfox-other" : `yesterfox-${platform}-${version}`,
      );
      const built = run(process.execPath, [script, "--from", dir, "--out", out]);
      await expect(built).rejects.toThrow(
        /reference-darwin: .*target-162\.0.*marker yesterfox-other/,
      );
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

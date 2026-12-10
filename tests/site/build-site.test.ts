import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import { type Platform, REFERENCE_BUILD } from "../../src/firefox/pins.ts";
import { CHOICES } from "../../src/restore/choices.ts";
import { assembleStylesheets, HEADER, MARKER_PROPERTY } from "../../src/restore/restore.ts";
import { pack } from "../../src/site/downloads.ts";
import { PLATFORMS } from "../../src/site/model.ts";

const run = promisify(execFile);
const root = join(import.meta.dirname, "..", "..");
const script = join(root, "src", "build-site.ts");
const REFERENCE = REFERENCE_BUILD.linux.version;

const sheet = (text: string) => Buffer.from(`${HEADER}\n${text}\n`);
const userChrome = (marker: string) => sheet(`:root { ${MARKER_PROPERTY}: ${marker} !important; }`);
const empty = assembleStylesheets({ chrome: [], content: [] });
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
/** Each choice's stylesheets and marker, for a whole restore of these two sheets. */
const choiceSheets = (chrome: Buffer, content: Buffer, marker: string) => ({
  both: { userChrome: chrome, userContent: content, marker },
  look: { userChrome: chrome, userContent: Buffer.from(empty.userContent), marker },
  icons: {
    userChrome: Buffer.from(empty.userChrome),
    userContent: content,
    marker: empty.marker,
  },
});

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
      const sheets = choiceSheets(
        userChrome(`yesterfox-${platform}-${version}`),
        sheet(`/* ${version} */`),
        named(platform, version),
      );
      const choices: Record<string, unknown> = {};
      for (const { id, folder } of CHOICES) {
        const { userChrome, userContent, marker } = sheets[id];
        await mkdir(join(target, folder), { recursive: true });
        await writeFile(join(target, folder, "userChrome.css"), userChrome);
        await writeFile(join(target, folder, "userContent.css"), userContent);
        choices[id] = {
          folder,
          marker,
          userChrome: { sha256: sha256(userChrome), bytes: userChrome.length },
          userContent: { sha256: sha256(userContent), bytes: userContent.length },
          judged: { windows: 4, iconUrls: 225 },
        };
      }
      await writeFile(
        join(target, "summary.json"),
        JSON.stringify({
          platform,
          version,
          buildId: "20261202184225",
          reference: REFERENCE,
          choices,
          problems: [],
        }),
      );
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
          emptyUserChrome: Buffer.from(empty.userChrome),
          emptyUserContent: Buffer.from(empty.userContent),
        }));
        for (const { download, archive, parts } of pack(version, restores, licence, "v1")) {
          expect(await readFile(join(out, "downloads", download.file))).toEqual(archive);
          for (const { path, data } of parts) {
            expect(await readFile(join(out, path))).toEqual(data);
          }
          // The picker that the site ships, run on its own against the site's
          // files, puts together each zip of one part that the page names.
          const script = await readFile(join(out, "picker.js"), "utf8");
          const fetchBytes = async (href: string) =>
            new Uint8Array(await readFile(join(out, href)));
          for (const zip of [download.look, download.icons]) {
            const assembled = await runInNewContext(`${script}\nassemble(wanted, fetchBytes);`, {
              crypto,
              TextEncoder,
              document: { getElementById: () => null },
              fetchBytes,
              wanted: zip,
            });
            expect(sha256(assembled)).toBe(zip.sha256);
            expect(await readFile(join(out, "index.html"), "utf8")).toContain(zip.sha256);
          }
        }
      }
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("serves the site, answering a malformed address as not found", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-runs-"));
    const out = join(root, "out", `test-site-${process.pid}`);
    await writeRun(dir, ["162.0"]);
    // Port 0 lets the system choose one, which the server names.
    const server = spawn(process.execPath, [script, "--from", dir, "--out", out, "--serve", "0"]);
    try {
      const site = await new Promise<string>((found, failed) => {
        let said = "";
        server.stdout.on("data", (chunk: Buffer) => {
          said += chunk.toString();
          const url = /Serving the site at (http:\/\/127\.0\.0\.1:\d+\/)/.exec(said)?.[1];
          if (url) found(url);
        });
        server.on("exit", (code) => failed(new Error(`the server ended with ${code}`)));
      });
      expect((await fetch(`${site}%E0`)).status).toBe(404);
      expect((await fetch(`${site}..%2F..%2Fpackage.json`)).status).toBe(404);
      const page = await fetch(site);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain("yesterfox-manifest");
    } finally {
      server.kill();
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

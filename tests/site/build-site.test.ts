import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import { TARGETS } from "../../src/firefox/pins.ts";
import { pack } from "../../src/site/downloads.ts";
import { checkRuns, readRuns } from "../../src/site/inputs.ts";
import { PART_LIST } from "../../src/site/model.ts";
import { sha256, writeRun } from "./fixture.ts";

const run = promisify(execFile);
const root = join(import.meta.dirname, "..", "..");
const script = join(root, "src", "build-site.ts");
/** Every pinned target, which a run must judge for the site to be built. */
const PINNED = TARGETS.map(({ version }) => version);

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

  it("packs each pinned Firefox version from that version's own restore", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-runs-"));
    const out = join(root, "out", `test-site-${process.pid}`);
    try {
      await writeRun(dir, PINNED);
      await run(process.execPath, [script, "--from", dir, "--out", out, "--tag", "v1"]);
      const licence = await readFile(join(root, "LICENSE-MPL-2.0"));
      const page = await readFile(join(out, "index.html"), "utf8");
      const picker = await readFile(join(out, "picker.js"), "utf8");
      const fetchBytes = async (href: string) => new Uint8Array(await readFile(join(out, href)));
      for (const { version, restores } of checkRuns(await readRuns(dir)).targets) {
        for (const { download, archive, parts } of pack(
          version,
          PART_LIST,
          restores,
          licence,
          "v1",
        )) {
          expect(await readFile(join(out, "downloads", download.file))).toEqual(archive);
          expect(page).toContain(download.sha256);
          for (const { path, data } of parts) {
            expect(await readFile(join(out, path))).toEqual(data);
          }
          // The picker that the site ships, run on its own against the site's
          // files, puts together the zip of every other selection.
          for (const zip of download.zips) {
            const assembled = await runInNewContext(
              `${picker}\nassembleSelection(planZip(parts, ticked, pieces), zip, fetchBytes);`,
              {
                crypto,
                TextEncoder,
                document: { getElementById: () => null },
                fetchBytes,
                parts: PART_LIST,
                ticked: zip.key.split("+"),
                pieces: download.pieces,
                zip,
              },
            );
            expect(sha256(assembled), zip.key).toBe(zip.sha256);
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
    await writeRun(dir, PINNED);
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

  it("refuses a run that did not judge every pinned target, or judged another", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-runs-"));
    const out = join(root, "out", `test-site-${process.pid}`);
    try {
      await writeRun(dir, [...PINNED, "999.0"]);
      const built = run(process.execPath, [script, "--from", dir, "--out", out]);
      await expect(built).rejects.toThrow(/The run judged .*999\.0.*but the pinned targets are/);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("refuses a run with a part file that is not the one checked", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-runs-"));
    const out = join(root, "out", `test-site-${process.pid}`);
    try {
      await writeRun(dir, PINNED);
      const file = join(
        dir,
        "reference-darwin",
        "restore",
        "target-162.0",
        "parts",
        "menus.userChrome.css",
      );
      await writeFile(file, `${await readFile(file, "utf8")}/* changed */\n`);
      const built = run(process.execPath, [script, "--from", dir, "--out", out]);
      await expect(built).rejects.toThrow(
        /reference-darwin: restore\/target-162\.0: parts\/menus\.userChrome\.css is not the file that was checked/,
      );
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

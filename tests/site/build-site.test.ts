import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const run = promisify(execFile);
const script = join(import.meta.dirname, "..", "..", "src", "build-site.ts");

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
});

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Platform } from "../../src/firefox/pins.ts";
import { HEADER, MARKER_PROPERTY } from "../../src/restore/restore.ts";
import { checkRuns, type FoundRun, readRuns } from "../../src/site/inputs.ts";

const sheet = (marker?: string) =>
  Buffer.from(
    `${HEADER}\n:root {}\n${marker ? `:root { ${MARKER_PROPERTY}: ${marker} !important; }\n` : ""}`,
  );

const run = (platform: Platform, overrides: Partial<FoundRun> = {}): FoundRun => {
  const marker = `yesterfox-${platform}`;
  return {
    name: `reference-${platform}`,
    reference: {
      platform,
      version: "161.0",
      target: { version: "162.0", buildId: "20261202184225" },
    },
    restore: { platform, version: "161.0", restore: marker, problems: [] },
    userChrome: sheet(marker),
    userContent: sheet(),
    ...overrides,
  };
};
const all = () => [run("darwin"), run("linux"), run("win32")];

describe("checkRuns", () => {
  it("takes the target from the runs and orders the systems", () => {
    const target = checkRuns(all());
    expect(target.version).toBe("162.0");
    expect(target.buildId).toBe("20261202184225");
    expect(target.restores.map(({ platform }) => platform)).toEqual(["linux", "win32", "darwin"]);
    expect(target.restores[0]?.userContent).toEqual(sheet());
  });

  it("refuses a release without every system", () => {
    expect(() => checkRuns([run("linux"), run("win32")])).toThrow(/darwin/);
  });

  it("refuses two runs of one system", () => {
    expect(() => checkRuns([...all(), run("linux")])).toThrow(/linux/);
  });

  it("refuses a run whose check found problems", () => {
    const failed = run("win32", {
      restore: { platform: "win32", version: "161.0", restore: "yesterfox-win32", problems: ["x"] },
    });
    expect(() => checkRuns([run("linux"), failed, run("darwin")])).toThrow(/problems/);
  });

  it("refuses runs that measured different targets", () => {
    const other = run("darwin", {
      reference: {
        platform: "darwin",
        version: "161.0",
        target: { version: "162.0.1", buildId: "20261212000000" },
      },
    });
    expect(() => checkRuns([run("linux"), run("win32"), other])).toThrow(/target/);
  });

  it("refuses a missing stylesheet", () => {
    const { userContent: _, ...without } = run("linux");
    expect(() => checkRuns([without, run("win32"), run("darwin")])).toThrow(/userContent\.css/);
  });

  it("refuses a stylesheet without the licence header", () => {
    const bare = run("linux", { userContent: Buffer.from(":root {}\n") });
    expect(() => checkRuns([bare, run("win32"), run("darwin")])).toThrow(/header/);
  });

  it("refuses a userChrome.css that is not the restore the run checked", () => {
    const swapped = run("linux", { userChrome: sheet("yesterfox-win32") });
    expect(() => checkRuns([swapped, run("win32"), run("darwin")])).toThrow(/marker/);
  });

  it("refuses a summary that is not one", () => {
    expect(() => checkRuns([run("linux", { restore: { platform: "linux" } })])).toThrow(
      /reference-linux/,
    );
  });
});

describe("readRuns", () => {
  let dir = "";
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("reads every artifact folder as gh run download writes them", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-site-"));
    const found = run("linux");
    const artifact = join(dir, "reference-ubuntu-24.04");
    await mkdir(join(artifact, "reference"), { recursive: true });
    await mkdir(join(artifact, "restore", "chrome"), { recursive: true });
    await writeFile(join(artifact, "reference", "summary.json"), JSON.stringify(found.reference));
    await writeFile(join(artifact, "restore", "summary.json"), JSON.stringify(found.restore));
    await writeFile(join(artifact, "restore", "chrome", "userChrome.css"), found.userChrome ?? "");
    await mkdir(join(dir, "reference-windows-2025"));

    const runs = await readRuns(dir);
    expect(runs.map(({ name }) => name)).toEqual([
      "reference-ubuntu-24.04",
      "reference-windows-2025",
    ]);
    expect(runs[0]?.restore).toEqual(found.restore);
    expect(runs[0]?.userChrome).toEqual(found.userChrome);
    expect(runs[0]?.userContent).toBeUndefined();
    expect(() => checkRuns(runs.slice(1))).toThrow(/reference-windows-2025/);
  });
});

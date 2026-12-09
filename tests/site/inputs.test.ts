import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Platform } from "../../src/firefox/pins.ts";
import { HEADER, MARKER_PROPERTY } from "../../src/restore/restore.ts";
import { checkRuns, type FoundRun, type FoundTarget, readRuns } from "../../src/site/inputs.ts";

const sheet = (marker?: string) =>
  Buffer.from(
    `${HEADER}\n:root {}\n${marker ? `:root { ${MARKER_PROPERTY}: ${marker} !important; }\n` : ""}`,
  );

const run = (platform: Platform, overrides: Partial<FoundRun> = {}): FoundRun => ({
  name: `reference-${platform}`,
  // The instrument's own record of the target is not what the site offers.
  reference: { platform, version: "161.0", target: { version: "999.0" }, problems: [] },
  restore: { platform, reference: "161.0", problems: [] },
  targets: [target(platform)],
  ...overrides,
});
/** A target folder as the restore check leaves it: its judgement and the restore it judged. */
const target = (
  platform: Platform,
  summary: Record<string, unknown> = {},
  overrides: Partial<FoundTarget> = {},
): FoundTarget => {
  const judgement = judged(platform, summary);
  return {
    folder: `target-${judgement.version}`,
    summary: judgement,
    userChrome: sheet(judgement.restore),
    userContent: sheet(),
    ...overrides,
  };
};
const judged = (platform: Platform, overrides: Record<string, unknown> = {}) => ({
  platform,
  version: "162.0",
  buildId: "20261202184225",
  reference: "161.0",
  restore: `yesterfox-${platform}-${String(overrides.version ?? "162.0")}`,
  problems: [],
  ...overrides,
});
const all = () => [run("darwin"), run("linux"), run("win32")];

describe("checkRuns", () => {
  it("offers the targets the restore check judged, each with every system's restore in order", () => {
    const release = checkRuns(all());
    expect(release.targets.map(({ version, buildId }) => ({ version, buildId }))).toEqual([
      { version: "162.0", buildId: "20261202184225" },
    ]);
    const [restores] = release.targets.map((each) => each.restores);
    expect(restores?.map(({ platform }) => platform)).toEqual(["linux", "win32", "darwin"]);
    expect(restores?.[0]?.userChrome).toEqual(sheet("yesterfox-linux-162.0"));
    expect(restores?.[0]?.userContent).toEqual(sheet());
  });

  it("refuses a release without every system", () => {
    expect(() => checkRuns([run("linux"), run("win32")])).toThrow(/darwin/);
  });

  it("refuses two runs of one system", () => {
    expect(() => checkRuns([...all(), run("linux")])).toThrow(/linux/);
  });

  it("refuses a run whose check found problems", () => {
    const failed = run("win32", {
      restore: { platform: "win32", reference: "161.0", problems: ["x"] },
    });
    expect(() => checkRuns([run("linux"), failed, run("darwin")])).toThrow(/problems/);
  });

  it("refuses a run whose instrument check found problems", () => {
    const failed = run("linux", {
      reference: { platform: "linux", version: "161.0", problems: ["x"] },
    });
    expect(() => checkRuns([failed, run("win32"), run("darwin")])).toThrow(/instrument/);
  });

  it("refuses a run whose two checks ran on other reference builds", () => {
    const other = run("linux", {
      restore: { platform: "linux", reference: "160.0", problems: [] },
    });
    expect(() => checkRuns([other, run("win32"), run("darwin")])).toThrow(/different builds/);
  });

  it("refuses a run whose restore check judged the restore on no target", () => {
    const unjudged = run("linux", { targets: [] });
    expect(() => checkRuns([unjudged, run("win32"), run("darwin")])).toThrow(/no target/);
  });

  it("refuses a target folder without the judgement's summary", () => {
    const { summary: _, ...unjudged } = target("linux");
    const without = run("linux", { targets: [unjudged] });
    expect(() => checkRuns([without, run("win32"), run("darwin")])).toThrow(/target-162\.0/);
  });

  it("refuses a target on which the restore check found problems", () => {
    const failed = run("win32", { targets: [target("win32", { problems: ["x"] })] });
    expect(() => checkRuns([run("linux"), failed, run("darwin")])).toThrow(/162\.0.*problems/);
  });

  it("refuses a judgement filed under another version", () => {
    const misfiled = run("win32", {
      targets: [target("win32", {}, { folder: "target-162.0.1" })],
    });
    expect(() => checkRuns([run("linux"), misfiled, run("darwin")])).toThrow(/target-162\.0\.1/);
  });

  it("refuses a judgement of another system or reference build", () => {
    const system = run("win32", { targets: [target("win32", { platform: "linux" })] });
    expect(() => checkRuns([run("linux"), system, run("darwin")])).toThrow(/target-162\.0/);
    const reference = run("win32", { targets: [target("win32", { reference: "160.0" })] });
    expect(() => checkRuns([run("linux"), reference, run("darwin")])).toThrow(/target-162\.0/);
  });

  it("refuses runs that judged different targets", () => {
    const other = run("darwin", {
      targets: [target("darwin", { buildId: "20261212000000" })],
    });
    expect(() => checkRuns([run("linux"), run("win32"), other])).toThrow(/different targets/);
  });

  it("offers every target that every system judged, each with its own restore", () => {
    const both = (platform: Platform) =>
      run(platform, {
        targets: [target(platform, { version: "163.0", buildId: "2" }), target(platform)],
      });
    const release = checkRuns([both("linux"), both("win32"), both("darwin")]);
    expect(release.targets.map(({ version }) => version)).toEqual(["162.0", "163.0"]);
    expect(release.targets[1]?.restores[2]?.userChrome).toEqual(sheet("yesterfox-darwin-163.0"));
  });

  it("refuses a missing stylesheet", () => {
    const { userContent: _, ...without } = target("linux");
    const missing = run("linux", { targets: [without] });
    expect(() => checkRuns([missing, run("win32"), run("darwin")])).toThrow(
      /target-162\.0\/chrome\/userContent\.css/,
    );
  });

  it("refuses a stylesheet without the licence header", () => {
    const bare = run("linux", {
      targets: [target("linux", {}, { userContent: Buffer.from(":root {}\n") })],
    });
    expect(() => checkRuns([bare, run("win32"), run("darwin")])).toThrow(/header/);
  });

  it("refuses a userChrome.css that is not the restore the target's judgement names", () => {
    const swapped = run("linux", {
      targets: [target("linux", {}, { userChrome: sheet("yesterfox-win32-162.0") })],
    });
    expect(() => checkRuns([swapped, run("win32"), run("darwin")])).toThrow(/marker/);
    const unnamed = run("linux", { targets: [target("linux", { restore: undefined })] });
    expect(() => checkRuns([unnamed, run("win32"), run("darwin")])).toThrow(/target-162\.0/);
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

  it("reads every artifact folder as gh run download writes them, with each target's restore", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-site-"));
    const found = run("linux");
    const judgedTarget = target("linux");
    const artifact = join(dir, "reference-ubuntu-24.04");
    const targetDir = join(artifact, "restore", "target-162.0");
    await mkdir(join(artifact, "reference"), { recursive: true });
    await mkdir(join(targetDir, "chrome"), { recursive: true });
    await writeFile(join(artifact, "reference", "summary.json"), JSON.stringify(found.reference));
    await writeFile(join(artifact, "restore", "summary.json"), JSON.stringify(found.restore));
    await writeFile(join(targetDir, "summary.json"), JSON.stringify(judgedTarget.summary));
    await writeFile(join(targetDir, "chrome", "userChrome.css"), judgedTarget.userChrome ?? "");
    await mkdir(join(artifact, "restore", "target-163.0"));
    await mkdir(join(dir, "reference-windows-2025"));

    const runs = await readRuns(dir);
    expect(runs.map(({ name }) => name)).toEqual([
      "reference-ubuntu-24.04",
      "reference-windows-2025",
    ]);
    expect(runs[0]?.restore).toEqual(found.restore);
    expect(runs[0]?.targets).toEqual([
      {
        folder: "target-162.0",
        summary: judgedTarget.summary,
        userChrome: judgedTarget.userChrome,
      },
      { folder: "target-163.0" },
    ]);
    expect(runs[1]?.targets).toEqual([]);
    expect(() => checkRuns(runs.slice(1))).toThrow(/reference-windows-2025/);
  });
});

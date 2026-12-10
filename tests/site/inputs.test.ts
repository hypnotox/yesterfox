import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Platform } from "../../src/firefox/pins.ts";
import { CHOICES, type ChoiceId } from "../../src/restore/choices.ts";
import { assembleStylesheets, HEADER, MARKER_PROPERTY } from "../../src/restore/restore.ts";
import {
  checkRuns,
  type FoundRun,
  type FoundSheets,
  type FoundTarget,
  readRuns,
} from "../../src/site/inputs.ts";

const sheet = (marker?: string) =>
  Buffer.from(
    `${HEADER}\n:root {}\n${marker ? `:root { ${MARKER_PROPERTY}: ${marker} !important; }\n` : ""}`,
  );
const empty = assembleStylesheets({ chrome: [], content: [] });
const emptyChrome = Buffer.from(empty.userChrome);
const emptyContent = Buffer.from(empty.userContent);
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const folderOf = (id: ChoiceId) => CHOICES.find((choice) => choice.id === id)?.folder ?? "";

/** Each choice's folder as the restore check writes it, with `marker` the whole restore's. */
const choiceSheets = (marker: string): Record<ChoiceId, Required<FoundSheets>> => ({
  both: { userChrome: sheet(marker), userContent: sheet() },
  look: { userChrome: sheet(marker), userContent: emptyContent },
  icons: { userChrome: emptyChrome, userContent: sheet() },
});
/** The judgement of each choice in a target's summary, for these sheets. */
const judgedChoices = (sheets: Record<ChoiceId, Required<FoundSheets>>, marker: string) =>
  Object.fromEntries(
    CHOICES.map(({ id, folder }) => [
      id,
      {
        folder,
        marker: id === "icons" ? empty.marker : marker,
        userChrome: { sha256: sha256(sheets[id].userChrome), bytes: 1 },
        userContent: { sha256: sha256(sheets[id].userContent), bytes: 1 },
        judged: { windows: 4, iconUrls: 225 },
      },
    ]),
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
  const marker = `yesterfox-${platform}-${String(summary.version ?? "162.0")}`;
  const sheets = choiceSheets(marker);
  const judgement = judged(platform, { choices: judgedChoices(sheets, marker), ...summary });
  return {
    folder: `target-${judgement.version}`,
    summary: judgement,
    choices: Object.fromEntries(CHOICES.map(({ id, folder }) => [folder, sheets[id]])),
    ...overrides,
  };
};
const judged = (platform: Platform, overrides: Record<string, unknown> = {}) => ({
  platform,
  version: "162.0",
  buildId: "20261202184225",
  reference: "161.0",
  problems: [],
  ...overrides,
});
/** A target whose folder of choice `id` holds these sheets in place of the right ones. */
const withSheets = (platform: Platform, id: ChoiceId, sheets: FoundSheets) => {
  const right = target(platform);
  return { ...right, choices: { ...right.choices, [folderOf(id)]: sheets } };
};
const all = () => [run("darwin"), run("linux"), run("win32")];

describe("checkRuns", () => {
  it("offers the targets the restore check judged, each with every system's restore in order", () => {
    const release = checkRuns(all());
    expect(release.targets.map(({ version, buildId }) => ({ version, buildId }))).toEqual([
      { version: "162.0", buildId: "20261202184225" },
    ]);
    const [restores] = release.targets.map((each) => each.restores);
    expect(restores?.map(({ platform }) => platform)).toEqual(["linux", "win32", "darwin"]);
    expect(restores?.[0]).toEqual({
      platform: "linux",
      userChrome: sheet("yesterfox-linux-162.0"),
      userContent: sheet(),
      emptyUserChrome: emptyChrome,
      emptyUserContent: emptyContent,
    });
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
    const missing = run("linux", {
      targets: [withSheets("linux", "both", { userChrome: sheet("yesterfox-linux-162.0") })],
    });
    expect(() => checkRuns([missing, run("win32"), run("darwin")])).toThrow(
      /target-162\.0\/chrome\/userContent\.css/,
    );
  });

  it("refuses a stylesheet without the licence header", () => {
    const bare = run("linux", {
      targets: [
        withSheets("linux", "icons", {
          userChrome: emptyChrome,
          userContent: Buffer.from(":root {}\n"),
        }),
      ],
    });
    expect(() => checkRuns([bare, run("win32"), run("darwin")])).toThrow(/header/);
  });

  it("refuses a stylesheet that is not the file the check judged", () => {
    const tampered = run("linux", {
      targets: [
        withSheets("linux", "look", {
          userChrome: Buffer.concat([sheet("yesterfox-linux-162.0"), Buffer.from(":root {}\n")]),
          userContent: emptyContent,
        }),
      ],
    });
    expect(() => checkRuns([tampered, run("win32"), run("darwin")])).toThrow(
      /chrome-look\/userChrome\.css is not the file that was checked/,
    );
  });

  it("refuses a userChrome.css that is not the restore the target's judgement names", () => {
    const swapped = target("linux");
    const summary = swapped.summary as { choices: Record<string, { marker: string }> };
    const choices = {
      ...summary.choices,
      both: { ...summary.choices.both, marker: "yesterfox-x" },
    };
    const named = run("linux", { targets: [{ ...swapped, summary: { ...summary, choices } }] });
    expect(() => checkRuns([named, run("win32"), run("darwin")])).toThrow(/marker yesterfox-x/);
    const unnamed = run("linux", { targets: [target("linux", { choices: undefined })] });
    expect(() => checkRuns([unnamed, run("win32"), run("darwin")])).toThrow(/target-162\.0/);
  });

  it("refuses a run without every choice judged and measured", () => {
    const marker = "yesterfox-linux-162.0";
    const { icons: _, ...two } = judgedChoices(choiceSheets(marker), marker);
    const missing = run("linux", { targets: [target("linux", { choices: two })] });
    expect(() => checkRuns([missing, run("win32"), run("darwin")])).toThrow(/choice icons/);
    const choices = judgedChoices(choiceSheets(marker), marker);
    const unmeasured = {
      ...choices,
      look: { ...(choices.look as object), judged: { windows: 0, iconUrls: 225 } },
    };
    const none = run("linux", { targets: [target("linux", { choices: unmeasured })] });
    expect(() => checkRuns([none, run("win32"), run("darwin")])).toThrow(/look was measured/);
  });

  it("refuses a choice of one part whose other stylesheet holds rules", () => {
    // Checked and judged, but not the file without rules: the zip would carry
    // a part that was not chosen.
    for (const id of ["look", "icons"] as const) {
      const marker = "yesterfox-linux-162.0";
      const sheets = choiceSheets(marker);
      const swapped =
        id === "look"
          ? { ...sheets, look: { ...sheets.look, userContent: sheet() } }
          : { ...sheets, icons: { ...sheets.icons, userChrome: sheet(empty.marker) } };
      const right = target("linux");
      const judgement = { ...(right.summary as object), choices: judgedChoices(swapped, marker) };
      const found = run("linux", {
        targets: [
          {
            ...right,
            summary: judgement,
            choices: Object.fromEntries(CHOICES.map((c) => [c.folder, swapped[c.id]])),
          },
        ],
      });
      expect(() => checkRuns([found, run("win32"), run("darwin")])).toThrow(
        new RegExp(`choice ${id} is not the stylesheet without rules`),
      );
    }
  });

  it("refuses a choice of one part whose own stylesheet is not the whole restore's", () => {
    const marker = "yesterfox-linux-162.0";
    const sheets = choiceSheets(marker);
    const other = { ...sheets, icons: { ...sheets.icons, userContent: sheet("other") } };
    const right = target("linux");
    const found = run("linux", {
      targets: [
        {
          ...right,
          summary: { ...(right.summary as object), choices: judgedChoices(other, marker) },
          choices: Object.fromEntries(CHOICES.map((c) => [c.folder, other[c.id]])),
        },
      ],
    });
    expect(() => checkRuns([found, run("win32"), run("darwin")])).toThrow(
      /userContent\.css of the choice icons is not the whole restore's/,
    );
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
    const whole = judgedTarget.choices.chrome?.userChrome ?? Buffer.alloc(0);
    await writeFile(join(targetDir, "chrome", "userChrome.css"), whole);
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
        choices: { chrome: { userChrome: whole } },
      },
      { folder: "target-163.0", choices: {} },
    ]);
    expect(runs[1]?.targets).toEqual([]);
    expect(() => checkRuns(runs.slice(1))).toThrow(/reference-windows-2025/);
  });
});

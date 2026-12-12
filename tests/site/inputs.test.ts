import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Platform } from "../../src/firefox/pins.ts";
import { assembleStylesheets, HEADER } from "../../src/restore/restore.ts";
import {
  checkRuns,
  checkTargets,
  type FoundRun,
  type FoundTarget,
  readRuns,
} from "../../src/site/inputs.ts";
import {
  EVERY_AREA,
  judgement,
  foundRun as run,
  SHARES,
  sha256,
  type TargetOutput,
  foundTarget as target,
  targetOutput,
} from "./fixture.ts";

const empty = assembleStylesheets({ chrome: [], content: [] });
const all = () => [run("darwin"), run("linux"), run("win32")];

/** Linux's run with its target changed as given, beside the other two systems' runs. */
const withLinux = (change: (output: TargetOutput) => void) => [
  run("linux", { targets: [target("linux", "162.0", change)] }),
  run("win32"),
  run("darwin"),
];
/** The parts' judgement of an output, as an object to change. */
const partsOf = (output: TargetOutput) =>
  output.parts as Record<string, unknown> & {
    files: Record<string, Record<string, unknown>>;
    checked: { key: string; userChrome: { sha256: string; bytes: number }; states: string[] }[];
  };
/** Replaces a file with `data`, and states its new SHA-256 and size wherever the summary names it. */
const replaced = (output: TargetOutput, file: string, data: Buffer) => {
  output.files[file] = data;
  const parts = partsOf(output);
  for (const entry of [parts.head, ...Object.values(parts.files)] as Record<string, unknown>[]) {
    if (entry.file === file) Object.assign(entry, { sha256: sha256(data), bytes: data.length });
  }
};

describe("checkRuns", () => {
  it("offers the targets the restore check judged, each with every system's restore in parts", () => {
    const release = checkRuns(all());
    expect(release.targets.map(({ version, buildId }) => ({ version, buildId }))).toEqual([
      { version: "162.0", buildId: "20261202184225" },
    ]);
    const [restores] = release.targets.map((each) => each.restores);
    expect(restores?.map(({ platform }) => platform)).toEqual(["linux", "win32", "darwin"]);
    const { files } = targetOutput("linux", "162.0");
    const linux = restores?.[0];
    expect(linux?.userChrome).toEqual(files["chrome/userChrome.css"]);
    expect(linux?.head).toEqual(files["parts/head.userChrome.css"]);
    expect(Object.keys(linux?.parts ?? {})).toEqual([
      "colours",
      "tabs",
      "window",
      "urlbar",
      "sidebar",
      "menus",
      "icons",
    ]);
    expect(linux?.parts.tabs).toEqual(files["parts/tabs.userChrome.css"]);
    expect(linux?.parts.icons).toEqual(files["chrome/userContent.css"]);
    expect(linux?.emptyUserChrome).toEqual(Buffer.from(empty.userChrome));
    expect(linux?.emptyUserContent).toEqual(Buffer.from(empty.userContent));
    expect(restores?.map(({ coloursShare }) => coloursShare)).toEqual([
      SHARES.linux,
      SHARES.win32,
      SHARES.darwin,
    ]);
  });

  it("refuses a release without every system", () => {
    expect(() => checkRuns([run("linux"), run("win32")])).toThrow(/darwin/);
  });

  it("refuses two runs of one system", () => {
    expect(() => checkRuns([...all(), run("linux")])).toThrow(/linux/);
  });

  it("refuses a run whose instrument check found problems", () => {
    const failed = run("linux", {
      reference: { platform: "linux", version: "161.0", problems: ["x"] },
    });
    expect(() => checkRuns([failed, run("win32"), run("darwin")])).toThrow(/instrument/);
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

  const judgedAs = (platform: Platform, overrides: Record<string, unknown>): FoundTarget => {
    const found = target(platform);
    const parts = (found.summary as { parts: unknown }).parts;
    return { ...found, summary: judgement(platform, "162.0", parts, overrides) };
  };

  it("refuses a target on which the restore check found problems", () => {
    const failed = run("win32", { targets: [judgedAs("win32", { problems: ["x"] })] });
    expect(() => checkRuns([run("linux"), failed, run("darwin")])).toThrow(/162\.0.*problems/);
  });

  it("refuses a judgement filed under another version", () => {
    const misfiled = run("win32", {
      targets: [{ ...target("win32"), folder: "target-162.0.1" }],
    });
    expect(() => checkRuns([run("linux"), misfiled, run("darwin")])).toThrow(/target-162\.0\.1/);
  });

  it("refuses a judgement of another system or reference build", () => {
    const system = run("win32", { targets: [judgedAs("win32", { platform: "linux" })] });
    expect(() => checkRuns([run("linux"), system, run("darwin")])).toThrow(
      /162\.0 was judged twice on linux/,
    );
    const reference = run("win32", { targets: [judgedAs("win32", { reference: "160.0" })] });
    expect(() => checkRuns([run("linux"), reference, run("darwin")])).toThrow(/target-162\.0/);
  });

  it("refuses runs that judged different targets", () => {
    const other = run("darwin", { targets: [judgedAs("darwin", { buildId: "20261212000000" })] });
    expect(() => checkRuns([run("linux"), run("win32"), other])).toThrow(/different targets/);
  });

  it("takes a system's reports from several artifacts, as the workflow's jobs upload them", () => {
    const split = (platform: Platform): FoundRun[] => [
      run(platform, { name: `instrument-${platform}`, targets: [] }),
      run(platform, { name: `restore-${platform}-162.0`, reference: undefined }),
      run(platform, {
        name: `restore-${platform}-163.0`,
        reference: undefined,
        targets: [
          {
            ...judgedAs(platform, { version: "163.0", channel: "beta", build: "163.0b3" }),
            folder: "target-163.0",
          },
        ],
      }),
    ];
    const release = checkRuns([...split("linux"), ...split("win32"), ...split("darwin")]);
    expect(release.targets.map(({ version, channel, build }) => [version, channel, build])).toEqual(
      [
        ["162.0", "release", "162.0"],
        ["163.0", "beta", "163.0b3"],
      ],
    );
  });

  it("refuses a target of an unknown channel or without its build's name", () => {
    for (const overrides of [{ channel: "aurora" }, { build: undefined }]) {
      const odd = run("win32", { targets: [judgedAs("win32", overrides)] });
      expect(() => checkRuns([run("linux"), odd, run("darwin")])).toThrow(/target-162\.0/);
    }
  });

  it("refuses an artifact that holds neither check's reports", () => {
    expect(() =>
      checkRuns([...all(), run("linux", { reference: undefined, targets: [] })]),
    ).toThrow(/reference-linux: holds neither/);
  });

  it("offers every target that every system judged, each with its own restore", () => {
    const both = (platform: Platform) =>
      run(platform, { targets: [target(platform, "163.0"), target(platform)] });
    const release = checkRuns([both("linux"), both("win32"), both("darwin")]);
    expect(release.targets.map(({ version }) => version)).toEqual(["162.0", "163.0"]);
    expect(release.targets[1]?.restores[2]?.userChrome).toEqual(
      targetOutput("darwin", "163.0").files["chrome/userChrome.css"],
    );
  });

  it("refuses a target that does not judge the restore in parts", () => {
    expect(() =>
      checkRuns(withLinux((output) => Object.assign(output, { parts: undefined }))),
    ).toThrow(/reference-linux: restore\/target-162\.0: .*does not judge the restore in parts/);
  });

  it("refuses parts other than the selectable ones, or in another order", () => {
    for (const order of [
      ["colours", "tabs", "window", "urlbar", "sidebar", "menus"],
      ["colours", "window", "tabs", "urlbar", "sidebar", "menus", "icons"],
      ["look", "icons"],
    ]) {
      expect(() =>
        checkRuns(withLinux((output) => Object.assign(output.parts, { order }))),
      ).toThrow(/does not order the parts as colours, tabs, window, urlbar, sidebar, menus, icons/);
    }
  });

  it("refuses a missing part file, or a summary that names none", () => {
    expect(() =>
      checkRuns(withLinux((output) => delete output.files["parts/sidebar.userChrome.css"])),
    ).toThrow(/parts\/sidebar\.userChrome\.css, the file of the part sidebar, is missing/);
    expect(() => checkRuns(withLinux((output) => delete partsOf(output).files.menus))).toThrow(
      /does not name the file of the part menus/,
    );
    expect(() =>
      checkRuns(withLinux((output) => delete partsOf(output).files.colours?.marker)),
    ).toThrow(/does not name the file of the part colours/);
  });

  it("refuses a part file that is not the one checked", () => {
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const file = "parts/urlbar.userChrome.css";
          output.files[file] = Buffer.concat([output.files[file] as Buffer, Buffer.from("\n")]);
        }),
      ),
    ).toThrow(/parts\/urlbar\.userChrome\.css is not the file that was checked/);
  });

  it("refuses a part that does not set the marker that was checked", () => {
    expect(() =>
      checkRuns(
        withLinux((output) =>
          Object.assign(partsOf(output).files.tabs ?? {}, { marker: "yesterfox-x" }),
        ),
      ),
    ).toThrow(/parts\/tabs\.userChrome\.css does not set the marker yesterfox-x/);
    expect(() =>
      checkRuns(
        withLinux((output) =>
          Object.assign(partsOf(output).head as object, { marker: "yesterfox-y" }),
        ),
      ),
    ).toThrow(/parts\/head\.userChrome\.css does not set the marker yesterfox-y/);
  });

  it("refuses part files that fail the static check, even as checked", () => {
    // An area that declares a custom property of its own, with its marker made anew.
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const file = "parts/window.userChrome.css";
          const text = (output.files[file] as Buffer).toString();
          replaced(output, file, Buffer.from(text.replace("margin: 1px;", "--x: 1px;")));
        }),
      ),
    ).toThrow(/fails the static check: .*window\.userChrome\.css/);
  });

  it("refuses a base that is not the token part the summary names", () => {
    expect(() =>
      checkRuns(
        withLinux((output) =>
          Object.assign(output.parts, { tokenPart: { sha256: sha256("other"), bytes: 5 } }),
        ),
      ),
    ).toThrow(/colours\.userChrome\.css does not hold the token part that summary\.json names/);
    expect(() =>
      checkRuns(withLinux((output) => Object.assign(output.parts, { tokenPart: undefined }))),
    ).toThrow(/does not hold the token part that summary\.json names/);
  });

  it("refuses a base whose rules are not in the whole restore", () => {
    // The summary names the base it holds, so only the whole restore can tell.
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const whole = output.files["chrome/userChrome.css"] as Buffer;
          const other = Buffer.from(
            whole.toString().replace("--toolbar-bgcolor", "--toolbar-color"),
          );
          output.files["chrome/userChrome.css"] = other;
          for (const each of partsOf(output).checked) {
            if (each.userChrome.sha256 === sha256(whole)) {
              each.userChrome = { sha256: sha256(other), bytes: other.length };
            }
          }
        }),
      ),
    ).toThrow(/does not hold the token part of chrome\/userChrome\.css/);
  });

  it("refuses a whole userContent.css that is not the icons' part", () => {
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const file = "parts/icons.userContent.css";
          output.files[file] = output.files["chrome/userContent.css"] as Buffer;
          Object.assign(partsOf(output).files.icons ?? {}, { file });
          output.files["chrome/userContent.css"] = Buffer.from(`${HEADER}\n/* other */\n`);
        }),
      ),
    ).toThrow(/chrome\/userContent\.css is not parts\/icons\.userContent\.css, the part icons/);
  });

  it("refuses a stylesheet without the licence header", () => {
    expect(() =>
      checkRuns(
        withLinux((output) =>
          replaced(output, "chrome/userContent.css", Buffer.from("/* bare */\n")),
        ),
      ),
    ).toThrow(/chrome\/userContent\.css does not start with Yesterfox's licence header/);
  });

  it("refuses a head without the licence header", () => {
    // The head starts every userChrome.css joined from parts, which is MPL-2.0.
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const file = "parts/head.userChrome.css";
          const text = (output.files[file] as Buffer).toString();
          replaced(output, file, Buffer.from(text.slice(HEADER.length)));
        }),
      ),
    ).toThrow(/parts\/head\.userChrome\.css does not start with Yesterfox's licence header/);
  });

  it("refuses a part file whose size is not the one stated", () => {
    expect(() =>
      checkRuns(
        withLinux((output) =>
          Object.assign(partsOf(output).files.sidebar ?? {}, {
            bytes: (partsOf(output).files.sidebar?.bytes as number) + 1,
          }),
        ),
      ),
    ).toThrow(/parts\/sidebar\.userChrome\.css is not the file that was checked/);
  });

  it("refuses a judged userChrome.css filed under another selection's key", () => {
    // The sheet of colours+tabs, judged only as colours+window: right bytes, wrong selection.
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const parts = partsOf(output);
          parts.checked = parts.checked
            .filter((each) => each.key !== "colours+window")
            .map((each) =>
              each.key === "colours+tabs" ? { ...each, key: "colours+window" } : each,
            );
        }),
      ),
    ).toThrow(/serves for colours\+tabs,/);
  });

  it("refuses a judged userChrome.css whose size is not the one served", () => {
    expect(() =>
      checkRuns(
        withLinux((output) => {
          for (const each of partsOf(output).checked) {
            if (each.key === "colours+menus") each.userChrome.bytes += 1;
          }
        }),
      ),
    ).toThrow(/serves for colours\+menus,/);
  });

  it("refuses a userChrome.css the site can serve that no check judged", () => {
    const without = (key: string) =>
      withLinux((output) => {
        const parts = partsOf(output);
        parts.checked = parts.checked.filter((each) => each.key !== key);
      });
    expect(() => checkRuns(without("colours+sidebar+menus"))).toThrow(
      /no check judged the userChrome\.css the site serves for colours\+sidebar\+menus/,
    );
    expect(() => checkRuns(without("colours"))).toThrow(/serves for colours,/);
    expect(() => checkRuns(without("icons"))).toThrow(/serves for icons, the sheet without rules/);
    expect(() => checkRuns(without(EVERY_AREA))).toThrow(
      /serves for colours\+tabs\+window\+urlbar\+sidebar\+menus, chrome\/userChrome\.css/,
    );
  });

  it("refuses a judged userChrome.css that is not what the site joins", () => {
    // Judged under its key, but another sheet: the join of the shipped files differs.
    expect(() =>
      checkRuns(
        withLinux((output) => {
          for (const each of partsOf(output).checked) {
            if (each.key === "colours+tabs+urlbar")
              each.userChrome = { sha256: sha256("x"), bytes: 1 };
          }
        }),
      ),
    ).toThrow(
      /serves for colours\+tabs\+urlbar, parts\/head\.userChrome\.css \+ parts\/colours\.userChrome\.css \+ parts\/tabs\.userChrome\.css \+ parts\/urlbar\.userChrome\.css\./,
    );
  });

  it("refuses the icons alone judged with another userChrome.css than the sheet without rules", () => {
    // As with a rule added to the sheet without rules beside userContent.css alone.
    expect(() =>
      checkRuns(
        withLinux((output) => {
          for (const each of partsOf(output).checked) {
            if (each.key === "icons") {
              const text = "#nav-bar { margin-top: 3px !important; }\n";
              each.userChrome = { sha256: sha256(text), bytes: Buffer.byteLength(text) };
            }
          }
        }),
      ),
    ).toThrow(/serves for icons, the sheet without rules/);
  });

  it("refuses a checked selection without the states it was judged in", () => {
    expect(() =>
      checkRuns(
        withLinux((output) => {
          const [first] = partsOf(output).checked;
          if (first) first.states = [];
        }),
      ),
    ).toThrow(/checked selection without its key, sheet, or states/);
  });

  it("refuses a target that does not state the base's share", () => {
    for (const coloursShare of [
      undefined,
      { all: 68.5, colour: 39.9 },
      { all: 168.5, colour: 1, shape: 1 },
    ]) {
      expect(() =>
        checkRuns(withLinux((output) => Object.assign(output.parts, { coloursShare }))),
      ).toThrow(/does not state the base's share of the restore/);
    }
  });

  it("refuses a summary that is not one", () => {
    expect(() => checkRuns([run("linux", { reference: { platform: "linux" } })])).toThrow(
      /reference-linux: reference\/summary.json is missing or not a summary/,
    );
  });
});

describe("checkTargets", () => {
  const pinned = [
    { version: "162.0", channel: "release" as const, build: "162.0" },
    { version: "163.0", channel: "beta" as const, build: "163.0b3" },
  ];
  const judged = (...targets: { version: string; channel: string; build: string }[]) =>
    checkRuns(
      (["linux", "win32", "darwin"] as const).map((platform) =>
        run(platform, {
          targets: targets.map(({ version, ...rest }) => {
            const found = target(platform, version);
            const parts = (found.summary as { parts: unknown }).parts;
            return { ...found, summary: judgement(platform, version, parts, rest) };
          }),
        }),
      ),
    );

  it("passes a run that judged exactly the pinned targets, as their pins name them", () => {
    expect(() => checkTargets(judged(...pinned), pinned)).not.toThrow();
  });

  it("refuses a pinned target left out, another judged, or one named otherwise than its pin", () => {
    expect(() => checkTargets(judged(pinned[0] as never), pinned)).toThrow(
      /163\.0 \(beta 163\.0b3\)/,
    );
    expect(() =>
      checkTargets(
        judged(...pinned, { version: "164.0a1", channel: "nightly", build: "164.0a1" }),
        pinned,
      ),
    ).toThrow(/164\.0a1/);
    expect(() =>
      checkTargets(
        judged(pinned[0] as never, { version: "163.0", channel: "beta", build: "163.0b2" }),
        pinned,
      ),
    ).toThrow(/163\.0b2/);
  });
});

describe("readRuns", () => {
  let dir = "";
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("reads every artifact folder as gh run download writes them, with each target's restore", async () => {
    dir = await mkdtemp(join(tmpdir(), "yesterfox-site-"));
    const found = run("linux");
    const judged = target("linux");
    const artifact = join(dir, "reference-ubuntu-24.04");
    const targetDir = join(artifact, "restore", "target-162.0");
    await mkdir(join(artifact, "reference"), { recursive: true });
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(artifact, "reference", "summary.json"), JSON.stringify(found.reference));
    for (const [file, data] of Object.entries(judged.files)) {
      await mkdir(join(targetDir, file, ".."), { recursive: true });
      await writeFile(join(targetDir, file), data);
    }
    await writeFile(join(targetDir, "summary.json"), JSON.stringify(judged.summary));
    // Only chrome/ and parts/ hold what the site ships.
    await mkdir(join(targetDir, "shots"));
    await writeFile(join(targetDir, "shots", "idle-default-162.0.png"), "png");
    await writeFile(join(targetDir, "probe.json"), "{}");
    await mkdir(join(artifact, "restore", "target-163.0"));
    await mkdir(join(dir, "reference-windows-2025"));

    const runs = await readRuns(dir);
    expect(runs.map(({ name }) => name)).toEqual([
      "reference-ubuntu-24.04",
      "reference-windows-2025",
    ]);
    expect(runs[0]?.reference).toEqual(found.reference);
    expect(runs[0]?.targets).toEqual([
      { folder: "target-162.0", summary: judged.summary, files: judged.files },
      { folder: "target-163.0", files: {} },
    ]);
    expect(runs[1]?.targets).toEqual([]);
    expect(() => checkRuns(runs.slice(1))).toThrow(/reference-windows-2025/);
  });
});

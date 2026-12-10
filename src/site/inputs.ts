// What the site is built from: each system's report artifact of one run of
// the Reference workflow, as `gh run download` and `actions/download-artifact`
// write them, one folder per artifact holding `reference/` and `restore/`.
//
// A Firefox version is offered only where the restore check judged its
// restore on it: `restore/target-<version>/summary.json`, with its `version`,
// `buildId`, every choice of parts it judged, and no problems, beside each
// choice's folder as it judged it, `chrome/` for the whole restore.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Platform } from "../firefox/pins.ts";
import { CHOICES, type Choice, type ChoiceId } from "../restore/choices.ts";
import { assembleStylesheets, HEADER, MARKER_PROPERTY } from "../restore/restore.ts";
import { PLATFORMS } from "./model.ts";

const TARGET_FOLDER = "target-";

/** One artifact as found on disk, unchecked. */
export interface FoundRun {
  /** The artifact's folder name, for messages. */
  readonly name: string;
  /** `reference/summary.json`, parsed. */
  readonly reference?: unknown;
  /** `restore/summary.json`, the run's summary, parsed. */
  readonly restore?: unknown;
  /** Every `restore/target-*` folder. */
  readonly targets: readonly FoundTarget[];
}

/** One `restore/target-*` folder, with what it holds of its judgement and restore. */
export interface FoundTarget {
  readonly folder: string;
  /** `summary.json`, parsed. */
  readonly summary?: unknown;
  /** The stylesheets of each choice's folder that exists, by the folder's name. */
  readonly choices: Readonly<Record<string, FoundSheets>>;
}

export interface FoundSheets {
  readonly userChrome?: Buffer;
  readonly userContent?: Buffer;
}

/**
 * One system's checked restore, as the files its choices are made of: each
 * part's stylesheet, which the whole restore holds, and each stylesheet
 * without rules, which a choice without that part holds.
 */
export interface SystemRestore {
  readonly platform: Platform;
  readonly userChrome: Buffer;
  readonly userContent: Buffer;
  readonly emptyUserChrome: Buffer;
  readonly emptyUserContent: Buffer;
}

/** A Firefox build that the restore check judged its restore on and passed, with that restore on every system. */
export interface JudgedTarget {
  readonly version: string;
  readonly buildId: string;
  /** In the order of `PLATFORMS`. */
  readonly restores: readonly SystemRestore[];
}

/** What one passing run offers: every target it judged, ordered by version. */
export interface Release {
  readonly targets: readonly JudgedTarget[];
}

/** Reads every folder in `from` as an artifact. */
export async function readRuns(from: string): Promise<readonly FoundRun[]> {
  return Promise.all(
    (await folders(from)).map(async (name) => {
      const dir = join(from, name);
      const reference = await readOptional(join(dir, "reference", "summary.json"));
      const restore = await readOptional(join(dir, "restore", "summary.json"));
      const targetFolders = (await folders(join(dir, "restore"))).filter((folder) =>
        folder.startsWith(TARGET_FOLDER),
      );
      const targets = await Promise.all(
        targetFolders.map(async (folder) => {
          const at = join(dir, "restore", folder);
          const summary = await readOptional(join(at, "summary.json"));
          const choices: Record<string, FoundSheets> = {};
          for (const { folder: choice } of CHOICES) {
            const userChrome = await readOptional(join(at, choice, "userChrome.css"));
            const userContent = await readOptional(join(at, choice, "userContent.css"));
            if (!userChrome && !userContent) continue;
            choices[choice] = {
              ...(userChrome ? { userChrome } : {}),
              ...(userContent ? { userContent } : {}),
            };
          }
          return { folder, ...(summary ? { summary: parse(summary) } : {}), choices };
        }),
      );
      return {
        name,
        ...(reference ? { reference: parse(reference) } : {}),
        ...(restore ? { restore: parse(restore) } : {}),
        targets,
      };
    }),
  );
}

/**
 * Checks that the runs are one passing run of the Reference workflow, with
 * every system once, all judging the same target builds with the same
 * reference build, each target with the stylesheets its check judged;
 * throws naming what is wrong otherwise.
 */
export function checkRuns(runs: readonly FoundRun[]): Release {
  const checked = runs.map(checkRun);
  for (const platform of PLATFORMS) {
    const count = checked.filter((run) => run.platform === platform).length;
    if (count !== 1) throw new Error(`Expected one run on ${platform}, found ${count}.`);
  }
  const judged = new Set(
    checked.map(({ targets }) =>
      targets.map(({ version, buildId }) => `${version} (${buildId})`).join(", "),
    ),
  );
  if (judged.size !== 1) {
    throw new Error(`The runs judged different targets: ${[...judged].join("; ")}.`);
  }
  const references = new Set(checked.map(({ reference }) => reference));
  if (references.size !== 1) {
    throw new Error(`The runs used different reference builds: ${[...references].join(", ")}.`);
  }
  const [first] = checked;
  if (!first) throw new Error("No runs found.");
  // Every run judged the same targets, in the same order.
  return {
    targets: first.targets.map(({ version, buildId }, index) => ({
      version,
      buildId,
      restores: PLATFORMS.map((platform) => {
        const judgedThere = checked.find((run) => run.platform === platform)?.targets[index];
        if (!judgedThere) throw new Error(`No restore for ${version} on ${platform}.`);
        const { restore } = judgedThere;
        return { platform, ...restore };
      }),
    })),
  };
}

interface CheckedTarget {
  readonly version: string;
  readonly buildId: string;
  readonly restore: Omit<SystemRestore, "platform">;
}

interface CheckedRun {
  readonly platform: Platform;
  readonly reference: string;
  /** Ordered by version. */
  readonly targets: readonly CheckedTarget[];
}

function checkRun(run: FoundRun): CheckedRun {
  const fail = (what: string) => new Error(`${run.name}: ${what}`);
  const reference = record(run.reference);
  const restore = record(run.restore);
  const platform = restore?.platform;
  if (
    !reference ||
    !restore ||
    typeof reference.version !== "string" ||
    !Array.isArray(reference.problems) ||
    typeof restore.reference !== "string" ||
    !Array.isArray(restore.problems) ||
    !PLATFORMS.some((known) => known === platform)
  ) {
    throw fail("reference/summary.json or restore/summary.json is missing or not a summary.");
  }
  if (reference.platform !== platform || restore.reference !== reference.version) {
    throw fail("the instrument check and the restore check ran on different builds.");
  }
  if (reference.problems.length > 0) {
    throw fail(`the instrument check found ${reference.problems.length} problems.`);
  }
  if (restore.problems.length > 0) {
    throw fail(`the restore check found ${restore.problems.length} problems.`);
  }
  const ran = { platform: platform as Platform, reference: reference.version };
  const targets = run.targets.map((target) => checkTarget(target, ran, fail));
  if (targets.length === 0) {
    throw fail("the restore check judged the restore on no target, so it offers no version.");
  }
  return {
    ...ran,
    targets: targets.sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true })),
  };
}

function checkTarget(
  { folder, summary, choices }: FoundTarget,
  ran: { readonly platform: Platform; readonly reference: string },
  fail: (what: string) => Error,
): CheckedTarget {
  const judged = record(summary);
  const judgedChoices = record(judged?.choices);
  if (
    !judged ||
    typeof judged.version !== "string" ||
    typeof judged.buildId !== "string" ||
    !judgedChoices ||
    !Array.isArray(judged.problems)
  ) {
    throw fail(`restore/${folder}/summary.json is missing or not the restore check's judgement.`);
  }
  if (folder !== `${TARGET_FOLDER}${judged.version}`) {
    throw fail(`restore/${folder}/summary.json judges version ${judged.version}.`);
  }
  if (judged.platform !== ran.platform || judged.reference !== ran.reference) {
    throw fail(`restore/${folder}/summary.json judges another system or reference build.`);
  }
  if (judged.problems.length > 0) {
    throw fail(`on ${judged.version}, the restore check found ${judged.problems.length} problems.`);
  }
  const sheets = Object.fromEntries(
    CHOICES.map((choice) => [
      choice.id,
      checkChoice(
        choice,
        judgedChoices[choice.id],
        choices[choice.folder],
        `restore/${folder}`,
        fail,
      ),
    ]),
  ) as Record<ChoiceId, { userChrome: Buffer; userContent: Buffer }>;
  // A choice of one part ships that part's stylesheet as the whole restore
  // has it, and the other without rules.
  const empty = assembleStylesheets({ chrome: [], content: [] });
  const same = (
    choice: ChoiceId,
    sheet: "userChrome" | "userContent",
    as: Buffer,
    what: string,
  ) => {
    if (!sheets[choice][sheet].equals(as)) {
      throw fail(`restore/${folder}: the ${sheet}.css of the choice ${choice} is not ${what}.`);
    }
  };
  same("look", "userChrome", sheets.both.userChrome, "the whole restore's");
  same("icons", "userContent", sheets.both.userContent, "the whole restore's");
  same("look", "userContent", Buffer.from(empty.userContent), "the stylesheet without rules");
  same("icons", "userChrome", Buffer.from(empty.userChrome), "the stylesheet without rules");
  return {
    version: judged.version,
    buildId: judged.buildId,
    restore: {
      userChrome: sheets.both.userChrome,
      userContent: sheets.both.userContent,
      emptyUserChrome: sheets.icons.userChrome,
      emptyUserContent: sheets.look.userContent,
    },
  };
}

/** Checks one choice's folder against its judgement: what was judged, and the files it judged. */
function checkChoice(
  { id, folder }: Choice,
  judgement: unknown,
  found: FoundSheets | undefined,
  at: string,
  fail: (what: string) => Error,
): { userChrome: Buffer; userContent: Buffer } {
  const judged = record(judgement);
  const judgedSheets = {
    userChrome: record(judged?.userChrome)?.sha256,
    userContent: record(judged?.userContent)?.sha256,
  };
  const measured = record(judged?.judged);
  if (
    !judged ||
    judged.folder !== folder ||
    typeof judged.marker !== "string" ||
    typeof judgedSheets.userChrome !== "string" ||
    typeof judgedSheets.userContent !== "string"
  ) {
    throw fail(`${at}/summary.json does not judge the choice ${id} in ${folder}/.`);
  }
  if (
    !measured ||
    !(typeof measured.windows === "number" && measured.windows > 0) ||
    !(typeof measured.iconUrls === "number" && measured.iconUrls > 0)
  ) {
    throw fail(`${at}/summary.json does not say that the choice ${id} was measured.`);
  }
  const userChrome = checkSheet(found?.userChrome, `${at}/${folder}/userChrome.css`, fail);
  const userContent = checkSheet(found?.userContent, `${at}/${folder}/userContent.css`, fail);
  for (const [sheet, data] of [
    ["userChrome", userChrome],
    ["userContent", userContent],
  ] as const) {
    if (createHash("sha256").update(data).digest("hex") !== judgedSheets[sheet]) {
      throw fail(`${at}/${folder}/${sheet}.css is not the file that was checked.`);
    }
  }
  // The marker names the text of userChrome.css alone.
  if (!userChrome.includes(`${MARKER_PROPERTY}: ${judged.marker} !important`)) {
    throw fail(
      `${at}/${folder}/userChrome.css does not set the marker ${judged.marker} that was checked.`,
    );
  }
  return { userChrome, userContent };
}

function checkSheet(sheet: Buffer | undefined, file: string, fail: (what: string) => Error) {
  if (!sheet) throw fail(`${file} is missing.`);
  if (!sheet.subarray(0, HEADER.length).equals(Buffer.from(HEADER))) {
    throw fail(`${file} does not start with Yesterfox's licence header.`);
  }
  return sheet;
}

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** The names of the folders in `dir`, sorted; none if `dir` does not exist. */
async function folders(dir: string): Promise<readonly string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

const parse = (text: Buffer): unknown => JSON.parse(text.toString("utf8"));

async function readOptional(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

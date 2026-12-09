// What the site is built from: each system's report artifact of one run of
// the Reference workflow, as `gh run download` and `actions/download-artifact`
// write them, one folder per artifact holding `reference/` and `restore/`.
//
// A Firefox version is offered only where the restore check judged the
// restore on it: `restore/target-<version>/summary.json`, with its `version`,
// `buildId`, and `problems`, and no problems.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Platform } from "../firefox/pins.ts";
import { HEADER, MARKER_PROPERTY } from "../restore/restore.ts";
import { PLATFORMS } from "./model.ts";

const TARGET_FOLDER = "target-";

/** One artifact as found on disk, unchecked. */
export interface FoundRun {
  /** The artifact's folder name, for messages. */
  readonly name: string;
  /** `reference/summary.json`, parsed. */
  readonly reference?: unknown;
  /** `restore/summary.json`, parsed. */
  readonly restore?: unknown;
  readonly userChrome?: Buffer;
  readonly userContent?: Buffer;
  /** Every `restore/target-*` folder, with its `summary.json` parsed if it has one. */
  readonly targets: readonly FoundTarget[];
}

export interface FoundTarget {
  readonly folder: string;
  readonly summary?: unknown;
}

/** One system's checked restore. */
export interface SystemRestore {
  readonly platform: Platform;
  readonly userChrome: Buffer;
  readonly userContent: Buffer;
}

/** A Firefox build that the restore check judged the restore on and passed. */
export interface JudgedTarget {
  readonly version: string;
  readonly buildId: string;
}

/** What one passing run offers: its restores, for every target it judged. */
export interface Release {
  /** Ordered by version. */
  readonly targets: readonly JudgedTarget[];
  /** In the order of `PLATFORMS`. */
  readonly restores: readonly SystemRestore[];
}

/** Reads every folder in `from` as an artifact. */
export async function readRuns(from: string): Promise<readonly FoundRun[]> {
  return Promise.all(
    (await folders(from)).map(async (name) => {
      const dir = join(from, name);
      const reference = await readOptional(join(dir, "reference", "summary.json"));
      const restore = await readOptional(join(dir, "restore", "summary.json"));
      const userChrome = await readOptional(join(dir, "restore", "chrome", "userChrome.css"));
      const userContent = await readOptional(join(dir, "restore", "chrome", "userContent.css"));
      const targetFolders = (await folders(join(dir, "restore"))).filter((folder) =>
        folder.startsWith(TARGET_FOLDER),
      );
      const targets = await Promise.all(
        targetFolders.map(async (folder) => {
          const summary = await readOptional(join(dir, "restore", folder, "summary.json"));
          return { folder, ...(summary ? { summary: parse(summary) } : {}) };
        }),
      );
      return {
        name,
        ...(reference ? { reference: parse(reference) } : {}),
        ...(restore ? { restore: parse(restore) } : {}),
        ...(userChrome ? { userChrome } : {}),
        ...(userContent ? { userContent } : {}),
        targets,
      };
    }),
  );
}

/**
 * Checks that the runs are one passing run of the Reference workflow, with
 * every system once, all judging the restore on the same target builds with
 * the same reference build, and each with the stylesheets its check judged;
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
  return {
    targets: first.targets,
    restores: PLATFORMS.map((platform) => {
      const { userChrome, userContent } = checked.find((run) => run.platform === platform) ?? first;
      return { platform, userChrome, userContent };
    }),
  };
}

interface CheckedRun extends SystemRestore {
  readonly reference: string;
  readonly targets: readonly JudgedTarget[];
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
    typeof restore.restore !== "string" ||
    !Array.isArray(restore.problems) ||
    !PLATFORMS.some((known) => known === platform)
  ) {
    throw fail("reference/summary.json or restore/summary.json is missing or not a summary.");
  }
  if (reference.platform !== platform || restore.version !== reference.version) {
    throw fail("the instrument check and the restore check ran on different builds.");
  }
  if (reference.problems.length > 0) {
    throw fail(`the instrument check found ${reference.problems.length} problems.`);
  }
  if (restore.problems.length > 0) {
    throw fail(`the restore check found ${restore.problems.length} problems.`);
  }
  const targets = run.targets.map((target) => checkTarget(target, fail));
  if (targets.length === 0) {
    throw fail("the restore check judged the restore on no target, so it offers no version.");
  }
  const userChrome = checkSheet(run.userChrome, "userChrome.css", fail);
  const userContent = checkSheet(run.userContent, "userContent.css", fail);
  // The marker names the text of both stylesheets.
  if (!userChrome.includes(`${MARKER_PROPERTY}: ${restore.restore} !important`)) {
    throw fail(`userChrome.css does not set the marker ${restore.restore} that was checked.`);
  }
  return {
    platform: platform as Platform,
    reference: reference.version,
    targets: targets.sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true })),
    userChrome,
    userContent,
  };
}

function checkTarget(
  { folder, summary }: FoundTarget,
  fail: (what: string) => Error,
): JudgedTarget {
  const judged = record(summary);
  if (
    !judged ||
    typeof judged.version !== "string" ||
    typeof judged.buildId !== "string" ||
    !Array.isArray(judged.problems)
  ) {
    throw fail(`restore/${folder}/summary.json is missing or not the restore check's judgement.`);
  }
  if (folder !== `${TARGET_FOLDER}${judged.version}`) {
    throw fail(`restore/${folder}/summary.json judges version ${judged.version}.`);
  }
  if (judged.problems.length > 0) {
    throw fail(`on ${judged.version}, the restore check found ${judged.problems.length} problems.`);
  }
  return { version: judged.version, buildId: judged.buildId };
}

function checkSheet(sheet: Buffer | undefined, name: string, fail: (what: string) => Error) {
  if (!sheet) throw fail(`restore/chrome/${name} is missing.`);
  if (!sheet.subarray(0, HEADER.length).equals(Buffer.from(HEADER))) {
    throw fail(`restore/chrome/${name} does not start with Yesterfox's licence header.`);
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

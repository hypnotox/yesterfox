// What the site is built from: each system's report artifact of one run of
// the Reference workflow, as `gh run download` and `actions/download-artifact`
// write them, one folder per artifact holding `reference/` and `restore/`.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Platform } from "../firefox/pins.ts";
import { HEADER, MARKER_PROPERTY } from "../restore/restore.ts";
import { PLATFORMS } from "./model.ts";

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
}

/** One system's checked restore. */
export interface SystemRestore {
  readonly platform: Platform;
  readonly userChrome: Buffer;
  readonly userContent: Buffer;
}

/** The target build that every system's run measured, with each system's restore. */
export interface Target {
  readonly version: string;
  readonly buildId: string;
  /** In the order of `PLATFORMS`. */
  readonly restores: readonly SystemRestore[];
}

/** Reads every folder in `from` as an artifact. */
export async function readRuns(from: string): Promise<readonly FoundRun[]> {
  const folders = (await readdir(from, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return Promise.all(
    folders.map(async (name) => {
      const dir = join(from, name);
      const reference = await readOptional(join(dir, "reference", "summary.json"));
      const restore = await readOptional(join(dir, "restore", "summary.json"));
      const userChrome = await readOptional(join(dir, "restore", "chrome", "userChrome.css"));
      const userContent = await readOptional(join(dir, "restore", "chrome", "userContent.css"));
      return {
        name,
        ...(reference ? { reference: JSON.parse(reference.toString("utf8")) } : {}),
        ...(restore ? { restore: JSON.parse(restore.toString("utf8")) } : {}),
        ...(userChrome ? { userChrome } : {}),
        ...(userContent ? { userContent } : {}),
      };
    }),
  );
}

/**
 * Checks that the runs are one passing run of the Reference workflow, with
 * every system once, all on the same target build, and each with the
 * stylesheets its check judged; throws naming what is wrong otherwise.
 */
export function checkRuns(runs: readonly FoundRun[]): Target {
  const checked = runs.map(checkRun);
  for (const platform of PLATFORMS) {
    const count = checked.filter((run) => run.platform === platform).length;
    if (count !== 1) throw new Error(`Expected one run on ${platform}, found ${count}.`);
  }
  const targets = new Set(checked.map(({ version, buildId }) => `${version} (${buildId})`));
  if (targets.size !== 1) {
    throw new Error(`The runs measured different target builds: ${[...targets].join(", ")}.`);
  }
  const references = new Set(checked.map(({ reference }) => reference));
  if (references.size !== 1) {
    throw new Error(`The runs used different reference builds: ${[...references].join(", ")}.`);
  }
  const [first] = checked;
  if (!first) throw new Error("No runs found.");
  return {
    version: first.version,
    buildId: first.buildId,
    restores: PLATFORMS.map((platform) => {
      const { userChrome, userContent } = checked.find((run) => run.platform === platform) ?? first;
      return { platform, userChrome, userContent };
    }),
  };
}

interface CheckedRun extends SystemRestore {
  readonly reference: string;
  readonly version: string;
  readonly buildId: string;
}

function checkRun(run: FoundRun): CheckedRun {
  const fail = (what: string) => new Error(`${run.name}: ${what}`);
  const reference = record(run.reference);
  const target = record(reference?.target);
  const restore = record(run.restore);
  const platform = restore?.platform;
  if (
    !reference ||
    !target ||
    !restore ||
    typeof target.version !== "string" ||
    typeof target.buildId !== "string" ||
    typeof reference.version !== "string" ||
    typeof restore.restore !== "string" ||
    !Array.isArray(restore.problems) ||
    !PLATFORMS.some((known) => known === platform)
  ) {
    throw fail("reference/summary.json or restore/summary.json is missing or not a summary.");
  }
  if (reference.platform !== platform || restore.version !== reference.version) {
    throw fail("the instrument check and the restore check ran on different builds.");
  }
  if (restore.problems.length > 0) {
    throw fail(`the restore check found ${restore.problems.length} problems.`);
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
    version: target.version,
    buildId: target.buildId,
    userChrome,
    userContent,
  };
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

async function readOptional(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

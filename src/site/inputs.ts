// What the site is built from: the report artifacts of one run of the
// Reference workflow, as `gh run download` and `actions/download-artifact`
// write them, one folder per artifact holding `reference/`, the instrument
// check's reports, or `restore/`, the restore check's of one or more targets,
// or both.
//
// A Firefox version is offered only where the restore check judged its
// restore on it: `restore/target-<version>/summary.json`, with its system,
// `version`, `channel`, `build`, `buildId`, no problems, and in `parts` the files of the restore in parts
// and every `userChrome.css` made of them that it judged
// (docs/decisions/selectable-parts.md), beside `chrome/`, the whole restore,
// and `parts/`, the restore in parts.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Channel, Platform, Target } from "../firefox/pins.ts";
import { CHROME_PARTS, type ChromePartId, SELECTABLE } from "../restore/choices.ts";
import {
  assembleStylesheets,
  checkPartFiles,
  HEAD_MARKER,
  HEADER,
  partMarker,
} from "../restore/restore.ts";
import type { ColoursShare } from "../verify/parts.ts";
import { type PartSheets, selections } from "./downloads.ts";
import { type ChromePieces, PART_LIST, PLATFORMS } from "./model.ts";
import { planUserChrome, selectionKey } from "./picker.ts";

const TARGET_FOLDER = "target-";
const CHANNELS: readonly Channel[] = ["release", "beta", "nightly"];
/** The folders of a target whose files the site may ship: the whole restore, and the restore in parts. */
const SHIPPED_FOLDERS = ["chrome", "parts"] as const;

/** One artifact as found on disk, unchecked. */
export interface FoundRun {
  /** The artifact's folder name, for messages. */
  readonly name: string;
  /** `reference/summary.json`, parsed. */
  readonly reference?: unknown;
  /** Every `restore/target-*` folder. */
  readonly targets: readonly FoundTarget[];
}

/** One `restore/target-*` folder, with what it holds of its judgement and restore. */
export interface FoundTarget {
  readonly folder: string;
  /** `summary.json`, parsed. */
  readonly summary?: unknown;
  /** Every file in its `chrome/` and `parts/`, by its path from the target folder, such as `parts/head.userChrome.css`. */
  readonly files: Readonly<Record<string, Buffer>>;
}

/**
 * One system's checked restore, as the files its selections are made of, and
 * what the base alone gives there.
 */
export interface SystemRestore extends PartSheets {
  readonly coloursShare: ColoursShare;
}

/** A Firefox build that the restore check judged its restore on and passed, with that restore on every system. */
export interface JudgedTarget {
  readonly version: string;
  readonly channel: Channel;
  /** The build's name on Mozilla's archive, such as `163.0b3`. */
  readonly build: string;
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
      const targetFolders = (await folders(join(dir, "restore"))).filter((folder) =>
        folder.startsWith(TARGET_FOLDER),
      );
      const targets = await Promise.all(
        targetFolders.map(async (folder) => {
          const at = join(dir, "restore", folder);
          const summary = await readOptional(join(at, "summary.json"));
          const files: Record<string, Buffer> = {};
          for (const shipped of SHIPPED_FOLDERS) {
            for (const name of await fileNames(join(at, shipped))) {
              files[`${shipped}/${name}`] = await readFile(join(at, shipped, name));
            }
          }
          return { folder, ...(summary ? { summary: parse(summary) } : {}), files };
        }),
      );
      return {
        name,
        ...(reference ? { reference: parse(reference) } : {}),
        targets,
      };
    }),
  );
}

/**
 * Checks that the artifacts are one passing run of the Reference workflow:
 * on every system one instrument check and the restore check of every
 * target, all judging the same target builds with the same reference build,
 * each target with the stylesheets its check judged; throws naming what is
 * wrong otherwise. A system's reports may come in one artifact or several,
 * as the workflow's jobs upload them.
 */
export function checkRuns(runs: readonly FoundRun[]): Release {
  for (const run of runs) {
    if (run.reference === undefined && run.targets.length === 0) {
      throw new Error(
        `${run.name}: holds neither the instrument check's nor the restore check's reports.`,
      );
    }
    const reference = record(run.reference);
    if (run.reference !== undefined && !isPlatform(reference?.platform)) {
      throw new Error(`${run.name}: reference/summary.json is not a summary of a known system.`);
    }
    for (const { folder, summary } of run.targets) {
      if (!isPlatform(record(summary)?.platform)) {
        throw new Error(
          `${run.name}: restore/${folder}/summary.json is missing or not the restore check's judgement.`,
        );
      }
    }
  }
  const checked = PLATFORMS.map((platform) => checkSystem(platform, runs));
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
    targets: first.targets.map(({ version, channel, build, buildId }, index) => ({
      version,
      channel,
      build,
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

/**
 * Checks that a release offers exactly the pinned targets, each as its pin
 * names it, so that a target whose restore job left nothing on any system
 * is not silently left out; throws naming what is wrong otherwise.
 */
export function checkTargets(
  release: Release,
  pinned: readonly Pick<Target, "version" | "channel" | "build">[],
): void {
  const describe = (targets: readonly Pick<Target, "version" | "channel" | "build">[]) =>
    targets
      .map(({ version, channel, build }) => `${version} (${channel} ${build})`)
      .sort()
      .join(", ");
  const offered = describe(release.targets);
  const expected = describe(pinned);
  if (offered !== expected) {
    throw new Error(
      `The run judged ${offered || "nothing"}, but the pinned targets are ${expected}.`,
    );
  }
}

interface CheckedTarget {
  readonly version: string;
  readonly channel: Channel;
  readonly build: string;
  readonly buildId: string;
  readonly restore: Omit<SystemRestore, "platform">;
}

interface CheckedRun {
  readonly platform: Platform;
  readonly reference: string;
  /** Ordered by version. */
  readonly targets: readonly CheckedTarget[];
}

const isPlatform = (value: unknown): value is Platform =>
  PLATFORMS.some((known) => known === value);

/** One system's reports, from whichever artifacts hold them. */
function checkSystem(platform: Platform, runs: readonly FoundRun[]): CheckedRun {
  const instrument = runs.filter((run) => record(run.reference)?.platform === platform);
  const [run] = instrument;
  if (!run || instrument.length !== 1) {
    throw new Error(`Expected one run on ${platform}, found ${instrument.length}.`);
  }
  const reference = record(run.reference);
  const fail = (what: string) => new Error(`${run.name}: ${what}`);
  if (!reference || typeof reference.version !== "string" || !Array.isArray(reference.problems)) {
    throw fail("reference/summary.json is missing or not a summary.");
  }
  if (reference.problems.length > 0) {
    throw fail(`the instrument check found ${reference.problems.length} problems.`);
  }
  const ran = { platform, reference: reference.version };
  const targets = runs.flatMap((each) =>
    each.targets
      .filter(({ summary }) => record(summary)?.platform === platform)
      .map((target) => checkTarget(target, ran, (what) => new Error(`${each.name}: ${what}`))),
  );
  if (targets.length === 0) {
    throw fail("the restore check judged the restore on no target, so it offers no version.");
  }
  const versions = targets.map(({ version }) => version);
  const twice = versions.find((version, index) => versions.indexOf(version) !== index);
  if (twice !== undefined) throw fail(`${twice} was judged twice on ${platform}.`);
  return {
    ...ran,
    targets: targets.sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true })),
  };
}

function checkTarget(
  { folder, summary, files }: FoundTarget,
  ran: { readonly platform: Platform; readonly reference: string },
  fail: (what: string) => Error,
): CheckedTarget {
  const judged = record(summary);
  if (
    !judged ||
    typeof judged.version !== "string" ||
    typeof judged.buildId !== "string" ||
    typeof judged.build !== "string" ||
    !CHANNELS.some((channel) => channel === judged.channel) ||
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
  return {
    version: judged.version,
    channel: judged.channel as Channel,
    build: judged.build,
    buildId: judged.buildId,
    restore: checkParts(judged.parts, files, (what) => fail(`restore/${folder}: ${what}`)),
  };
}

/** The key of the icons alone, whose `userChrome.css` is the sheet without rules. */
const ICONS_ALONE = selectionKey(PART_LIST, [PART_LIST.content]);

/** A file the summary names, as found and checked. */
interface NamedFile {
  readonly file: string;
  readonly data: Buffer;
  readonly marker?: string;
}

/**
 * Checks the restore in parts against its judgement, `summary.parts`, and
 * returns the files the site ships, each checked:
 *
 * - the parts are `SELECTABLE`'s, in its order;
 * - every file is the one the summary names, by SHA-256 and size, and sets
 *   the marker it names;
 * - the files pass the static check of the pipeline (R0), where the base's
 *   rules are the whole restore's token part, as `tokenPart` names it and as
 *   the whole restore's `userChrome.css` holds it;
 * - the whole restore's `userContent.css` is the icons' part;
 * - every `userChrome.css` the site can serve, as `planUserChrome` joins
 *   it for the picker, was judged under the key of the selection's parts of
 *   `userChrome.css`, or of the icons alone where it has none: the whole
 *   restore's with every area, the head, the base and its areas with some,
 *   and the sheet without rules with no base;
 * - the base's share of the restore is stated.
 */
function checkParts(
  summary: unknown,
  files: Readonly<Record<string, Buffer>>,
  fail: (what: string) => Error,
): Omit<SystemRestore, "platform"> {
  const parts = record(summary);
  if (!parts) throw fail("summary.json does not judge the restore in parts.");
  const order = SELECTABLE.map(({ id }) => id);
  if (!Array.isArray(parts.order) || parts.order.join() !== order.join()) {
    throw fail(`summary.json does not order the parts as ${order.join(", ")}.`);
  }
  const named = (what: string, entry: unknown, withMarker: boolean): NamedFile => {
    const stated = record(entry);
    if (
      !stated ||
      typeof stated.file !== "string" ||
      typeof stated.sha256 !== "string" ||
      typeof stated.bytes !== "number" ||
      (withMarker && typeof stated.marker !== "string")
    ) {
      throw fail(`summary.json does not name the file of ${what}.`);
    }
    const data = files[stated.file];
    if (!data) throw fail(`${stated.file}, the file of ${what}, is missing.`);
    if (data.length !== stated.bytes || sha256(data) !== stated.sha256) {
      throw fail(`${stated.file} is not the file that was checked.`);
    }
    return {
      file: stated.file,
      data,
      ...(typeof stated.marker === "string" ? { marker: stated.marker } : {}),
    };
  };
  const stated = record(parts.files);
  const head = named("the head", parts.head, true);
  const bodies = Object.fromEntries(
    CHROME_PARTS.map((id) => [id, named(`the part ${id}`, stated?.[id], true)]),
  ) as Record<ChromePartId, NamedFile>;
  const icons = named(`the part ${PART_LIST.content}`, stated?.[PART_LIST.content], false);
  const userChrome = shipped(files, "chrome/userChrome.css", fail);
  const userContent = shipped(files, "chrome/userContent.css", fail);
  for (const { file, data } of [head, icons]) withHeader(file, data, fail);
  if (!userContent.equals(icons.data)) {
    throw fail(`chrome/userContent.css is not ${icons.file}, the part ${PART_LIST.content}.`);
  }
  const setsMarker = ({ file, data, marker }: NamedFile, property: string) => {
    if (!data.toString("utf8").includes(`${property}: ${marker} !important`)) {
      throw fail(`${file} does not set the marker ${marker} that was checked.`);
    }
  };
  setsMarker(head, HEAD_MARKER);
  for (const id of CHROME_PARTS) setsMarker(bodies[id], partMarker(id));

  const text = (id: ChromePartId) => bodies[id].data.toString("utf8");
  // The base's rules are its file but its marker, which is its last layer block.
  const colours = text("colours");
  const tokens = colours.slice(0, colours.lastIndexOf("\n@layer "));
  const problems = checkPartFiles(
    {
      head: head.data.toString("utf8"),
      bodies: Object.fromEntries(CHROME_PARTS.map((id) => [id, text(id)])) as Record<
        ChromePartId,
        string
      >,
    },
    tokens,
  );
  if (problems.length > 0) {
    throw fail(`the restore in parts fails the static check: ${problems.join(" ")}`);
  }
  const tokenPart = record(parts.tokenPart);
  const tokenBytes = Buffer.from(tokens);
  if (tokenPart?.sha256 !== sha256(tokenBytes) || tokenPart.bytes !== tokenBytes.length) {
    throw fail(`${bodies.colours.file} does not hold the token part that summary.json names.`);
  }
  if (!userChrome.toString("utf8").includes(tokens)) {
    throw fail(`${bodies.colours.file} does not hold the token part of chrome/userChrome.css.`);
  }

  const empty = assembleStylesheets({ chrome: [], content: [] });
  const emptyUserChrome = Buffer.from(empty.userChrome);
  const judgedSheets = checkedSheets(parts.checked, fail);
  // Every selection's userChrome.css as the picker joins it, judged under the
  // key of its parts of userChrome.css, or of the icons alone where it has none.
  const sheets: ChromePieces<NamedFile> = {
    head,
    parts: bodies,
    userChrome: { file: "chrome/userChrome.css", data: userChrome },
    emptyUserChrome: { file: "the sheet without rules", data: emptyUserChrome },
  };
  for (const ids of selections(PART_LIST)) {
    const chrome = ids.filter((id) => id !== PART_LIST.content);
    const key = chrome.length > 0 ? selectionKey(PART_LIST, chrome) : ICONS_ALONE;
    const served = planUserChrome(PART_LIST, ids, sheets);
    const data = Buffer.concat(served.map((each) => each.data));
    const hash = sha256(data);
    if (
      !judgedSheets.some(
        (each) => each.key === key && each.sha256 === hash && each.bytes === data.length,
      )
    ) {
      const joined = served.map(({ file }) => file).join(" + ");
      throw fail(`no check judged the userChrome.css the site serves for ${key}, ${joined}.`);
    }
  }

  return {
    head: head.data,
    parts: {
      ...Object.fromEntries(CHROME_PARTS.map((id) => [id, bodies[id].data])),
      [PART_LIST.content]: icons.data,
    },
    userChrome,
    emptyUserChrome,
    emptyUserContent: Buffer.from(empty.userContent),
    coloursShare: checkShare(parts.coloursShare, fail),
  };
}

/** The `userChrome.css` that each entry of `summary.parts.checked` judged, by the key of its selection. */
function checkedSheets(
  checked: unknown,
  fail: (what: string) => Error,
): readonly { key: string; sha256: string; bytes: number }[] {
  if (!Array.isArray(checked)) throw fail("summary.json lists no checked selections.");
  return checked.map((entry) => {
    const each = record(entry);
    const sheet = record(each?.userChrome);
    if (
      typeof each?.key !== "string" ||
      typeof sheet?.sha256 !== "string" ||
      typeof sheet.bytes !== "number" ||
      !Array.isArray(each.states) ||
      each.states.length === 0
    ) {
      throw fail("summary.json lists a checked selection without its key, sheet, or states.");
    }
    return { key: each.key, sha256: sheet.sha256, bytes: sheet.bytes };
  });
}

/** The base's share of the restore, each a percentage. */
function checkShare(share: unknown, fail: (what: string) => Error): ColoursShare {
  const stated = record(share);
  const percent = (value: unknown) =>
    typeof value === "number" && value >= 0 && value <= 100 ? value : undefined;
  const all = percent(stated?.all);
  const colour = percent(stated?.colour);
  const shape = percent(stated?.shape);
  if (all === undefined || colour === undefined || shape === undefined) {
    throw fail("summary.json does not state the base's share of the restore (coloursShare).");
  }
  return { all, colour, shape };
}

/** A file of the whole restore that the site ships, which starts with the licence header. */
function shipped(
  files: Readonly<Record<string, Buffer>>,
  file: string,
  fail: (what: string) => Error,
): Buffer {
  const data = files[file];
  if (!data) throw fail(`${file} is missing.`);
  return withHeader(file, data, fail);
}

function withHeader(file: string, data: Buffer, fail: (what: string) => Error): Buffer {
  if (!data.subarray(0, HEADER.length).equals(Buffer.from(HEADER))) {
    throw fail(`${file} does not start with Yesterfox's licence header.`);
  }
  return data;
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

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

/** The names of the files in `dir`, sorted; none if `dir` does not exist. */
async function fileNames(dir: string): Promise<readonly string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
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

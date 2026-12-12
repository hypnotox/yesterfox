// A restore check's output for the site, as the Reference workflow's
// artifacts hold it: for each system, the whole restore in `chrome/`, the
// restore in parts in `parts/`, and the target's `summary.json` with its
// judgement of the parts in `parts` (docs/decisions/selectable-parts.md).
// The stylesheets are small, but made by the restore's own functions, so
// that they pass the static check the pipeline runs.

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Platform, REFERENCE_BUILD, TARGETS } from "../../src/firefox/pins.ts";
import { AREA_IDS, CHROME_PARTS, type ChromePartId } from "../../src/restore/choices.ts";
import {
  assembleHead,
  assembleStylesheets,
  partBody,
  partFile,
  type RestorePart,
} from "../../src/restore/restore.ts";
import type { FoundRun, FoundTarget } from "../../src/site/inputs.ts";
import { PART_LIST, PLATFORMS } from "../../src/site/model.ts";
import { selectionKey } from "../../src/site/picker.ts";
import type { ColoursShare } from "../../src/verify/parts.ts";

export const REFERENCE = REFERENCE_BUILD.linux.version;
export const BUILD_ID = "20261202184225";

/** What the base alone gave on each system in the idle window of 162.0 (U0's measurement). */
export const SHARES: Readonly<Record<Platform, ColoursShare>> = {
  linux: { all: 68.5, colour: 39.9, shape: 86.3 },
  win32: { all: 99.2, colour: 99.9, shape: 88.3 },
  darwin: { all: 99.2, colour: 99.9, shape: 88.3 },
};

export const sha256 = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest("hex");
const stated = (data: Buffer) => ({ sha256: sha256(data), bytes: data.length });

/** The key of every area ticked, whose `userChrome.css` is the whole restore's. */
export const EVERY_AREA = selectionKey(PART_LIST, CHROME_PARTS);

/** One system's restore of one target, as its files and the judgement of its parts. */
export interface TargetOutput {
  /** By path from the target folder. */
  readonly files: Record<string, Buffer>;
  /** `summary.parts`. */
  readonly parts: Record<string, unknown>;
  /** The whole restore's token part, which the base holds. */
  readonly tokens: string;
}

/** The restore of `version` for `platform`, with rules of its own, and its judgement. */
export function targetOutput(platform: Platform, version: string): TargetOutput {
  const tokens: RestorePart = {
    layers: ["yesterfox-tokens"],
    css: `@layer yesterfox-tokens {\n  :root {\n    --toolbar-bgcolor: "${platform} ${version}";\n  }\n}\n`,
  };
  const areaCss = (id: string) =>
    `@layer yesterfox-properties {\n  @-moz-document url("chrome://browser/content/browser.xhtml") {\n    #${id}-${platform} {\n      margin: 1px;\n    }\n  }\n}\n`;
  const properties: RestorePart = {
    layers: ["yesterfox-properties"],
    css: AREA_IDS.map(areaCss).join(""),
  };
  const icons: RestorePart = { layers: [], css: `/* icons ${platform} ${version} */\n` };
  const whole = assembleStylesheets({ chrome: [tokens, properties], content: [icons] });
  const head = assembleHead([tokens, properties], ":root {\n  --yesterfox-area: window;\n}\n");
  const bodies = Object.fromEntries(
    CHROME_PARTS.map((id) => [
      id,
      id === "colours" ? partBody(id, tokens.css) : partBody(id, areaCss(id)),
    ]),
  ) as Record<ChromePartId, { text: string; marker: string }>;

  const files: Record<string, Buffer> = {
    "chrome/userChrome.css": Buffer.from(whole.userChrome),
    "chrome/userContent.css": Buffer.from(whole.userContent),
    [`parts/${partFile("head")}`]: Buffer.from(head.text),
  };
  for (const id of CHROME_PARTS) files[`parts/${partFile(id)}`] = Buffer.from(bodies[id].text);
  const named = (file: string, marker?: string) => ({
    file,
    ...stated(files[file] as Buffer),
    ...(marker ? { marker } : {}),
  });

  const empty = Buffer.from(assembleStylesheets({ chrome: [], content: [] }).userChrome);
  const checked: { key: string; userChrome: object; states: string[] }[] = [];
  for (let mask = 0; mask < 2 ** AREA_IDS.length; mask++) {
    const ids: ChromePartId[] = ["colours", ...AREA_IDS.filter((_, bit) => mask & (1 << bit))];
    const joined = Buffer.concat(
      [head.text, ...ids.map((id) => bodies[id].text)].map((text) => Buffer.from(text)),
    );
    checked.push({
      key: selectionKey(PART_LIST, ids),
      userChrome: stated(joined),
      states: ["idle/default"],
    });
  }
  // The checks of the look and the icons alone, under the keys of their selections.
  checked.push({
    key: EVERY_AREA,
    userChrome: stated(files["chrome/userChrome.css"] as Buffer),
    states: ["idle/default", "urlbarResults/default"],
  });
  checked.push({ key: "icons", userChrome: stated(empty), states: ["idle/default"] });

  return {
    files,
    tokens: tokens.css,
    parts: {
      order: ["colours", ...AREA_IDS, "icons"],
      head: named(`parts/${partFile("head")}`, head.marker),
      files: {
        ...Object.fromEntries(
          CHROME_PARTS.map((id) => [id, named(`parts/${partFile(id)}`, bodies[id].marker)]),
        ),
        icons: named("chrome/userContent.css"),
      },
      tokenPart: stated(Buffer.from(tokens.css)),
      checked,
      policy: { name: "P2s", customizable: false },
      limits: {},
      coloursShare: SHARES[platform],
    },
  };
}

/** The judgement in `restore/target-<version>/summary.json`, with `parts` as given. */
export const judgement = (
  platform: Platform,
  version: string,
  parts: unknown,
  overrides: Record<string, unknown> = {},
) => ({
  platform,
  version,
  // A pinned target as its pin names it, any other version as a release.
  channel: TARGETS.find((target) => target.version === version)?.channel ?? "release",
  build: TARGETS.find((target) => target.version === version)?.build ?? version,
  buildId: BUILD_ID,
  reference: REFERENCE,
  problems: [],
  parts,
  ...overrides,
});

/** A target folder as the restore check leaves it, as `readRuns` reads it. */
export function foundTarget(
  platform: Platform,
  version = "162.0",
  change: (output: TargetOutput) => void = () => {},
): FoundTarget {
  const output = targetOutput(platform, version);
  change(output);
  return {
    folder: `target-${version}`,
    summary: judgement(platform, version, output.parts),
    files: output.files,
  };
}

/** One system's artifact as `readRuns` reads it. */
export const foundRun = (platform: Platform, overrides: Partial<FoundRun> = {}): FoundRun => ({
  name: `reference-${platform}`,
  // The instrument's own record of the target is not what the site offers.
  reference: { platform, version: REFERENCE, target: { version: "999.0" }, problems: [] },
  targets: [foundTarget(platform)],
  ...overrides,
});

/**
 * Writes one passing run's artifacts into `dir`, as `gh run download` does,
 * with a restore of its own for each target and system. `change` may alter
 * a system's output before it is written.
 */
export async function writeRun(
  dir: string,
  versions: readonly string[],
  change: (platform: Platform, version: string, output: TargetOutput) => void = () => {},
): Promise<void> {
  for (const platform of PLATFORMS) {
    const artifact = join(dir, `reference-${platform}`);
    const write = async (file: string, data: string | Buffer) => {
      await mkdir(dirname(join(artifact, file)), { recursive: true });
      await writeFile(join(artifact, file), data);
    };
    await write(
      "reference/summary.json",
      JSON.stringify({ platform, version: REFERENCE, problems: [] }),
    );
    for (const version of versions) {
      const output = targetOutput(platform, version);
      change(platform, version, output);
      const target = `restore/target-${version}`;
      for (const [file, data] of Object.entries(output.files))
        await write(`${target}/${file}`, data);
      await write(
        `${target}/summary.json`,
        JSON.stringify(judgement(platform, version, output.parts)),
      );
    }
  }
}

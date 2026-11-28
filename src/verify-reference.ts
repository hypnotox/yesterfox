// Checks the measuring instrument against the pinned Proton reference build
// on this machine, before anything is compared with it:
//
// - Noise: two captures of Proton must be identical.
// - Scope: Nova must differ from Proton, in places known in advance.
// - Elements: Proton must contain exactly the elements recorded in the repository.
//
// Run with --update-elements to record the element list instead of checking it.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type CaptureConfig, captureWindow } from "./capture/capture.ts";
import type { Capture } from "./capture/snapshot.ts";
import { type Comparison, compareCaptures, isEmpty } from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD } from "./firefox/pins.ts";

const STATES: Readonly<Record<string, Omit<CaptureConfig, "nova">>> = {
  default: { density: "normal", scheme: "light" },
  compact: { density: "compact", scheme: "light" },
  dark: { density: "normal", scheme: "dark" },
};

// Differences that Nova is known to make in every state. If a Scope comparison
// lacks one, the instrument has stopped seeing what it is there to see. The
// second sits in a shadow tree.
const SENTINELS = [
  {
    what: "selected tab background",
    key: "#tabbrowser-arrowscrollbox/tab:1/stack:1/vbox:1",
    property: "border-top-left-radius",
    proton: "8px",
    nova: "24px",
  },
  {
    what: "tab close button",
    key: "#tabbrowser-arrowscrollbox/tab:1/stack:1/hbox:1/moz-button:1>>#main-button/span:1",
    property: "border-top-left-radius",
    proton: "4px",
    nova: "24px",
  },
];

const { values: options } = parseArgs({ options: { "update-elements": { type: "boolean" } } });

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const elementsFile = join(root, "reference", pin.version, platform, "elements.txt");
const outDir = join(root, "out", "reference");
const binary = await installBuild(pin, platform, join(root, ".cache"));
await mkdir(outDir, { recursive: true });

const problems: string[] = [];
const summary: Record<string, unknown> = { platform, version: pin.version };
const keysOf = (capture: Capture) => capture.elements.map((element) => element.key).sort();
const count = (comparison: Comparison) => ({
  differing: comparison.differences.length,
  onlyInFirst: comparison.onlyInA.length,
  onlyInSecond: comparison.onlyInB.length,
});

let protonKeys: string[] | undefined;
for (const [name, state] of Object.entries(STATES)) {
  const proton = await captureWindow(binary, platform, { ...state, nova: false });
  const protonAgain = await captureWindow(binary, platform, { ...state, nova: false });
  const nova = await captureWindow(binary, platform, { ...state, nova: true });

  if (proton.firefox.version !== pin.version) {
    problems.push(`${name}: expected Firefox ${pin.version}, captured ${proton.firefox.version}.`);
  }

  const noise = compareCaptures(proton, protonAgain);
  if (!isEmpty(noise)) problems.push(`${name}: two captures of Proton differ.`);

  const scope = compareCaptures(proton, nova);
  for (const sentinel of SENTINELS) {
    const seen = scope.differences.find((d) => d.key === sentinel.key)?.properties[
      sentinel.property
    ];
    if (seen?.a !== sentinel.proton || seen?.b !== sentinel.nova) {
      problems.push(
        `${name}: expected ${sentinel.property} of the ${sentinel.what} to go from ` +
          `${sentinel.proton} to ${sentinel.nova} under Nova, saw ${JSON.stringify(seen)}.`,
      );
    }
  }

  const keys = keysOf(proton);
  protonKeys ??= keys;
  if (keys.join("\n") !== protonKeys.join("\n")) {
    problems.push(`${name}: Proton has different elements than in the default state.`);
  }

  summary[name] = {
    elements: proton.elements.length,
    properties: proton.properties.length,
    noise: count(noise),
    scope: count(scope),
  };
  await writeFile(join(outDir, `noise-${name}.json`), JSON.stringify(noise, null, 1));
  await writeFile(join(outDir, `scope-${name}.json`), JSON.stringify(scope, null, 1));
}

const elements = `${(protonKeys ?? []).join("\n")}\n`;
await writeFile(join(outDir, "elements.txt"), elements);
if (options["update-elements"]) {
  await mkdir(join(elementsFile, ".."), { recursive: true });
  await writeFile(elementsFile, elements);
} else {
  const recorded = await readFile(elementsFile, "utf8").catch(() => undefined);
  if (recorded === undefined) {
    problems.push(`No element list is recorded for ${platform}; expected ${elementsFile}.`);
  } else if (recorded !== elements) {
    const before = new Set(recorded.split("\n"));
    const now = new Set(elements.split("\n"));
    const missing = [...before].filter((key) => !now.has(key));
    const added = [...now].filter((key) => !before.has(key));
    problems.push(
      `Proton's elements differ from the recorded list: ${missing.length} missing, ` +
        `${added.length} new. First missing: ${missing[0]}; first new: ${added[0]}.`,
    );
  }
}

summary.problems = problems;
await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;

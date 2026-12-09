// Checks the measuring instrument against the pinned Proton reference build
// on this machine, in each state, and writes the comparison reports. In the
// scenes other than the idle window it checks that captures can be repeated.
//
// It also draws the icons twice and checks that they come out the same.
//
// Then it checks the target build, with Nova on, as far as nothing recorded
// about it is needed: that it is the version pinned, in Proton's window, and
// that each scene, the idle window too, comes out the same each time.
//
// Run with --update-reference to record this system's lists of elements and
// properties, from the default state, and of SVG files, instead of only
// checking them.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { captureWindow } from "./capture/capture.ts";
import { captureIcons } from "./capture/icons.ts";
import type { Capture } from "./capture/model.ts";
import { compareCaptures, countElements, ownDifferences } from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD, TARGET_BUILD } from "./firefox/pins.ts";
import { SCENES, type Scene } from "./firefox/scenes.ts";
import { allEnded, recordBrowsersIn } from "./firefox/session.ts";
import { checkIconsRepeatable, listFiles } from "./verify/icons.ts";
import {
  checkInstrument,
  checkRepeatable,
  checkTargetBuild,
  elementKeys,
  listProblem,
  type RecordedReference,
} from "./verify/instrument.ts";
import { STATES } from "./verify/states.ts";

const { values: options } = parseArgs({ options: { "update-reference": { type: "boolean" } } });

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const recordedDir = join(root, "reference", pin.version, platform);
const outDir = join(root, "out", "reference");
const targetPin = TARGET_BUILD[platform];
const binary = await installBuild(pin, platform, join(root, ".cache"));
const targetBinary = await installBuild(targetPin, platform, join(root, ".cache"));
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
recordBrowsersIn(join(outDir, "browsers.json"));

const lines = (items: readonly string[]) => `${items.join("\n")}\n`;
const readLines = async (file: string) => (await readFile(file, "utf8")).trimEnd().split("\n");
const readRecorded = async (): Promise<RecordedReference | undefined> => {
  try {
    return {
      elements: await readLines(join(recordedDir, "elements.txt")),
      properties: await readLines(join(recordedDir, "properties.txt")),
    };
  } catch {
    return undefined;
  }
};

const problems: string[] = [];
const summary: Record<string, unknown> = { platform, version: pin.version };
const protonWindows: Record<string, Capture> = {};
for (const [name, state] of Object.entries(STATES)) {
  const proton = await captureWindow(binary, platform, { ...state, nova: false });
  protonWindows[name] = proton;
  const protonAgain = await captureWindow(binary, platform, { ...state, nova: false });
  const nova = await captureWindow(binary, platform, { ...state, nova: true });

  if (name === "default") {
    await writeFile(join(outDir, "elements.txt"), lines(elementKeys(proton)));
    await writeFile(join(outDir, "properties.txt"), lines(proton.properties));
    if (options["update-reference"]) {
      await mkdir(recordedDir, { recursive: true });
      await writeFile(join(recordedDir, "elements.txt"), lines(elementKeys(proton)));
      await writeFile(join(recordedDir, "properties.txt"), lines(proton.properties));
    }
  }

  const recorded = await readRecorded();
  const found = checkInstrument({ version: pin.version, proton, protonAgain, nova, recorded });
  problems.push(...found.map((problem) => `${name}: ${problem}`));

  const scope = compareCaptures(proton, nova);
  const own = ownDifferences(scope, proton);
  summary[name] = {
    elements: proton.elements.length,
    // Elements that are not drawn, such as the content of closed menus, have
    // no computed style. Nothing here says anything about them.
    elementsWithoutStyle: proton.elements.filter((element) =>
      element.style.every((value) => proton.values[value] === ""),
    ).length,
    properties: proton.properties.length,
    novaDiffersFromProton: {
      elements: countElements(scope.differences),
      elementsNotCountingInherited: countElements(own),
      differences: scope.differences.length,
      differencesNotCountingInherited: own.length,
    },
  };
  await writeFile(
    join(outDir, `scope-${name}.json`),
    JSON.stringify({ ...scope, differences: own }, null, 1),
  );
}

// The recorded lists and the known differences are those of the idle window.
// What the restore check needs of another scene is that the scene comes out
// the same each time, with two browsers running at once as they do there,
// and by another way into the scene where the scene has one.
const scenes: Record<string, Record<string, { elements: number }>> = {};
for (const [sceneName, scene] of Object.entries(SCENES)) {
  if (!scene) continue;
  const elements: Record<string, { elements: number }> = {};
  for (const [stateName, state] of Object.entries(STATES)) {
    const capture = (open: Scene["open"]) =>
      captureWindow(binary, platform, { ...state, nova: false, scene: { ...scene, open } });
    const [proton, protonAgain] = await allEnded([
      capture(scene.open),
      capture(scene.openOtherwise ?? scene.open),
    ]);
    const found = checkRepeatable(proton, protonAgain);
    problems.push(...found.map((problem) => `${sceneName}, ${stateName}: ${problem}`));
    // A problem names the first few things; all of them go here, since
    // another system's failure can only be read from its reports.
    if (found.length > 0) {
      await writeFile(
        join(outDir, `noise-${sceneName}-${stateName}.json`),
        JSON.stringify(compareCaptures(proton, protonAgain), null, 1),
      );
    }
    elements[stateName] = { elements: proton.elements.length };
  }
  scenes[sceneName] = elements;
}
summary.scenes = scenes;

// The icons. That Nova draws what it should differently is checked where the
// restore is, against every file that asks for the pref.
const draw = () =>
  captureIcons(binary, platform, { density: "normal", scheme: "light", nova: false });
const [protonIcons, protonIconsAgain] = await allEnded([draw(), draw()]);
const files = listFiles(protonIcons);
await writeFile(join(outDir, "icons.txt"), lines(files));
if (options["update-reference"]) {
  await writeFile(join(recordedDir, "icons.txt"), lines(files));
}
const recordedFiles = await readLines(join(recordedDir, "icons.txt")).catch(() => []);
const iconProblems = [
  ...checkIconsRepeatable(protonIcons, protonIconsAgain),
  ...listProblem("SVG files", recordedFiles, files),
];
problems.push(...iconProblems.map((problem) => `icons: ${problem}`));
if (iconProblems.length > 0) {
  await writeFile(
    join(outDir, "noise-icons.json"),
    JSON.stringify({ proton: protonIcons, protonAgain: protonIconsAgain }, null, 1),
  );
}
summary.icons = {
  files: files.length,
  askForNova: protonIcons.filter((icon) => icon.kind === "file" && icon.asksNova).length,
};

// The target. It locks Nova on, so it is started with Nova on only, and
// nothing is recorded about it: no lists, no sentinels. The idle window is
// captured twice here as well, since no other capture of it is repeated.
//
// A pair that fails, as when a scene does not open in the target, is a
// problem of its own, and the other pairs and the summary still follow,
// since another system's failure can only be read from its reports.
const targetScenes: Record<string, Record<string, { elements: number }>> = {};
const targetCaptures: { where: string; capture: Capture }[] = [];
for (const [sceneName, scene] of Object.entries(SCENES)) {
  const elements: Record<string, { elements: number }> = {};
  for (const [stateName, state] of Object.entries(STATES)) {
    const proton = protonWindows[stateName];
    if (!proton) throw new Error(`Proton was not captured in the state ${stateName}.`);
    const capture = (open: Scene["open"] | undefined) =>
      captureWindow(targetBinary, platform, {
        ...state,
        nova: true,
        ...(scene && open ? { scene: { ...scene, open } } : {}),
      });
    const where = `target ${targetPin.version}, ${sceneName}, ${stateName}`;
    let target: Capture;
    let targetAgain: Capture;
    try {
      [target, targetAgain] = await allEnded([
        capture(scene?.open),
        capture(scene?.openOtherwise ?? scene?.open),
      ]);
    } catch (error) {
      problems.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    const noise = checkRepeatable(target, targetAgain, `Nova in ${targetPin.version}`);
    const found = new Set([
      ...checkTargetBuild(target, targetPin, proton),
      ...checkTargetBuild(targetAgain, targetPin, proton),
      ...noise,
    ]);
    problems.push(...[...found].map((problem) => `${where}: ${problem}`));
    if (noise.length > 0) {
      await writeFile(
        join(outDir, `noise-target-${sceneName}-${stateName}.json`),
        JSON.stringify(compareCaptures(target, targetAgain), null, 1),
      );
    }
    targetCaptures.push({ where, capture: target }, { where, capture: targetAgain });
    elements[stateName] = { elements: target.elements.length };
  }
  targetScenes[sceneName] = elements;
}
const slowestTarget = targetCaptures.reduce<(typeof targetCaptures)[number] | undefined>(
  (slowest, each) =>
    slowest && slowest.capture.settled.afterMs >= each.capture.settled.afterMs ? slowest : each,
  undefined,
);
summary.target = {
  version: targetPin.version,
  buildId: slowestTarget?.capture.firefox.buildId,
  recorded: "nothing: only the version, the window size and repeatability are checked",
  scenes: targetScenes,
  slowestToSettle: slowestTarget && {
    where: slowestTarget.where,
    ...slowestTarget.capture.settled,
  },
};

summary.problems = problems;
await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;

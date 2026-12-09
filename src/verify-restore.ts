// Generates the restore from the pinned reference build on this machine and
// checks, in each scene and state, what it does to that build, and what it
// does to the icons of the target build.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { captureWindow } from "./capture/capture.ts";
import {
  captureFiles,
  captureIcons,
  captureUrls,
  protonOnly,
  urlInFolder,
  withoutProton,
} from "./capture/icons.ts";
import {
  type Comparison,
  countElements,
  type Difference,
  ownDifferences,
} from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD, TARGET_BUILD } from "./firefox/pins.ts";
import { SCENES } from "./firefox/scenes.ts";
import { allEnded, browsersStarted, recordBrowsersIn, withBrowser } from "./firefox/session.ts";
import { deriveRestore, probeBuild } from "./generate/derive.ts";
import { deriveIconRestore, locateIcons, nameOf, withTargetUrls } from "./generate/icons.ts";
import { probeSheets, sheetOccurrences } from "./generate/sheets.ts";
import { BUILT_DIFFERENTLY } from "./generate/structure.ts";
import { writeRestore } from "./restore/restore.ts";
import { ACCEPTED, type AcceptedKind, accepting, staleEntries, usage } from "./verify/accepted.ts";
import { discover } from "./verify/discovery.ts";
import {
  assessIcons,
  checkStripped,
  checkTargetIcons,
  describeIcons,
  urlsNamedIn,
} from "./verify/icons.ts";
import { checkLoaded, loadedUserChrome } from "./verify/loaded.ts";
import { assessRestore, RESTORED_IN } from "./verify/restore.ts";
import { statesIn } from "./verify/states.ts";

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const outDir = join(root, "out", "restore");
const binary = await installBuild(pin, platform, join(root, ".cache"));
const targetPin = TARGET_BUILD[platform];
const targetBinary = await installBuild(targetPin, platform, join(root, ".cache"));
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
recordBrowsersIn(join(outDir, "browsers.json"));

// The probe is written first: it is what reproduces a generator that refuses.
// With where the target has the icons, it reproduces the restore:
// deriveRestore(probe, withTargetUrls(probe.icons, probe.target)).
const probe = await probeBuild(binary, platform, pin);
await writeFile(join(outDir, "probe.json"), JSON.stringify(probe));
const targetIcons = await locateIcons(targetBinary, platform, targetPin, {
  sources: probe.icons,
  files: probe.iconFiles,
});
await writeFile(join(outDir, "probe.json"), JSON.stringify({ ...probe, target: targetIcons }));
// One restore serves the reference build and the target: its icon rules name
// both builds' URLs, and nothing else depends on the target.
const iconSources = withTargetUrls(probe.icons, targetIcons);
const derived = deriveRestore(probe, iconSources);
// userChrome.css is derived without the icons, so this cannot fail as the
// generator is built; it guards against a change that would let the target in.
if (JSON.stringify(derived.sheets.chrome) !== JSON.stringify(deriveRestore(probe).sheets.chrome)) {
  throw new Error("The target's icon URLs changed what userChrome.css holds.");
}
const restore = await writeRestore(join(outDir, "chrome"), derived.sheets);
await writeFile(join(outDir, "derivation.json"), JSON.stringify(derived.report, null, 2));
const { tokens, properties, icons: redraws } = derived.report;

const problems: string[] = [];
const summary: Record<string, unknown> = {
  platform,
  version: pin.version,
  restore: restore.marker,
  tokensPutBack: tokens.restored,
  tokensOnlyNovaHas: tokens.novaOnly.length,
  tokenRulesNotCarriedOver: tokens.unsupported.length,
  declarationsUndone: properties.cancelling,
  declarationsStatedAgain: properties.replayed,
  declarationsNotCarriedOver: properties.unsupported.length,
  declarationsThatLeaveTheirElementsAlone: properties.leftAlone.length,
  stylesheetBytes: 0,
};

const loaded = await withBrowser(
  binary,
  platform,
  { nova: true, density: "normal", scheme: "light", restore },
  (client) => client.executeScript(loadedUserChrome, []),
);
const written = await readFile(join(restore.dir, "userChrome.css"), "utf8");
summary.stylesheetBytes = Buffer.byteLength(written);
problems.push(...checkLoaded(written, loaded, probe.longhands));

// What the target's own stylesheets hold that the restore was not made for,
// read with Nova on, which the target cannot turn off. A report that never
// fails, and never what the restore is derived from.
const targetDir = join(outDir, `target-${targetPin.version}`);
await mkdir(targetDir, { recursive: true });
const targetSheets = await probeSheets(
  targetBinary,
  platform,
  targetPin,
  Object.values(SCENES),
  true,
);
const discovery = discover(
  { ...probe, occurrences: sheetOccurrences(probe) },
  { ...targetSheets, occurrences: sheetOccurrences(targetSheets) },
);
await writeFile(
  join(targetDir, "discovery.json"),
  JSON.stringify({ reference: pin.version, target: targetPin.version, ...discovery }, null, 1),
);
summary.discoveryInTarget = {
  version: targetPin.version,
  novaRules: discovery.novaRules.length,
  novaRulesTheRestoreReaches: discovery.novaRules.filter((each) => each.restoreReaches).length,
  outOfPrefBlock: discovery.outOfPrefBlock.length,
  outOfPrefBlockTheRestoreReaches: discovery.outOfPrefBlock.filter((each) => each.restoreReaches)
    .length,
  kindsGone: discovery.kindsGone.map((each) => each.kind),
};

// The icons, in one state: the document that an icon is knows nothing of the
// window's density, and asks for the colour scheme only for what is not drawn.
const drawn = (nova: boolean, restored: boolean) =>
  captureIcons(binary, platform, {
    density: "normal",
    scheme: "light",
    nova,
    ...(restored ? { restore } : {}),
  });
const [protonIcons, novaIcons, protonRestoredIcons, novaRestoredIcons] = await allEnded([
  drawn(false, false),
  drawn(true, false),
  drawn(false, true),
  drawn(true, true),
]);
const iconEvidence = {
  proton: protonIcons,
  nova: novaIcons,
  protonRestored: protonRestoredIcons,
  novaRestored: novaRestoredIcons,
};
// How far everything drawn is off, for the names that a problem leaves out.
await writeFile(join(outDir, "icons.json"), JSON.stringify(describeIcons(iconEvidence), null, 1));
const icons = assessIcons(iconEvidence);
problems.push(...icons.problems.map((problem) => `icons: ${problem}`));
const fileNames = new Set(
  protonIcons.filter((icon) => icon.kind === "file").map((icon) => icon.name),
);
summary.icons = {
  files: fileNames.size,
  filesNovaChanges: icons.scope.filter((name) => fileNames.has(name)).length,
  filesNotCompared: icons.unsteady.length,
  otherThingsDrawn: protonIcons.length - fileNames.size,
  stillDifferent: icons.remaining.length,
  redrawn: Object.keys(redraws.redrawn).length,
  notRedrawn: redraws.notRedrawn,
  faintLeftOut: redraws.faintLeftOut,
};

// The icons as they will be once Mozilla has removed Proton's drawings: the
// same files without them, drawn by the same rules. What the restore does must
// not depend on anything of Proton's being left in them.
const strippedDir = join(outDir, "stripped");
await mkdir(strippedDir, { recursive: true });
// Each in a folder of its own, since several have the same name.
const strippedNames = probe.icons.map(({ url }, index) => `${index}/${nameOf(url)}`);
for (const [index, source] of probe.icons.entries()) {
  await mkdir(join(strippedDir, String(index)), { recursive: true });
  await writeFile(join(strippedDir, strippedNames[index] ?? ""), withoutProton(source.root));
}
const strippedRestore = await writeRestore(join(outDir, "stripped-chrome"), {
  chrome: [],
  content: [
    deriveIconRestore(
      probe.icons.map((source, index) => ({
        ...source,
        url: urlInFolder(strippedNames[index] ?? ""),
      })),
    ).part,
  ],
});
const drawStripped = (restored: boolean) =>
  captureFiles(
    binary,
    platform,
    {
      density: "normal",
      scheme: "light",
      nova: true,
      ...(restored ? { restore: strippedRestore } : {}),
    },
    strippedDir,
    strippedNames,
  );
const [stripped, strippedRestored] = await allEnded([drawStripped(false), drawStripped(true)]);
const drawingsOf = (icons: typeof protonIcons) => {
  const drawings = new Map(icons.map((icon) => [icon.name, icon.drawing]));
  return probe.icons.map((source) => drawings.get(source.url) ?? "");
};
problems.push(
  ...checkStripped({
    names: probe.icons.map((source) => source.url),
    proton: drawingsOf(protonIcons),
    nova: drawingsOf(novaIcons),
    stripped,
    restored: strippedRestored,
  }).map((problem) => `icons without Proton's drawings: ${problem}`),
);

const empty: Comparison = {
  elementsOnlyInA: [],
  elementsOnlyInB: [],
  propertiesOnlyInA: [],
  propertiesOnlyInB: [],
  differences: [],
};
let passingOutputShown = false;
// Which accepted differences took a difference, over every scene and state:
// an entry that could have and never did is stale. On the reference build the
// check asks only about what is not put back.
const usedAccepted = new Set<string>();
const askedKind: AcceptedKind = "notRestored";
for (const [sceneName, scene] of Object.entries(SCENES)) {
  const known = RESTORED_IN[sceneName];
  if (!known) throw new Error(`No known difference says that the scene ${sceneName} is measured.`);
  const counts: Record<string, unknown> = {};
  for (const [stateName, state] of Object.entries(statesIn(sceneName))) {
    const capture = (nova: boolean, restored: boolean) =>
      captureWindow(
        binary,
        platform,
        { ...state, nova, ...(scene ? { scene } : {}), ...(restored ? { restore } : {}) },
        derived.tokens,
        BUILT_DIFFERENTLY.join(", "),
      );
    // The four browsers run at once; each waits for its own window to settle.
    const [proton, nova, protonRestored, novaRestored] = await allEnded([
      capture(false, false),
      capture(true, false),
      capture(false, true),
      capture(true, true),
    ]);
    const where = `${sceneName}, ${stateName}`;
    // Once per job, the output of a browser that passed, to compare with that
    // of one that failed: of the first capture after the icons, where four
    // browsers once stopped answering on Windows.
    if (!passingOutputShown) {
      passingOutputShown = true;
      console.log(`--- Output of a browser that passed, ${where} ---`);
      console.log(browsersStarted().at(-1)?.output ?? "");
    }
    const assessment = assessRestore(
      { proton, nova, protonRestored, novaRestored },
      known,
      accepting(ACCEPTED, { platform, version: pin.version, scene: sceneName }, askedKind),
    );
    for (const use of assessment.usedAccepted) usedAccepted.add(use);
    problems.push(...assessment.problems.map((problem) => `${where}: ${problem}`));
    // A problem names its first few differences. All of them go here, since
    // another system's failure can only be read from its reports.
    if (assessment.evidence.length > 0) {
      await writeFile(
        join(outDir, `problems-${sceneName}-${stateName}.json`),
        JSON.stringify(assessment.evidence, null, 1),
      );
    }

    const own = (differences: readonly Difference[]) =>
      ownDifferences({ ...empty, differences }, proton);
    counts[stateName] = {
      elementsNovaChanges: countElements(own(assessment.scope)),
      elementsStillDifferent: countElements(own(assessment.remaining)),
      elementsMovedByWhatRemains: countElements(assessment.sideEffects),
      // Four browsers at once take long on a slow machine, and a window that
      // has not settled in its time fails the check.
      slowestToSettle: [proton, nova, protonRestored, novaRestored]
        .map((each) => each.settled)
        .reduce((slowest, each) => (each.afterMs > slowest.afterMs ? each : slowest)),
    };
    await writeFile(
      join(outDir, `remaining-${sceneName}-${stateName}.json`),
      JSON.stringify(
        { remaining: own(assessment.remaining), sideEffects: assessment.sideEffects },
        null,
        1,
      ),
    );
  }
  summary[sceneName] = counts;
}

// The icons in the target, last, away from the scenes, where browsers once
// stopped answering on Windows. Every browser has Nova on, which the target
// cannot turn off: Proton's drawing is the reference build's file with that
// drawing alone, drawn by the target, and the reference build draws it too, to
// show that it stands in for the file with Proton showing.
const standInDir = join(outDir, "proton-only");
const standInNames = probe.icons.map(({ url }, index) => `${index}/${nameOf(url)}`);
for (const [index, source] of probe.icons.entries()) {
  await mkdir(join(standInDir, String(index)), { recursive: true });
  await writeFile(join(standInDir, standInNames[index] ?? ""), protonOnly(source.root));
}
const targetUrls = [
  ...new Set([
    ...targetIcons.located.flatMap((icon) => icon.urls),
    ...targetIcons.added.map((file) => file.url),
  ]),
];
const novaOn = { density: "normal", scheme: "light", nova: true } as const;
const [baseline, standIn, targetDrawn, targetRestored] = await allEnded([
  captureFiles(targetBinary, platform, novaOn, standInDir, standInNames),
  captureFiles(binary, platform, novaOn, standInDir, standInNames),
  captureUrls(targetBinary, platform, novaOn, targetUrls),
  captureUrls(targetBinary, platform, { ...novaOn, restore }, targetUrls),
]);
const bySource = (drawings: readonly string[]) =>
  new Map(probe.icons.map(({ url }, index) => [url, drawings[index] ?? ""]));
const byUrl = (drawings: readonly string[]) =>
  new Map(targetUrls.map((url, index) => [url, drawings[index] ?? ""]));
const targetCheck = checkTargetIcons({
  located: targetIcons,
  restoreUrls: urlsNamedIn(await readFile(join(restore.dir, "userContent.css"), "utf8")),
  baseline: bySource(baseline),
  target: byUrl(targetDrawn),
  restored: byUrl(targetRestored),
  proton: new Map(protonIcons.map((icon) => [icon.name, icon.drawing])),
  standIn: bySource(standIn),
});
problems.push(
  ...targetCheck.problems.map((problem) => `icons in ${targetPin.version}: ${problem}`),
);
const namedBefore = new Map(probe.icons.map((source) => [source.url, source]));
const urlsAdded = iconSources.flatMap((source) => {
  const before = namedBefore.get(source.url)?.otherUrls ?? [];
  return source.otherUrls.filter((url) => !before.includes(url));
});
summary.iconsInTarget = {
  version: targetPin.version,
  located: targetIcons.located.length,
  byText: targetIcons.located.filter((icon) => icon.by === "text").length,
  filesAskingForNova: targetIcons.asksNova.length,
  filesAdded: targetIcons.added.length,
  urlsAdded: urlsAdded.length,
};
await writeFile(
  join(outDir, "icons-target.json"),
  JSON.stringify({ urlsAdded, ...targetCheck.report }, null, 1),
);

const ran = {
  platform,
  version: pin.version,
  scenes: Object.keys(SCENES),
  kinds: [askedKind],
};
for (const { entry, name } of staleEntries(ACCEPTED, usedAccepted, ran)) {
  problems.push(
    `accepted differences: ${entry.key}${name ? ` ${name}` : ""} is accepted on ${platform} ${pin.version} and matched nothing in any scene or state; remove or narrow its entry in src/verify/accepted.ts.`,
  );
}
await writeFile(
  join(outDir, "accepted-used.json"),
  JSON.stringify({ [pin.version]: usage(ACCEPTED, usedAccepted, ran) }, null, 1),
);

summary.problems = problems;
await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;

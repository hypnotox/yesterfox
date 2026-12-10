// Generates the restore for the target build on this machine, from the
// target's own stylesheets with the reference build's Proton stated over
// them, and checks it in each scene and state and on the icons: the target
// with the restore against Proton, the reference build with Nova off, and
// the reference build with the restore against itself, which must be the
// same (docs/decisions/later-targets.md). Everything about the target goes
// to target-<version>/, whose summary says whether it passed.

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { captureWindow } from "./capture/capture.ts";
import {
  askAboutIcons,
  captureIcons,
  protonOnly,
  svgFilesOf,
  urlInFolder,
  withoutProton,
} from "./capture/icons.ts";
import type { Capture } from "./capture/model.ts";
import type { MovedUrl, Used } from "./compare/across.ts";
import { countElements } from "./compare/compare.ts";
import { installBuild } from "./firefox/install.ts";
import { currentPlatform, REFERENCE_BUILD, TARGET_BUILD } from "./firefox/pins.ts";
import { SCENES } from "./firefox/scenes.ts";
import { allEnded, browsersStarted, recordBrowsersIn, withBrowser } from "./firefox/session.ts";
import { deriveRestore, probeBuild, probeTarget } from "./generate/derive.ts";
import { deriveIconRestore, nameOf, withTargetUrls } from "./generate/icons.ts";
import { BUILT_DIFFERENTLY } from "./generate/structure.ts";
import { CHOICES, type ChoiceId, sheetsOf } from "./restore/choices.ts";
import { type Restore, writeRestore } from "./restore/restore.ts";
import {
  ACCEPTED,
  type AcceptedKind,
  accepting,
  type Run,
  staleEntries,
  usage,
} from "./verify/accepted.ts";
import { aliasesByBytes, aliasesThatLoad, checkAliases } from "./verify/aliases.ts";
import { leftAlone, sameWindow, type WholeWindow, type WindowReport } from "./verify/choices.ts";
import { assessDirect } from "./verify/direct.ts";
import {
  assessIconNoOp,
  checkPlainDrift,
  checkStripped,
  checkTargetIcons,
  checkUrlsLoad,
  describeIcons,
  imageUrlsInSheets,
  plainDrift,
  urlsNamedIn,
} from "./verify/icons.ts";
import { checkLoaded, loadedUserChrome } from "./verify/loaded.ts";
import { KNOWN, staleRenames } from "./verify/renames.ts";
import { RESTORED_IN, staleUnseen, UNSEEN, type Unseen } from "./verify/restore.ts";
import { STATES, statesIn } from "./verify/states.ts";

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const targetPin = TARGET_BUILD[platform];
const targetVersion = targetPin.version;
const outDir = join(root, "out", "restore");
const targetDir = join(outDir, `target-${targetVersion}`);
const binary = await installBuild(pin, platform, join(root, ".cache"));
const targetBinary = await installBuild(targetPin, platform, join(root, ".cache"));
await rm(outDir, { recursive: true, force: true });
await mkdir(targetDir, { recursive: true });
recordBrowsersIn(join(outDir, "browsers.json"));

// The probes are written first: they are what reproduces a generator that
// refuses, as deriveRestore(probe).
const reference = await probeBuild(binary, platform, pin);
await writeFile(join(targetDir, "probe.json"), JSON.stringify(reference));
const probe = {
  ...reference,
  target: await probeTarget(targetBinary, platform, targetPin, reference),
};
await writeFile(join(targetDir, "probe.json"), JSON.stringify(probe));
const targetIcons = probe.target.icons;
const derived = deriveRestore(probe);
// Every choice of parts that the site offers, each in its own folder, which
// is what the check installs and what the site ships. `chrome/` is the whole
// restore, which the scenes judge in full.
const restores = Object.fromEntries(
  await Promise.all(
    CHOICES.map(
      async (choice) =>
        [
          choice.id,
          await writeRestore(join(targetDir, choice.folder), sheetsOf(choice, derived.sheets)),
        ] as const,
    ),
  ),
) as Record<ChoiceId, Restore>;
const restore = restores.both;
await writeFile(join(targetDir, "derivation.json"), JSON.stringify(derived.report, null, 2));
const { tokens, properties, icons: redraws } = derived.report;

// Every problem is the target's: the restore is made for it, and the
// reference build only shows Proton and that the restore leaves Proton be.
const problems: string[] = [];
const userChromeFile = join(restore.dir, "userChrome.css");
const userContentFile = join(restore.dir, "userContent.css");
const written = await readFile(userChromeFile, "utf8");
const writtenContent = await readFile(userContentFile, "utf8");
const summary: Record<string, unknown> = {
  platform,
  version: targetVersion,
  buildId: undefined,
  reference: pin.version,
  // Filled in once every choice is judged.
  choices: undefined,
  tokensPutBack: tokens.restored,
  tokensOnlyNovaHas: tokens.novaOnly.length,
  tokenRulesNotCarriedOver: tokens.unsupported.length,
  declarationsUndone: properties.cancelling,
  declarationsStatedAgain: properties.replayed,
  declarationsFilledIn: properties.filled.length,
  declarationsNotCarriedOver: properties.unsupported.length,
  declarationsThatLeaveTheirElementsAlone: properties.leftAlone.length,
};

// The stylesheet as the target loads it, against the target's longhands. The
// reference build is not asked: what it cannot read is inert there, which is
// what the No-op asks.
const loaded = await withBrowser(
  targetBinary,
  platform,
  { nova: true, density: "normal", scheme: "light", restore },
  (client) => client.executeScript(loadedUserChrome, []),
);
problems.push(
  ...checkLoaded(written, loaded, probe.target.sheets.longhands).map(
    (problem) => `loaded in ${targetVersion}: ${problem}`,
  ),
);

// The icons, in one state: the document that an icon is knows nothing of the
// window's density, and asks for the colour scheme only for what is not
// drawn. They come before the scenes, which compare moved URLs only where
// the target's URL was seen to load.
const novaOff = { density: "normal", scheme: "light", nova: false } as const;
const novaOn = { density: "normal", scheme: "light", nova: true } as const;
const iconNames = probe.icons.map(({ url }, index) => `${index}/${nameOf(url)}`);
const writeFolder = async (
  dir: string,
  names: readonly string[],
  texts: readonly string[],
  encoding: BufferEncoding = "utf8",
) => {
  for (const [index, name] of names.entries()) {
    await mkdir(join(dir, String(index)), { recursive: true });
    await writeFile(join(dir, name), texts[index] ?? "", encoding);
  }
};
// Proton's drawing alone in each file, which stands in for the file with
// Proton showing in the target, where Nova cannot be turned off.
const standIn = {
  dir: join(outDir, "proton-only"),
  names: iconNames,
  host: "yesterfox-proton",
};
await writeFolder(
  standIn.dir,
  iconNames,
  probe.icons.map((source) => protonOnly(source.root)),
);
// The icons as they will be once Mozilla has removed Proton's drawings: the
// same files without them, drawn by the same rules. What the restore does must
// not depend on anything of Proton's being left in them.
const stripped = { dir: join(outDir, "stripped"), names: iconNames };
await writeFolder(
  stripped.dir,
  iconNames,
  probe.icons.map((source) => withoutProton(source.root)),
);
const strippedRestore = await writeRestore(join(outDir, "stripped-chrome"), {
  chrome: [],
  content: [
    deriveIconRestore(
      probe.icons.map((source, index) => ({
        ...source,
        url: urlInFolder(iconNames[index] ?? ""),
      })),
    ).part,
  ],
});
// The image URLs the restore states, loaded in both builds, with the
// target's URLs of the moved icons, which the scenes may read as moved.
const stated = imageUrlsInSheets({
  [pathToFileURL(userChromeFile).href]: written,
  [pathToFileURL(userContentFile).href]: writtenContent,
});
const generatorAliases: MovedUrl[] = Object.entries(derived.report.alignment.urlAliases).map(
  ([reference, target]) => ({ reference, target }),
);
const loading = [...new Set([...stated, ...generatorAliases.map((alias) => alias.target)])];

// First, what the builds' files hold, and the No-op on the icons.
const [askedReference, askedTarget, protonIcons, protonRestoredIcons] = await allEnded([
  askAboutIcons(binary, platform, novaOff, { texts: true, folders: [standIn], loading }),
  askAboutIcons(targetBinary, platform, novaOn, { texts: true }),
  captureIcons(binary, platform, novaOff),
  captureIcons(binary, platform, { ...novaOff, restore }),
]);
const iconNoOp = { proton: protonIcons, protonRestored: protonRestoredIcons };
// How far everything drawn is off, for the names that a problem leaves out.
await writeFile(join(outDir, "icons.json"), JSON.stringify(describeIcons(iconNoOp), null, 1));
const noOpOnIcons = assessIconNoOp(iconNoOp);
problems.push(...noOpOnIcons.problems.map((problem) => `icons on ${pin.version}: ${problem}`));

const [referenceFiles, targetFiles] = [askedReference, askedTarget].map((asked) =>
  svgFilesOf(asked.archives),
) as [ReturnType<typeof svgFilesOf>, ReturnType<typeof svgFilesOf>];
// The files that drifted without asking for the Nova pref, with the
// reference build's text of each to be drawn by the target.
const drifted = plainDrift(referenceFiles, targetFiles);
const referenceText = new Map(
  askedReference.archives.flatMap((archive) =>
    archive.files.map((file) => [archive.root + file.path, file.text] as const),
  ),
);
const driftNames = drifted.map((file, index) => `${index}/${basename(file.path)}`);
const drift = { dir: join(outDir, "drift-reference"), names: driftNames, host: "yesterfox-drift" };
// The bytes of the reference build's file, as read.
await writeFolder(
  drift.dir,
  driftNames,
  drifted.map((file) => referenceText.get(file.archive + file.path) ?? ""),
  "latin1",
);
const aliasesFound = aliasesByBytes(referenceFiles, targetFiles);

// Then the drawings in the target, with Nova on, which it cannot turn off.
const targetUrls = [
  ...new Set([
    ...targetIcons.located.flatMap((icon) => icon.urls),
    ...targetIcons.added.map((file) => file.url),
    ...drifted.map((file) => file.url),
  ]),
];
const placeUrls = [
  ...new Set([...generatorAliases, ...aliasesFound.aliases].map((alias) => alias.target)),
];
const [inTarget, inTargetRestored, strippedInTarget] = await allEnded([
  askAboutIcons(targetBinary, platform, novaOn, {
    urls: targetUrls,
    folders: [standIn, stripped, drift],
    places: placeUrls,
  }),
  askAboutIcons(targetBinary, platform, { ...novaOn, restore }, { urls: targetUrls, loading }),
  askAboutIcons(
    targetBinary,
    platform,
    { ...novaOn, restore: strippedRestore },
    { folders: [stripped] },
  ),
]);
const [standInInTarget = [], strippedDrawn = [], driftDrawn = []] = inTarget.folders;
const byUrl = (drawings: readonly string[]) =>
  new Map(targetUrls.map((url, index) => [url, drawings[index] ?? ""]));
const bySource = (drawings: readonly string[]) =>
  new Map(probe.icons.map(({ url }, index) => [url, drawings[index] ?? ""]));
const [targetDrawn, targetRestoredDrawn] = [byUrl(inTarget.urls), byUrl(inTargetRestored.urls)];

const firstUrl = new Map(targetIcons.located.map((icon) => [icon.url, icon.urls[0] ?? ""]));
problems.push(
  ...checkStripped({
    names: probe.icons.map((source) => source.url),
    proton: standInInTarget,
    nova: probe.icons.map((source) => targetDrawn.get(firstUrl.get(source.url) ?? "") ?? ""),
    stripped: strippedDrawn,
    restored: strippedInTarget.folders[0] ?? [],
  }).map((problem) => `icons without Proton's drawings in ${targetVersion}: ${problem}`),
);
// What the target's icons are judged by, apart from the drawings with a restore.
const targetIconEvidence = {
  located: targetIcons,
  restoreUrls: urlsNamedIn(writtenContent),
  baseline: bySource(standInInTarget),
  target: targetDrawn,
  proton: new Map(protonIcons.map((icon) => [icon.name, icon.drawing])),
  standIn: bySource(askedReference.folders[0] ?? []),
};
const targetCheck = checkTargetIcons({ ...targetIconEvidence, restored: targetRestoredDrawn });
problems.push(...targetCheck.problems.map((problem) => `icons in ${targetVersion}: ${problem}`));
// On the target, every kind of accepted difference is asked about, so each
// is held to the stale rule; the drawing of a drifted file is one.
const usedAccepted = new Set<string>();
const targetKinds: readonly AcceptedKind[] = ["notRestored", "gone", "added"];
const driftEvidence = {
  version: targetVersion,
  drifted,
  proton: new Map(drifted.map((file, index) => [file.url, driftDrawn[index] ?? ""])),
};
// The icons are drawn in no scene: only an entry for every scene applies.
const acceptedForIcons = accepting(
  ACCEPTED,
  { platform, version: targetVersion, scene: "" },
  "notRestored",
);
const driftCheck = checkPlainDrift(
  { ...driftEvidence, restored: targetRestoredDrawn },
  acceptedForIcons,
);
for (const use of driftCheck.used) usedAccepted.add(use);
problems.push(...driftCheck.problems.map((problem) => `icons in ${targetVersion}: ${problem}`));
const urlCheck = checkUrlsLoad({
  version: targetVersion,
  urls: stated,
  target: inTargetRestored.loading,
  reference: askedReference.loading,
  statedByReference: new Set(imageUrlsInSheets(probe.texts)),
});
problems.push(...urlCheck.problems.map((problem) => `image URLs: ${problem}`));
const places = new Map(placeUrls.map((url, index) => [url, inTarget.places[index] ?? null]));
problems.push(
  ...checkAliases(generatorAliases, aliasesFound, places).map(
    (problem) => `URL aliases: ${problem}`,
  ),
);
const movedUrls = aliasesThatLoad(generatorAliases, inTargetRestored.loading);

// The choices of one part. The look alone must leave every icon as the
// target draws it, and the icons alone must pass what the whole restore's
// icons pass in the target, drawn with them alone.
const [inTargetLook, inTargetIcons] = await allEnded([
  askAboutIcons(
    targetBinary,
    platform,
    { ...novaOn, restore: restores.look },
    { urls: targetUrls },
  ),
  askAboutIcons(
    targetBinary,
    platform,
    { ...novaOn, restore: restores.icons },
    { urls: targetUrls },
  ),
]);
const lookIcons = leftAlone({
  urls: targetUrls,
  target: inTarget.urls,
  restored: inTargetLook.urls,
  unsteady: new Set(
    [...targetFiles, ...targetIcons.added, ...drifted]
      .filter((file) => file.unsteady)
      .map((file) => file.url),
  ),
});
problems.push(
  ...lookIcons.problems.map((problem) => `look only, icons in ${targetVersion}: ${problem}`),
);
const iconsAloneDrawn = byUrl(inTargetIcons.urls);
const iconsAlone = checkTargetIcons({ ...targetIconEvidence, restored: iconsAloneDrawn });
const iconsAloneDrift = checkPlainDrift(
  { ...driftEvidence, restored: iconsAloneDrawn },
  acceptedForIcons,
);
for (const use of iconsAloneDrift.used) usedAccepted.add(use);
problems.push(
  ...[...iconsAlone.problems, ...iconsAloneDrift.problems].map(
    (problem) => `icons only, icons in ${targetVersion}: ${problem}`,
  ),
);

const iconSources = withTargetUrls(probe.icons, targetIcons);
const namedBefore = new Map(probe.icons.map((source) => [source.url, source]));
const urlsAdded = iconSources.flatMap((source) => {
  const before = namedBefore.get(source.url)?.otherUrls ?? [];
  return source.otherUrls.filter((url) => !before.includes(url));
});
summary.icons = {
  files: protonIcons.filter((icon) => icon.kind === "file").length,
  filesNotCompared: noOpOnIcons.unsteady.length,
  redrawn: Object.keys(redraws.redrawn).length,
  notRedrawn: redraws.notRedrawn,
  faintLeftOut: redraws.faintLeftOut,
  located: targetIcons.located.length,
  byText: targetIcons.located.filter((icon) => icon.by === "text").length,
  filesAskingForNova: targetIcons.asksNova.length,
  filesAdded: targetIcons.added.length,
  urlsAdded: urlsAdded.length,
  filesDrifted: drifted.length,
  imageUrlsStated: stated.length,
  urlAliases: generatorAliases.length,
  urlAliasesThatLoad: movedUrls.length,
};
await writeFile(
  join(targetDir, "icons-target.json"),
  JSON.stringify(
    {
      urlsAdded,
      ...targetCheck.report,
      drift: driftCheck.report,
      imageUrls: urlCheck.report,
      urlAliases: { generator: generatorAliases, found: aliasesFound, places: [...places] },
    },
    null,
    1,
  ),
);

let passingOutputShown = false;
const usedUnseen = new Set<Unseen>();
const usedRenames: Used[] = [];
let targetBuildId: string | undefined;
// Pictures of every scene in the default state and with each theme, for a
// person to look at: numbers can hide a broken layout.
const shotsDir = join(targetDir, "shots");
await mkdir(shotsDir, { recursive: true });
const isOf = (capture: Capture, version: string, what: string) => {
  if (capture.firefox.version !== version) {
    throw new Error(`${what} is Firefox ${capture.firefox.version}, not the pinned ${version}.`);
  }
};
// Each capture of the target must be of one build.
const isTarget = (capture: Capture) => {
  isOf(capture, targetVersion, "The target");
  targetBuildId ??= capture.firefox.buildId;
  if (capture.firefox.buildId !== targetBuildId) {
    throw new Error(
      `Two captures of ${targetVersion} name other builds: ${targetBuildId} and ${capture.firefox.buildId}.`,
    );
  }
};
// The target's window in each scene's default state, without the whole
// restore and with it, which the choices of one part are judged against.
const wholeWindows = new Map<string, WholeWindow>();
const settledSlowest = (captures: readonly Capture[]) =>
  captures
    .map((each) => each.settled)
    .reduce((slowest, each) => (each.afterMs > slowest.afterMs ? each : slowest));
for (const [sceneName, scene] of Object.entries(SCENES)) {
  const sentinels = RESTORED_IN[sceneName];
  if (!sentinels) {
    throw new Error(`No known difference says that the scene ${sceneName} is measured.`);
  }
  const counts: Record<string, unknown> = {};
  for (const [stateName, state] of Object.entries(statesIn(sceneName))) {
    const pictured = stateName === "default" || !(stateName in STATES);
    const shot = (variant: string) =>
      pictured ? { screenshot: join(shotsDir, `${sceneName}-${stateName}-${variant}.png`) } : {};
    const capture = (build: string, nova: boolean, restored: boolean, variant: string) =>
      captureWindow(
        build,
        platform,
        { ...state, nova, ...(scene ? { scene } : {}), ...(restored ? { restore } : {}) },
        derived.tokens,
        BUILT_DIFFERENTLY.join(", "),
        shot(variant),
      );
    // The four browsers run at once; each waits for its own window to settle.
    const four = await allEnded([
      capture(binary, false, false, "proton"),
      capture(binary, false, true, "proton-restored"),
      capture(targetBinary, true, false, targetVersion),
      capture(targetBinary, true, true, `${targetVersion}-restored`),
    ]);
    const [proton, protonRestored, target, targetRestored] = four;
    isOf(proton, pin.version, "The reference build");
    isOf(protonRestored, pin.version, "The reference build");
    isTarget(target);
    isTarget(targetRestored);
    if (stateName === "default") wholeWindows.set(sceneName, { target, restored: targetRestored });
    const where = `${sceneName}, ${stateName}`;
    // Once per job, the output of a browser that passed, to compare with that
    // of one that failed: of the first capture after the icons, where four
    // browsers once stopped answering on Windows.
    if (!passingOutputShown) {
      passingOutputShown = true;
      console.log(`--- Output of a browser that passed, ${where} ---`);
      console.log(browsersStarted().at(-1)?.output ?? "");
    }
    const judged = assessDirect(
      { proton, protonRestored, target, targetRestored },
      {
        sentinels,
        accepted: ACCEPTED,
        unseen: UNSEEN,
        renames: KNOWN,
        movedUrls,
      },
      { platform, version: targetVersion, scene: sceneName },
    );
    for (const use of judged.usedAccepted) usedAccepted.add(use);
    for (const row of judged.usedUnseen) usedUnseen.add(row);
    usedRenames.push(...judged.used);
    problems.push(...judged.problems.map((problem) => `${where}: ${problem}`));

    // A problem names its first few differences. All of them go here, since
    // another system's failure can only be read from its reports.
    const report = (name: string) => join(targetDir, `${name}-${sceneName}-${stateName}.json`);
    if (judged.evidence.length > 0) {
      await writeFile(report("problems"), JSON.stringify(judged.evidence, null, 1));
    }
    const { differences, tokens, tokensProtonLacks, structure, noOp } = judged;
    await writeFile(
      report("differences"),
      JSON.stringify({ differences, tokens, tokensProtonLacks }, null, 1),
    );
    await writeFile(report("structure"), JSON.stringify(structure, null, 1));
    await writeFile(
      report("noop"),
      JSON.stringify({ changed: noOp.changed, usedUnseen: noOp.usedUnseen }, null, 1),
    );
    const roots = (placed: readonly { root: string }[]) =>
      new Set(placed.map((each) => each.root)).size;
    counts[stateName] = {
      elementsTargetDiffers: countElements(judged.scope),
      elementsStillDifferent: countElements(differences),
      tokensStillDifferent: tokens.length,
      goneRoots: roots(structure.gone),
      addedRoots: roots(structure.added),
      // Four browsers at once take long on a slow machine, and a window that
      // has not settled in its time fails the check.
      slowestToSettle: settledSlowest(four),
    };
  }
  summary[sceneName] = counts;
}
if (targetBuildId === undefined) throw new Error(`No scene captured ${targetVersion}.`);
summary.buildId = targetBuildId;

// The choices of one part, in each scene's default state, two scenes at a
// time: the look alone must give the window of the whole restore, and the
// icons alone the window of the target. What the icons sheet does to the
// window shows only in drawings, judged above, and in the sizes of images,
// which these captures hold; the other states differ only in the look,
// which is the whole restore's sheet byte for byte.
const windowChoices: Record<string, { look: WindowReport; icons: WindowReport }> = {};
const sceneNames = Object.keys(SCENES);
const defaultState = STATES.default;
if (!defaultState) throw new Error("No default state to judge the choices in.");
for (let first = 0; first < sceneNames.length; first += 2) {
  const batch = sceneNames.slice(first, first + 2);
  const captureChoice = (sceneName: string, choice: Restore) => {
    const scene = SCENES[sceneName];
    return captureWindow(
      targetBinary,
      platform,
      { ...defaultState, nova: true, ...(scene ? { scene } : {}), restore: choice },
      derived.tokens,
      BUILT_DIFFERENTLY.join(", "),
    );
  };
  const captured = await allEnded(
    batch.flatMap((sceneName) => [
      captureChoice(sceneName, restores.look),
      captureChoice(sceneName, restores.icons),
    ]),
  );
  for (const [index, sceneName] of batch.entries()) {
    const whole = wholeWindows.get(sceneName);
    const [look, icons] = [captured[2 * index], captured[2 * index + 1]];
    if (!whole || !look || !icons) throw new Error(`No default state captured in ${sceneName}.`);
    isTarget(look);
    isTarget(icons);
    const lookWindow = sameWindow(whole.restored, look, whole);
    const iconsWindow = sameWindow(whole.target, icons, whole);
    problems.push(
      ...lookWindow.problems.map((problem) => `look only, ${sceneName}, default: ${problem}`),
      ...iconsWindow.problems.map((problem) => `icons only, ${sceneName}, default: ${problem}`),
    );
    windowChoices[sceneName] = { look: lookWindow.report, icons: iconsWindow.report };
  }
}
await writeFile(
  join(targetDir, "choices.json"),
  JSON.stringify(
    {
      icons: {
        look: lookIcons.report,
        icons: { problems: iconsAlone.problems, drift: iconsAloneDrift.report },
      },
      windows: windowChoices,
    },
    null,
    1,
  ),
);
// Each choice as the site ships it, and how much of it was judged.
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const sheet = async (file: string) => {
  const text = await readFile(file, "utf8");
  return { sha256: sha256(text), bytes: Buffer.byteLength(text) };
};
const stateCount = sceneNames.reduce(
  (count, sceneName) => count + Object.keys(statesIn(sceneName)).length,
  0,
);
const judged: Record<ChoiceId, { windows: number; iconUrls: number }> = {
  both: { windows: stateCount, iconUrls: targetUrls.length },
  look: { windows: Object.keys(windowChoices).length, iconUrls: lookIcons.report.urls },
  icons: { windows: Object.keys(windowChoices).length, iconUrls: targetUrls.length },
};
summary.choices = Object.fromEntries(
  await Promise.all(
    CHOICES.map(async ({ id, folder }) => {
      const { dir, marker } = restores[id];
      return [
        id,
        {
          folder,
          marker,
          userChrome: await sheet(join(dir, "userChrome.css")),
          userContent: await sheet(join(dir, "userContent.css")),
          judged: judged[id],
        },
      ] as const;
    }),
  ),
);

// The stale rules: an accepted difference, an exception no user sees, and a
// rename that took nothing in any scene or state no longer say what is true.
const ran: Run = {
  platform,
  version: targetVersion,
  scenes: Object.keys(SCENES),
  kinds: targetKinds,
};
problems.push(
  ...staleEntries(ACCEPTED, usedAccepted, ran).map(
    ({ label }) =>
      `accepted differences: ${label} is accepted on ${platform} ${targetVersion} and matched nothing in any scene or state; remove or narrow its entry in src/verify/accepted.ts.`,
  ),
  ...staleUnseen(UNSEEN, platform, targetVersion, usedUnseen).map(
    (problem) => `unseen differences: ${problem}`,
  ),
  ...staleRenames(KNOWN, targetVersion, usedRenames).map((problem) => `known changes: ${problem}`),
);
await writeFile(
  join(targetDir, "accepted-used.json"),
  JSON.stringify(
    {
      [targetVersion]: usage(ACCEPTED, usedAccepted, ran),
      unseen: [...usedUnseen],
    },
    null,
    1,
  ),
);
const once = <T>(rows: readonly T[]) => [...new Set(rows)];
await writeFile(
  join(targetDir, "renames-used.json"),
  JSON.stringify(
    {
      values: once(usedRenames.flatMap((used) => used.values)),
      properties: once(usedRenames.flatMap((used) => used.properties)),
      mayPair: once(usedRenames.flatMap((used) => used.mayPair)),
      movedUrls: once(usedRenames.flatMap((used) => used.movedUrls)),
    },
    null,
    1,
  ),
);

summary.problems = problems;
await writeFile(join(targetDir, "summary.json"), JSON.stringify(summary, null, 2));
// The run's summary: which targets it judged, and everything that failed.
const run = {
  platform,
  reference: pin.version,
  targets: [{ version: targetVersion, buildId: targetBuildId, problems: problems.length }],
  problems,
};
await writeFile(join(outDir, "summary.json"), JSON.stringify(run, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;

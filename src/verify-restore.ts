// Generates the restore for the target build on this machine, from the
// target's own stylesheets with the reference build's Proton stated over
// them, and checks it in each scene and state and on the icons: the target
// with the restore against Proton, the reference build with Nova off, and
// the reference build with the restore against itself, which must be the
// same (docs/decisions/later-targets.md). It also builds the restore in
// parts, which the site joins as a visitor chooses, and checks every
// combination the site can serve, and how fast each is
// (docs/decisions/selectable-parts.md). Everything about the target goes to
// target-<version>/, whose summary says whether it passed.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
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
import { rekeyWrapped } from "./compare/wrapped.ts";
import { installBuild } from "./firefox/install.ts";
import { removeWhenEnded } from "./firefox/launch.ts";
import { currentPlatform, REFERENCE_BUILD, TARGETS, targetOf } from "./firefox/pins.ts";
import { SCENES } from "./firefox/scenes.ts";
import { allEnded, browsersStarted, recordBrowsersIn, withBrowser } from "./firefox/session.ts";
import { AREA_PROPERTY } from "./generate/areas.ts";
import {
  deriveParts,
  deriveRestore,
  probeBuild,
  probeTarget,
  propertySubjects,
  unmarkedSubjects,
} from "./generate/derive.ts";
import { deriveIconRestore, nameOf, withTargetUrls } from "./generate/icons.ts";
import {
  checkDeadPremise,
  checkRoots,
  findInProton,
  locateSubjects,
  placeSubjects,
  rootCounts,
} from "./generate/locate.ts";
import { BUILT_DIFFERENTLY } from "./generate/structure.ts";
import { AREA_IDS, CHROME_PARTS, type ChromePartId, SELECTABLE } from "./restore/choices.ts";
import {
  checkPartFiles,
  type JoinedSelection,
  joinSelection,
  type PartFile,
  partFile,
  type Restore,
  writeRestore,
} from "./restore/restore.ts";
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
  checkGoneIcons,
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
import {
  ALL_AREAS,
  capturePartBatches,
  everyMix,
  keyOf,
  partsJudge,
  partsSample,
  writeSelection,
} from "./verify/part-batches.ts";
import { KNOWN, staleRenames } from "./verify/renames.ts";
import { RESTORED_IN, staleUnseen, UNSEEN, type Unseen, unseenOn } from "./verify/restore.ts";
import { STATES, statesIn } from "./verify/states.ts";
import { assessTiming, sizeLimits, timedAllButOne, timeVariants } from "./verify/timing.ts";

const { values: options } = parseArgs({ options: { target: { type: "string" } } });
// Without a target, every target is judged in turn, each in a process of its
// own, so that one that throws does not keep the others from being judged.
if (options.target === undefined) {
  let failed = false;
  for (const { version } of TARGETS) {
    const ran = spawnSync(
      process.execPath,
      [...process.execArgv, import.meta.filename, "--target", version],
      { stdio: "inherit" },
    );
    if (ran.error) console.error(`The check of ${version} could not start:`, ran.error);
    if (ran.status !== 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}

const root = join(import.meta.dirname, "..");
const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const target = targetOf(options.target);
const targetPin = target.pins[platform];
const targetVersion = target.version;
// Everything about the target, and what the check needs on the way, is in
// its own folder, so that the targets can be judged in jobs of their own.
const targetDir = join(root, "out", "restore", `target-${targetVersion}`);
const binary = await installBuild(pin, platform, join(root, ".cache"));
const targetBinary = await installBuild(targetPin, platform, join(root, ".cache"));
await rm(targetDir, { recursive: true, force: true });
await mkdir(targetDir, { recursive: true });
recordBrowsersIn(join(targetDir, "browsers.json"));

// The probes are written first: they are what reproduces a generator that
// refuses, as deriveRestore(probe).
const reference = await probeBuild(binary, platform, pin);
await writeFile(join(targetDir, "probe.json"), JSON.stringify(reference));
const probedTarget = {
  ...reference,
  target: await probeTarget(targetBinary, platform, targetPin, reference),
};
await writeFile(join(targetDir, "probe.json"), JSON.stringify(probedTarget));
// 161 is the baseline: what of the target's own is about what Proton's window
// has is undone (docs/decisions/later-targets.md).
const probe = {
  ...probedTarget,
  protonHas: await findInProton(binary, platform, pin, unmarkedSubjects(probedTarget)),
};
await writeFile(join(targetDir, "probe.json"), JSON.stringify(probe));
const targetIcons = probe.target.icons;
const derived = deriveRestore(probe);
// The whole restore, which the scenes judge in full and the site ships.
const restore = await writeRestore(join(targetDir, "chrome"), derived.sheets);
// What the check installs but the site does not ship: the joins of the
// parts, and each of the whole restore's two stylesheets with the other
// left without rules, which are the site's zips of every area without the
// icons and of the icons alone. The folder is deleted when the run ends,
// also when it throws or is interrupted or terminated, so that the artifact
// does not carry it.
const combosDir = join(targetDir, "combos");
removeWhenEnded(combosDir);
const alone = {
  userChrome: await writeRestore(join(combosDir, "whole-userChrome"), {
    chrome: derived.sheets.chrome,
    content: [],
  }),
  userContent: await writeRestore(join(combosDir, "whole-userContent"), {
    chrome: [],
    content: derived.sheets.content,
  }),
};
await writeFile(join(targetDir, "derivation.json"), JSON.stringify(derived.report, null, 2));
const { tokens, properties, icons: redraws } = derived.report;

// Every problem is the target's: the restore is made for it, and the
// reference build only shows Proton and that the restore leaves Proton be.
const problems: string[] = [];
const userChromeFile = join(restore.dir, "userChrome.css");
const userContentFile = join(restore.dir, "userContent.css");
const written = await readFile(userChromeFile, "utf8");
const writtenContent = await readFile(userContentFile, "utf8");
// Each stylesheet alone stands for the whole restore's own, so it must be it
// byte for byte, as the site's entries of both assume.
if ((await readFile(join(alone.userChrome.dir, "userChrome.css"), "utf8")) !== written) {
  throw new Error("userChrome.css alone is not the whole restore's userChrome.css.");
}
if ((await readFile(join(alone.userContent.dir, "userContent.css"), "utf8")) !== writtenContent) {
  throw new Error("userContent.css alone is not the whole restore's userContent.css.");
}
// What every capture of a window records beside the standard properties:
// the tokens, and the area the head of the parts names, empty without it,
// so that the captures of the parts compare with those of the whole restore.
const recorded = [...derived.tokens, AREA_PROPERTY];
const summary: Record<string, unknown> = {
  platform,
  version: targetVersion,
  channel: target.channel,
  build: target.build,
  buildId: undefined,
  reference: pin.version,
  tokensPutBack: tokens.restored,
  tokensOnlyNovaHas: tokens.novaOnly.length,
  tokenRulesNotCarriedOver: tokens.unsupported.length,
  declarationsUndone: properties.cancelling,
  declarationsStatedAgain: properties.replayed,
  declarationsFilledIn: properties.filled.length,
  declarationsNotCarriedOver: properties.unsupported.length,
  declarationsThatLeaveTheirElementsAlone: properties.leftAlone.length,
};

// The restore in parts. The locate pass finds where in the target the
// subjects of the property part are, which holds each area's part to the
// subjects of its area: the pruning policy P2s, without the widening for
// customization (docs/decisions/selectable-parts.md#pruning).
const policy = { name: "P2s", dropDead: true, customizable: false } as const;
// Rounds of timing; each times the whole restore and two joins once.
const TIMED_ROUNDS = 5;
const located = await locateSubjects(targetBinary, platform, targetPin, propertySubjects(probe));
const roots = rootCounts(located);
problems.push(
  ...[...checkRoots(roots), ...checkDeadPremise(located)].map(
    (problem) => `parts, locating: ${problem}`,
  ),
);
const placed = placeSubjects(located, policy);
await writeFile(
  join(targetDir, "located.json"),
  JSON.stringify({
    policy,
    roots,
    placed: [...placed.placed],
    unplaced: [...placed.unplaced],
    dead: [...placed.dead],
  }),
);
const parts = deriveParts(probe, placed);
// The whole restore's token part, which the base must be (R0).
const tokenPart = derived.sheets.chrome[0]?.css ?? "";
problems.push(
  ...checkPartFiles(
    {
      head: parts.head.text,
      bodies: Object.fromEntries(CHROME_PARTS.map((id) => [id, parts.bodies[id].text])) as Record<
        ChromePartId,
        string
      >,
    },
    tokenPart,
  ).map((problem) => `parts, files: ${problem}`),
);
if (tokenPart === "" || !written.includes(tokenPart)) {
  problems.push("parts, files: the whole restore's userChrome.css does not hold its token part.");
}
const partsDir = join(targetDir, "parts");
await mkdir(partsDir, { recursive: true });
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const measured = (text: string) => ({ sha256: sha256(text), bytes: Buffer.byteLength(text) });
// Each file is named by its path from the target's folder, as the site
// reads it.
const partEntry = async (id: ChromePartId | "head", file: PartFile) => {
  await writeFile(join(partsDir, partFile(id)), file.text);
  return { file: `parts/${partFile(id)}`, ...measured(file.text), marker: file.marker };
};
const chromeFiles = Object.fromEntries(
  await Promise.all(
    CHROME_PARTS.map(async (id) => [id, await partEntry(id, parts.bodies[id])] as const),
  ),
);
const partFiles = {
  order: SELECTABLE.map((part) => part.id),
  head: await partEntry("head", parts.head),
  // The icons' part is the whole restore's userContent.css.
  files: {
    ...chromeFiles,
    icons: { file: "chrome/userContent.css", ...measured(writtenContent) },
  },
  // Of the whole restore's own token part, so that the base can be held to
  // it without being compared with itself.
  tokenPart: measured(tokenPart),
};
await writeFile(join(partsDir, "parts.json"), JSON.stringify(partFiles, null, 2));
// Every userChrome.css joined from the parts that the check installs: the
// base alone and every mix of areas, every area included. The site joins
// its own from the part files.
// Of each join only its SHA-256 and size are kept, and of every part joined
// its text and lines as well, which R7 and the load check read.
const joins = new Map<string, { sha256: string; bytes: number }>();
let allJoined: JoinedSelection | undefined;
const selections = new Map<string, Restore>();
for (const mix of everyMix()) {
  const key = keyOf(mix);
  const joined = joinSelection(
    parts.head,
    Object.fromEntries(
      ["colours" as const, ...mix].map((id) => [id, parts.bodies[id]] as const),
    ) as Partial<Record<ChromePartId, PartFile>>,
  );
  joins.set(key, measured(joined.text));
  if (key === ALL_AREAS) allJoined = joined;
  selections.set(key, await writeSelection(combosDir, key, joined));
}
const allButOne = Object.fromEntries(
  AREA_IDS.map((left) => {
    const key = keyOf(AREA_IDS.filter((id) => id !== left));
    return [key, joins.get(key)?.bytes ?? 0] as const;
  }),
);
const sizes = sizeLimits(
  Object.fromEntries(
    [partFiles.head, ...Object.values(chromeFiles)].map((entry) => [
      basename(entry.file),
      entry.bytes,
    ]),
  ),
  allButOne,
);
problems.push(...sizes.problems.map((problem) => `parts, sizes: ${problem}`));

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
  dir: join(targetDir, "proton-only"),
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
const stripped = { dir: join(targetDir, "stripped"), names: iconNames };
await writeFolder(
  stripped.dir,
  iconNames,
  probe.icons.map((source) => withoutProton(source.root)),
);
const strippedRestore = await writeRestore(join(targetDir, "stripped-chrome"), {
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
await writeFile(join(targetDir, "icons.json"), JSON.stringify(describeIcons(iconNoOp), null, 1));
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
const drift = {
  dir: join(targetDir, "drift-reference"),
  names: driftNames,
  host: "yesterfox-drift",
};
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
// An icon the target no longer has is judged on its own below.
const goneIcons = new Set(targetIcons.gone);
const kept = <T>(each: readonly T[]) =>
  each.filter((_, i) => !goneIcons.has(probe.icons[i]?.url ?? ""));
problems.push(
  ...checkStripped({
    names: kept(probe.icons.map((source) => source.url)),
    proton: kept(standInInTarget),
    nova: kept(probe.icons.map((source) => targetDrawn.get(firstUrl.get(source.url) ?? "") ?? "")),
    stripped: kept(strippedDrawn),
    restored: kept(strippedInTarget.folders[0] ?? []),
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
// Every image of 161's that the generator leaves out because the target no
// longer has it: the icons that ask for the pref, and what 161's own
// stylesheets name, whose declarations are not stated again.
const goneCheck = checkGoneIcons(
  targetVersion,
  [
    ...new Set([...probe.icons.map((source) => source.url), ...imageUrlsInSheets(probe.texts)]),
  ].filter((url) => goneIcons.has(url)),
  acceptedForIcons,
);
for (const use of goneCheck.used) usedAccepted.add(use);
problems.push(...goneCheck.problems.map((problem) => `icons in ${targetVersion}: ${problem}`));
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

// Each stylesheet alone. userChrome.css alone, which the site serves for
// every area without the icons, must leave every icon as the target draws
// it, and userContent.css alone, the icons alone, must pass what the whole
// restore's icons pass in the target, drawn with it alone.
const [inTargetUserChrome, inTargetUserContent] = await allEnded([
  askAboutIcons(
    targetBinary,
    platform,
    { ...novaOn, restore: alone.userChrome },
    { urls: targetUrls },
  ),
  askAboutIcons(
    targetBinary,
    platform,
    { ...novaOn, restore: alone.userContent },
    { urls: targetUrls },
  ),
]);
const userChromeIcons = leftAlone({
  urls: targetUrls,
  target: inTarget.urls,
  restored: inTargetUserChrome.urls,
  unsteady: new Set(
    [...targetFiles, ...targetIcons.added, ...drifted]
      .filter((file) => file.unsteady)
      .map((file) => file.url),
  ),
});
problems.push(
  ...userChromeIcons.problems.map(
    (problem) => `userChrome.css alone, icons in ${targetVersion}: ${problem}`,
  ),
);
const iconsAloneDrawn = byUrl(inTargetUserContent.urls);
const iconsAlone = checkTargetIcons({ ...targetIconEvidence, restored: iconsAloneDrawn });
const iconsAloneDrift = checkPlainDrift(
  { ...driftEvidence, restored: iconsAloneDrawn },
  acceptedForIcons,
);
for (const use of iconsAloneDrift.used) usedAccepted.add(use);
problems.push(
  ...[...iconsAlone.problems, ...iconsAloneDrift.problems].map(
    (problem) => `userContent.css alone, icons in ${targetVersion}: ${problem}`,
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
// A capture of the target as it is compared: of the one build, with the
// elements it wraps in others keyed as the reference build's (`WRAPPED`).
const asTarget = (capture: Capture): Capture => {
  isTarget(capture);
  const rekeyed = rekeyWrapped(capture, KNOWN.wrapped);
  if (rekeyed.used.length > 0) {
    usedRenames.push({
      values: [],
      properties: [],
      mayPair: [],
      movedUrls: [],
      wrapped: rekeyed.used,
    });
  }
  return rekeyed.capture;
};
// The target's window in each scene's default state, without the whole
// restore and with it, which each stylesheet alone is judged against.
const wholeWindows = new Map<string, WholeWindow>();
// The target's captures in the states that the parts are judged in, and
// Proton in the idle window, on which the base alone must change nothing.
const sampled = partsSample();
const partsStates = new Set(sampled.map((each) => `${each.scene}/${each.state}`));
const wholeForParts = new Map<string, { target: Capture; whole: Capture }>();
let protonIdle: Capture | undefined;
const fullStates: string[] = [];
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
        recorded,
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
    const [proton, protonRestored] = four;
    const [target, targetRestored] = [asTarget(four[2]), asTarget(four[3])];
    isOf(proton, pin.version, "The reference build");
    isOf(protonRestored, pin.version, "The reference build");
    if (stateName === "default") wholeWindows.set(sceneName, { target, restored: targetRestored });
    const named = `${sceneName}/${stateName}`;
    fullStates.push(named);
    if (partsStates.has(named)) wholeForParts.set(named, { target, whole: targetRestored });
    if (named === "idle/default") protonIdle = proton;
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
      JSON.stringify(
        {
          changed: noOp.changed,
          usedUnseen: noOp.usedUnseen,
          tokensProtonLacks: noOp.tokensProtonLacks,
        },
        null,
        1,
      ),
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

// Each stylesheet alone, in each scene's default state, two scenes at a
// time: userChrome.css alone must give the window of the whole restore, and
// userContent.css alone the window of the target. What userContent.css does
// to the window shows only in drawings, judged above, and in the sizes of
// images, which these captures hold; the other states differ only in what
// userChrome.css does, which is the whole restore's sheet byte for byte.
const windowsAlone: Record<string, { userChrome: WindowReport; userContent: WindowReport }> = {};
const sceneNames = Object.keys(SCENES);
const defaultState = STATES.default;
if (!defaultState) throw new Error("No default state to judge each stylesheet alone in.");
for (let first = 0; first < sceneNames.length; first += 2) {
  const batch = sceneNames.slice(first, first + 2);
  const captureAlone = (sceneName: string, sheet: Restore) => {
    const scene = SCENES[sceneName];
    return captureWindow(
      targetBinary,
      platform,
      { ...defaultState, nova: true, ...(scene ? { scene } : {}), restore: sheet },
      recorded,
      BUILT_DIFFERENTLY.join(", "),
    );
  };
  const captured = await allEnded(
    batch.flatMap((sceneName) => [
      captureAlone(sceneName, alone.userChrome),
      captureAlone(sceneName, alone.userContent),
    ]),
  );
  for (const [index, sceneName] of batch.entries()) {
    const whole = wholeWindows.get(sceneName);
    const [chromeRaw, contentRaw] = [captured[2 * index], captured[2 * index + 1]];
    if (!whole || !chromeRaw || !contentRaw) {
      throw new Error(`No default state captured in ${sceneName}.`);
    }
    const [userChrome, userContent] = [asTarget(chromeRaw), asTarget(contentRaw)];
    const userChromeWindow = sameWindow(whole.restored, userChrome, whole);
    const userContentWindow = sameWindow(whole.target, userContent, whole);
    problems.push(
      ...userChromeWindow.problems.map(
        (problem) => `userChrome.css alone, ${sceneName}, default: ${problem}`,
      ),
      ...userContentWindow.problems.map(
        (problem) => `userContent.css alone, ${sceneName}, default: ${problem}`,
      ),
    );
    windowsAlone[sceneName] = {
      userChrome: userChromeWindow.report,
      userContent: userContentWindow.report,
    };
  }
}
await writeFile(
  join(targetDir, "alone.json"),
  JSON.stringify(
    {
      icons: {
        userChrome: userChromeIcons.report,
        userContent: { problems: iconsAlone.problems, drift: iconsAloneDrift.report },
      },
      windows: windowsAlone,
    },
    null,
    1,
  ),
);

// The restore in parts, in batches of four browsers after the whole
// restore's check, whose captures of the target every combination is judged
// against, each as it comes (src/verify/part-batches.ts).
if (!protonIdle) throw new Error("No capture of Proton in the idle window to judge the base on.");
if (!allJoined) throw new Error("Every part was not joined.");
const judge = partsJudge(
  {
    whole: wholeForParts,
    allJoined,
    longhands: probe.target.sheets.longhands,
    reference: {
      version: pin.version,
      proton: protonIdle,
      unseen: unseenOn(UNSEEN, platform, targetVersion),
    },
  },
  sampled,
);
// The judge holds the captures from here and lets go of each once judged.
wholeForParts.clear();
wholeWindows.clear();
protonIdle = undefined;
await capturePartBatches(
  {
    platform,
    binaries: { target: targetBinary, reference: binary },
    selections,
    alsoRecord: recorded,
    mark: BUILT_DIFFERENTLY.join(", "),
    shotsDir,
    asBuild: (capture, on) => {
      if (on === "target") return asTarget(capture);
      isOf(capture, pin.version, "The reference build");
      return capture;
    },
  },
  sampled,
  judge,
);
const partsResult = judge.finish();
problems.push(...partsResult.problems);
for (const [name, report] of Object.entries(partsResult.states)) {
  await writeFile(
    join(targetDir, `parts-${name.replace("/", "-")}.json`),
    JSON.stringify(report, null, 1),
  );
}

// How much slower the parts are than the whole restore, one browser at a
// time once every check is done: the whole restore, with the same
// userContent.css without rules as the parts, against the two largest joins
// that leave one area out, which hold every part between them.
const timedRounds = await timeVariants(
  targetBinary,
  platform,
  [
    { name: "whole", restore: alone.userChrome },
    ...timedAllButOne(allButOne).map((key) => {
      const timed = selections.get(key);
      if (!timed) throw new Error(`The join ${key} was not written.`);
      return { name: key, restore: timed };
    }),
  ],
  TIMED_ROUNDS,
);
const timing = assessTiming(timedRounds, "whole");
problems.push(...timing.problems.map((problem) => `parts, timing: ${problem}`));
await writeFile(
  join(targetDir, "timing.json"),
  JSON.stringify({ rounds: timedRounds, ...timing, sizes }, null, 1),
);

const joinedSheet = (key: string) => {
  const sheet = joins.get(key);
  if (!sheet) throw new Error(`The join ${key} was not written.`);
  return sheet;
};
summary.parts = {
  ...partFiles,
  // Every userChrome.css the site can serve, by key, and the states it was
  // judged in: the whole restore's for every area, which the full check
  // judges in every state, the sheet without rules for the icons alone,
  // judged with userContent.css alone, and the joins of the others.
  checked: [
    ...Object.entries(partsResult.checked).map(([key, states]) => ({
      key,
      userChrome: joinedSheet(key),
      states,
    })),
    { key: ALL_AREAS, userChrome: measured(written), states: fullStates },
    {
      key: "icons",
      userChrome: measured(await readFile(join(alone.userContent.dir, "userChrome.css"), "utf8")),
      states: Object.keys(SCENES).map((scene) => `${scene}/default`),
    },
  ],
  allJoined: { userChrome: joinedSheet(ALL_AREAS), states: partsResult.allJoined },
  policy: { name: policy.name, customizable: policy.customizable },
  limits: {
    ...timing.worst,
    L5: { largestPart: sizes.largestPart, worstAllButOne: sizes.worstAllButOne },
  },
  coloursShare: partsResult.coloursShare,
  owned: partsResult.owned,
  located: {
    subjects: located.subjects.length,
    placed: placed.placed.size,
    unplaced: placed.unplaced.size,
    dead: placed.dead.size,
    parts: parts.stats,
  },
};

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
      wrapped: once(usedRenames.flatMap((used) => used.wrapped ?? [])),
      movedUrls: once(usedRenames.flatMap((used) => used.movedUrls)),
    },
    null,
    1,
  ),
);

summary.problems = problems;
await writeFile(join(targetDir, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length > 0) process.exitCode = 1;

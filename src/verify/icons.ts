// Judges how icons are drawn: whether that can be relied on, and what the
// restore does to them on the reference build and in a target, and whether
// the images it names load there.

import postcss from "postcss";
import { BLANK, type Icon, PIXELS, type SvgFile, type UrlLoad } from "../capture/icons.ts";
import type { TargetIcons } from "../generate/icons.ts";
import type { Found } from "./accepted.ts";

/**
 * Files that ask for the Nova pref and may look the same with it on and off:
 * the two drawings in them differ by less than shows. Every other such file
 * has to look different, which is what says that the drawing was measured.
 */
export const MAY_LOOK_ALIKE: readonly string[] = [
  "chrome://browser/skin/notification-icons/serial.svg",
];

/**
 * How far a pixel of an icon may be off, of 255, in any colour. The restore
 * draws icons anew, several outlines in one, which comes out a little
 * differently at their edges.
 */
export const TOLERANCE = 40;

/**
 * How many pixels of 2304 may be off by more than `NOTICEABLE`. An icon that
 * is off over a part of its surface is drawn wrongly, however little.
 */
export const AREA = 10;
const NOTICEABLE = 16;

/**
 * Icons that lack something faint over their surface, as the list of what is
 * not restored says, with how many pixels that may be.
 */
export const LACK_SOMETHING_FAINT: Readonly<Record<string, number>> = {
  "chrome://browser/skin/places/tag.svg": 830,
};

export interface IconEvidence {
  readonly proton: readonly Icon[];
  readonly nova: readonly Icon[];
  /** Proton with the restore installed. */
  readonly protonRestored: readonly Icon[];
  /** Nova with the restore installed. */
  readonly novaRestored: readonly Icon[];
}

export interface IconAssessment {
  /** Names of what Nova draws differently. */
  readonly scope: readonly string[];
  /** Names of what Nova with the restore draws differently from Proton. */
  readonly remaining: readonly string[];
  /** Names of what does not look the same each time and is compared with nothing. */
  readonly unsteady: readonly string[];
  readonly problems: readonly string[];
}

/** What is recorded about a build's SVG files: their names, and which of them ask for the Nova pref. */
export function listFiles(icons: readonly Icon[]): string[] {
  return icons
    .filter((icon) => icon.kind === "file")
    .map((icon) => (icon.asksNova ? `${icon.name} asks for Nova` : icon.name))
    .sort();
}

/** Returns what differs between two drawings of Proton; nothing if they agree. */
export function checkIconsRepeatable(proton: readonly Icon[], protonAgain: readonly Icon[]) {
  const problems = problemsOfLists({ proton, protonAgain });
  if (problems.length === 0) {
    object(problems, "Two drawings of Proton differ", differing(proton, protonAgain));
  }
  return problems;
}

/**
 * Compares the drawings of everything that looks the same each time: Nova with the
 * restore and Proton with the restore must both draw it as Proton does.
 */
export function assessIcons(evidence: IconEvidence): IconAssessment {
  const { proton, nova, protonRestored, novaRestored } = evidence;
  const unsteady = namesOf(proton, (icon) => icon.unsteady);
  const problems = problemsOfLists(evidence);
  if (problems.length > 0) return { scope: [], remaining: [], unsteady, problems };

  for (const [browser, icons] of Object.entries(evidence) as [string, readonly Icon[]][]) {
    object(
      problems,
      `Icons that could not be drawn (${browser})`,
      namesOf(icons, (icon) => icon.drawing === ""),
    );
    // That these stay as they are says nothing if they cannot be seen.
    object(
      problems,
      `Things of a site's own that do not show (${browser})`,
      namesOf(icons, (icon) => icon.kind === "site" && icon.drawing === BLANK),
    );
  }

  const scope = differing(proton, nova);
  const remaining = offFromProton(evidence, novaRestored);
  if (!proton.some((icon) => icon.kind === "file" && icon.asksNova)) {
    problems.push("No SVG file of the build asks for the Nova pref.");
  }
  object(
    problems,
    "Icons that ask for the Nova pref and do not look the same each time, so that nothing can tell whether they are restored",
    namesOf(proton, (icon) => icon.asksNova && icon.unsteady),
  );
  object(
    problems,
    "Icons that ask for the Nova pref and look the same with it, so their drawing may not be measured",
    namesOf(
      proton,
      (icon) =>
        icon.asksNova &&
        !icon.unsteady &&
        !scope.includes(icon.name) &&
        !MAY_LOOK_ALIKE.includes(icon.name),
    ),
  );
  // Nova changes icons by that pref alone, as far as is known. Something else
  // that it changes is not understood, or is not what it is taken for.
  object(
    problems,
    "Icons that look different with Nova and do not ask for its pref",
    namesOf(proton, (icon) => !icon.asksNova && scope.includes(icon.name)),
  );
  object(problems, "The restore changes icons on Proton", offFromProton(evidence, protonRestored));
  object(problems, "Icons that still differ from Proton on Nova with the restore", remaining);
  return { scope, remaining, unsteady, problems };
}

/** The reference build's drawings with Proton showing, without the restore and with it. */
export interface NoOpEvidence {
  readonly proton: readonly Icon[];
  readonly protonRestored: readonly Icon[];
}

export interface NoOpAssessment {
  /** Names of what does not look the same each time and is compared with nothing. */
  readonly unsteady: readonly string[];
  readonly problems: readonly string[];
}

/**
 * The No-op on the icons: the restore installed in the reference build with
 * Proton showing must draw everything as without it. What asks for the Nova
 * pref is drawn anew by the restore, so it may be off by the tolerance; no
 * Nova drawing is measured here to halve it by, and the target judges that
 * bound (`checkTargetIcons`). Everything else must be drawn identically.
 */
export function assessIconNoOp(evidence: NoOpEvidence): NoOpAssessment {
  const { proton, protonRestored } = evidence;
  const unsteady = namesOf(proton, (icon) => icon.unsteady);
  const problems = problemsOfLists(evidence);
  if (problems.length > 0) return { unsteady, problems };

  for (const [browser, icons] of Object.entries(evidence) as [string, readonly Icon[]][]) {
    object(
      problems,
      `Icons that could not be drawn (${browser})`,
      namesOf(icons, (icon) => icon.drawing === ""),
    );
    // That these stay as they are says nothing if they cannot be seen.
    object(
      problems,
      `Things of a site's own that do not show (${browser})`,
      namesOf(icons, (icon) => icon.kind === "site" && icon.drawing === BLANK),
    );
  }
  if (!proton.some((icon) => icon.kind === "file" && icon.asksNova)) {
    problems.push("No SVG file of the build asks for the Nova pref.");
  }
  object(
    problems,
    "Icons that ask for the Nova pref and do not look the same each time, so that nothing can tell what the restore does to them",
    namesOf(proton, (icon) => icon.asksNova && icon.unsteady),
  );
  const restored = new Map(protonRestored.map((icon) => [icon.name, icon.drawing]));
  object(
    problems,
    "The restore changes icons on Proton",
    namesOf(proton, (icon) => {
      if (icon.unsteady) return false;
      const drawing = restored.get(icon.name) ?? "";
      if (!icon.asksNova) return difference(icon.drawing, drawing).most > 0;
      return isOffBy(icon.name, icon.drawing, drawing, TOLERANCE);
    }),
  );
  return { unsteady, problems };
}

function namesOf(icons: readonly Icon[], which: (icon: Icon) => boolean): string[] {
  return icons.filter(which).map((icon) => icon.name);
}

export interface DrawingDifference {
  /** By how much the most different pixels differ in any colour, of 255. */
  readonly most: number;
  /** How many pixels differ noticeably. */
  readonly area: number;
}

/** In what two drawings differ; what is not known by pixels differs wholly or not at all. */
export function difference(a: string, b: string): DrawingDifference {
  if (a === b) return { most: 0, area: 0 };
  const wholly = { most: 255, area: Number.POSITIVE_INFINITY };
  if (!a.startsWith(PIXELS) || !b.startsWith(PIXELS)) return wholly;
  const [x, y] = [a, b].map((each) => Buffer.from(each.slice(PIXELS.length), "base64")) as [
    Buffer,
    Buffer,
  ];
  if (x.length !== y.length) return wholly;
  let most = 0;
  let area = 0;
  for (let pixel = 0; pixel < x.length; pixel += 3) {
    let off = 0;
    for (let i = pixel; i < pixel + 3; i++)
      off = Math.max(off, Math.abs((x[i] ?? 0) - (y[i] ?? 0)));
    most = Math.max(most, off);
    if (off > NOTICEABLE) area += 1;
  }
  return { most, area };
}

/** Names of what one browser draws in any way differently from another, out of what looks the same each time. */
function differing(icons: readonly Icon[], other: readonly Icon[]): string[] {
  const drawings = new Map(other.map((icon) => [icon.name, icon.drawing]));
  return namesOf(
    icons,
    (icon) => !icon.unsteady && difference(icon.drawing, drawings.get(icon.name) ?? "").most > 0,
  );
}

/** Whether a drawing of an icon is not Proton's, given by how much Nova changes it. */
export function isOff(name: string, proton: string, nova: string, drawing: string): boolean {
  return isOffBy(name, proton, drawing, Math.min(TOLERANCE, difference(proton, nova).most / 2));
}

/** Whether a drawing of an icon is not Proton's, given how far its pixels may be off. */
function isOffBy(name: string, proton: string, drawing: string, bound: number): boolean {
  const { most, area } = difference(proton, drawing);
  return most > bound || area > (LACK_SOMETHING_FAINT[name] ?? AREA);
}

/** Names of what a browser with the restore does not draw as Proton does. */
function offFromProton(evidence: IconEvidence, restored: readonly Icon[]): string[] {
  const [nova, theirs] = [evidence.nova, restored].map(
    (icons) => new Map(icons.map((icon) => [icon.name, icon.drawing])),
  ) as [Map<string, string>, Map<string, string>];
  return namesOf(
    evidence.proton,
    (icon) =>
      !icon.unsteady &&
      isOff(icon.name, icon.drawing, nova.get(icon.name) ?? "", theirs.get(icon.name) ?? ""),
  );
}

/** How far the restore moves everything drawn on Proton in the reference build, for a report. */
export function describeIcons(evidence: NoOpEvidence): object[] {
  const restored = new Map(evidence.protonRestored.map((icon) => [icon.name, icon.drawing]));
  return evidence.proton.map(({ name, kind, asksNova, unsteady, drawing }) => ({
    name,
    kind,
    asksNova,
    unsteady,
    protonRestored: difference(drawing, restored.get(name) ?? ""),
  }));
}

/**
 * Drawings of the reference build's icons, by `names`, all made by one
 * browser with Nova showing: the target, which shows nothing else.
 */
export interface StrippedEvidence {
  readonly names: readonly string[];
  /**
   * Proton's drawing, which in the target is the stand-in (`protonOnly`), and
   * Nova's, the target's own file at the first URL it has for the icon.
   */
  readonly proton: readonly string[];
  readonly nova: readonly string[];
  /** The files without Proton's drawing (`withoutProton`), without and with the rules derived for them. */
  readonly stripped: readonly string[];
  readonly restored: readonly string[];
}

/**
 * Returns what is wrong with the restore where Mozilla has removed Proton's
 * drawing from every file: nothing if it draws them as Proton does all the
 * same.
 */
export function checkStripped(evidence: StrippedEvidence): string[] {
  const { names, proton, nova, stripped, restored } = evidence;
  const problems: string[] = [];
  object(
    problems,
    "Files without Proton's drawing that do not look like Nova's, so that they prove nothing",
    names.filter((_, i) => difference(nova[i] ?? "", stripped[i] ?? "").most > 0),
  );
  object(
    problems,
    "Icons that are not Proton's once the file holds only Nova's drawing",
    names.filter((name, i) => isOff(name, proton[i] ?? "", nova[i] ?? "", restored[i] ?? "")),
  );
  return problems;
}

/**
 * What is drawn to judge the restore's icons in a target build, every drawing
 * with Nova on. Proton's drawing is the reference build's file with Proton's
 * drawing alone in it, drawn by the target, so that the two builds' drawings of
 * one file are compared as one browser draws them.
 */
export interface TargetIconEvidence {
  /** Where the target has the reference build's icons, and what it has besides. */
  readonly located: TargetIcons;
  /** The URLs that the restore's `userContent.css` names; it reaches every URL that begins with one. */
  readonly restoreUrls: readonly string[];
  /** By the reference build's URL: Proton's drawing alone in its file, as the target draws it. */
  readonly baseline: ReadonlyMap<string, string>;
  /** By URL: what the target draws without the restore, and with it. */
  readonly target: ReadonlyMap<string, string>;
  readonly restored: ReadonlyMap<string, string>;
  /**
   * By the reference build's URL, as the reference build draws them: the file
   * with Proton showing, and Proton's drawing alone in its file. That the two
   * agree is what lets the latter stand in for Proton in the target.
   */
  readonly proton: ReadonlyMap<string, string>;
  readonly standIn: ReadonlyMap<string, string>;
}

/**
 * Judges the icons in a target build, pairing the target's URLs with the
 * reference build's files through where they were found, since a file may
 * have moved. Returns what is wrong, nothing if all is well, and a report of
 * everything drawn.
 */
export function checkTargetIcons(evidence: TargetIconEvidence): {
  problems: string[];
  report: object;
} {
  const { located, restoreUrls, baseline, target, restored, proton, standIn } = evidence;
  const build = `Firefox ${located.version}`;
  const drawing = (drawings: ReadonlyMap<string, string>, name: string) => drawings.get(name) ?? "";
  const pairs = located.located.flatMap((icon) =>
    icon.urls.map((url) => ({ icon: icon.url, url, by: icon.by })),
  );
  const steadyAdded = located.added.filter((file) => !file.unsteady).map((file) => file.url);
  const own = new Set(located.located.map((icon) => icon.urls[0]));

  const notNamed = pairs
    .filter(({ url }) => !restoreUrls.some((prefix) => url.startsWith(prefix)))
    .map(({ url }) => url);
  const notLoaded = [
    ...pairs.map(({ url }) => url),
    ...located.added.map((file) => file.url),
  ].filter((url) => drawing(target, url) === "");
  const noBaseline = located.located
    .map((icon) => icon.url)
    .filter((url) => [BLANK, ""].includes(drawing(baseline, url)));
  const off = pairs.filter(({ icon, url }) =>
    isOff(icon, drawing(baseline, icon), drawing(target, url), drawing(restored, url)),
  );
  const unmeasured = pairs.filter(
    ({ icon, url }) =>
      !MAY_LOOK_ALIKE.includes(icon) &&
      difference(drawing(baseline, icon), drawing(target, url)).most === 0,
  );
  const notLocated = located.asksNova.filter((url) => !own.has(url));
  const changedAdded = steadyAdded.filter(
    (url) => difference(drawing(target, url), drawing(restored, url)).most > 0,
  );
  const standInDiffers = located.located
    .map((icon) => icon.url)
    .filter((url) => difference(drawing(proton, url), drawing(standIn, url)).most > 0);

  const problems: string[] = [];
  object(
    problems,
    `URLs by which ${build} asks for an icon and that the restore does not name`,
    notNamed,
  );
  object(problems, `Icons that do not load in ${build}`, notLoaded);
  object(problems, `Icons of which ${build} draws nothing of Proton's drawing alone`, noBaseline);
  object(
    problems,
    `Icons that the restore does not draw as Proton does in ${build}`,
    off.map(({ url }) => url),
  );
  object(
    problems,
    `Icons that look like Proton's in ${build} without the restore, so their drawing may not be measured`,
    unmeasured.map(({ url }) => url),
  );
  object(
    problems,
    `Files of ${build} that ask for the Nova pref and are none of the reference build's icons`,
    notLocated,
  );
  object(problems, `Files new in ${build} that the restore changes`, changedAdded);
  object(
    problems,
    "Icons whose Proton drawing alone in the file is not drawn as the file with Proton showing, in the reference build",
    standInDiffers,
  );

  const report = {
    version: located.version,
    located: located.located.length,
    byPath: located.located.filter((icon) => icon.by === "path").length,
    byText: located.located
      .filter((icon) => icon.by === "text")
      .map((icon) => ({ url: icon.url, in: icon.urls[0] })),
    notLocated: located.notLocated,
    asksNova: located.asksNova.length,
    asksNovaNotLocated: notLocated,
    off: off.map(({ url }) => url),
    standInDiffers,
    // How far each drawing is from Proton's, as for the reference build's icons.
    icons: pairs.map(({ icon, url, by }) => ({
      name: url,
      reference: icon,
      by,
      target: difference(drawing(baseline, icon), drawing(target, url)),
      restored: difference(drawing(baseline, icon), drawing(restored, url)),
    })),
    standIn: located.located.map(({ url }) => ({
      name: url,
      standIn: difference(drawing(proton, url), drawing(standIn, url)),
    })),
    // How far the restore moves each file that the reference build does not have.
    added: located.added.map(({ url, unsteady }) => ({
      name: url,
      unsteady,
      restored: difference(drawing(target, url), drawing(restored, url)),
    })),
  };
  return { problems, report };
}

/** What an accepted difference on an icon file names: the file's URL in the target as its key, with this. */
export const DRAWING = "drawing";

/** A file of the target at the place of one of the reference build's that does not ask for the Nova pref, with other bytes. */
export interface DriftedFile {
  /** The target's URL of the file, which an accepted difference names. */
  readonly url: string;
  /** The reference build's URL of the file, and where it is in that build's archives. */
  readonly reference: string;
  readonly archive: string;
  readonly path: string;
  /** Whether either build's file need not be drawn alike each time. */
  readonly unsteady: boolean;
}

/**
 * The files whose drawing may have drifted without asking for the Nova pref:
 * each of the reference build's files that does not ask for it and that the
 * target has with other bytes at the same place in the same archive, or, if
 * nothing is at that place, at the same URL. The restore leaves such a file
 * alone, so the target shows its own drawing where Proton showed the
 * reference build's.
 */
export function plainDrift(
  reference: readonly SvgFile[],
  target: readonly SvgFile[],
): DriftedFile[] {
  const placeOf = (file: SvgFile) => file.archive + file.path;
  const atPlace = new Map(target.map((file) => [placeOf(file), file]));
  const atUrl = new Map(target.map((file) => [file.url, file]));
  return reference.flatMap((file) => {
    const there = atPlace.get(placeOf(file)) ?? atUrl.get(file.url);
    if (file.asksNova || !there || there.sha256 === file.sha256) return [];
    const { archive, path } = file;
    const unsteady = file.unsteady || there.unsteady;
    return [{ url: there.url, reference: file.url, archive, path, unsteady }];
  });
}

/** Drawings of the drifted files, all made by the target, by the target's URL of each. */
export interface PlainDriftEvidence {
  readonly version: string;
  readonly drifted: readonly DriftedFile[];
  /** The reference build's file, which is what Proton showed. */
  readonly proton: ReadonlyMap<string, string>;
  /** The target's file, with the restore. */
  readonly restored: ReadonlyMap<string, string>;
}

/**
 * Rule (vi): a file that drifted without asking for the Nova pref must be
 * drawn by the target with the restore as the target draws the reference
 * build's file, exactly, unless an accepted difference names its URL and
 * `DRAWING`. `accept` says which entry takes what is found, as `accepting`
 * of `accepted.ts` does for `notRestored`. Returns what is wrong, the entries
 * used, and a report of every drifted file.
 */
export function checkPlainDrift(
  evidence: PlainDriftEvidence,
  accept: (found: Found) => string | undefined,
): { problems: string[]; used: string[]; report: object[] } {
  const { version, drifted, proton, restored } = evidence;
  const used: string[] = [];
  const notDrawn: string[] = [];
  const off: string[] = [];
  const report = drifted.map(({ url, reference, unsteady }) => {
    const [before, after] = [proton.get(url) ?? "", restored.get(url) ?? ""];
    const differs = difference(before, after);
    const entry: Record<string, unknown> = { name: url, reference, unsteady, restored: differs };
    if (unsteady) return entry;
    if (before === "" || after === "") {
      notDrawn.push(url);
      return entry;
    }
    if (differs.most === 0) return entry;
    const taken = accept({ key: url, name: DRAWING });
    if (taken === undefined) off.push(url);
    else used.push(taken);
    return { ...entry, accepted: taken !== undefined };
  });
  const problems: string[] = [];
  object(
    problems,
    `Files that Firefox ${version} has with other bytes than the reference build and that could not be drawn`,
    notDrawn,
  );
  object(
    problems,
    `Files that do not ask for the Nova pref, have other bytes in Firefox ${version}, and that it draws with the restore otherwise than the reference build's (vi)`,
    off,
  );
  return { problems, used, report };
}

/**
 * The image URLs that a stylesheet states: those in `url()` in declarations,
 * apart from references within a document (`#…`) and fonts, and the strings
 * of `image-set()`. Each is read against `base`, the stylesheet's own URL,
 * as Firefox reads it.
 */
export function imageUrlsIn(css: string, base: string): string[] {
  const urls = new Set<string>();
  const add = (url: string) => {
    if (url === "" || url.startsWith("#")) return;
    urls.add(URL.parse(url, base)?.href ?? url);
  };
  postcss.parse(css).walkDecls((declaration) => {
    const parent = declaration.parent;
    if (parent?.type === "atrule" && "name" in parent && parent.name === "font-face") return;
    const { value } = declaration;
    for (const match of value.matchAll(URL_IN_CSS)) add(match[1] ?? match[2] ?? match[3] ?? "");
    for (const [, inside = ""] of value.matchAll(IMAGE_SET)) {
      // The rest of its strings are URLs; `type()` names a format.
      const strings = inside.replace(URL_IN_CSS, "").replace(/type\([^)]*\)/g, "");
      for (const match of strings.matchAll(/"([^"]*)"|'([^']*)'/g)) add(match[1] ?? match[2] ?? "");
    }
  });
  return [...urls].sort();
}

const URL_IN_CSS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)/g;
const IMAGE_SET = /image-set\(((?:[^()]|\([^()]*\))*)\)/g;

/** Whether an image URL loaded and drew something either way it was drawn. */
export function isDrawn(load: UrlLoad): boolean {
  return load.loads && (load.painted > 0 || load.opaque > 0);
}

/** The image URLs that several stylesheets state, each read against its own URL (`imageUrlsIn`). */
export function imageUrlsInSheets(texts: Readonly<Record<string, string>>): string[] {
  const urls = Object.entries(texts).flatMap(([sheet, text]) => imageUrlsIn(text, sheet));
  return [...new Set(urls)].sort();
}

/** The image URLs that the restore states, and how each loaded in the target and in the reference build. */
export interface UrlLoadEvidence {
  readonly version: string;
  /** What `imageUrlsInSheets` finds in the restore's stylesheets. */
  readonly urls: readonly string[];
  /** Each of `urls` loaded in the target with the restore; answers for other URLs are not judged. */
  readonly target: readonly UrlLoad[];
  /** The same loaded in the reference build with Proton, on the same system. */
  readonly reference: readonly UrlLoad[];
  /** What `imageUrlsInSheets` finds in the reference build's own stylesheets, as probed. */
  readonly statedByReference: ReadonlySet<string>;
}

/**
 * Judges the image URLs that the restore states, loaded in the target with
 * the restore: each must have been loaded once and draw something. One that
 * the reference build's own stylesheets state and that fails there too, on
 * the same system, is reported and not judged: Firefox's own failure, such as
 * a file of another system or a stock icon that a browser without a display
 * does not have, which the restore copies. Fails if the restore states no
 * image URL, since then nothing was measured. Returns what is wrong and a
 * report of every URL.
 */
export function checkUrlsLoad(evidence: UrlLoadEvidence): { problems: string[]; report: object } {
  const { version, urls, target, reference, statedByReference } = evidence;
  if (urls.length === 0) {
    return {
      problems: [`The restore states no image URL, so none was loaded in Firefox ${version}.`],
      report: { version, urls: 0 },
    };
  }
  const answers = Map.groupBy(target, (load) => load.url);
  const inReference = new Map(reference.map((load) => [load.url, load]));
  const unanswered = urls.filter((url) => !answers.has(url));
  const twice = urls.filter((url) => (answers.get(url)?.length ?? 0) > 1);
  const loads = urls.flatMap((url) => answers.get(url)?.slice(0, 1) ?? []);
  const failing = loads.filter((load) => !isDrawn(load));
  const failsInBoth = (load: UrlLoad) => {
    const there = inReference.get(load.url);
    return statedByReference.has(load.url) && there !== undefined && !isDrawn(there);
  };
  const judged = failing.filter((load) => !failsInBoth(load)).map((load) => load.url);
  const problems: string[] = [];
  object(
    problems,
    `Image URLs that the restore states and that were not loaded in Firefox ${version}`,
    unanswered,
  );
  object(
    problems,
    `Image URLs that the restore states and that were loaded more than once in Firefox ${version}`,
    twice,
  );
  object(
    problems,
    `Image URLs that the restore states and that do not load or draw nothing in Firefox ${version}`,
    judged,
  );
  return {
    problems,
    report: {
      version,
      urls: urls.length,
      notLoaded: unanswered,
      fail: judged,
      failInTheReferenceBuildToo: failing.filter(failsInBoth).map((load) => load.url),
      loads: loads.map((load) => ({ ...load, reference: inReference.get(load.url) ?? null })),
    },
  };
}

/** The URLs that a `userContent.css` names, as `url-prefix()`. */
export function urlsNamedIn(css: string): string[] {
  return [...css.matchAll(/url-prefix\("([^"]*)"\)/g)].map((match) => match[1] ?? "");
}

/** The first three names of a problem; a report of everything drawn holds them all. */
function object(problems: string[], problem: string, names: readonly string[]): void {
  if (names.length === 0) return;
  const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
  problems.push(`${problem}: ${names.slice(0, 3).join(", ")}${more}.`);
}

/** What is wrong if not every browser has drawn the same things. */
function problemsOfLists(browsers: object): string[] {
  const problems: string[] = [];
  const [[first, icons], ...others] = Object.entries(browsers) as [
    [string, readonly Icon[]],
    ...[string, readonly Icon[]][],
  ];
  const listed = new Set(icons.map((icon) => icon.name));
  for (const [browser, theirs] of others) {
    const names = new Set(theirs.map((icon) => icon.name));
    const only = (some: Set<string>, rest: Set<string>) =>
      [...some].filter((name) => !rest.has(name));
    object(problems, `Icons that ${first} has and ${browser} has not`, only(listed, names));
    object(problems, `Icons that ${browser} has and ${first} has not`, only(names, listed));
  }
  return problems;
}

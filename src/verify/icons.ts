// Judges how icons are drawn: whether that can be relied on, and what the
// restore does to them on the reference build.

import { BLANK, type Icon, PIXELS } from "../capture/icons.ts";

/**
 * Files that ask for the Nova pref and may look the same with it on and off:
 * the two drawings in them differ by less than shows. Every other such file
 * has to look different, which is what says that the drawing was measured.
 */
export const MAY_LOOK_ALIKE: readonly string[] = [
  "chrome://browser/skin/notification-icons/serial.svg",
];

/**
 * How far a pixel of an icon may be off, of 255, in any colour, and never by
 * more than half of what Nova changes. The restore draws icons anew, several
 * outlines in one, which comes out a little differently at their edges.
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
function isOff(name: string, proton: string, nova: string, drawing: string): boolean {
  const { most, area } = difference(proton, drawing);
  if (most > Math.min(TOLERANCE, difference(proton, nova).most / 2)) return true;
  return area > (LACK_SOMETHING_FAINT[name] ?? AREA);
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

/** How far everything drawn is from Proton, for a report. */
export function describeIcons(evidence: IconEvidence): object[] {
  const { proton, ...others } = evidence;
  const from = Object.entries(others).map(
    ([browser, icons]) =>
      [browser, new Map(icons.map((icon) => [icon.name, icon.drawing]))] as const,
  );
  return proton.map(({ name, kind, asksNova, unsteady, drawing }) => ({
    name,
    kind,
    asksNova,
    unsteady,
    ...Object.fromEntries(
      from.map(([browser, drawings]) => [browser, difference(drawing, drawings.get(name) ?? "")]),
    ),
  }));
}

export interface StrippedEvidence {
  readonly names: readonly string[];
  /** The files as Proton draws them in the build, and as Nova does. */
  readonly proton: readonly string[];
  readonly nova: readonly string[];
  /** The files without Proton's drawing, with Nova and with Nova and the restore. */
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

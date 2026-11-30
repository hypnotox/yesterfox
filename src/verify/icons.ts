// Judges what the restore does to the icons of the reference build.

import type { Icon } from "../capture/icons.ts";

/**
 * Files that ask for the Nova pref and may look the same with it on and off:
 * the two drawings in them differ by less than shows. Every other such file
 * has to look different, which is what says that the drawing was measured.
 */
export const MAY_LOOK_ALIKE: readonly string[] = [
  "chrome://browser/skin/notification-icons/serial.svg",
];

export interface IconEvidence {
  readonly proton: readonly Icon[];
  readonly nova: readonly Icon[];
  /** Proton with the restore installed. */
  readonly protonRestored: readonly Icon[];
  /** Nova with the restore installed. */
  readonly novaRestored: readonly Icon[];
}

export interface IconAssessment {
  /** URLs of the files that Nova draws differently. */
  readonly scope: readonly string[];
  /** URLs of the files that Nova with the restore draws differently from Proton. */
  readonly remaining: readonly string[];
  /** URLs of the files that do not look the same each time and are compared with nothing. */
  readonly unsteady: readonly string[];
  readonly problems: readonly string[];
}

/**
 * Compares the drawings of every file that looks the same each time: Nova with the
 * restore and Proton with the restore must both draw it as Proton does.
 */
export function assessIcons(evidence: IconEvidence): IconAssessment {
  const { proton, nova, protonRestored, novaRestored } = evidence;
  const problems: string[] = [];
  const object = (problem: string, urls: readonly string[]) => {
    if (urls.length === 0) return;
    const more = urls.length > 3 ? ` and ${urls.length - 3} more` : "";
    problems.push(`${problem}: ${urls.slice(0, 3).join(", ")}${more}.`);
  };

  const listed = proton.map((icon) => icon.url).join("\n");
  for (const [name, icons] of Object.entries(evidence) as [string, readonly Icon[]][]) {
    if (icons.map((icon) => icon.url).join("\n") !== listed) {
      throw new Error(`The build does not have the same icons in "proton" and in "${name}".`);
    }
    object(
      `Icons that could not be drawn (${name})`,
      icons.filter((icon) => icon.drawing === "").map((icon) => icon.url),
    );
  }

  const steady = proton.flatMap((icon, index) => (icon.unsteady ? [] : [index]));
  const differing = (other: readonly Icon[]) =>
    steady.flatMap((index) => {
      const icon = proton[index] as Icon;
      return icon.drawing === other[index]?.drawing ? [] : [icon.url];
    });
  const scope = differing(nova);
  const remaining = differing(novaRestored);

  const asking = proton.filter((icon) => icon.asksNova);
  if (asking.length === 0) problems.push("No icon of the build asks for the Nova pref.");
  object(
    "Icons that ask for the Nova pref and do not look the same each time, so that nothing can tell whether they are restored",
    asking.filter((icon) => icon.unsteady).map((icon) => icon.url),
  );
  object(
    "Icons that ask for the Nova pref and look the same with it, so their drawing may not be measured",
    asking
      .filter((icon) => !icon.unsteady && !scope.includes(icon.url))
      .map((icon) => icon.url)
      .filter((url) => !MAY_LOOK_ALIKE.includes(url)),
  );
  object("The restore changes icons on Proton", differing(protonRestored));
  object("Icons that still differ from Proton on Nova with the restore", remaining);
  return {
    scope,
    remaining,
    unsteady: proton.filter((icon) => icon.unsteady).map((icon) => icon.url),
    problems,
  };
}

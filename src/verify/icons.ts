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
  /** Names of what Nova draws differently. */
  readonly scope: readonly string[];
  /** Names of what Nova with the restore draws differently from Proton. */
  readonly remaining: readonly string[];
  /** Names of what does not look the same each time and is compared with nothing. */
  readonly unsteady: readonly string[];
  readonly problems: readonly string[];
}

/**
 * Compares the drawings of everything that looks the same each time: Nova with the
 * restore and Proton with the restore must both draw it as Proton does.
 */
export function assessIcons(evidence: IconEvidence): IconAssessment {
  const { proton, nova, protonRestored, novaRestored } = evidence;
  const problems: string[] = [];
  const object = (problem: string, names: readonly string[]) => {
    if (names.length === 0) return;
    const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
    problems.push(`${problem}: ${names.slice(0, 3).join(", ")}${more}.`);
  };

  const listed = proton.map((icon) => icon.name).join("\n");
  for (const [browser, icons] of Object.entries(evidence) as [string, readonly Icon[]][]) {
    if (icons.map((icon) => icon.name).join("\n") !== listed) {
      throw new Error(`The build does not have the same icons in "proton" and in "${browser}".`);
    }
    object(
      `Icons that could not be drawn (${browser})`,
      icons.filter((icon) => icon.drawing === "").map((icon) => icon.name),
    );
  }

  const steady = proton.flatMap((icon, index) => (icon.unsteady ? [] : [index]));
  const differing = (other: readonly Icon[]) =>
    steady.flatMap((index) => {
      const icon = proton[index] as Icon;
      return icon.drawing === other[index]?.drawing ? [] : [icon.name];
    });
  const scope = differing(nova);
  const remaining = differing(novaRestored);

  const asking = proton.filter((icon) => icon.asksNova);
  if (asking.length === 0) problems.push("No icon of the build asks for the Nova pref.");
  object(
    "Icons that ask for the Nova pref and do not look the same each time, so that nothing can tell whether they are restored",
    asking.filter((icon) => icon.unsteady).map((icon) => icon.name),
  );
  object(
    "Icons that ask for the Nova pref and look the same with it, so their drawing may not be measured",
    asking
      .filter((icon) => !icon.unsteady && !scope.includes(icon.name))
      .map((icon) => icon.name)
      .filter((name) => !MAY_LOOK_ALIKE.includes(name)),
  );
  // Nova changes icons by that pref alone, as far as is known. Something else
  // that it changes is not understood, or is not what it is taken for.
  object(
    "Icons that look different with Nova and do not ask for its pref",
    proton.filter((icon) => !icon.asksNova && scope.includes(icon.name)).map((icon) => icon.name),
  );
  object("The restore changes icons on Proton", differing(protonRestored));
  object("Icons that still differ from Proton on Nova with the restore", remaining);
  return {
    scope,
    remaining,
    unsteady: proton.filter((icon) => icon.unsteady).map((icon) => icon.name),
    problems,
  };
}

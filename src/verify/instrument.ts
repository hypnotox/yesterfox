// Guards on the measuring instrument itself. Every later check is of the
// form "this comparison is empty", which an instrument that measures nothing
// also satisfies. These establish, on the pinned reference build and against
// the pinned target, that it measures something, measures it repeatably, and
// still sees everything, and that what a comparison across the two builds
// leaves out as the same thing under another name is so in both builds.

import type { Capture } from "../capture/model.ts";
import { compareAcrossBuilds, inEffect, type Known, type Used } from "../compare/across.ts";
import { type Comparison, compareCaptures, isEmpty } from "../compare/compare.ts";
import type { BuildPin } from "../firefox/pins.ts";
import {
  checkRenames,
  type Declaration,
  KNOWN,
  type Reading,
  renameDeclarations,
  staleRenames,
} from "./renames.ts";

/**
 * A difference that the target, Nova, is known to make against Proton in
 * 161.0, in every state and on every system.
 */
export interface Sentinel {
  readonly what: string;
  readonly key: string;
  readonly name: string;
  /** The exact values, where they are the same in every state and on every system. */
  readonly proton?: string;
  readonly nova?: string;
}

export const TAB_RADIUS: Sentinel = {
  what: "corner radius of the selected tab",
  key: "#tabbrowser-arrowscrollbox/tab:1/stack:1/vbox:1",
  name: "border-top-left-radius",
  proton: "8px",
  nova: "24px",
};
export const CLOSE_BUTTON_HEIGHT: Sentinel = {
  what: "minimum height of the tab close button, in a shadow tree",
  key: "#tabbrowser-arrowscrollbox/tab:1/stack:1/hbox:1/moz-button:1>>#main-button/span:1",
  name: "min-height",
  proton: "24px",
  nova: "20px",
};
export const TAB_BOX_HEIGHT: Sentinel = {
  what: "height of the selected tab's box",
  key: "#tabbrowser-arrowscrollbox/tab:1/stack:1/vbox:1",
  name: "box.height",
};
export const PAGE_SHADOW: Sentinel = {
  what: "shadow around the page",
  key: "#tabbrowser-tabpanels/hbox:2/box:1",
  name: "box-shadow",
  nova: "none",
};

// One per kind of measurement: shape, size inside a shadow tree, geometry
// and paint. Losing a whole kind then fails the check.
export const SENTINELS: readonly Sentinel[] = [
  TAB_RADIUS,
  CLOSE_BUTTON_HEIGHT,
  TAB_BOX_HEIGHT,
  PAGE_SHADOW,
];

/** What the repository records about the reference build on one system. */
export interface RecordedReference {
  readonly elements: readonly string[];
  readonly properties: readonly string[];
}

export interface InstrumentEvidence {
  /** The version the reference build is pinned to. */
  readonly version: string;
  /** The reference build with Proton, in the idle window. */
  readonly proton: Capture;
  /** A second, independent capture of the same state as `proton`. */
  readonly protonAgain: Capture;
  /**
   * The target build as it runs, in the same state and window; nothing if it
   * could not be captured. Its version and window are `checkTargetBuild`'s.
   */
  readonly target: Capture | undefined;
  readonly recorded: RecordedReference | undefined;
}

/**
 * How Proton in the reference build and the target differ: a comparison
 * across the builds with `known` left out and no moved URLs, since nothing
 * here has located the icons.
 */
export function targetScope(proton: Capture, target: Capture, known: Known = KNOWN) {
  return compareAcrossBuilds(proton, target, known, []);
}

export function elementKeys(capture: Capture): string[] {
  return capture.elements.map((element) => element.key).sort();
}

/** Returns what is wrong with the instrument; nothing if it can be relied on. */
export function checkInstrument(evidence: InstrumentEvidence): string[] {
  const { version, proton, protonAgain, target, recorded } = evidence;
  const problems: string[] = [];

  for (const [name, capture] of Object.entries({ proton, protonAgain })) {
    if (capture.firefox.version !== version) {
      problems.push(`Expected Firefox ${version}; ${name} is ${capture.firefox.version}.`);
    }
    if (
      capture.state.width !== proton.state.width ||
      capture.state.height !== proton.state.height
    ) {
      problems.push(`The window of ${name} is not the size of Proton's.`);
    }
  }

  problems.push(...checkRepeatable(proton, protonAgain));
  problems.push(...checkSentinels(version, proton, target));

  if (recorded === undefined) {
    problems.push("Nothing is recorded about the reference build on this system.");
  } else {
    problems.push(
      ...listProblem("elements", recorded.elements, elementKeys(proton)),
      ...listProblem("properties", recorded.properties, proton.properties),
    );
  }
  return problems;
}

/**
 * Requires that the target differs from Proton in each sentinel, as known
 * where the sentinel names values, compared across the builds
 * (`targetScope`). A target of the reference build's version would pass on
 * 161 with Nova on, which is not what is measured, so it is refused.
 */
function checkSentinels(version: string, proton: Capture, target: Capture | undefined): string[] {
  if (target === undefined) {
    return ["The target was not captured, so its known differences were not looked for."];
  }
  const where = target.firefox.version;
  if (where === version) {
    return [`The target is of the reference build's version, ${version}.`];
  }
  const { comparison, unpaired } = targetScope(proton, target);
  return SENTINELS.flatMap((sentinel) => {
    if (unpaired.keys.has(sentinel.key)) {
      return [
        `${where} should change the ${sentinel.what}, but its key ${sentinel.key} may name another element in ${where} than in ${version}.`,
      ];
    }
    const seen = comparison.differences.find(
      (d) => d.key === sentinel.key && d.name === sentinel.name,
    );
    const asKnown =
      seen !== undefined &&
      (sentinel.proton === undefined || seen.a === sentinel.proton) &&
      (sentinel.nova === undefined || seen.b === sentinel.nova);
    if (asKnown) return [];
    const expected = `${sentinel.proton ?? "one value"} to ${sentinel.nova ?? "another"}`;
    const got = seen ? `${seen.a} to ${seen.b}` : "no difference";
    return [`${where} should change the ${sentinel.what} from ${expected}; measured ${got}.`];
  });
}

/**
 * What to ask a browser of each build about the known changes for the
 * target's `version`, with `renameProbe`.
 */
export function knownQuestions(version: string, known: Known = KNOWN): Declaration[] {
  return renameDeclarations(inEffect(known.values, version));
}

/** What the reference build and the target made of `knownQuestions`, and what the run's comparisons across them left out. */
export interface KnownEvidence {
  /** The target's version. */
  readonly version: string;
  readonly reference: readonly Reading[];
  readonly target: readonly Reading[];
  readonly used: readonly Used[];
}

/**
 * Returns in what the known changes for the target's version are not so:
 * a rename that the builds do not bear out (`checkRenames`), and a row that
 * no comparison of the run used (`staleRenames`). Nothing if they hold.
 */
export function checkKnown(evidence: KnownEvidence, known: Known = KNOWN): string[] {
  const { version, reference, target, used } = evidence;
  return [
    ...checkRenames(inEffect(known.values, version), reference, target),
    ...staleRenames(known, version, used),
  ];
}

/**
 * Returns what differs between two captures of one design in the same state
 * and scene; nothing if they agree. `design` names it in the message.
 */
export function checkRepeatable(first: Capture, second: Capture, design = "Proton"): string[] {
  const noise = compareCaptures(first, second);
  return isEmpty(noise) ? [] : [`Two captures of ${design} differ: ${describe(noise)}`];
}

/**
 * Returns what shows that a capture is not of the target build pinned, in a
 * window of the size Proton's capture of the reference build has; nothing if
 * it is. No lists are recorded for a target, so this, repeatability, and
 * the sentinels in the idle window (`checkInstrument`) are all that is
 * asked of its captures here.
 */
export function checkTargetBuild(capture: Capture, pin: BuildPin, proton: Capture): string[] {
  const problems: string[] = [];
  if (capture.firefox.version !== pin.version) {
    problems.push(
      `Expected Firefox ${pin.version} as the target; the capture is of ${capture.firefox.version}.`,
    );
  }
  const { width, height } = capture.state;
  if (width !== proton.state.width || height !== proton.state.height) {
    problems.push(
      `The window of the target is ${width} by ${height}; Proton's is ${proton.state.width} by ${proton.state.height}.`,
    );
  }
  return problems;
}

/** Returns in what a list is not the recorded one; nothing if it is. */
export function listProblem(
  what: string,
  recorded: readonly string[],
  measured: readonly string[],
): string[] {
  const before = new Set(recorded);
  const now = new Set(measured);
  const missing = recorded.filter((item) => !now.has(item));
  const added = measured.filter((item) => !before.has(item));
  if (missing.length === 0 && added.length === 0) return [];
  const first = [
    missing[0] && `first missing: ${missing[0]}`,
    added[0] && `first new: ${added[0]}`,
  ];
  return [
    `Proton's ${what} are not the recorded ones: ${missing.length} missing, ` +
      `${added.length} new (${first.filter(Boolean).join("; ")}).`,
  ];
}

/** The first three of each kind of thing that the two captures differ in. */
function describe(noise: Comparison): string {
  const some = (what: string, all: readonly string[]) =>
    all.length === 0
      ? []
      : [
          `${what}${all.slice(0, 3).join("; ")}${all.length > 3 ? ` and ${all.length - 3} more` : ""}`,
        ];
  return `${[
    ...some("elements only the first has: ", noise.elementsOnlyInA),
    ...some("elements only the second has: ", noise.elementsOnlyInB),
    ...some("properties only the first has: ", noise.propertiesOnlyInA),
    ...some("properties only the second has: ", noise.propertiesOnlyInB),
    ...some(
      "",
      noise.differences.map((d) => `${d.key} ${d.name}: ${d.a} / ${d.b}`),
    ),
  ].join(". ")}.`;
}

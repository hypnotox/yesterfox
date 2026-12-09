// Guards on the measuring instrument itself. Every later check is of the
// form "this comparison is empty", which an instrument that measures nothing
// also satisfies. These establish, on the pinned reference build, that it
// measures something, measures it repeatably, and still sees everything.

import type { Capture } from "../capture/model.ts";
import { type Comparison, compareCaptures, isEmpty } from "../compare/compare.ts";
import type { BuildPin } from "../firefox/pins.ts";

/** A difference that Nova is known to make against Proton, in every state and on every system. */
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
  readonly proton: Capture;
  /** A second, independent capture of the same state as `proton`. */
  readonly protonAgain: Capture;
  /** The same build and state with Nova on. */
  readonly nova: Capture;
  readonly recorded: RecordedReference | undefined;
}

export function elementKeys(capture: Capture): string[] {
  return capture.elements.map((element) => element.key).sort();
}

/** Returns what is wrong with the instrument; nothing if it can be relied on. */
export function checkInstrument(evidence: InstrumentEvidence): string[] {
  const { version, proton, protonAgain, nova, recorded } = evidence;
  const problems: string[] = [];

  for (const [name, capture] of Object.entries({ proton, protonAgain, nova })) {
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

  const scope = compareCaptures(proton, nova);
  for (const sentinel of SENTINELS) {
    const seen = scope.differences.find((d) => d.key === sentinel.key && d.name === sentinel.name);
    const asKnown =
      seen !== undefined &&
      (sentinel.proton === undefined || seen.a === sentinel.proton) &&
      (sentinel.nova === undefined || seen.b === sentinel.nova);
    if (!asKnown) {
      const expected = `${sentinel.proton ?? "one value"} to ${sentinel.nova ?? "another"}`;
      const got = seen ? `${seen.a} to ${seen.b}` : "no difference";
      problems.push(`Nova should change the ${sentinel.what} from ${expected}; measured ${got}.`);
    }
  }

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
 * it is. No lists are recorded for a target, so this and repeatability are
 * all that is asked of its captures here.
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

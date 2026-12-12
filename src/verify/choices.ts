// The judgement of the choices that ship one part of the restore without the
// other (docs/decisions/selectable-parts.md). The whole restore keeps its
// own check; a choice is judged against it and against the target, within
// the target only.

import { BLANK } from "../capture/icons.ts";
import type { Capture } from "../capture/model.ts";
import { compareCaptures, describeComparison, isEmpty } from "../compare/compare.ts";

/** The target's window in one scene, without the whole restore and with it. */
export interface WholeWindow {
  readonly target: Capture;
  readonly restored: Capture;
}

/** How a choice's window compares with the one it must equal. */
export interface WindowReport {
  readonly elementsOnlyExpected: number;
  readonly elementsOnlyChoice: number;
  readonly propertiesOnlyExpected: number;
  readonly propertiesOnlyChoice: number;
  readonly differences: number;
  /** The first few differences, as `key name: expected / choice`. */
  readonly first: readonly string[];
  readonly size: { readonly expected: string; readonly choice: string };
  /** How many differences the whole restore makes in this window, which must not be none. */
  readonly wholeDiffers: number;
}

/**
 * Whether the window with a choice is exactly `expected`: the same elements,
 * properties, values and boxes, and the same size. The whole restore must
 * change the window, or the comparison could pass on two captures that both
 * show nothing of it. Returns what is wrong, nothing if all is well, and a
 * report.
 */
export function sameWindow(
  expected: Capture,
  choice: Capture,
  whole: WholeWindow,
): { problems: string[]; report: WindowReport } {
  const compared = compareCaptures(expected, choice);
  const wholeDiffers = compareCaptures(whole.target, whole.restored);
  const size = (capture: Capture) => `${capture.state.width} by ${capture.state.height}`;
  const problems: string[] = [];
  if (isEmpty(wholeDiffers)) {
    problems.push(
      "The whole restore changes nothing in this window, so comparing a choice with it measures nothing.",
    );
  }
  if (!isEmpty(compared)) {
    problems.push(`The window differs from the one expected: ${describeComparison(compared)}`);
  }
  if (size(expected) !== size(choice)) {
    problems.push(`The window is ${size(choice)}; the one expected is ${size(expected)}.`);
  }
  return {
    problems,
    report: {
      elementsOnlyExpected: compared.elementsOnlyInA.length,
      elementsOnlyChoice: compared.elementsOnlyInB.length,
      propertiesOnlyExpected: compared.propertiesOnlyInA.length,
      propertiesOnlyChoice: compared.propertiesOnlyInB.length,
      differences: compared.differences.length,
      first: compared.differences.slice(0, 10).map((d) => `${d.key} ${d.name}: ${d.a} / ${d.b}`),
      size: { expected: size(expected), choice: size(choice) },
      wholeDiffers: wholeDiffers.differences.length,
    },
  };
}

/** What a choice without the icons is judged by: drawings in the target, by URL, in the order of `urls`. */
export interface LeftAloneEvidence {
  readonly urls: readonly string[];
  /** Without a restore, as `askAboutIcons` draws them: `BLANK` if nothing shows, empty if not loaded. */
  readonly target: readonly string[];
  readonly restored: readonly string[];
  /** URLs of files that need not be drawn alike each time; reported only. */
  readonly unsteady: ReadonlySet<string>;
}

/**
 * Whether a choice that leaves the icons out draws every URL exactly as the
 * target does without a restore. Where the target draws nothing, or no URL
 * is given, nothing would be measured, and that fails too, except for a file
 * that is not drawn alike each time and is drawn blank, which is reported. Returns what is
 * wrong, nothing if all is well, and a report.
 */
export function leftAlone(evidence: LeftAloneEvidence): {
  problems: string[];
  report: { urls: number; differ: string[]; nothingMeasured: string[]; unsteady: string[] };
} {
  const { urls, target, restored, unsteady } = evidence;
  const differ: string[] = [];
  const nothingMeasured: string[] = [];
  const reported: string[] = [];
  for (const [index, url] of urls.entries()) {
    const before = target[index] ?? "";
    // A file that is not drawn alike each time, such as an animation drawn
    // blank in its first frame, is reported only, as anywhere else.
    if (before === BLANK && unsteady.has(url)) {
      reported.push(url);
      continue;
    }
    if (before === "" || before === BLANK) {
      nothingMeasured.push(url);
      continue;
    }
    if (before === (restored[index] ?? "")) continue;
    if (unsteady.has(url)) reported.push(url);
    else differ.push(url);
  }
  const problems: string[] = [];
  if (urls.length === 0) problems.push("No icon URL was drawn, so nothing was measured.");
  const some = (what: string, names: readonly string[]) => {
    if (names.length === 0) return;
    const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
    problems.push(`${what}: ${names.slice(0, 3).join(", ")}${more}.`);
  };
  some("Icons that the target draws blank or not at all, so nothing was measured", nothingMeasured);
  some("Icons drawn otherwise than the target draws them without a restore", differ);
  return {
    problems,
    report: { urls: urls.length, differ, nothingMeasured, unsteady: reported },
  };
}
